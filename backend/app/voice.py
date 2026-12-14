"""Client for the voice server, which may run on another laptop (VOICE_URL).

Used two ways:
- transcribe_bytes(): the browser's mic recording, via the /transcribe route in main.py
- transcribe_audio tool (tools/audio.py): audio files in the workspace

trust_env=False: talk to VOICE_URL directly. Without it, httpx follows HTTP_PROXY/HTTPS_PROXY
from your environment, and a company proxy can't reach a laptop on your local network.
"""
import httpx

from app.config import VOICE_TIMEOUT, VOICE_TOKEN, VOICE_URL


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
