"""Axiom voice server: speech-to-text with Cohere Transcribe 2 and speech with Kokoro, meant to
run on a second laptop.

On the voice laptop (laptop B):

    VOICE_TOKEN=<shared secret> python -m uvicorn voice_server:app --host 0.0.0.0 --port 8002

--host 0.0.0.0 accepts connections from other machines on the network (the default,
127.0.0.1, only accepts this laptop). The backend on laptop A points VOICE_URL at
http://<laptop-b-address>:8002 and sends the same VOICE_TOKEN.

Settings (environment variables):
    VOICE_MODEL   Hugging Face id or local folder. Default: the 450M "nano" model.
    VOICE_TOKEN   Shared secret. If set, /transcribe and /speak require header X-Axiom-Token.
    VOICE_MAX_MB  Largest upload accepted, in MB. Default 100.
    SPEECH        "off" starts without Kokoro: the server transcribes and does not speak. Default on.
    SPEECH_VOICE  An English Kokoro voice: a name starting with a (American) or b (British). Default af_heart.
    SPEECH_DEVICE Where Kokoro runs. Default cpu, which is quick enough; mps tries the GPU.
"""
import hmac
import os
import pathlib
import tempfile
import threading
import time
from contextlib import asynccontextmanager

import torch
from fastapi import FastAPI, File, Form, Header, HTTPException, Response, UploadFile
from pydantic import BaseModel
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

from speech import Speech, SpeechUnavailable, clean_text, settings

MODEL_ID = os.environ.get("VOICE_MODEL", "CohereLabs/cohere-transcribe-2.0-nano")
TOKEN = os.environ.get("VOICE_TOKEN", "")
MAX_BYTES = int(float(os.environ.get("VOICE_MAX_MB", "100")) * 1024 * 1024)
LANGUAGES = {"ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"}
AUDIO_SUFFIXES = {".wav", ".mp3", ".m4a", ".flac", ".ogg", ".webm", ".mp4", ".aac"}

if torch.backends.mps.is_available():
    DEVICE = "mps"
elif torch.cuda.is_available():
    DEVICE = "cuda"
else:
    DEVICE = "cpu"

processor = None
model = None
lock = threading.Lock()   # one transcription at a time: they share one GPU
speaker = Speech(**settings(os.environ))   # Kokoro; nothing is loaded until the server has started


@asynccontextmanager
async def lifespan(app):
    """Load the model once, before taking requests."""
    global processor, model
    print(f"Loading {MODEL_ID} on {DEVICE} (the first run downloads it)...")
    if not TOKEN:
        print("WARNING: VOICE_TOKEN is not set: anyone on this network can use /transcribe.")
    start = time.perf_counter()
    processor = AutoProcessor.from_pretrained(MODEL_ID)
    # Load on CPU, then move: the same pattern that avoided hangs with the image model on MPS.
    model = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL_ID)
    model.to(DEVICE)
    model.eval()
    print(f"Ready in {time.perf_counter() - start:.0f}s")
    # Kokoro loads after Transcribe 2 and in the background, so dictation never waits for it.
    try:
        speaker.load_in_background()
    except Exception as error:   # whatever happens to speech, the server transcribes
        print(f"Speech could not start loading: {type(error).__name__}: {error}")
    yield


app = FastAPI(title="Axiom voice server", lifespan=lifespan)


def check_token(given: str | None):
    # compare_digest takes the same time whether the first or last character is wrong,
    # so the secret can't be guessed character by character from response times.
    if TOKEN and not hmac.compare_digest((given or "").encode(), TOKEN.encode()):
        raise HTTPException(401, "missing or wrong X-Axiom-Token")


def transcribe_file(path: str, language: str | None) -> str:
    """Transcribe one audio file. The processor converts any format/sample rate to 16 kHz mono,
    and splits audio longer than 35 s at quiet points."""
    inputs = processor.apply_transcription_request(path, language=language).to(model.device, dtype=model.dtype)
    with torch.inference_mode():
        outputs = model.generate(**inputs)
    return processor.decode(outputs, skip_special_tokens=True,
                            audio_chunk_index=inputs["audio_chunk_index"])[0].strip()


@app.get("/health")
def health():
    # No token needed: it reveals only whether the models are loaded.
    return {"ready": model is not None, "model": "Transcribe 2" + (" nano" if "nano" in MODEL_ID else ""),
            "device": DEVICE, "busy": lock.locked(), "speech": speaker.status()}


@app.post("/transcribe")
def transcribe(file: UploadFile = File(...),
               language: str | None = Form(None),
               x_axiom_token: str | None = Header(None)):
    # A plain `def` (not async): FastAPI runs it in a worker thread, so /health stays responsive.
    check_token(x_axiom_token)
    language = (language or "").strip().lower() or None
    if language and language not in LANGUAGES:
        raise HTTPException(422, f"language must be one of {sorted(LANGUAGES)}, or empty to auto-detect")

    suffix = pathlib.Path(file.filename or "audio.wav").suffix.lower()
    if suffix not in AUDIO_SUFFIXES:
        raise HTTPException(415, f"unsupported file type {suffix or '(none)'}; use one of {sorted(AUDIO_SUFFIXES)}")

    # Copy the upload to a temporary file, refusing anything over the size limit.
    tmp = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    try:
        size = 0
        with tmp:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise HTTPException(413, f"audio is larger than {MAX_BYTES // (1024 * 1024)} MB")
                tmp.write(chunk)
        if size == 0:
            raise HTTPException(400, "the audio file is empty")

        with lock:
            start = time.perf_counter()
            try:
                text = transcribe_file(tmp.name, language)
            except Exception as error:   # unreadable audio, codec missing, ...
                raise HTTPException(422, f"couldn't transcribe this audio: {type(error).__name__}: {error}")
            ms = int((time.perf_counter() - start) * 1000)
    finally:
        os.unlink(tmp.name)   # always clean up, even on errors

    return {"text": text, "ms": ms, "language": language}


class SpeakRequest(BaseModel):
    text: str = ""


@app.post("/speak")
def speak(request: SpeakRequest, x_axiom_token: str | None = Header(None)):
    """The text as speech: a mono, 16-bit, 24 000 Hz WAV. Nothing is kept, and the words are never logged."""
    # A plain `def`, like /transcribe: it runs in a worker thread, so /health stays responsive.
    check_token(x_axiom_token)
    try:
        text = clean_text(request.text)
    except ValueError as error:
        raise HTTPException(422, str(error))

    start = time.perf_counter()
    try:
        audio = speaker.speak(text)
    except SpeechUnavailable as error:
        raise HTTPException(503, str(error))
    except Exception as error:
        # Only the kind of error: its message could quote the words.
        print(f"Could not speak {len(text)} characters: {type(error).__name__}")
        raise HTTPException(500, f"Kokoro could not say that ({type(error).__name__}).")
    print(f"Spoke {len(text)} characters in {int((time.perf_counter() - start) * 1000)} ms")
    return Response(audio, media_type="audio/wav")
