import asyncio
import time

import httpx

from app.config import (OMLX_URL, OMLX_API_KEY, MODEL, IMAGE_URL, VOICE_URL,
                        HEALTH_TIMEOUT)

async def check_omlx(client):
    """Up = oMLX answers AND our model is loaded."""
    start = time.perf_counter()
    try:
        r = await client.get(f"{OMLX_URL}/models",
                             headers={"Authorization": f"Bearer {OMLX_API_KEY}"})
        ms = int((time.perf_counter() - start) * 1000)
        if r.status_code != 200:
            return {"up": False, "ms": ms, "detail": f"HTTP {r.status_code}"}
        loaded = [m["id"] for m in r.json().get("data", [])]
        if MODEL not in loaded:
            return {"up": False, "ms": ms,
                    "detail": f"{MODEL} not loaded (loaded: {', '.join(loaded) or 'none'})"}
        return {"up": True, "ms": ms, "detail": MODEL}
    except httpx.HTTPError as e:
        return {"up": False, "ms": None, "detail": type(e).__name__}

async def check_server(client, url):
    """Up = the server answers /health AND says its model is loaded."""
    start = time.perf_counter()
    try:
        r = await client.get(f"{url}/health")
        ms = int((time.perf_counter() - start) * 1000)
        info = r.json()
        model = info.get("model")   # the server's own name for what it runs, e.g. "Qwen-Image 2.1"
        # The voice server also says whether it can talk back. That goes to the page as it came;
        # a server that says nothing about speech (the image server, an older voice server) gets no key.
        speech = info.get("speech")
        extra = {"speech": speech} if isinstance(speech, dict) else {}
        if not info.get("ready"):
            return {"up": False, "ms": ms, "detail": "loading model", "model": model, **extra}
        detail = "busy" if info.get("busy") else (model or url)
        return {"up": True, "ms": ms, "detail": detail, "model": model, **extra}
    except (httpx.HTTPError, ValueError) as e:
        return {"up": False, "ms": None, "detail": type(e).__name__}


async def check_all():
    """Check every server at the same time."""
    # trust_env=False: every model server is on this machine or the local network, so never
    # send these checks through an HTTP(S)_PROXY from the environment.
    async with httpx.AsyncClient(timeout=HEALTH_TIMEOUT, trust_env=False) as client:
        qwen, image, voice = await asyncio.gather(
            check_omlx(client),
            check_server(client, IMAGE_URL),
            check_server(client, VOICE_URL),
        )
    servers = {"qwen": qwen, "image": image, "voice": voice}
    # The agent can't work without Qwen; image and voice are optional extras.
    if not qwen["up"]:
        status = "down"
    elif all(s["up"] for s in servers.values()):
        status = "ok"
    else:
        status = "degraded"
    return {"status": status, "servers": servers}