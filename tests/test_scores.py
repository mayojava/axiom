"""Score/date/error regressions; no live network calls or model weights."""

import copy
from datetime import datetime
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.tools import scores


MATCH = {
    "date": "2026-12-12T15:00Z",
    "status": {"type": {"state": "post", "completed": True, "shortDetail": "FT"}},
    "competitions": [{"competitors": [
        {"homeAway": "away", "team": {"displayName": "Away FC"}, "score": "2"},
        {"homeAway": "home", "team": {"displayName": "Home FC"}, "score": "1"},
    ]}],
}


class ScoreTests(unittest.TestCase):
    def fetch(self, data, **kwargs):
        response = io.BytesIO(json.dumps(data).encode())
        with patch.object(scores.urllib.request, "urlopen", return_value=response) as request:
            result = scores.live_scores("premier league", **kwargs)
        return result, request.call_args.args[0].full_url

    def test_dated_results_have_correct_home_away_order_and_source(self):
        result, url = self.fetch({"events": [MATCH]}, date="2026-12-12")
        self.assertIn("dates=20261212", url)
        self.assertIn("2026-12-12", result)
        self.assertIn("Home FC 1 - 2 Away FC (FT", result)
        self.assertIn("Source: " + url, result)

    def test_live_score_uses_live_status(self):
        match = copy.deepcopy(MATCH)
        match["status"]["type"] = {"state": "in", "completed": False, "shortDetail": "67'"}
        result, _ = self.fetch({"events": [match]})
        self.assertIn("Home FC 1 - 2 Away FC (67'", result)

    def test_scheduled_match_is_not_reported_as_a_score(self):
        match = copy.deepcopy(MATCH)
        match["status"]["type"] = {"state": "pre", "completed": False, "shortDetail": "Scheduled"}
        result, _ = self.fetch({"events": [match]})
        self.assertIn("Home FC vs Away FC (Scheduled", result)
        self.assertNotIn("1 - 2", result)

    def test_yesterday_crosses_year_boundary(self):
        with patch.object(scores, "datetime", wraps=datetime) as clock:
            clock.now.return_value = datetime.fromisoformat("2027-01-01T10:00:00+01:00")
            result, url = self.fetch({"events": []}, date="yesterday")
        self.assertIn("dates=20261231", url)
        self.assertIn("2026-12-31", result)

    def test_compact_date_supported(self):
        _, url = self.fetch({"events": []}, date="20261212")
        self.assertIn("dates=20261212", url)

    def test_invalid_league_and_date_do_not_make_requests(self):
        with patch.object(scores.urllib.request, "urlopen") as request:
            for value in ("2026-02-31", "2026-1-2", "last week"):
                self.assertTrue(scores.live_scores(date=value).startswith("ERROR:"))
            self.assertTrue(scores.live_scores(league="not a league").startswith("ERROR:"))
            request.assert_not_called()

    def test_empty_day_is_distinct_from_failed_request(self):
        result, _ = self.fetch({"events": []}, date="2026-12-12")
        self.assertIn("No matches listed", result)
        self.assertFalse(result.startswith("ERROR:"))
        with patch.object(scores.urllib.request, "urlopen", side_effect=URLError("Tunnel connection failed: 403 Forbidden")):
            result = scores.live_scores()
        self.assertTrue(result.startswith("ERROR: NETWORK_BLOCKED:"))
        self.assertNotIn("No matches", result)

    def test_origin_http_403_is_not_claimed_to_be_proxy_blocking(self):
        error = HTTPError("https://site.api.espn.com", 403, "Forbidden", {}, None)
        with patch.object(scores.urllib.request, "urlopen", side_effect=error):
            result = scores.live_scores()
        self.assertIn("HTTP 403", result)
        self.assertNotIn("NETWORK_BLOCKED", result)

    def test_proxy_header_is_recognized(self):
        error = HTTPError("https://site.api.espn.com", 403, "Forbidden", {"x-proxy-error": "blocked-by-allowlist"}, None)
        with patch.object(scores.urllib.request, "urlopen", side_effect=error):
            self.assertIn("NETWORK_BLOCKED", scores.live_scores())

    def test_timeout_does_not_become_no_matches(self):
        with patch.object(scores.urllib.request, "urlopen", side_effect=TimeoutError()):
            self.assertTrue(scores.live_scores().startswith("ERROR: NETWORK_UNAVAILABLE:"))

    def test_malformed_scoreboard_is_an_error(self):
        for data in ({}, {"events": None}, {"events": [{"competitions": []}]}, []):
            with self.subTest(data=data):
                result, _ = self.fetch(data)
                self.assertTrue(result.startswith("ERROR:"))

    def test_partially_malformed_data_is_labelled_incomplete(self):
        result, _ = self.fetch({"events": [MATCH, {}]})
        self.assertIn("Home FC 1 - 2 Away FC", result)
        self.assertIn("results are incomplete", result)


if __name__ == "__main__":
    unittest.main()
