#!/usr/bin/env bash
# Start the Axiom voice server on the voice laptop (laptop B), using the full Transcribe 2 model.
#
#   ./start-voice.sh
#
# One-time setup on this laptop:
#   cd servers && python3.12 -m venv .venv
#   .venv/bin/python -m pip install -r requirements-voice.txt
#
# Optional overrides (environment variables):
#   VOICE_MODEL  default: CohereLabs/cohere-transcribe-2.0 (full model)
#   VOICE_PORT   default: 8002
#   VOICE_TOKEN  shared secret; if set, also set it in backend/.env on laptop A
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SERVERS="$ROOT/servers"
PYTHON="$SERVERS/.venv/bin/python"

export VOICE_MODEL="${VOICE_MODEL:-CohereLabs/cohere-transcribe-2.0}"
PORT="${VOICE_PORT:-8002}"

# --- checks: fail early with the fix, instead of a long traceback ---
if [[ ! -x "$PYTHON" ]]; then
  echo "Voice environment not found at $PYTHON"
  echo "Set it up once with:"
  echo "  cd \"$SERVERS\" && python3.12 -m venv .venv"
  echo "  .venv/bin/python -m pip install -r requirements-voice.txt"
  exit 1
fi
if ! "$PYTHON" -c "import fastapi, uvicorn, multipart, torch, transformers" 2>/dev/null; then
  echo "Voice dependencies are missing. Install them with:"
  echo "  \"$PYTHON\" -m pip install -r \"$SERVERS/requirements-voice.txt\""
  exit 1
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Is the voice server already running?"
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN
  exit 1
fi

# --- tell the user what to put on laptop A ---
ADDRESS="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
echo "Starting the Axiom voice server"
echo "  model: $VOICE_MODEL (the first run downloads it)"
if [[ -n "$ADDRESS" ]]; then
  echo "  On laptop A, set in backend/.env:  VOICE_URL=http://$ADDRESS:$PORT"
else
  echo "  Couldn't find this laptop's network address. Check System Settings > Network."
fi
if [[ -n "${VOICE_TOKEN:-}" ]]; then
  echo "  Token: on. Use the same VOICE_TOKEN in backend/.env on laptop A."
fi
echo "  Stop with Ctrl+C."
echo

# --host 0.0.0.0 accepts connections from other machines on the network (needed for laptop A).
cd "$SERVERS"
exec "$PYTHON" -m uvicorn voice_server:app --host 0.0.0.0 --port "$PORT"
