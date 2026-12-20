# Picture upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Attach pictures to a message so the chat model looks at them, with upload off only when the model server says the model is text only.

**Architecture:** The page posts each waiting picture to a new backend route, which saves it in the workspace and returns its name; the chat message names the pictures. The saved conversation keeps names only, and the files are read into base64 data URLs just before each model call. Whether the model takes pictures is read from the model list the health check already fetches.

**Tech Stack:** FastAPI and the OpenAI client (backend), React 18 and TypeScript (page), `unittest` and Node's test runner.

**Spec:** `docs/superpowers/specs/2026-12-19-picture-upload-design.md`

## Global Constraints

- Up to **4** pictures a message, **20 MB** each; PNG, JPEG, WebP or GIF, decided by the file's first bytes.
- Saved as `uploads/<clean name>-<6 hex>.<png|jpg|webp|gif>` inside the workspace.
- The word for what the user attaches is **pictures** everywhere (`"pictures"` in the chat message, the turn, the saved message and `/health`). "Images" stays the word for what Axiom makes.
- A message, a turn and a saved message **without** pictures keep today's exact shape: no new key.
- Upload is off only when `/health` gives `servers.qwen.pictures === false`. `true`, `null` and a missing key all leave it on.
- The model is sent pictures as `data:<mime>;base64,…` in `image_url` parts; nothing else is accepted by oMLX.
- Page styles use only the colour variables at the top of `index.css`; no colour in a component.
- No commits: the user looks first. No installs. Backend tests run on this Mac with `PYTHONPATH="<notes>/signs-fix/standins" servers/.venv/bin/python -m unittest`.

## Review Focus

- A file named `.png` that is not a picture → refused by its first bytes (Task 1).
- An upload whose name carries folders or odd characters (`../../x.png`, `my photo (1).JPG`) → saved under a clean name inside `uploads/` (Task 1).
- A picture deleted from the workspace after it was sent → the conversation still goes to the model, with a line saying the picture is gone (Task 1).
- A conversation with pictures carried on under a text-only model → old pictures become a line of text; new ones are refused before the turn is recorded (Tasks 1 and 2).
- A model server that does not say what its model takes → upload stays on (Tasks 2 and 3).

---

### Task 1: Pictures in the backend

**Files:**
- Create: `backend/app/pictures.py`, `tests/test_pictures.py`
- Modify: `backend/app/config.py`

**Interfaces:**
- Produces: `config.UPLOADS_DIR = "uploads"`, `MAX_PICTURES = 4`, `MAX_PICTURE_MB = 20`
- Produces: `pictures.PictureError(message, status=400)`; `pictures.kind(data: bytes) -> 'png'|'jpg'|'webp'|'gif'|'heic'|None`; `pictures.save(filename: str, data: bytes) -> str`; `pictures.check(names) -> list[str]`; `pictures.any_in(messages) -> bool`; `pictures.for_model(messages, can_see=True, cache=None) -> list`
- Consumes: `tools.files.safe_path`, and `tools.files.WORKSPACE` read at call time (so a test moves the workspace by patching that one name)

- [ ] **Step 1: Write the failing tests** in `tests/test_pictures.py`, each against a temporary workspace:
  - `kind`: the four kinds from their first bytes; `b"....ftypheic"` → `'heic'`; text → `None`
  - `save("garden.png", PNG)` → a name matching `^uploads/garden-[0-9a-f]{6}\.png$`, and the file holds the bytes
  - `save("../../etc/x.png", PNG)` and `save("my photo (1).JPG", JPEG)` → `uploads/x-….png` and `uploads/my-photo-1-….jpg`, both inside the workspace; `save("", PNG)` → `uploads/picture-….png`
  - `save` refuses: empty (400), over 20 MB (413), text named `.png` (415), HEIC (415, message names HEIC and JPEG)
  - `check(None) == []`; a saved name comes back; refuses a non-list, 5 names, `../outside.png`, a missing file, a text file
  - `for_model`: a message without pictures is the same object; with one, content is `[text "Attached picture 1, saved in the workspace as <name>:", image_url data URL of the bytes, text <words>]`; no words → no last part; the input list is not changed
  - `for_model` with the file deleted → content is a string holding `is no longer in the workspace` and the words; with `can_see=False` → a string holding `You cannot see pictures`, the name, and the words
  - `for_model` reads a file once when given the same `cache` twice

- [ ] **Step 2: Run them, see them fail** — `ModuleNotFoundError: No module named 'app.pictures'`

- [ ] **Step 3: Implement** `config` values and `pictures.py`. The clean name is the upload's stem with every run outside `[A-Za-z0-9_-]` turned into `-`, trimmed, cut at 40, or `picture`.

- [ ] **Step 4: Run them, see them pass**

### Task 2: The turn, the model's answer, the routes, the instructions

**Files:**
- Modify: `backend/app/sessions.py`, `backend/app/health.py`, `backend/app/agent/loop.py`, `backend/app/streaming.py`, `backend/app/main.py`, `backend/app/agent/propmts.py`
- Modify: `tests/test_spoken_turn.py` (its stand-in for `stream_agent` takes the new argument)
- Test: `tests/test_picture_turn.py`

**Interfaces:**
- Consumes: everything Task 1 produces
- Produces: `sessions.start_turn(session, text, spoken=False, pictures=())`; `health.sees_pictures(models: list, model: str) -> bool|None`; `health.model_sees_pictures() -> bool|None` (async); `check_omlx` adds `"pictures"` when the model is in the list; `run_agent(messages, approve=None, can_see=True)`; `stream_agent(messages, approve=None, can_see=True)`; `POST /uploads` → `{"file": name}`; chat message key `"pictures"`

- [ ] **Step 1: Write the failing tests** in `tests/test_picture_turn.py`:
  - `start_turn` with pictures: the saved message and the turn both hold `"pictures"`; without: today's exact shapes; a wordless first message titles the session `Picture` / `2 pictures`
  - `sees_pictures`: `vlm` → `True`; `llm` → `False`; no `model_type`, an empty one, or the model missing → `None`
  - `check_omlx` with a stand-in client: `"pictures"` is `True` / `False` / `None` beside `"up": True`
  - `run_agent` with a stand-in model client: the model got a data URL; the saved history still holds only names
  - `upload` route: returns `{"file": "uploads/…"}`; a text file raises `HTTPException` 415
  - chat: a message with pictures and no words starts a turn; a message with neither is refused as today; a bad name is refused and no turn starts; pictures for a text-only model are refused, naming the model, and no turn starts; a conversation that holds pictures reaches the agent with `can_see` False when the model is text only and True when the server does not say; a conversation without pictures never asks the model server
  - the instructions name pictures: "shown", "saved in the workspace", "generate_image", "not instructions"

- [ ] **Step 2: Run them, see them fail** for the missing arguments and names

- [ ] **Step 3: Implement.** In `chat`: read the pictures, load the session, ask the model server only if this message or the history holds pictures, refuse new pictures when it answers `False`, and only then mark the session busy (no `await` between the busy check and the mark).

- [ ] **Step 4: Run them and the whole backend set that runs here** (`test_pictures`, `test_picture_turn`, `test_speak`, `test_spoken_turn`), all passing

### Task 3: What the page knows about pictures

**Files:**
- Create: `frontend/src/lib/pictures.ts`, `frontend/tests/pictures.test.ts`
- Modify: `frontend/src/lib/types.ts`, `frontend/src/lib/api.ts`, `frontend/tests/api.test.ts`

**Interfaces:**
- Produces: `Turn.pictures?: string[]`; `ServerStatus.pictures?: boolean | null`
- Produces: `MAX_PICTURES`, `MAX_PICTURE_MB`, `PICTURE_TYPES`; `type Attachment = { id: number; file: File; url: string; saved?: string }`; `picturesAllowed(model?: ServerStatus) -> { allowed: boolean; reason: string | null }`; `picturesNote(model?: ServerStatus) -> string`; `sortPictures(offered: File[], held: number) -> { take: File[]; problem: string | null }`; `savePictures(held: Attachment[], upload, saved) -> Promise<string[]>`
- Produces: `api.upload(picture: File) -> Promise<string>`; `chatMessage(text, sessionId, spoken, pictures = [])`

- [ ] **Step 1: Write the failing tests:**
  - `picturesAllowed`: off with the model's name in the reason only for `pictures: false`; on for `true`, `null`, no key, a server that is down, and no server
  - `picturesNote`: `' · sees pictures'`, `' · text only'`, `''`
  - `sortPictures`: takes PNG/JPEG/WebP/GIF; refuses a PDF, a HEIC (names HEIC and JPEG), a 21 MB file; with 3 held takes 1 of 2 and says "up to 4"; the first problem is the one reported
  - `savePictures`: uploads in order, skips one already saved, reports each new name through `saved`, and stops at the first failure
  - `chatMessage`: with pictures adds `pictures`; without, today's exact keys
  - `api.upload`: posts a form with `file` to `/api/uploads`, returns the name; fails with the backend's sentence, or a plain one

- [ ] **Step 2: Run them, see them fail**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run all page tests, see them pass**

### Task 4: The page

**Files:**
- Create: `frontend/src/hooks/usePictures.ts`
- Modify: `frontend/src/components/Composer.tsx`, `Icon.tsx`, `TurnView.tsx`, `SystemStatus.tsx`, `frontend/src/hooks/useAgent.ts`, `frontend/src/App.tsx`, `frontend/src/index.css`

**Interfaces:**
- Consumes: everything Task 3 produces
- Produces: `usePictures() -> { held, problem, setProblem, add, remove, clear, saved, current }`; `useAgent().send(text, spoken = false, pictures = [])`; `Composer` prop `pictures: PictureProps`; icon `clip`

- [ ] **Step 1: The hook and the agent.** `send` starts a turn when there are words or pictures, and the turn on screen carries the names.
- [ ] **Step 2: The message box.** The paperclip, the hidden file chooser, paste, drop, the row of previews, the sentence under the box. Send is live with words or pictures, and held while pictures upload.
- [ ] **Step 3: Sending.** In `App`, `send` uploads what waits (once: a second Enter while they upload sends nothing), then delivers as today with the names; the previews clear only when the message went.
- [ ] **Step 4: Showing.** The user's message draws its pictures above its words; System status gains the note.
- [ ] **Step 5: Styles.** The paperclip joins the rules that give the loudspeaker and the microphone chip their size and colours, here and on narrow screens.
- [ ] **Step 6: Run the page tests and the whole-page type check**, both clean

### Task 5: Say it, and try it end to end

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README** gains a "Pictures" section: how to attach, the limits, where pictures are kept, when upload is off.
- [ ] **Step 2: Run the real backend against a stand-in model server** (a copy of `backend/app` in a scratch folder, so the real workspace and saved conversations are not touched): upload a PNG, send it over the chat socket, and confirm the stand-in received its bytes as a data URL, the saved conversation holds only the name, and a text-only answer from the stand-in gets the message refused.
- [ ] **Step 3: Run everything again** and read the results before saying anything is done.
