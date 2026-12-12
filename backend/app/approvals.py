"""Pending approval requests for one browser connection.

Two threads meet here:
- the agent thread calls wait() and blocks until there's an answer
- the WebSocket side calls answer() when the user clicks Run or Deny
"""
import threading


class Approvals:
    def __init__(self, timeout):
        self.timeout = timeout
        self._lock = threading.Lock()
        self._pending = {}   # call_id -> (Event, {"approved": bool})

    def wait(self, call_id, name, args):
        """Agent thread: block until the user answers, or the timeout passes (= no)."""
        done = threading.Event()
        box = {"approved": False}
        with self._lock:
            self._pending[call_id] = (done, box)
        done.wait(self.timeout)
        with self._lock:
            self._pending.pop(call_id, None)
        return box["approved"]

    def answer(self, call_id, approved):
        """WebSocket side: deliver the user's answer. Returns False if nothing was waiting."""
        with self._lock:
            item = self._pending.get(call_id)
        if not item:
            return False
        done, box = item
        box["approved"] = bool(approved)
        done.set()
        return True

    def deny_all(self):
        """The browser went away: say no to everything still waiting, so the agent can finish."""
        with self._lock:
            items = list(self._pending.values())
        for done, box in items:
            box["approved"] = False
            done.set()
