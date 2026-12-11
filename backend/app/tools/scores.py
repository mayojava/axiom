import json
import urllib.request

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


def live_scores(league="premier league"):
    """Live and today's scores for one league."""
    code = LEAGUES.get(league.lower().strip())
    if not code:
        return f"Unknown league '{league}'. Use one of: {', '.join(LEAGUES)}"

    req = urllib.request.Request(ESPN_URL.format(code=code),
                                 headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=10) as resp:
        data = json.load(resp)

    lines = []
    for ev in data.get("events", []):
        comp = ev["competitions"][0]
        home, away = comp["competitors"][0], comp["competitors"][1]
        status = ev["status"]["type"]["shortDetail"]   # e.g. "67'" or "FT"
        lines.append(f"{home['team']['displayName']} {home['score']} - "
                     f"{away['score']} {away['team']['displayName']} ({status})")
    return "\n".join(lines) or "No matches today in this league."