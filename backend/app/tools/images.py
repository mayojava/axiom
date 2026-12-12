import httpx

from app.config import IMAGE_URL

IMAGE_TIMEOUT = 900 # seconds; a large image on a Mac can take minutes

def generate_image(prompt, width="1024", height="1024", reference=None):

    """Create an image, or edit/combine workspace images given as references."""
    # Models sometimes send a list as one comma-separated string; accept both.
    if isinstance(references, str):
        references = [r.strip() for r in references.split(",") if r.strip()]
    references = references or []

    body = {"prompt": prompt, "width": int(width), "height": int(height),
            "references": references}
    try:
        r = httpx.post(f"{IMAGE_URL}/generate", json=body, timeout=IMAGE_TIMEOUT)
    except httpx.ConnectError:
        return "ERROR: the image server isn't running (servers/image_server.py, port 8001)."
    except httpx.TimeoutException:
        return f"ERROR: image generation took longer than {IMAGE_TIMEOUT}s."

    if r.status_code != 200:
        return f"ERROR: image server returned {r.status_code}: {r.text[:300]}"
    data = r.json()
    used = f" from {', '.join(references)}" if references else ""
    return (f"Saved image to {data['file']}{used} "
            f"({data['width']}x{data['height']}, {data['ms'] / 1000:.0f}s)")