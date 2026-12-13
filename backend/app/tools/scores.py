import json
import re
from datetime import datetime, timedelta
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
import urllib.request

from app.tools.network import network_error

LEAGUES = {
    "premier league": "eng.1", "epl": "eng.1", "pl": "eng.1",
    "la liga": "esp.1", "laliga": "esp.1",
    "champions league": "uefa.champions", "ucl": "uefa.champions",
    "europa league": "uefa.europa", "uel": "uefa.europa",
    "serie a": "ita.1",
    "bundesliga": "ger.1",
    "ligue 1": "fra.1",
}

ESPN_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer/{code}/scoreboard"


def score_date(value=None):
    today = datetime.now().astimezone().date()
    text = str(value or "today").lower().strip()
    if text == "today":
        return today
    if text == "yesterday":
        return today - timedelta(days=1)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}|\d{8}", text):
        raise ValueError("Use YYYY-MM-DD, YYYYMMDD, 'today', or 'yesterday' for date.")
    return datetime.strptime(text.replace("-", ""), "%Y%m%d").date()


def live_scores(league="premier league", date=None):
    """Live scores, fixtures, and completed results on one requested date."""
    code = LEAGUES.get(str(league).lower().strip())
    if not code:
        return f"ERROR: Unknown league '{league}'. Use one of: {', '.join(LEAGUES)}"
    try:
        selected = score_date(date)
    except ValueError:
        return "ERROR: Invalid date. Use a valid YYYY-MM-DD, YYYYMMDD, 'today', or 'yesterday'."

    url = ESPN_URL.format(code=code) + "?" + urlencode({"dates": selected.strftime("%Y%m%d")})
    req = urllib.request.Request(url, headers={"User-Agent": "Axiom/0.2", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.load(resp)
    except (HTTPError, URLError, OSError) as error:
        return network_error(error, url)
    except (ValueError, UnicodeError):
        return f"ERROR: ESPN returned an unreadable scoreboard. No scores were verified. Source: {url}"

    events = data.get("events") if isinstance(data, dict) else None
    if not isinstance(events, list):
        return f"ERROR: ESPN returned an unexpected scoreboard format. No scores were verified. Source: {url}"

    lines = []
    for event in events:
        try:
            competition = event["competitions"][0]
            teams = {team["homeAway"]: team for team in competition["competitors"]}
            home, away = teams["home"], teams["away"]
            status = event.get("status", competition.get("status", {}))["type"]
            detail = status.get("shortDetail") or status.get("description") or "Status unavailable"
            home_name, away_name = home["team"]["displayName"], away["team"]["displayName"]
            if status.get("state") == "pre" or (status.get("state") != "in" and not status.get("completed")):
                score = f"{home_name} vs {away_name}"
            else:
                score = f"{home_name} {home['score']} - {away['score']} {away_name}"
            kickoff = f"; kickoff {event['date']}" if event.get("date") else ""
            lines.append(f"{score} ({detail}{kickoff})")
        except (KeyError, IndexError, TypeError, AttributeError):
            continue

    if events and not lines:
        return f"ERROR: ESPN's match data could not be read. No scores were verified. Source: {url}"
    heading = f"{league} — {selected.isoformat()}"
    body = "\n".join(lines) if lines else "No matches listed for this league on this date."
    if len(lines) < len(events):
        body += "\nSome matches could not be read; these results are incomplete."
    return f"{heading}\n{body}\nSource: {url}"
