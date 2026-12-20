import asyncio
from contextlib import aclosing

from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app import memory, pictures, sessions, voice
from app.agent import events
from app.approvals import Approvals
from app.config import APPROVAL_TIMEOUT, FRONTEND_URL, MAX_PICTURE_MB, MODEL, VOICE_MAX_MB, WORKSPACE
from app.health import check_all, model_sees_pictures
from app.streaming import stream_agent
from app.tools.files import safe_path

app = FastAPI(title="Axiom API", version="0.2.0")

# Browsers block requests from one address (the React app on :5173)
# to another (this API on :8080) unless the API allows it. This allows it.
# (In development the Vite proxy makes this unnecessary, but it's harmless.)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL],
    allow_methods=["*"],
    allow_headers=["*"],
)

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
busy_sessions = set()   # one turn at a time per session


@app.get('/')
def root():
    return {'name': 'Axiom API', 'version': app.version}


@app.get('/health')
async def health():
    return await check_all()


# ---------- sessions ----------

@app.get('/sessions')
def list_sessions():
    return sessions.summaries()


@app.get('/sessions/{session_id}')
def get_session(session_id: str):
    try:
        s = sessions.load(session_id)
    except ValueError:
        s = None
    if not s:
        raise HTTPException(404, "session not found")
    return sessions.public(s)


# ---------- voice ----------

@app.post('/transcribe')
async def transcribe(file: UploadFile = File(...), language: str | None = Form(None)):
    """The browser's mic recording → the voice server (maybe on another laptop) → text.

    The browser only ever talks to this backend; the voice server's address and token
    stay on this machine.
    """
    limit = VOICE_MAX_MB * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"Recording is larger than {VOICE_MAX_MB} MB.")
    if not data:
        raise HTTPException(400, "The recording is empty.")
    try:
        text = await voice.transcribe_bytes(file.filename or "voice.wav", data, language or None)
    except voice.VoiceError as error:
        raise HTTPException(error.status, str(error))
    return {"text": text}


class SpeakRequest(BaseModel):
    text: str = ""


@app.post('/speak')
async def speak(request: SpeakRequest):
    """The opening of an answer → the voice server → a WAV for the browser to play.

    Like /transcribe, the browser only talks to this backend. Nothing is stored here.
    """
    try:
        audio = await voice.speak(request.text)
    except voice.VoiceError as error:
        raise HTTPException(error.status, str(error))
    return Response(audio, media_type="audio/wav")


# ---------- pictures ----------

@app.post('/uploads')
async def upload(file: UploadFile = File(...)):
    """A picture attached to a message → saved in the workspace (uploads/…).

    Returns its name there, which the chat message then gives in "pictures". The page shows it
    again through /files, like any workspace file.
    """
    limit = MAX_PICTURE_MB * 1024 * 1024
    data = await file.read(limit + 1)     # one byte past the limit is enough to know it is too big
    try:
        return {"file": pictures.save(file.filename or "", data)}
    except pictures.PictureError as error:
        raise HTTPException(error.status, str(error))


# ---------- memory ----------

@app.get('/memory')
def list_memory():
    """Facts the agent remembers about the user, newest first."""
    return list(reversed(memory.all_facts()))


@app.delete('/memory/{memory_id}')
def forget(memory_id: str):
    if not memory.delete(memory_id):
        raise HTTPException(404, "memory not found")
    return {"deleted": memory_id}


# ---------- workspace files ----------

@app.get('/files')
def list_files():
    """Every file in the workspace (not hidden ones), newest first."""
    items = []
    for p in WORKSPACE.rglob('*'):
        rel = p.relative_to(WORKSPACE)
        if not p.is_file() or any(part.startswith('.') for part in rel.parts):
            continue
        st = p.stat()
        items.append({"name": str(rel), "size": st.st_size, "modified": st.st_mtime,
                      "kind": "image" if p.suffix.lower() in IMAGE_EXTS else "file"})
    return sorted(items, key=lambda f: f["modified"], reverse=True)


@app.get('/files/{name:path}')
def get_file(name: str):
    try:
        path = safe_path(name)
    except ValueError:
        raise HTTPException(403, "outside the workspace")
    if not path.is_file():
        raise HTTPException(404, "file not found")
    return FileResponse(path)


# ---------- chat ----------

@app.websocket('/ws/chat')
async def chat(ws: WebSocket):
    """One connection, many turns.

    Client sends:  {"type": "message", "text": "...", "session_id": "<id or null>"}
                   {"type": "approval", "id": "<call id>", "approved": true|false}
    A message may add "spoken": true: it was said aloud and the start of its answer will be
    read aloud, so that one turn is asked to open with a few plain sentences.
    A message may add "pictures": ["uploads/…", …]: pictures saved through /uploads, for the
    model to look at. With pictures, "text" may be empty.
    Server sends:  {"type": "session", ...} once per turn, then every agent event.

    A reader task receives EVERYTHING the browser sends, even mid-turn: approvals go
    straight to the waiting agent; chat messages queue up in `inbox` for the main loop.
    """
    await ws.accept()
    approvals = Approvals(APPROVAL_TIMEOUT)
    inbox: asyncio.Queue = asyncio.Queue()

    async def reader():
        try:
            while True:
                msg = await ws.receive_json()
                if msg.get("type") == "approval":
                    approvals.answer(str(msg.get("id")), msg.get("approved") is True)
                else:
                    await inbox.put(msg)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            approvals.deny_all()     # unblock the agent if the browser left mid-question
            await inbox.put(None)    # tell the main loop to stop

    reader_task = asyncio.create_task(reader())
    try:
        while (msg := await inbox.get()) is not None:
            text = str(msg.get("text") or "").strip()
            if msg.get("type") != "message" or not (text or msg.get("pictures")):
                await ws.send_json(events.error("Send {type: 'message', text: '...'}"))
                continue
            try:
                attached = pictures.check(msg.get("pictures"))
            except pictures.PictureError as error:
                await ws.send_json(events.error(str(error)))
                continue

            session = None
            if msg.get("session_id"):
                try:
                    session = sessions.load(msg["session_id"])
                except ValueError:
                    session = None
            session = session or sessions.create()

            # No await between loading the session and the mark below, or two messages for one
            # conversation could both pass this check, and the later save would undo the earlier.
            if session["id"] in busy_sessions:
                await ws.send_json(events.error("This session is still working on the last message."))
                continue

            busy_sessions.add(session["id"])
            try:
                # Pictures, new or from earlier in the conversation: ask the model server whether
                # the model takes them. It has to be asked, because a text-only model is handed
                # the words alone and no error is raised. Only a clear no counts; a server that
                # doesn't say, or can't be reached, leaves pictures on. A conversation without
                # pictures never asks.
                sees = True
                if attached or pictures.any_in(session["messages"]):
                    sees = await model_sees_pictures() is not False
                if attached and not sees:
                    await ws.send_json(events.error(
                        f"{MODEL} can't take pictures, so this message was not sent. "
                        "Send it again without them, or load a model that can see them."))
                    continue          # nothing was started, so nothing is saved

                turn = sessions.start_turn(session, text, spoken=msg.get("spoken") is True, pictures=attached)
                try:
                    sessions.save(session)
                    await ws.send_json({"type": "session", "id": session["id"],
                                        "title": session["title"]})

                    # aclosing() guarantees the stream's cleanup runs (stopping the agent thread)
                    # even if sending fails because the browser closed mid-answer.
                    async with aclosing(stream_agent(session["messages"], approvals.wait, sees)) as stream:
                        async for ev in stream:
                            turn["events"].append(ev)
                            await ws.send_json(ev)
                finally:
                    sessions.save(session)       # keep whatever happened, even on disconnect
            finally:
                busy_sessions.discard(session["id"])
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        reader_task.cancel()
