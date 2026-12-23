"""Tests for the voice server's speech route and health. No model is loaded: stand-ins play their parts.

Run from servers/:  .venv/bin/python -m unittest discover -s tests -v
"""
import asyncio
import contextlib
import io
import unittest
from unittest import mock

from fastapi import HTTPException

import voice_server
from speech import SpeechUnavailable


class Speaker:
    """A stand-in for the Speech object the server holds."""

    def __init__(self, error=None, status=None, load_error=None):
        self.heard = []
        self.loads = []   # whether Transcribe 2 was loaded each time loading was asked for
        self.error = error
        self.load_error = load_error
        self._status = status or {"ready": True, "model": "Kokoro", "voice": "af_heart"}

    def status(self):
        return self._status

    def speak(self, text):
        self.heard.append(text)
        if self.error:
            raise self.error
        return b"RIFF-a-wav"

    def load_in_background(self):
        self.loads.append(voice_server.model is not None)
        if self.load_error:
            raise self.load_error


def ask(text, token=None, speaker=None, server_token=""):
    """Calls the route as FastAPI would. Returns (response, what was printed, the speaker)."""
    speaker = speaker or Speaker()
    printed = io.StringIO()
    with mock.patch.object(voice_server, "speaker", speaker), mock.patch.object(voice_server, "TOKEN", server_token), \
            contextlib.redirect_stdout(printed):
        try:
            response = voice_server.speak(voice_server.SpeakRequest(text=text), token)
        except HTTPException as refused:
            response = refused
    return response, printed.getvalue(), speaker


class Health(unittest.TestCase):
    def test_it_keeps_its_keys_and_gains_speech(self):
        status = {"ready": False, "detail": "Loading Kokoro…"}
        with mock.patch.object(voice_server, "speaker", Speaker(status=status)):
            health = voice_server.health()
        self.assertEqual(set(health), {"ready", "model", "device", "busy", "speech"})
        self.assertEqual(health["speech"], status)
        self.assertFalse(health["ready"])   # no model is loaded in these tests


class Speak(unittest.TestCase):
    def test_it_answers_with_the_wav(self):
        response, _, speaker = ask("  Hello there.  ")
        self.assertEqual((response.status_code, response.media_type, response.body), (200, "audio/wav", b"RIFF-a-wav"))
        self.assertEqual(speaker.heard, ["Hello there."])

    def test_without_a_token_set_none_is_needed(self):
        self.assertEqual(ask("Hello.")[0].status_code, 200)

    def test_with_a_token_set_it_must_match(self):
        for given in (None, "", "wrong"):
            response, _, speaker = ask("Hello.", token=given, server_token="secret")
            self.assertEqual(response.status_code, 401, given)
            self.assertEqual(speaker.heard, [])
        self.assertEqual(ask("Hello.", token="secret", server_token="secret")[0].status_code, 200)

    def test_nothing_to_say_and_too_much_are_refused_before_kokoro_is_asked(self):
        for text in ("", "   \n", "a" * 601):
            response, _, speaker = ask(text)
            self.assertEqual(response.status_code, 422, len(text))
            self.assertEqual(speaker.heard, [])
        self.assertIn("600", ask("a" * 601)[0].detail)
        self.assertEqual(ask("a" * 600)[0].status_code, 200)

    def test_text_with_no_words_in_it_is_a_422_not_a_fault_of_the_server(self):
        response, _, speaker = ask("\u2713")
        self.assertEqual(response.status_code, 422)
        self.assertIn("no words", response.detail)
        self.assertEqual(speaker.heard, [])

    def test_the_token_is_checked_before_the_text(self):
        self.assertEqual(ask("", token="wrong", server_token="secret")[0].status_code, 401)

    def test_speech_that_is_not_available_is_a_503_with_the_reason(self):
        response, _, _ = ask("Hello.", speaker=Speaker(error=SpeechUnavailable("Loading Kokoro…")))
        self.assertEqual((response.status_code, response.detail), (503, "Loading Kokoro…"))

    def test_a_model_that_fails_is_a_500_that_does_not_repeat_the_words(self):
        words = "my account number is 4417"
        response, printed, _ = ask(words, speaker=Speaker(error=RuntimeError(f"could not read: {words}")))
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("4417", response.detail)
        self.assertNotIn("4417", printed)
        self.assertIn("RuntimeError", response.detail)

    def test_it_logs_the_length_and_the_time_and_never_the_words(self):
        _, printed, _ = ask("The password is swordfish.")
        self.assertRegex(printed, r"26 characters in \d+ ms")
        self.assertNotIn("swordfish", printed)


class StartUp(unittest.TestCase):
    def start(self, speaker):
        """Runs the server's start-up with stand-ins for Transcribe 2. Returns whether it came up."""
        async def run():
            async with voice_server.lifespan(voice_server.app):
                return voice_server.model is not None

        with mock.patch.object(voice_server, "speaker", speaker), mock.patch.object(voice_server, "AutoProcessor"), \
                mock.patch.object(voice_server, "AutoModelForSpeechSeq2Seq"), contextlib.redirect_stdout(io.StringIO()):
            try:
                return asyncio.run(run())
            finally:
                voice_server.model = voice_server.processor = None

    def test_speech_starts_loading_once_transcribe_2_is_ready(self):
        speaker = Speaker()
        self.assertTrue(self.start(speaker))
        self.assertEqual(speaker.loads, [True])

    def test_the_server_starts_even_if_speech_cannot_begin_to_load(self):
        self.assertTrue(self.start(Speaker(load_error=RuntimeError("can't start new thread"))))


if __name__ == "__main__":
    unittest.main()
