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

MODEL_ID = os.environ.get("IMAGE_MODEL", "ideogram-ai/Ideogram-4.6-dev")
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"

# axiom/workspace — the same folder the backend uses
WORKSPACE = (pathlib.Path(__file__).parent.parent / "workspace").resolve()
WORKSPACE.mkdir(exist_ok=True)

pipe = None                    # the loaded model, set at start-up
gpu_lock = threading.Lock()

MAX_REFERENCES = 4   # keeps memory and Ideogram's reference budget in check

@asynccontextmanager
async def lifespan(app):
    """Runs once when the server starts: load the model before taking requests."""
    global pipe
    print(f"Loading {MODEL_ID} on {DEVICE} (first run downloads ~38 GB)...")
    start = time.perf_counter()

    pipe = DiffusionPipeline.from_pretrained(MODEL_ID, dtype=torch.bfloat16)
    pipe.to(DEVICE)
    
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
    """Ideogram needs sides that are multiples of 16."""
    return round(n / 16) * 16


def workspace_file(name):
    """Resolve a filename inside the workspace, or refuse."""
    path = (WORKSPACE / name).resolve()
    if WORKSPACE not in path.parents or not path.is_file():
        raise HTTPException(404, f"{name} not found in workspace")
    return path


@app.get("/health")
def health():
    return {"ready": pipe is not None, "model": MODEL_ID,
            "device": DEVICE, "busy": gpu_lock.locked()}


@app.post("/generate")
def generate(req: GenerateRequest):
    
    with gpu_lock:
        start = time.perf_counter()
        if req.references:
            # Load every reference; any missing file stops here with a clear 404.
            sources = [load_image(str(workspace_file(name))) for name in req.references]
            # One prompt → outer list of 1. Inner list = all its references, in order.
            # The output takes the size of the FIRST reference.
            image = pipe(prompt=req.prompt, reference_images=[sources]).images[0]
        else:
            image = pipe(prompt=req.prompt,
                         width=snap(req.width), height=snap(req.height)).images[0]
        ms = int((time.perf_counter() - start) * 1000)

    name = f"img_{uuid.uuid4().hex[:8]}.png"
    image.save(WORKSPACE / name)
    return {"file": name, "width": image.width, "height": image.height,
            "ms": ms, "references": req.references}