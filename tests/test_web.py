"""Network failures remain distinguishable from successful empty pages."""

import io
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
with patch.dict(os.environ, {"OMLX_API_KEY": "test", "MODEL": "test", "TAVILY_API_KEY": "test"}):
    from app.tools import web
    from app import sessions


class WebTests(unittest.TestCase):
    def setUp(self):
        provider = patch.object(web, "SEARCH_BACKEND", "free")
        provider.start()
        self.addCleanup(provider.stop)

    def test_blocked_search_reports_network_policy(self):
        with patch.object(web, "DDGS") as provider:
            provider.return_value.text.side_effect = RuntimeError("proxy CONNECT failed: 403 x-proxy-error: blocked-by-allowlist")
            result = web.web_search("football results")
        self.assertTrue(result.startswith("ERROR: NETWORK_BLOCKED:"))

    def test_blocked_page_does_not_claim_bot_blocking(self):
        with patch.object(web.urllib.request, "urlopen", side_effect=URLError("Tunnel connection failed: 403 Forbidden")):
            result = web.read_page("https://example.com/results")
        self.assertIn("NETWORK_BLOCKED", result)
        self.assertIn("example.com", result)
        self.assertNotIn("JavaScript", result)

    def test_origin_http_error_remains_http_error(self):
        error = HTTPError("https://example.com", 403, "Forbidden", {}, None)
        with patch.object(web.urllib.request, "urlopen", side_effect=error):
            result = web.read_page("https://example.com")
        self.assertIn("HTTP 403", result)
        self.assertNotIn("NETWORK_BLOCKED", result)

    def test_fetched_page_is_extracted_and_limited(self):
        with patch.object(web.urllib.request, "urlopen", return_value=io.BytesIO(b"<html>article</html>")), patch.object(web.trafilatura, "extract", return_value="match results" * 1000):
            result = web.read_page("https://example.com/results")
        self.assertEqual(len(result), web.MAX_RESULT_CHARS)
        self.assertTrue(result.startswith("match results"))

    def test_empty_extraction_does_not_invent_cause(self):
        with patch.object(web.urllib.request, "urlopen", return_value=io.BytesIO(b"<html></html>")), patch.object(web.trafilatura, "extract", return_value=None):
            result = web.read_page("https://example.com")
        self.assertTrue(result.startswith("ERROR:"))
        self.assertIn("cause has not been established", result)

    def test_tavily_policy_error_is_reported(self):
        with patch.object(web, "SEARCH_BACKEND", "tavily"), patch.object(web, "get_tavily") as provider:
            provider.return_value.extract.side_effect = RuntimeError("blocked-by-allowlist")
            result = web.read_page("https://example.com")
        self.assertIn("NETWORK_BLOCKED", result)


class SessionPromptTests(unittest.TestCase):
    def test_existing_chat_gets_fresh_date_and_score_instructions(self):
        original_turn = {"user": "old question", "events": []}
        session = {"title": "existing", "turns": [original_turn], "messages": [
            {"role": "system", "content": "outdated date and tools"},
            {"role": "user", "content": "old question"},
        ]}
        with patch.object(sessions, "system_prompt", return_value="fresh date and date-aware scores"):
            sessions.start_turn(session, "yesterday's results?")
        self.assertEqual(session["messages"][0]["content"], "fresh date and date-aware scores")
        self.assertEqual(len([m for m in session["messages"] if m["role"] == "system"]), 1)
        self.assertEqual(session["messages"][-1]["content"], "yesterday's results?")
        self.assertIs(session["turns"][0], original_turn)


if __name__ == "__main__":
    unittest.main()
