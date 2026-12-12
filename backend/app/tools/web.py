from urllib.parse import parse_qs, unquote, urlparse

from ddgs import DDGS
import trafilatura

from app.config import SEARCH_BACKEND, TAVILY_API_KEY, MAX_RESULT_CHARS

_tavily = None

def get_tavily():
    global _tavily
    if _tavily is None:
        from tavily import TavilyClient
        _tavily = TavilyClient(api_key=TAVILY_API_KEY)
    return _tavily


REDIRECT_HOSTS = ('duckduckgo.com', 'google.', 'bing.com', 'yahoo.com')


def clean_url(href):
    """Turn a search result link into a real web address, or None if it isn't one.

    Search engines sometimes hand back their own redirect links instead of the page:
      //duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com   → https://example.com
      /go/v1/AWp89Rq...                                     → None (can't be decoded)
    A link like that looks fine to the model, but read_page can't open it.
    """
    if not href:
        return None
    href = href.strip()
    if href.startswith('//'):
        href = 'https:' + href
    parsed = urlparse(href)
    # Search-engine redirect wrappers carry the real address in a query parameter.
    # Only unwrap those, so a normal page with ?q=... in its URL is left alone.
    if not parsed.netloc or any(s in parsed.netloc for s in REDIRECT_HOSTS):
        for key in ('uddg', 'u', 'url', 'q'):
            target = parse_qs(parsed.query).get(key, [None])[0]
            if target and target.startswith(('http://', 'https://')):
                return unquote(target)
    if parsed.scheme in ('http', 'https') and parsed.netloc:
        return href
    return None


def web_search(query, max_results=8):
    """Find candidate pages. Returns titles, URLs and snippets."""
    if SEARCH_BACKEND == 'tavily':
        res = get_tavily().search(query, max_results=max_results)
        raw = [(r["title"], r["url"], r["content"][:500]) for r in res["results"]]
    else:
        res = DDGS().text(query, max_results=max_results)
        raw = [(r["title"], r["href"], r["body"]) for r in res]

    # Keep only results with a real address, so the model never tries to read a redirect path.
    hits = [(title, url, snippet) for title, href, snippet in raw
            if (url := clean_url(href))]

    if not hits:
        return 'No results with a usable link. Try rephrasing the search.'
    return "\n".join(f"- {title} ({url})\n  {snippet}" for title, url, snippet in hits)


def read_page(url):
    """Read the main text of one page."""
    real = clean_url(url)
    if not real:
        # Starting with ERROR makes it count as a failed step, in the UI and for the model.
        return (f"ERROR: '{url}' is not a full web address. "
                "Use a URL starting with http:// or https:// from the web_search results.")

    if SEARCH_BACKEND == 'tavily':
        res = get_tavily().extract(urls=[real]).get('results', [])
        text = res[0]["raw_content"] if res else None
    else:
        text = trafilatura.extract(trafilatura.fetch_url(real) or "")

    if not text:
        return ("ERROR: couldn't extract text from this page (it may block bots or need JavaScript). "
                "Try another result.")
    return text[:MAX_RESULT_CHARS]
