import asyncio
from contextlib import aclosing

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app import sessions
from app.agent import events
from app.approvals import Approvals
from app.config import APPROVAL_TIMEOUT, FRONTEND_URL, WORKSPACE
from app.health import check_all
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
            if msg.get("type") != "message" or not str(msg.get("text", "")).strip():
                await ws.send_json(events.error("Send {type: 'message', text: '...'}"))
                continue

            text = msg["text"].strip()
            session = None
            if msg.get("session_id"):
                try:
                    session = sessions.load(msg["session_id"])
                except ValueError:
                    session = None
            session = session or sessions.create()

            if session["id"] in busy_sessions:
                await ws.send_json(events.error("This session is still working on the last message."))
                continue

            busy_sessions.add(session["id"])
            try:
                turn = sessions.start_turn(session, text)
                sessions.save(session)
                await ws.send_json({"type": "session", "id": session["id"],
                                    "title": session["title"]})

                # aclosing() guarantees the stream's cleanup runs (stopping the agent thread)
                # even if sending fails because the browser closed mid-answer.
                async with aclosing(stream_agent(session["messages"], approvals.wait)) as stream:
                    async for ev in stream:
                        turn["events"].append(ev)
                        await ws.send_json(ev)
            finally:
                sessions.save(session)           # keep whatever happened, even on disconnect
                busy_sessions.discard(session["id"])
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        reader_task.cancel()
