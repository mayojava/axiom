import json
from openai import OpenAI

from app.config import OMLX_URL, OMLX_API_KEY, MODEL, MAX_STEPS, MAX_RESULT_CHARS
from app.tools.registry import TOOLS, TOOL_SPEC

client = OpenAI(base_url=OMLX_URL, api_key=OMLX_API_KEY)

def run_tool(name, tool_args):
    """Run one tool call. Errors become text the model can read and fix."""
    try:
        args = json.loads(tool_args or {})
        if name not in TOOLS:
            raise ValueError(f'Unknown tool {name}. Available {list(TOOLS)}')
        print(f'   [tool] {name}({args})')
        result = str(TOOLS[name](**args))
    except Exception as e:
        result = f'ERROR: {type(e).__name__}: {e}'
        print('   ', result)


    if len(result) > MAX_RESULT_CHARS:
        result = result[:MAX_RESULT_CHARS] + '\n....[truncated]'
    return result

def run_agent(messages):
    """The agent loop: call the model, run any tools, repeat until it answers."""
    for _ in range(MAX_STEPS):
        reply = client.chat.completions.create(model=MODEL, messages=messages, tools=TOOL_SPEC)
        msg = reply.choices[0].message
        messages.append(msg)

        if not msg.tool_calls:
            return msg.content

        for call in msg.tool_calls:
            result = run_tool(call.function.name, call.function.arguments)
            messages.append({"role": "tool", "tool_call_id": call.id,
                             "content": result})

    return 'Stopped: hit the step limit'
