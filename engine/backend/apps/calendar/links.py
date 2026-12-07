"""Calendar's addresses (PLAN-V35 T6-2): where Microsoft sends a person back, and the page of
the website they land on. Both come from the server's own settings, never from a request's Host
header, so nobody can point a sign-in at another site."""

from typing import Final, Literal
from urllib.parse import urlencode, urlsplit

from core.config import Settings

RETURN_PATH: Final = "/api/v1/calendar/connect/return"
PAGE_PATH: Final = "/calendar"
# What the page is told, as `?outlook=<result>`. Never a token, a code or a state.
Result = Literal["connected", "cancelled", "refused", "failed", "off"]
# Outlook on the web's own hosts: the only places an event's "Open in Outlook" link may go.
OUTLOOK_HOSTS: Final = frozenset(
    {"outlook.office365.com", "outlook.office.com", "outlook.live.com", "outlook.cloud.microsoft"}
)
LINK_MAX: Final = 2_000


def site_origin(settings: Settings) -> str:
    """The address people reach Contour HQ at: the public origin on a server (the website and
    the API share it), else this computer's website, which passes /api on to the backend."""
    for origin in (settings.public_origin, *settings.cors_origins):
        if origin:
            return origin.rstrip("/")
    return "http://localhost:5173"


def return_address(settings: Settings) -> str:
    """The redirect address given to Microsoft. It must be listed on the Microsoft app."""
    return f"{site_origin(settings)}{RETURN_PATH}"


def page_address(settings: Settings, result: Result) -> str:
    """The Calendar tab, with the plain result of the sign-in."""
    for origin in (settings.app_url, settings.public_origin, *settings.cors_origins):
        if origin:
            return f"{origin.rstrip('/')}{PAGE_PATH}?{urlencode({'outlook': result})}"
    return f"http://localhost:5173{PAGE_PATH}?{urlencode({'outlook': result})}"


def outlook_link(link: str | None) -> str | None:
    """An event's own page in Outlook on the web, as Microsoft sent it, or None. Only an https
    address on one of Outlook's own hosts is passed on: no other site, no sign-in name inside
    the address, no port, and nothing long enough to be something else."""
    if not link or len(link) > LINK_MAX or any(ord(char) <= 32 for char in link):
        return None
    try:
        parts = urlsplit(link)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or parts.username is not None or parts.password is not None:
        return None
    if port not in (None, 443) or (parts.hostname or "").lower() not in OUTLOOK_HOSTS:
        return None
    return link
