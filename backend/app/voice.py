"""Client for the voice server, which may run on another laptop (VOICE_URL).

Used three ways:
- transcribe_bytes(): the browser's mic recording, via the /transcribe route in main.py
- transcribe_audio tool (tools/audio.py): audio files in the workspace
- speak(): the opening of an answer said aloud, via the /speak route in main.py

trust_env=False: talk to VOICE_URL directly. Without it, httpx follows HTTP_PROXY/HTTPS_PROXY
from your environment, and a company proxy can't reach a laptop on your local network.
"""
import httpx

from app.config import VOICE_TIMEOUT, VOICE_TOKEN, VOICE_URL

SPEAK_TIMEOUT = 60       # seconds: a sentence takes about half a second, so this is giving up
SPEAK_CONNECT = 5        # seconds to reach the voice laptop at all, so a sleeping one is noticed quickly
SPEAK_MAX_CHARS = 600    # the voice server's own limit, checked here first


class VoiceError(Exception):
    """A problem worth showing to the user, already phrased for them."""

    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def _headers():
    return {"X-Axiom-Token": VOICE_TOKEN} if VOICE_TOKEN else {}


def _explain(response):
    """Turn a voice-server error response into a readable message."""
    try:
        detail = response.json().get("detail", response.text)
    except ValueError:
        detail = response.text
    if response.status_code == 401:
        return VoiceError("The voice server rejected the token: VOICE_TOKEN must be the same "
                          "in backend/.env and on the voice laptop.", 502)
    if response.status_code in (400, 413, 415, 422):
        return VoiceError(f"The voice server couldn't use this audio: {detail}", 422)
    return VoiceError(f"The voice server returned HTTP {response.status_code}: {str(detail)[:300]}", 502)


def _unreachable(error):
    return VoiceError(f"Can't reach the voice server at {VOICE_URL} ({type(error).__name__}). "
                      "Check it's running on the voice laptop with --host 0.0.0.0, and that "
                      "VOICE_URL in backend/.env has the right address.", 503)


async def transcribe_bytes(filename, data, language=None):
    """Send audio bytes to the voice server; return the text."""
    try:
        async with httpx.AsyncClient(timeout=VOICE_TIMEOUT, trust_env=False) as client:
            r = await client.post(f"{VOICE_URL}/transcribe", headers=_headers(),
                                  files={"file": (filename, data)},
                                  data={"language": language} if language else None)
    except httpx.TimeoutException:
        raise VoiceError(f"Transcription took longer than {VOICE_TIMEOUT}s.", 504)
    except httpx.HTTPError as error:
        raise _unreachable(error)
    if r.status_code != 200:
        raise _explain(r)
    return r.json()["text"]


def transcribe_path(path, language=None):
    """Same as transcribe_bytes, for a file on disk, without loading it all into memory."""
    try:
        with httpx.Client(timeout=VOICE_TIMEOUT, trust_env=False) as client, path.open("rb") as f:
            r = client.post(f"{VOICE_URL}/transcribe", headers=_headers(),
                            files={"file": (path.name, f)},
                            data={"language": language} if language else None)
    except httpx.TimeoutException:
        raise VoiceError(f"Transcription took longer than {VOICE_TIMEOUT}s.", 504)
    except httpx.HTTPError as error:
        raise _unreachable(error)
    if r.status_code != 200:
        raise _explain(r)
    return r.json()["text"]


def _explain_speech(response):
    """Turn a voice-server error from /speak into a readable message."""
    try:
        body = response.json()
    except ValueError:
        body = None
    detail = body.get("detail", response.text) if isinstance(body, dict) else response.text
    status = response.status_code
    if status == 401:
        return VoiceError("The voice server rejected the token: VOICE_TOKEN must be the same "
                          "in backend/.env and on the voice laptop.", 502)
    if status in (404, 405):   # a voice server from before it could speak has no /speak
        return VoiceError("The voice server is running older code that can't speak. Restart it on the "
                          "voice laptop from the updated code (./start-voice.sh).", 502)
    if status == 422:
        return VoiceError(f"The voice server couldn't say this: {detail}", 422)
    if status == 503:
        return VoiceError(f"Axiom's voice isn't ready: {detail}", 503)
    return VoiceError(f"The voice server returned HTTP {status}: {str(detail)[:300]}", 502)


async def speak(text):
    """Send text to the voice server; return it spoken, as WAV bytes."""
    text = text.strip() if isinstance(text, str) else ""
    if not text:
        raise VoiceError("There is nothing to say.", 422)
    if len(text) > SPEAK_MAX_CHARS:
        raise VoiceError(f"That is too long to say at once: {len(text)} characters, "
                         f"and the most is {SPEAK_MAX_CHARS}.", 422)
    timeout = httpx.Timeout(SPEAK_TIMEOUT, connect=min(SPEAK_TIMEOUT, SPEAK_CONNECT))
    try:
        async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
            r = await client.post(f"{VOICE_URL}/speak", headers=_headers(), json={"text": text})
    except httpx.ConnectTimeout as error:
        raise _unreachable(error)
    except httpx.TimeoutException:
        raise VoiceError(f"Speaking took longer than {SPEAK_TIMEOUT}s.", 504)
    except httpx.HTTPError as error:
        raise _unreachable(error)
    if r.status_code != 200:
        raise _explain_speech(r)
    return r.content
