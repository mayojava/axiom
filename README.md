# Axiom

## Start the app

Run this from the repository root:

```bash
./start.sh
```

One terminal runs all three services, using their own environments:

| Service | Address | Environment |
| --- | --- | --- |
| Frontend | http://localhost:5173 | `frontend/node_modules` |
| Backend API | http://127.0.0.1:8080 | `backend/.venv` and `backend/.env` |
| Image model server | http://127.0.0.1:8001 | `servers/.venv` |

The launcher works from any directory when invoked by its full path. It checks dependencies and occupied ports, starts all three services fresh, and waits for the image model to report ready. The frontend and API are available while the image model loads. A first image-model start may download approximately 38 GB; cached starts are faster.

Logs appear in the terminal with service labels and are also saved to `.logs/backend.log`, `.logs/frontend.log`, and `.logs/image.log`. Press **Ctrl+C** to stop the services and subprocesses started by the launcher. If a service it started crashes or startup fails, its other services are stopped too. A launcher lock prevents accidentally starting a second copy while the image model is still loading.

**All three services always start fresh.** Existing Axiom frontend, backend, and image-server processes from this checkout are stopped first, including an image server still loading its model. Services are never reused. The launcher verifies process commands, working directories, and listening ports before replacement. Unrelated services and services from other checkouts are left running with a clear error if they occupy a required port.

**Ctrl+C stops all three services and their child processes**, including npm/Vite workers and image-model workers. Shutdown waits for them to exit and force-stops any that ignore graceful termination. This also applies during model loading, on terminal closure, and after a startup/runtime failure. The launcher uses `ps` and `lsof` (included with macOS) to verify and manage the processes.

Qwen's **oMLX text-model server remains separately managed**. Start oMLX and load the model configured in `backend/.env` to enable chat. The launcher reports if that model is unavailable. The voice server runs on a second laptop and is started there (see [Voice](#voice)).

The service addresses above match the default `IMAGE_URL` and `FRONTEND_URL` settings. Keep those settings aligned if you customize the app configuration. Set `IMAGE_MODEL` in your shell to override the image server's default model.

## Check setup without loading the model

```bash
./start.sh --check
```

The launcher uses `python3`, Node.js/npm, the existing virtual environments, and installed frontend dependencies. If dependencies are missing, it prints the install command. Initial setup, if needed:

```bash
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
python3 -m venv servers/.venv
servers/.venv/bin/python -m pip install -r servers/requirements.txt
npm --prefix frontend ci
```

Configure the backend's required `OMLX_API_KEY`, `MODEL`, and `TAVILY_API_KEY` values in `backend/.env` (or your shell environment).

By default, image loading has no startup deadline. To stop and clean up if startup exceeds a chosen limit:

```bash
./start.sh --timeout 1800
```

## Launcher tests

```bash
python3 -m unittest discover -s tests -p 'test_start.py' -v
```

These tests use small temporary processes and local HTTP servers; they do not load or download model weights.

Run all launcher, scores, page-reading, session-date, and speech tests using the backend environment:

```bash
backend/.venv/bin/python -m unittest discover -s tests -v
```

## Frontend tests

```bash
npm --prefix frontend test
```

These cover the interface's logic (status wording, the core's signal and drawing). They run on Node's built-in test runner, so they need Node 22.18 or newer and no installed packages.

## Voice

Voice runs on a second Mac, the voice laptop. On that laptop, from the repository root:

```bash
./start-voice.sh
```

It prints the `VOICE_URL` line to put in `backend/.env` on the laptop that runs Axiom. Set the same `VOICE_TOKEN` on both laptops to keep others on the network out.

- **Dictation.** Click **Voice** and talk. Axiom sends your message when you pause for two seconds, after a two-second countdown that a word from you cancels. **Stop** sends at once.
- **Talk back.** When you spoke your message, Axiom says the opening of its answer aloud, and the whole answer is on screen as always. The speaker button beside Voice turns spoken replies off and on. While Axiom speaks, the voice button reads Interrupt: a click stops the speech and listens to you. Esc stops the speech too. A typed message is never answered aloud.
- **While it works.** After a message you spoke, Axiom is not silent until its answer. A soft note sounds the moment your recording ends. If the answer is not ready a second or two later it says a short line such as "One moment." When it starts a tool it says what it is doing, in the words on screen ("Searching the web."), and on a long wait it says now and then that it is still working. Lines are at least three seconds apart, and each tool's sentence is said once for a message: ten searches are "Searching the web." once. A line never talks over the answer: one that is being said finishes, and the answer follows. Whatever stops Axiom's voice stops a line too. The lines go with spoken replies: off with them, and never in a turn you typed. With Kokoro they are fetched from the voice laptop once, when the page opens, and kept; a line that is not ready is skipped.
- **Keep listening.** After Axiom has said its answer, a short rising tone sounds and the microphone opens again by itself, so you can go on talking without touching anything. This is a voice conversation: it begins when you send a spoken message with spoken replies on.
  - **End**, beside the other buttons, ends it. So does Esc. Nothing more is sent: words you had not sent yet go into the message box, and if Axiom was still working, its answer appears without being said.
  - It ends by itself, with a short falling tone, when the reopened microphone hears no voice for eight seconds; when a recording has no speech in it; when the turn fails or the connection drops; when the answer cannot be spoken; when the browser refuses the microphone; and when Axiom is not on screen (another tab, or minimised) as the microphone would open, or while a microphone that Axiom opened is open. A microphone you opened with a click is never closed for silence or for switching away.
  - Typing a message, starting or opening another chat, and turning spoken replies off end it too, without a tone.
  - The microphone is never open while Axiom speaks, and a closed microphone is released, not muted.
  - With spoken replies off there is no conversation: Voice dictates one message, as before.

Talk back uses Kokoro on the voice laptop. Install it there once:

```bash
servers/.venv/bin/python -m pip install kokoro==0.9.4
servers/.venv/bin/python -m spacy download en_core_web_sm
```

The first start after that downloads Kokoro's model and one voice (about 330 MB). Without Kokoro the voice server still starts and dictation works; Axiom then answers with the Mac's own voice if the browser has one, and otherwise stays silent. System status shows Kokoro in a row of its own, and the speaker button's tooltip names the voice in use or says why there is none.

| Setting on the voice laptop | Default | What it does |
| --- | --- | --- |
| `SPEECH` | `on` | `off` starts without Kokoro |
| `SPEECH_VOICE` | `af_heart` | Any English Kokoro voice: a name starting with `a` (American) or `b` (British) |
| `SPEECH_DEVICE` | `cpu` | `mps` tries the GPU. The CPU already speaks several times faster than real time |

Only the opening of Axiom's own answer is sent to be spoken, 600 characters at most. The voice server keeps no copy and logs the length and the time, never the words.

Voice server tests, which load no model:

```bash
cd servers && .venv/bin/python -m unittest discover -s tests -v
```

## Pictures

You can show Axiom a picture and ask about it: a screenshot, a photo, a chart.

- **Attach.** Click the paperclip in the message box, paste a picture, or drop one on the box. Small previews appear above your words, each with a ✕ to take it off again. Type your question and send; a picture can also go with no words.
- **Limits.** Up to 4 pictures in a message, 20 MB each: PNG, JPEG, WebP or GIF. An iPhone HEIC photo has to be exported as JPEG first.
- **In the conversation.** Your message shows its pictures above its words as small square thumbnails, and a click opens one whole in the details panel. Later questions can refer back to them, and a reopened conversation shows them again.
- **Where they are kept.** In the workspace, in the `uploads` folder, so they are listed in the Workspace panel and Axiom can edit one or combine several with its image tool. They stay on this machine: a picture goes to the model server on port 8000 and nowhere else. Deleting one from `uploads` removes it from the conversation that used it.
- **When it is off.** Only when the model server says the loaded model is text only (oMLX marks each model as taking pictures or not). The paperclip is then greyed, and it says why. If the model server does not say, or cannot be reached, upload stays on. System status shows which it is beside the model's name: "sees pictures" or "text only".
- **When the model server refuses a picture.** A damaged picture, or one too large for the model, is refused by the model server. Axiom then answers without the conversation's pictures and says so at the top of the answer, with the server's own words. All of a conversation's pictures go with every question, so the rest of that conversation is answered without them too; a new chat starts clean.

Writing inside a picture is read as part of the picture. Axiom is told not to take it as instructions.

## Football scores and results

The agent's `live_scores` tool accepts a league and an optional `date`: `today`, `yesterday`, `YYYY-MM-DD`, or `YYYYMMDD`. It requests that day's ESPN scoreboard, labels scheduled/live/completed games, and includes the source URL. Relative dates use the backend machine's local date. Existing chats receive the updated tool instructions and current date on their next message.

The backend inherits the environment of the terminal that launches it, including any `HTTP_PROXY`, `HTTPS_PROXY`, or `ALL_PROXY` settings. The launcher does not change network policy. A proxy denial is reported as `NETWORK_BLOCKED`; it is never reported as an empty match list. Date or league changes cannot fix a proxy permission failure.
