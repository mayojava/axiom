"""Axiom's voice: Kokoro, kept apart from transcription.

Nothing heavy is imported until load() builds Kokoro, so the voice server starts and
transcribes whether or not Kokoro is installed. When Kokoro can't be used, status() says why,
with the command that fixes it.

Starting never installs anything. Kokoro would fetch spaCy's English pack by itself if it were
missing, and would quietly skip unknown words if its bundled espeak-ng failed to load. Both
are checked before Kokoro is built, and reported instead.
"""
import importlib.util
import io
import threading
import wave

import numpy

SAMPLE_RATE = 24000          # Hz: what Kokoro produces
MAX_CHARS = 600              # the most text one request may carry
LOADING = "Loading Kokoro…"
OFF = "Speech is switched off (SPEECH=off)."
REPO = "hexgrad/Kokoro-82M"  # the model, its settings and its voices
PACK = "en_core_web_sm"      # spaCy's small English pack, which Kokoro reads text with
WARM_UP = "Hello."           # the first sentence is the slow one; it is said at start-up


class SpeechUnavailable(Exception):
    """Speech can't be used right now. Its text is the reason, written for the user."""


def settings(env):
    """The speech settings in an environment: SPEECH, SPEECH_VOICE and SPEECH_DEVICE."""
    return {
        "on": env.get("SPEECH", "on").strip().lower() != "off",
        "voice": env.get("SPEECH_VOICE", "").strip() or "af_heart",
        "device": env.get("SPEECH_DEVICE", "").strip() or "cpu",
    }


def check_voice(voice):
    """Raises ValueError unless this is an English voice: a for American, b for British."""
    if voice[:1] not in ("a", "b"):
        raise ValueError(
            f"SPEECH_VOICE is '{voice}', which is not an English voice. Use one whose name starts "
            "with a (American) or b (British), such as af_heart or bm_george.")


def clean_text(text):
    """The text trimmed. Raises ValueError when there is nothing to say, no word in it, or too much."""
    text = text.strip() if isinstance(text, str) else ""
    if not text:
        raise ValueError("There is nothing to say.")
    if not any(character.isalnum() for character in text):
        # A tick, a dash, an emoji: Kokoro makes no sound for these. That is not a fault of the server.
        raise ValueError("There are no words in that to say.")
    if len(text) > MAX_CHARS:
        raise ValueError(f"That is too long to say at once: {len(text)} characters, and the most is {MAX_CHARS}.")
    return text


def to_wav(samples):
    """Samples from -1 to 1 as a mono, 16-bit, 24 000 Hz WAV. Anything louder is clipped."""
    clipped = numpy.clip(numpy.nan_to_num(numpy.asarray(samples, dtype=numpy.float32), nan=0.0), -1.0, 1.0)
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(SAMPLE_RATE)
        file.writeframes(numpy.round(clipped * 32767).astype("<i2").tobytes())
    return out.getvalue()


def missing(british):
    """The first thing Kokoro needs that is not here, with the command that fixes it, or None."""
    if importlib.util.find_spec("kokoro") is None:
        return ("Kokoro is not installed on the voice laptop. Install it there with: "
                "servers/.venv/bin/python -m pip install kokoro==0.9.4")
    import spacy
    if not spacy.util.is_package(PACK):
        return ("Kokoro's language pack is not installed on the voice laptop. Install it there with: "
                f"servers/.venv/bin/python -m spacy download {PACK}")
    try:
        from misaki import espeak
        espeak.EspeakFallback(british=british)
    except Exception as error:
        return (f"Kokoro's espeak-ng did not load ({type(error).__name__}: {error}), so it would skip words it does "
                "not know. Reinstall it on the voice laptop with: "
                "servers/.venv/bin/python -m pip install --force-reinstall espeakng-loader")
    return None


def build_kokoro(voice, device):
    """Builds Kokoro and returns say(text), which gives the samples. Only here are kokoro and torch imported."""
    import warnings

    import torch
    from kokoro import KPipeline

    # Three warnings PyTorch prints about how Kokoro 0.9.4 is put together. Nothing is wrong, so they are not shown.
    warnings.filterwarnings("ignore", message="dropout option adds dropout", category=UserWarning)
    warnings.filterwarnings("ignore", message=".*weight_norm.*is deprecated", category=FutureWarning)
    warnings.filterwarnings("ignore", message=".*torch.jit.script.*is deprecated", category=FutureWarning)

    pipeline = KPipeline(lang_code=voice[0], repo_id=REPO, device=device)

    def say(text):
        # A long text, or one with line breaks, comes back in pieces. They are joined.
        pieces = [piece.audio for piece in pipeline(text, voice=voice) if piece.audio is not None]
        if not pieces:
            raise RuntimeError("Kokoro made no sound for that text.")
        return torch.cat(pieces).cpu().numpy()

    return say


class Speech:
    """Kokoro, loaded once. status() says whether it can speak, speak() returns a WAV."""

    def __init__(self, on=True, voice="af_heart", device="cpu", missing=missing, build=build_kokoro, log=print):
        self.on, self.voice, self.device = on, voice, device
        self._missing, self._build, self._log = missing, build, log
        self._say = None
        self._reason = LOADING if on else OFF
        self._lock = threading.Lock()   # its own: speaking never waits for a transcription

    def status(self):
        """What /health reports under "speech"."""
        if self._say is not None:
            return {"ready": True, "model": "Kokoro", "voice": self.voice}
        return {"ready": False, "detail": self._reason}

    def load(self):
        """Builds Kokoro, or records why it can't. Never raises: transcription does not depend on this."""
        try:
            say, reason = self._start()
        except Exception as error:
            say, reason = None, f"Kokoro could not start: {type(error).__name__}: {error}"
        self._say, self._reason = say, reason
        self._log(f"Speech ready: Kokoro, voice {self.voice}, on {self.device}." if say
                  else f"Speech is not available: {reason}")

    def _start(self):
        if not self.on:
            return None, OFF
        try:
            check_voice(self.voice)
        except ValueError as error:
            return None, str(error)
        reason = self._missing(self.voice[0] == "b")
        if reason:
            return None, reason
        say = self._build(self.voice, self.device)
        say(WARM_UP)   # also fetches the voice file, so a wrong voice name shows here and not mid-conversation
        return say, ""

    def load_in_background(self):
        """Starts load() on a thread of its own and returns the thread; None when speech is off."""
        if not self.on:
            self.load()
            return None
        thread = threading.Thread(target=self.load, name="kokoro-load", daemon=True)
        thread.start()
        return thread

    def speak(self, text):
        """The text as a WAV. One at a time. Raises SpeechUnavailable, with the reason, when Kokoro is not ready."""
        say = self._say
        if say is None:
            raise SpeechUnavailable(self._reason)
        with self._lock:
            return to_wav(say(text))
