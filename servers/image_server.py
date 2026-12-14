"""Axiom image server: one model, chosen at start-up, behind a fixed /generate contract.

    python -m uvicorn image_server:app --port 8001                         # Ideogram (default)
    IMAGE_ENGINE=qwen python -m uvicorn image_server:app --port 8001       # Qwen-Image-2.1, 35 steps
    IMAGE_ENGINE=qwen-turbo python -m uvicorn image_server:app --port 8001 # Qwen-Image-2.1 Turbo, 8 steps

The backend never knows which engine is running: every engine takes the same request
and returns the same response.
"""
import os
import pathlib
import threading
import time
import uuid
from contextlib import asynccontextmanager

import torch
from diffusers import DiffusionPipeline
from diffusers.utils import load_image
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

# ---------- which model to run: chosen once, at start-up ----------
# Each engine = where the weights live + the settings that model wants.
#   steps: how many times the image is refined from noise (more = slower, more detail)
#   cfg:   guidance strength. Above 1.0 runs a second pass per step to follow the prompt harder.
ENGINES = {
    "ideogram":   {"model": "ideogram-ai/Ideogram-4.6-dev", "label": "Ideogram 4.6"},
    "qwen":       {"model": "Qwen/Qwen-Image-2.1", "label": "Qwen-Image 2.1",
                   "steps": 35, "cfg": 5.0},
    # Turbo settings are an assumption (typical for distilled models): check its model card.
    "qwen-turbo": {"model": "Qwen/Qwen-Image-2.1-Turbo", "label": "Qwen-Image Turbo",
                   "steps": 8, "cfg": 1.0},
}
ENGINE = os.environ.get("IMAGE_ENGINE", "ideogram")
if ENGINE not in ENGINES:
    raise SystemExit(f"IMAGE_ENGINE must be one of {list(ENGINES)}, not {ENGINE!r}")
SETTINGS = ENGINES[ENGINE]
MODEL_ID = os.environ.get("IMAGE_MODEL", SETTINGS["model"])   # or a local folder

DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"

# axiom/workspace — the same folder the backend uses
WORKSPACE = (pathlib.Path(__file__).parent.parent / "workspace").resolve()
WORKSPACE.mkdir(exist_ok=True)

MAX_REFERENCES = 4   # keeps memory and the models' reference budgets in check
MAX_SIDE = 1536      # cap edit sizes so a huge reference photo doesn't run out of memory

pipe = None                    # the loaded model, set at start-up
gpu_lock = threading.Lock()    # one image at a time: they share one GPU


@asynccontextmanager
async def lifespan(app):
    """Runs once when the server starts: load the model before taking requests."""
    global pipe
    print(f"Loading {SETTINGS['label']} ({MODEL_ID}) on {DEVICE} — the first run downloads it...")
    start = time.perf_counter()
    # DiffusionPipeline reads the model's model_index.json and picks the right class
    # (Ideogram46Pipeline or QwenImage21Pipeline), so loading is identical for both.
    pipe = DiffusionPipeline.from_pretrained(MODEL_ID, dtype=torch.bfloat16)
    pipe.to(DEVICE)   # load on CPU first, then move: loading straight onto MPS hung before
    print(f"Ready in {time.perf_counter() - start:.0f}s")
    yield


app = FastAPI(title="Axiom image server", lifespan=lifespan)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1)
    width: int = Field(1024, ge=256, le=4096)
    height: int = Field(1024, ge=256, le=4096)
    # Workspace images to edit or combine, in order: "image 1", "image 2", ...
    references: list[str] = Field(default_factory=list, max_length=MAX_REFERENCES)


def snap(n):
    """Both models need sides that are multiples of 16."""
    return max(256, round(n / 16) * 16)


def fit(w, h, limit=MAX_SIDE):
    """Scale a size down (never up) so its longest side is at most `limit`."""
    scale = min(1.0, limit / max(w, h))
    return snap(w * scale), snap(h * scale)


def workspace_file(name):
    """Resolve a filename inside the workspace, or refuse."""
    path = (WORKSPACE / name).resolve()
    if WORKSPACE not in path.parents or not path.is_file():
        raise HTTPException(404, f"{name} not found in workspace")
    return path


# ---------- one function per model: same inputs, same output (a PIL image) ----------

def run_ideogram(prompt, width, height, sources):
    if sources:
        # Outer list = one prompt; inner list = its references. Output = size of the first reference.
        return pipe(prompt=prompt, reference_images=[sources]).images[0]
    return pipe(prompt=prompt, width=snap(width), height=snap(height)).images[0]


def run_qwen(prompt, width, height, sources):
    common = dict(
        prompt=prompt,
        negative_prompt=" ",              # a single space: an empty one switches guidance off
        num_inference_steps=SETTINGS["steps"],
        true_cfg_scale=SETTINGS["cfg"],
        use_kv_cache=True,
    )
    if sources:
        w, h = fit(*sources[0].size)      # keep the first reference's shape, like Ideogram
        images = [s.convert("RGBA") for s in sources]
        return pipe(image=images, width=w, height=h, output_resolution=max(w, h), **common).images[0]
    return pipe(width=snap(width), height=snap(height), **common).images[0]


RUN = run_ideogram if ENGINE == "ideogram" else run_qwen


# ---------- routes: the same contract whichever engine runs ----------

@app.get("/health")
def health():
    return {"ready": pipe is not None, "model": SETTINGS["label"], "model_id": MODEL_ID,
            "engine": ENGINE, "device": DEVICE, "busy": gpu_lock.locked()}


@app.post("/generate")
def generate(req: GenerateRequest):
    # A plain `def` (not async): FastAPI runs it in a worker thread,
    # so a long generation doesn't freeze /health.
    with gpu_lock:
        start = time.perf_counter()
        sources = [load_image(str(workspace_file(name))) for name in req.references]
        image = RUN(req.prompt, req.width, req.height, sources)
        ms = int((time.perf_counter() - start) * 1000)

    name = f"img_{uuid.uuid4().hex[:8]}.png"
    image.save(WORKSPACE / name)
    return {"file": name, "width": image.width, "height": image.height,
            "ms": ms, "references": req.references, "engine": ENGINE}
