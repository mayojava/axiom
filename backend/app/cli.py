from app.agent.loop import run_agent
from app.agent.propmts import system_prompt

def main():
    messages = [{'role':'system', 'content': system_prompt()}]
    while True:
        text = input('\nyou>').strip()
        if text in ('quit', 'exit'):
            break

        if not text:
            continue
        messages.append({'role': 'user', 'content': text})
        print('agent>', run_agent(messages=messages))

if __name__ == '__main__':
    main()