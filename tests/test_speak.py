"""Axiom's voice in the backend: the client for the voice server's /speak, the /speak route, and speech in /health."""

import asyncio
import json
import os
from pathlib import Path
import socket
import sys
import threading
import time
import types
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
with patch.dict(os.environ, {"OMLX_API_KEY": "test", "MODEL": "test", "TAVILY_API_KEY": "test"}):
    from app import health, main, voice


class VoiceServer:
    """A stand-in for the voice server. It answers POST /speak the way a test tells it to."""

    def __init__(self, status=200, body=b"RIFF-a-wav", content_type="audio/wav", delay=0.0):
        self.asked = []   # one entry for each request it received
        stand_in = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                stand_in.asked.append({"path": self.path, "token": self.headers.get("X-Axiom-Token"),
                                       "type": self.headers.get("Content-Type"), "body": json.loads(raw)})
                time.sleep(delay)
                try:
                    self.send_response(status)
                    self.send_header("Content-Type", content_type)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except OSError:
                    pass   # the caller gave up waiting

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def refusal(status, detail):
    return {"status": status, "body": json.dumps({"detail": detail}).encode(), "content_type": "application/json"}


class Client(unittest.TestCase):
    """voice.speak(): the text goes to the voice server, a WAV or a readable error comes back."""

    def server(self, **answer):
        server = VoiceServer(**answer)
        self.addCleanup(server.close)
        return server

    def say(self, text, url, token=""):
        with patch.object(voice, "VOICE_URL", url), patch.object(voice, "VOICE_TOKEN", token):
            return asyncio.run(voice.speak(text))

    def refused(self, text="Hello.", **answer):
        server = self.server(**answer)
        with self.assertRaises(voice.VoiceError) as error:
            self.say(text, server.url)
        return error.exception, server

    def test_it_posts_the_trimmed_text_with_the_token_and_returns_the_wav(self):
        server = self.server()
        self.assertEqual(self.say("  Hello there.\n", server.url, token="secret"), b"RIFF-a-wav")
        self.assertEqual(server.asked, [{"path": "/speak", "token": "secret", "type": "application/json",
                                         "body": {"text": "Hello there."}}])

    def test_with_no_token_set_no_token_is_sent(self):
        server = self.server()
        self.say("Hello.", server.url)
        self.assertIsNone(server.asked[0]["token"])

    def test_nothing_to_say_and_too_much_are_refused_without_asking_the_voice_server(self):
        server = self.server()
        for text in ("", "   \n", "a" * 601, None):
            with self.assertRaises(voice.VoiceError) as error:
                self.say(text, server.url)
            self.assertEqual(error.exception.status, 422)
        self.assertEqual(server.asked, [])
        self.assertEqual(self.say("a" * 600, server.url), b"RIFF-a-wav")

    def test_a_voice_server_from_before_speech_says_to_restart_it(self):
        error, _ = self.refused(**refusal(404, "Not Found"))
        self.assertEqual(error.status, 502)
        self.assertIn("Restart it on the voice laptop from the updated code", str(error))

    def test_a_wrong_token_is_explained(self):
        error, _ = self.refused(**refusal(401, "missing or wrong X-Axiom-Token"))
        self.assertEqual(error.status, 502)
        self.assertIn("VOICE_TOKEN must be the same", str(error))

    def test_speech_that_is_not_ready_carries_the_reason(self):
        error, _ = self.refused(**refusal(503, "Loading Kokoro…"))
        self.assertEqual(error.status, 503)
        self.assertIn("Loading Kokoro…", str(error))

    def test_a_refusal_of_the_text_stays_a_422(self):
        error, _ = self.refused(**refusal(422, "There is nothing to say."))
        self.assertEqual(error.status, 422)
        self.assertIn("There is nothing to say.", str(error))

    def test_a_model_that_failed_is_a_502_with_what_the_voice_server_said(self):
        error, _ = self.refused(**refusal(500, "Kokoro could not say that (RuntimeError)."))
        self.assertEqual(error.status, 502)
        self.assertIn("Kokoro could not say that (RuntimeError).", str(error))

    def test_an_answer_that_is_not_json_is_still_explained(self):
        for body in (b"<html>Bad gateway</html>", b"[1, 2]"):
            error, _ = self.refused(status=500, body=body, content_type="text/html")
            self.assertEqual(error.status, 502)
            self.assertIn("HTTP 500", str(error))

    def test_a_voice_server_that_is_not_there_cannot_be_reached(self):
        with socket.socket() as spare:
            spare.bind(("127.0.0.1", 0))
            port = spare.getsockname()[1]
        with self.assertRaises(voice.VoiceError) as error:
            self.say("Hello.", f"http://127.0.0.1:{port}")
        self.assertEqual(error.exception.status, 503)
        self.assertIn("Can't reach the voice server", str(error.exception))

    def test_a_voice_laptop_that_never_takes_the_connection_is_unreachable_not_slow(self):
        with patch.object(httpx.AsyncClient, "post", AsyncMock(side_effect=httpx.ConnectTimeout("no answer"))):
            with self.assertRaises(voice.VoiceError) as error:
                self.say("Hello.", "http://127.0.0.1:1")
        self.assertEqual(error.exception.status, 503)
        self.assertIn("Can't reach the voice server", str(error.exception))

    def test_it_gives_up_on_a_voice_server_that_takes_too_long(self):
        server = self.server(delay=1.0)
        with patch.object(voice, "SPEAK_TIMEOUT", 0.2), self.assertRaises(voice.VoiceError) as error:
            self.say("Hello.", server.url)
        self.assertEqual(error.exception.status, 504)
        self.assertIn("took longer than 0.2s", str(error.exception))

    def test_the_limits_are_the_designs(self):
        self.assertEqual((voice.SPEAK_TIMEOUT, voice.SPEAK_MAX_CHARS), (60, 600))

    def test_it_goes_straight_to_the_voice_server_whatever_proxy_is_set(self):
        server = self.server()
        nowhere = "http://127.0.0.1:9"
        with patch.dict(os.environ, {"HTTP_PROXY": nowhere, "http_proxy": nowhere, "ALL_PROXY": nowhere, "all_proxy": nowhere}):
            self.assertEqual(self.say("Hello.", server.url), b"RIFF-a-wav")


class Route(unittest.TestCase):
    """POST /speak on the backend: JSON in, a WAV out, errors as {"detail": "<for the user>"}."""

    def post(self, body, speak):
        with patch.object(voice, "speak", speak):
            return TestClient(main.app).post("/speak", json=body)

    def test_it_answers_with_the_wav_from_the_voice_server(self):
        speak = AsyncMock(return_value=b"RIFF-a-wav")
        response = self.post({"text": "Hello there."}, speak)
        self.assertEqual((response.status_code, response.headers["content-type"], response.content),
                         (200, "audio/wav", b"RIFF-a-wav"))
        speak.assert_awaited_once_with("Hello there.")

    def test_an_error_keeps_its_status_and_its_words(self):
        speak = AsyncMock(side_effect=voice.VoiceError("Axiom's voice isn't ready: Loading Kokoro…", 503))
        response = self.post({"text": "Hello."}, speak)
        self.assertEqual((response.status_code, response.json()), (503, {"detail": "Axiom's voice isn't ready: Loading Kokoro…"}))

    def test_a_request_with_no_text_is_refused_in_words(self):
        with patch.object(voice, "VOICE_URL", "http://127.0.0.1:1"):
            response = TestClient(main.app).post("/speak", json={})
        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(response.json()["detail"], str)


class Health(unittest.TestCase):
    """The voice server's "speech" object passes through /health unchanged."""

    def check(self, info):
        class VoiceServerClient:
            async def get(self, url):
                return types.SimpleNamespace(json=lambda: info)

        return asyncio.run(health.check_server(VoiceServerClient(), "http://voice"))

    def test_speech_is_passed_through_as_it_came(self):
        for speech in ({"ready": True, "model": "Kokoro", "voice": "af_heart"}, {"ready": False, "detail": "Loading Kokoro…"}):
            found = self.check({"ready": True, "model": "Transcribe 2", "device": "mps", "busy": False, "speech": speech})
            self.assertEqual(found["speech"], speech)
            self.assertEqual((found["up"], found["detail"], found["model"]), (True, "Transcribe 2", "Transcribe 2"))

    def test_it_is_passed_through_while_transcribe_2_is_still_loading(self):
        found = self.check({"ready": False, "model": "Transcribe 2", "speech": {"ready": False, "detail": "Loading Kokoro…"}})
        self.assertEqual((found["up"], found["detail"]), (False, "loading model"))
        self.assertEqual(found["speech"], {"ready": False, "detail": "Loading Kokoro…"})

    def test_a_server_that_sends_none_gets_no_speech_key(self):
        self.assertNotIn("speech", self.check({"ready": True, "model": "Transcribe 2", "busy": False}))
        self.assertNotIn("speech", self.check({"ready": False, "model": "Qwen-Image 2.1"}))

    def test_a_speech_value_that_is_not_an_object_is_left_out(self):
        self.assertNotIn("speech", self.check({"ready": True, "model": "Transcribe 2", "speech": "yes"}))


if __name__ == "__main__":
    unittest.main()
