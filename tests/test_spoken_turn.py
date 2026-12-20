"""A spoken turn: the prompt gains the spoken-answer rules for that turn only, and nothing new is saved."""

import asyncio
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from fastapi import WebSocketDisconnect

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
with patch.dict(os.environ, {"OMLX_API_KEY": "test", "MODEL": "test", "TAVILY_API_KEY": "test"}):
    from app import main, sessions
    from app.agent import propmts


def after_the_date(prompt):
    """The prompt without its first line, which holds the time and changes every minute."""
    return prompt.split("\n", 1)[1]


class Prompt(unittest.TestCase):
    def test_a_typed_turn_gets_todays_prompt_letter_for_letter(self):
        with patch.object(propmts.memory, "prompt_section", return_value=""):
            self.assertEqual(after_the_date(propmts.system_prompt()), "\n" + propmts.RULES)
            self.assertEqual(after_the_date(propmts.system_prompt(spoken=False)), "\n" + propmts.RULES)

    def test_a_spoken_turn_adds_the_rules_at_the_very_end(self):
        about_user = "What you know about the user:\n- drinks tea"
        with patch.object(propmts.memory, "prompt_section", return_value=about_user):
            self.assertEqual(after_the_date(propmts.system_prompt(spoken=True)),
                             "\n" + propmts.RULES + "\n\n" + about_user + "\n\n" + propmts.SPOKEN_RULES)

    def test_the_rules_say_what_was_decided(self):
        rules = " ".join(propmts.SPOKEN_RULES.split())
        for decided in (
            "one to three short sentences",
            "plain spoken words",
            "No markdown, lists, links or code",
            "percentages",
            "dollars, pounds or euros",
            "every other unit or sign as a word",
            '"5,000 naira" not "₦5,000"',
            '"3 to 5 days" not "3-5 days"',
            "are read aloud",
            "do not repeat the opening",
            "If the opening is the whole answer, stop there",
            "the opening carries no links",
            "a stat block goes after the opening",
        ):
            self.assertIn(decided, rules)


class Turns(unittest.TestCase):
    def session(self):
        return {"id": "abc123", "title": "New session", "created": 0, "updated": 0,
                "messages": [{"role": "system", "content": "an older prompt"}], "turns": []}

    def test_a_spoken_turn_is_sent_with_the_rules(self):
        session = self.session()
        sessions.start_turn(session, "what's the weather in Lagos", spoken=True)
        self.assertTrue(session["messages"][0]["content"].endswith(propmts.SPOKEN_RULES))

    def test_the_typed_turn_after_a_spoken_one_is_sent_without_them(self):
        session = self.session()
        sessions.start_turn(session, "what's the weather in Lagos", spoken=True)
        sessions.start_turn(session, "and tomorrow?")
        self.assertEqual(after_the_date(session["messages"][0]["content"]), after_the_date(propmts.system_prompt()))
        self.assertNotIn(propmts.SPOKEN_RULES, session["messages"][0]["content"])
        self.assertEqual([message["role"] for message in session["messages"]], ["system", "user", "user"])

    def test_nothing_new_is_kept_in_the_session(self):
        session = self.session()
        keys = set(session)
        turn = sessions.start_turn(session, "what's the weather in Lagos", spoken=True)
        self.assertEqual(set(turn), {"user", "events", "started"})
        self.assertEqual(set(session), keys)
        self.assertEqual(session["messages"][-1], {"role": "user", "content": "what's the weather in Lagos"})


class Socket:
    """A stand-in for the browser's connection: it sends the given messages, then leaves."""

    def __init__(self, messages):
        self.messages = list(messages)
        self.sent = []

    async def accept(self):
        pass

    async def receive_json(self):
        if self.messages:
            return self.messages.pop(0)
        raise WebSocketDisconnect()

    async def send_json(self, event):
        self.sent.append(event)


class Chat(unittest.TestCase):
    def prompts_for(self, *messages):
        """The system prompt the agent was given for each message, in order."""
        seen = []

        def agent(history, wait, can_see=True):
            seen.append(history[0]["content"])

            async def events():
                yield {"type": "done"}

            return events()

        with patch.object(main, "stream_agent", agent), patch.object(sessions, "save"), patch.object(sessions, "load", return_value=None):
            asyncio.run(main.chat(Socket(messages)))
        return seen

    def test_a_message_marked_spoken_reaches_the_agent_with_the_rules_and_the_next_one_without(self):
        spoken, typed = self.prompts_for({"type": "message", "text": "what's the weather", "spoken": True},
                                         {"type": "message", "text": "thanks"})
        self.assertTrue(spoken.endswith(propmts.SPOKEN_RULES))
        self.assertNotIn(propmts.SPOKEN_RULES, typed)

    def test_only_true_marks_a_message_as_spoken(self):
        for value in ("yes", 1, "true", None, False):
            (prompt,) = self.prompts_for({"type": "message", "text": "hello", "spoken": value})
            self.assertNotIn(propmts.SPOKEN_RULES, prompt, repr(value))


if __name__ == "__main__":
    unittest.main()
