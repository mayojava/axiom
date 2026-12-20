"""Bridge between the agent (plain, blocking Python) and the async web server.

run_agent() is a normal generator that blocks while the model thinks or a tool runs.
If we looped over it directly inside an async route, the whole server would freeze
(no /health, no other clients) until the turn finished. So we run it in a background
thread and pass each event back to the async side through a queue.
"""
import asyncio
import threading

from app.agent import events
from app.agent.loop import run_agent


async def stream_agent(messages, approve=None, can_see=True):
    """Async generator: yields the agent's events as they happen.

    can_see: the model takes pictures (see run_agent).
    """
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()
    stop = threading.Event()
    END = object()

    def worker():
        try:
            for ev in run_agent(messages, approve, can_see):
                loop.call_soon_threadsafe(queue.put_nowait, ev)
                if stop.is_set():          # client went away: stop after this step
                    break
        except Exception as e:             # a bug in the loop itself, not a tool error
            loop.call_soon_threadsafe(
                queue.put_nowait, events.error(f"Agent crashed: {type(e).__name__}: {e}"))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, END)

    threading.Thread(target=worker, daemon=True).start()
    try:
        while (ev := await queue.get()) is not END:
            yield ev
    finally:
        stop.set()
