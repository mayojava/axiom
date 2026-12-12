import json
import re
import time
from openai import OpenAI

from app.agent import events
from app.config import (OMLX_URL, OMLX_API_KEY, MODEL, MAX_STEPS, MAX_RESULT_CHARS, WORKSPACE,
                        APPROVAL_TOOLS)
from app.tools.registry import TOOLS, TOOL_SPEC

client = OpenAI(base_url=OMLX_URL, api_key=OMLX_API_KEY)

PREVIEW_CHARS = 300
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

def run_agent(messages, approve=None):
    """The agent loop as a generator: yields events while it works.

    approve(call_id, name, args) -> bool is called before any tool in APPROVAL_TOOLS.
    With no approve function, those tools are always denied: the safe default.
    """

    started = time.perf_counter()
    tokens = 0

    def elapsed():
        return int((time.perf_counter() - started) * 1000)


    for step in range(MAX_STEPS):
        # 1. Ask the model what to do next
        try:
            reply = client.chat.completions.create(model=MODEL, messages=messages, tools=TOOL_SPEC)
        except Exception as e:
            yield events.error(f'Model call failed: {type(e).__name__}: {e}')
            return

        if reply.usage:
            tokens += reply.usage.completion_tokens or 0

        msg = reply.choices[0].message
        # Store as a plain dict, not an OpenAI object, so it can be saved to JSON later.
        messages.append(msg.model_dump(exclude_none=True))

        # 2. No tool calls: that's the final answer.
        if not msg.tool_calls:
            yield events.answer(msg.content or "")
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
