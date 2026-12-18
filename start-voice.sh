#!/usr/bin/env bash
# Start the Axiom voice server on the voice laptop (laptop B): the full Transcribe 2 model for
# dictation and Kokoro for talking back.
#
#   ./start-voice.sh
#
# One-time setup on this laptop:
#   cd servers && python3.12 -m venv .venv
#   .venv/bin/python -m pip install -r requirements-voice.txt
#   .venv/bin/python -m spacy download en_core_web_sm     (Kokoro reads text with it)
#
# Optional overrides (environment variables):
#   VOICE_MODEL  default: CohereLabs/cohere-transcribe-2.0 (full model)
#   VOICE_PORT   default: 8002
#   VOICE_TOKEN  shared secret; if set, also set it in backend/.env on laptop A
#   SPEECH        off starts without Kokoro (dictation only). Default: on
#   SPEECH_VOICE  an English Kokoro voice, a... American or b... British. Default: af_heart
#   SPEECH_DEVICE where Kokoro runs. Default: cpu (mps tries the GPU)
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
# Speech is optional: without Kokoro the server starts all the same, and transcribes.
SPEECH_SETTING="$(printf '%s' "${SPEECH:-on}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
KOKORO="off"
if [[ "$SPEECH_SETTING" != "off" ]]; then
  if "$PYTHON" -c "import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('kokoro') else 1)" 2>/dev/null; then
    KOKORO="on"
  else
    KOKORO="missing"
  fi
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
if [[ "$KOKORO" == "on" ]]; then
  echo "  voice: Kokoro, ${SPEECH_VOICE:-af_heart} (loads after the model; the first run downloads about 330 MB)"
elif [[ "$KOKORO" == "missing" ]]; then
  echo "  voice: none. Kokoro is not installed, so Axiom will not talk back. Dictation works. Install it once with:"
  echo "    \"$PYTHON\" -m pip install kokoro==0.9.4"
  echo "    \"$PYTHON\" -m spacy download en_core_web_sm"
else
  echo "  voice: off (SPEECH=off)"
fi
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
