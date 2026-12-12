"""Every event the agent can emit. Each is a plain dict, ready to send as JSON."""

def tool_call(call_id, name, args):
    """The model ask for a tool."""
    return {'type': 'tool_call', 'id': call_id, 'name': name, 'args': args}

def tool_result(call_id, ok, preview, ms):
    """A tool finished. preview = the start of its output, for the UI."""
    return {'type': 'tool_result', 'id': call_id, 'ok': ok, 'preview': preview, 'ms': ms}

def image(file):
    """A tool saved an image into the workspace."""
    return {"type": "image", "file": file}

def answer(text):
    """The model replied in plain text."""
    return {"type": "answer", "text": text}


def error(message):
    """Something failed that the model can't recover from."""
    return {"type": "error", "message": message}


def approval_request(call_id, name, args):
    """A risky tool is waiting for the user's yes or no."""
    return {"type": "approval_request", "id": call_id, "name": name, "args": args}


def approval_result(call_id, approved):
    """The user answered (or the request timed out, which counts as no)."""
    return {"type": "approval_result", "id": call_id, "approved": approved}


def done(steps, ms, tokens):
    """The turn is over. Feeds the telemetry panel."""
    return {"type": "done", "steps": steps, "ms": ms, "tokens": tokens}