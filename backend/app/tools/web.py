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

def web_search(query, max_results=8):
    """Find candidate pages. Returns titles, URLs and snippets."""
    if SEARCH_BACKEND == 'tavily':
        res = get_tavily().search(query, max_results=max_results)
        hits = [(r["title"], r["url"], r["content"][:500]) for r in res["results"]]
    else:
        res = DDGS().text(query, max_results=max_results)
        hits = [(r["title"], r["href"], r["body"]) for r in res]

    if not hits:
        return 'No results.'
    return "\n".join(f"- {title} ({url})\n  {snippet}" for title, url, snippet in hits)

def read_page(url):
    """Read the main text of one page."""
    if SEARCH_BACKEND == 'tavily':
        res = get_tavily().extract(urls=[url]).get('results', [])
        text = res[0]["raw_content"] if res else None
    else:
        text = trafilatura.extract(trafilatura.fetch_url(url) or "")

    if not text:
        return "Couldn't extract text (the page may need JavaScript). Try another result."
    return text[:MAX_RESULT_CHARS]