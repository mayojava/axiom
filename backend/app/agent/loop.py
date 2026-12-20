import json
import re
import time
from openai import OpenAI

from app import pictures
from app.agent import events
from app.config import (OMLX_URL, OMLX_API_KEY, MODEL, MAX_STEPS, MAX_RESULT_CHARS, WORKSPACE,
                        APPROVAL_TOOLS)
from app.tools.registry import TOOLS, TOOL_SPEC

client = OpenAI(base_url=OMLX_URL, api_key=OMLX_API_KEY)

PREVIEW_CHARS = 300
REASON_CHARS = 300   # how much of the model server's own words an answer quotes when it refused the pictures
IMAGE_RE = re.compile(r"[\w./-]+\.(?:png|jpe?g|webp)", re.IGNORECASE)

def parse_args(raw):
    """Turn the model's JSON argument string into a dict, or explain the problem."""
    try:
        return json.loads(raw or '{}'), None
    except json.JSONDecodeError as e:
        return {}, f'ERROR: arguments were not valid json ({e}). Send a valid JSON.'

def run_tool(name, args):
    """Run one tool call. Returns (result_text, ok, milliseconds). Never raises."""
    start = time.perf_counter()

    try:
        if name not in TOOLS:
            raise ValueError(f'Unknown tool {name}. Available {list(TOOLS)}')
        result = str(TOOLS[name](**args))
        # Tools report problems they handled themselves as text starting with ERROR.
        ok = not result.startswith('ERROR')
    except Exception as e:
        result, ok = f"ERROR: {type(e).__name__}: {e}", False
    ms = int((time.perf_counter() - start) * 1000)


    if len(result) > MAX_RESULT_CHARS:
        result = result[:MAX_RESULT_CHARS] + '\n....[truncated]'
    
    return result, ok, ms

def find_images(text):
    """Image files mentioned in a tool result that really exist in the workspace."""
    found = []
    for match in IMAGE_RE.findall(text):
        path = (WORKSPACE / match.lstrip("./")).resolve()
        if WORKSPACE in path.parents and path.is_file():
            found.append(str(path.relative_to(WORKSPACE)))
    return found

def refused(error):
    """The model server answered, and would not take the request: what it does with a picture it
    cannot open, or one too large for it. A server that cannot be reached has no status to give."""
    return isinstance(getattr(error, "status_code", None), int)


def without_pictures(error):
    """What opens an answer that was written after the model server refused the pictures. A quote,
    so that it is told apart from Axiom's own words on screen and is not read aloud."""
    said = " ".join(str(error).replace("`", "'").split())[:REASON_CHARS]
    return ("> The model server would not take this conversation with its pictures, so this answer "
            f"was written without seeing them. It said: `{said}`\n\n")


def run_agent(messages, approve=None, can_see=True):
    """The agent loop as a generator: yields events while it works.

    approve(call_id, name, args) -> bool is called before any tool in APPROVAL_TOOLS.
    With no approve function, those tools are always denied: the safe default.
    can_see: the model takes pictures. `messages` holds attached pictures by name only; the
    model is sent the files themselves, or a line of text in their place when it can't see,
    or when the model server refuses them.
    """

    started = time.perf_counter()
    tokens = 0
    read = {}   # the pictures read so far, so each file is read once for the whole turn
    note = ""   # opens the answer when the model server refused the pictures and was asked again without them

    def elapsed():
        return int((time.perf_counter() - started) * 1000)

    def ask(seeing):
        return client.chat.completions.create(
            model=MODEL, messages=pictures.for_model(messages, seeing, read), tools=TOOL_SPEC)

    for step in range(MAX_STEPS):
        # 1. Ask the model what to do next
        reply = failure = None
        try:
            reply = ask(can_see)
        except Exception as e:
            failure = e
        if failure and can_see and refused(failure) and pictures.any_in(messages):
            # Every picture of a conversation goes with every call. So one picture the model server
            # will not take (damaged, too large for it, a shape the model refuses) would end this
            # turn and every turn after it. Ask once more with the pictures as lines of text, and
            # go on without them for the rest of the turn.
            try:
                reply = ask(False)
                can_see, note = False, without_pictures(failure)
            except Exception:
                pass    # it was not the pictures: the first failure is the one to report
        if reply is None:
            yield events.error(f'Model call failed: {type(failure).__name__}: {failure}')
            return

        if reply.usage:
            tokens += reply.usage.completion_tokens or 0

        msg = reply.choices[0].message
        # Store as a plain dict, not an OpenAI object, so it can be saved to JSON later.
        messages.append(msg.model_dump(exclude_none=True))

        # 2. No tool calls: that's the final answer.
        if not msg.tool_calls:
            yield events.answer(note + (msg.content or ""))
            yield events.done(steps=step, ms=elapsed(), tokens=tokens)
            return

        # 3. Run each requested tool, reporting before and after.
        for call in msg.tool_calls:
            name = call.function.name
            args, problem = parse_args(call.function.arguments)
            yield events.tool_call(call.id, name, args)

            if problem:
                result, ok, ms = problem, False, 0
            elif name in APPROVAL_TOOLS:
                yield events.approval_request(call.id, name, args)
                approved = approve(call.id, name, args) if approve else False   # blocks here
                yield events.approval_result(call.id, approved)
                if approved:
                    result, ok, ms = run_tool(name, args)
                else:
                    result, ok, ms = ("ERROR: the user denied this action. Don't retry it; "
                                      "ask what they'd like instead, or continue without it."), False, 0
            else:
                result, ok, ms = run_tool(name, args)

            yield events.tool_result(call.id, ok, result[:PREVIEW_CHARS], ms)
            for file in find_images(result):
                yield events.image(file)

            messages.append({'role': 'tool', 'tool_call_id': call.id, 'content': result})

    # 4. Ran out of steps.
    yield events.error(f'Stopped after {MAX_STEPS} steps without a final answer.')
    yield events.done(steps=MAX_STEPS, ms=elapsed(), tokens=tokens)
