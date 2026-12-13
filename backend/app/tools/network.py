"""Describe request failures without mistaking them for empty search/score results."""

from urllib.error import HTTPError
from urllib.parse import urlsplit


def is_proxy_blocked(error):
    detail = str(error).lower()
    headers = getattr(error, "headers", None)
    return ((headers is not None and headers.get("x-proxy-error") == "blocked-by-allowlist") or
            "blocked-by-allowlist" in detail or
            ("403" in detail and ("proxy connect" in detail or "tunnel connection failed" in detail)))


def network_error(error, url=None):
    destination = urlsplit(url).hostname if url else "the requested website"
    blocked = is_proxy_blocked(error)
    if isinstance(error, HTTPError):
        error.close()
    if blocked:
        return (f"ERROR: NETWORK_BLOCKED: The configured outbound proxy denied access to {destination}. "
                "No data was retrieved. Stop retrying sites, leagues, or dates. "
                "Check the proxy and allowed domains in the backend's runtime environment.")
    if isinstance(error, HTTPError):
        return f"ERROR: HTTP {error.code} from {destination}. No data was retrieved."
    return (f"ERROR: NETWORK_UNAVAILABLE: Could not reach {destination} "
            f"({type(error).__name__}). No data was retrieved. "
            "Check connectivity and proxy settings; the cause has not been established.")
