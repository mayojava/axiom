"""Long-term memory: short facts about the user that every new session starts with.

Stored as a small JSON list in axiom/data/memory.json (outside the workspace, so the
agent's file tools can't edit it). The agent adds facts with the `remember` tool;
the user can see and delete them in the UI.
"""
import json
import threading
import time
import uuid

from app.config import MAX_MEMORIES, MEMORY_FILE

_lock = threading.Lock()   # the agent thread and web requests may both touch the file
MAX_FACT_CHARS = 300


def _load():
    try:
        return json.loads(MEMORY_FILE.read_text())
    except (OSError, ValueError):
        return []


def _save(items):
    MEMORY_FILE.write_text(json.dumps(items, indent=1))


def all_facts():
    """Newest last, as stored."""
    with _lock:
        return _load()


def add(fact):
    """Save a fact. Returns (item, created): created is False if it was already known."""
    fact = " ".join(fact.split())[:MAX_FACT_CHARS]
    with _lock:
        items = _load()
        for item in items:
            if item["fact"].lower() == fact.lower():
                return item, False
        item = {"id": uuid.uuid4().hex[:10], "fact": fact, "created": time.time()}
        items = (items + [item])[-MAX_MEMORIES:]
        _save(items)
        return item, True


def delete(memory_id):
    """Remove a fact by id. Returns True if something was removed."""
    with _lock:
        items = _load()
        kept = [i for i in items if i["id"] != memory_id]
        if len(kept) == len(items):
            return False
        _save(kept)
        return True


def prompt_section():
    """The block added to the system prompt, or '' when there's nothing to say."""
    facts = all_facts()
    if not facts:
        return ""
    lines = "\n".join(f"- {item['fact']}" for item in facts)
    return ("What you know about the user (from earlier conversations). Use it to tailor "
            "suggestions; don't repeat it back unless it's relevant:\n" + lines)
