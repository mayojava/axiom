"""Every event the agent can emit. Each is a plain dict, ready to send as JSON."""

def tool_call(call_id, name, args):
    """The model ask for a tool."""
    return {'type': 'tool_cal', 'id': call_id, 'name': name, 'args': args}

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


def done(steps, ms, tokens):
    """The turn is over. Feeds the telemetry panel."""
    return {"type": "done", "steps": steps, "ms": ms, "tokens": tokens}