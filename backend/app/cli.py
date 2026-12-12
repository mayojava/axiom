import json
import sys

from app.agent.loop import run_agent
from app.agent.propmts import system_prompt

RAW = "--raw" in sys.argv   # python -m app.cli --raw  → print the raw event dicts

def show(ev):
    """Print one event in a readable way."""
    kind = ev["type"]
    if kind == "tool_call":
        print(f"  → {ev['name']}({ev['args']})")
    elif kind == "tool_result":
        mark = "✓" if ev["ok"] else "✗"
        first_line = ev["preview"].splitlines()[0] if ev["preview"] else ""
        print(f"    {mark} {ev['ms']}ms  {first_line[:80]}")
    elif kind == "image":
        print(f"  🖼  {ev['file']}")
    elif kind == "answer":
        print(f"\nagent> {ev['text']}")
    elif kind == "error":
        print(f"\n[error] {ev['message']}")
    elif kind == "approval_result":
        print("    ✓ approved" if ev["approved"] else "    ✗ denied")
    elif kind == "done":
        print(f"\n  ({ev['steps']} tool rounds · {ev['ms'] / 1000:.1f}s · {ev['tokens']} tokens)")


def ask(call_id, name, args):
    """Approval in the terminal: show what the tool wants to do, then ask."""
    print(f"\n  ⚠  {name} wants to run:\n")
    print(args.get("code") or args.get("content") or json.dumps(args, indent=2))
    return input("\n  Allow? [y/N] ").strip().lower() == "y"


def main():
    messages = [{'role':'system', 'content': system_prompt()}]
    while True:
        text = input('\nyou>').strip()
        if text in ('quit', 'exit'):
            break

        if not text:
            continue
        messages.append({'role': 'user', 'content': text})
        for ev in run_agent(messages, approve=ask):        # events arrive one by one
            print(json.dumps(ev) if RAW else "", end="\n" if RAW else "")
            if not RAW:
                show(ev)


if __name__ == '__main__':
    main()