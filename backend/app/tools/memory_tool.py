from app import memory


def remember(fact):
    """Save a lasting fact about the user so future sessions know it."""
    if not fact or not fact.strip():
        return "ERROR: no fact given."
    item, created = memory.add(fact)
    return f"Remembered: {item['fact']}" if created else f"Already known: {item['fact']}"
