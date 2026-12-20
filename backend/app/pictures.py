"""Pictures the user attaches to a message.

A picture is posted to /uploads (main.py), which saves it in the workspace and gives back its
name there. The chat message then names it. The saved conversation keeps only the names:
for_model() reads the files and puts them into the model's messages just before each call, so a
conversation file stays small and the model server gets the one form it accepts, a base64 data URL.

The pictures are in the workspace, not beside the saved conversations, so that the agent's own
tools can use them: generate_image edits and combines workspace files by name.
"""
import base64
import pathlib
import re
import uuid

from app.config import MAX_PICTURES, MAX_PICTURE_MB, UPLOADS_DIR
from app.tools import files

# The kinds of picture Axiom takes, and what the model server is told each one is.
MIME = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "gif": "image/gif"}
ACCEPTED = "PNG, JPEG, WebP or GIF"
HEIC_BRANDS = (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1")
NAME_CHARS = 40     # the longest part of an upload's own name that is kept


class PictureError(Exception):
    """A problem worth showing to the user, already phrased for them."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def kind(data):
    """What a file's first bytes say it is: 'png', 'jpg', 'webp', 'gif', 'heic', or None.

    A file's name is never trusted for this: a renamed text file is still a text file.
    """
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:3] == b"\xff\xd8\xff":
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[4:8] == b"ftyp" and data[8:12] in HEIC_BRANDS:
        return "heic"     # an iPhone photo: not taken, but named so the user knows what to do
    return None


def save(filename, data):
    """Check an uploaded picture and save it in the workspace. Returns its name there.

    `filename` is what the browser called it. Only its letters are kept, for the user's eye;
    it never chooses the folder or the kind of file.
    """
    if not data:
        raise PictureError("That picture is empty.", 400)
    if len(data) > MAX_PICTURE_MB * 1024 * 1024:
        raise PictureError(f"That picture is larger than {MAX_PICTURE_MB} MB.", 413)
    found = kind(data)
    if found == "heic":
        raise PictureError("That is an iPhone HEIC photo, which Axiom can't read yet. "
                           "Export it as JPEG and attach that.", 415)
    if found not in MIME:
        raise PictureError(f"That file is not a picture Axiom can read. It takes {ACCEPTED}.", 415)

    stem = pathlib.PurePosixPath(filename.replace("\\", "/")).stem
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", stem).strip("-")[:NAME_CHARS] or "picture"
    folder = files.safe_path(UPLOADS_DIR)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{stem}-{uuid.uuid4().hex[:6]}.{found}"
    (folder / name).write_bytes(data)
    return f"{UPLOADS_DIR}/{name}"


def _read(name):
    """A workspace picture's bytes and kind, or (None, None) if it isn't one any more."""
    try:
        path = files.safe_path(name)
        data = path.read_bytes() if path.is_file() else b""
    except (OSError, ValueError):
        data = b""
    found = kind(data)
    return (data, found) if found in MIME else (None, None)


def check(names):
    """The pictures a chat message names, checked. Returns their names in the workspace.

    Raises PictureError when the list is not one, is too long, or names something that is not
    a picture inside the workspace.
    """
    if names is None:
        return []
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        raise PictureError("The pictures in this message could not be read. Attach them again.")
    if len(names) > MAX_PICTURES:
        raise PictureError(f"A message takes up to {MAX_PICTURES} pictures; this one has {len(names)}.")
    checked = []
    for name in names:
        if not name or _read(name) == (None, None):
            raise PictureError(f"The picture {name or '(no name)'} is not in the workspace. Attach it again.")
        checked.append(files.safe_path(name).relative_to(files.WORKSPACE).as_posix())
    return checked


def any_in(messages):
    """Whether a conversation holds pictures at all."""
    return any(message.get("pictures") for message in messages)


def for_model(messages, can_see=True, cache=None):
    """The messages as the model is to get them: each named picture read from the workspace.

    Messages without pictures are passed on as they are, and `messages` itself is not changed.
    can_see=False (the model is text only) gives a line of text in place of each picture.
    `cache` keeps what was read, so the calls of one turn read each file once.
    """
    cache = {} if cache is None else cache
    return [_with_pictures(message, can_see, cache) if message.get("pictures") else message
            for message in messages]


def _data_url(name, cache):
    """The picture as the model server wants it, or None if it is gone from the workspace."""
    if name not in cache:
        data, found = _read(name)
        cache[name] = f"data:{MIME[found]};base64,{base64.b64encode(data).decode()}" if found else None
    return cache[name]


def _with_pictures(message, can_see, cache):
    """One user message with its pictures put in: each with its number and name, then the words.

    The name is given because the picture is also a workspace file the tools can use.
    """
    def text(words):
        return {"type": "text", "text": words}

    parts, shown = [], False
    for number, name in enumerate(message["pictures"], 1):
        url = _data_url(name, cache)
        if url is None:
            parts.append(text(f"[Attached picture {number} ({name}) is no longer in the workspace.]"))
        elif not can_see:
            parts.append(text(f"[Attached picture {number} is saved in the workspace as {name}. "
                              "You cannot see pictures.]"))
        else:
            parts.append(text(f"Attached picture {number}, saved in the workspace as {name}:"))
            parts.append({"type": "image_url", "image_url": {"url": url}})
            shown = True
    if message.get("content"):
        parts.append(text(message["content"]))

    # With no picture to show, the message is plain text again, as every other message is.
    content = parts if shown else "\n".join(part["text"] for part in parts)
    return {**{key: value for key, value in message.items() if key != "pictures"}, "content": content}
