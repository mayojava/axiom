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

Qwen's **oMLX text-model server remains separately managed**. Start oMLX and load the model configured in `backend/.env` to enable chat. The launcher reports if that model is unavailable. Voice remains a coming-soon control; no voice server is started.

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

Run all launcher, scores, page-reading, and session-date tests using the backend environment:

```bash
backend/.venv/bin/python -m unittest discover -s tests -v
```

## Frontend tests

```bash
npm --prefix frontend test
```

These cover the interface's logic (status wording, the core's signal and drawing). They run on Node's built-in test runner, so they need Node 22.18 or newer and no installed packages.

## Football scores and results

The agent's `live_scores` tool accepts a league and an optional `date`: `today`, `yesterday`, `YYYY-MM-DD`, or `YYYYMMDD`. It requests that day's ESPN scoreboard, labels scheduled/live/completed games, and includes the source URL. Relative dates use the backend machine's local date. Existing chats receive the updated tool instructions and current date on their next message.

The backend inherits the environment of the terminal that launches it, including any `HTTP_PROXY`, `HTTPS_PROXY`, or `ALL_PROXY` settings. The launcher does not change network policy. A proxy denial is reported as `NETWORK_BLOCKED`; it is never reported as an empty match list. Date or league changes cannot fix a proxy permission failure.
