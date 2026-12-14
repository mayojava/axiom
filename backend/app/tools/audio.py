from app.tools.files import safe_path
from app.voice import VoiceError, transcribe_path


def transcribe_audio(path, language=None):
    """Transcribe an audio file from the workspace (sent to the voice server)."""
    file = safe_path(path)
    if not file.is_file():
        return f"ERROR: {path} not found in the workspace."
    try:
        text = transcribe_path(file, language or None)
    except VoiceError as error:
        return f"ERROR: {error}"
    return text or "(no speech found in this recording)"
