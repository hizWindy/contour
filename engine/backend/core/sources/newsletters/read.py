"""Reads the newsletters' RSS and Atom files (PLAN-V34 T3-2, choice 22).

**What it reads.** Only the outlets switched on in `outlets.yaml`, and only `https` addresses: a
redirect to anything else is refused. Each file is read with httpx2 (the backend's HTTP library),
within 10 seconds in all (redirects included) and at most 2 MB (the bytes after unzipping, counted
as they come, so a bigger file is dropped part-way).

**Never a private address** (PLAN-V34 T3-5). Before each request, the first and each redirect, the
host is looked up, and the request is refused when any of its addresses isn't public: loopback,
private, link-local, shared, reserved, multicast or unspecified (`is_public`). So an outlet's file,
or a redirect, can't make the backend read something on its own network. The lookup counts within
the 10 seconds. A limit, TBC: the connection looks the host up again, so a host that answers
differently the second time (DNS rebinding) isn't caught. The outlets are ours, chosen in a commit.

**How it parses.** With `defusedxml`, so a file can't use XML entities or reach other addresses:
such a file is a bad file. It parses in a thread, so a big file doesn't hold up the backend. RSS
2.0, RSS 1.0 (RDF) and Atom are read. Each item keeps its outlet,
title, link, date and summary. The text is plain: tags, scripts and styles go, and emails and
phone numbers are hidden (`core.data.masking.hide_contacts`), so neither is stored nor, later,
sent to Claude. A title is cut to 300 characters and a summary to 500. An item without a title or
a web link is left out. The link loses its `utm_` tracking parts and its `#` part, so one item is
kept once. At most 200 items are taken from one file.

**Each outlet on its own.** A file that is too slow, too big, not https, at a private address,
refused or not a feed is skipped with a line in the log (`newsletter_skipped`, with the outlet and
the reason), and the next outlet is still read. The run ends with one line of counts
(`newsletters_read`). No line holds a company's name, an email or a phone number. The items are
data, never instructions: nothing here acts on what an item says.
"""

import asyncio
import ipaddress
import logging
import socket
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Final, cast
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from xml.etree.ElementTree import Element, ParseError

import httpx2
from defusedxml import ElementTree as SafeXml  # type: ignore[import-untyped]
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.data.masking import hide_contacts
from core.sources.models import ITEM_LINK_MAX, ITEM_SUMMARY_MAX, ITEM_TITLE_MAX
from core.sources.newsletters.outlets import Outlet, is_https
from core.sources.newsletters.store import NewsItem, mark_outlet_read, save_items

log = logging.getLogger(__name__)

JOB_KEY: Final = "sources.newsletters.read"
TIMEOUT_SECONDS: Final = 10.0  # for one outlet's file, redirects included
MAX_BYTES: Final = 2 * 1024 * 1024
MAX_REDIRECTS: Final = 3
ITEMS_MAX: Final = 200  # the most items taken from one file
HEADERS: Final = {
    "User-Agent": "rss-reader/1.0",
    "Accept": "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9",
}

ATOM: Final = "{http://www.w3.org/2005/Atom}"
RSS1: Final = "{http://purl.org/rss/1.0/}"
CONTENT: Final = "{http://purl.org/rss/1.0/modules/content/}"
DUBLIN_CORE: Final = "{http://purl.org/dc/elements/1.1/}"
RDF: Final = "{http://www.w3.org/1999/02/22-rdf-syntax-ns#}"

# Why an outlet was skipped, for the log line and a person.
PROBLEMS: Final = {
    "not_https": "Its address isn't https, or it sent us to one that isn't.",
    "too_slow": "It took more than 10 seconds.",
    "too_big": "Its file is over 2 MB.",
    "bad_file": "Its file isn't an RSS or Atom file we can read safely.",
    "refused": "It answered with an error.",
    "unreachable": "It couldn't be reached.",
    "too_many_redirects": "It sent us on more than 3 times.",
    "private_address": "Its address leads to a private or local network, which we never read.",
    "failed": "Something went wrong on our side.",
}


class FeedProblem(Exception):
    """Why one outlet's file wasn't read: a code (a key of `PROBLEMS`) and, for an error answer,
    its status."""

    def __init__(self, code: str, status: int | None = None) -> None:
        self.code = code
        self.status = status
        super().__init__(code)

    @property
    def words(self) -> str:
        return PROBLEMS[self.code]


# --- Never a private address --------------------------------------------------------------------

type Resolver = Callable[[str], Awaitable[Sequence[str]]]  # a host's addresses
NAT64: Final = ipaddress.ip_network("64:ff9b::/96")  # IPv6 that carries an IPv4 address


async def resolve_host(host: str) -> list[str]:
    """The host's addresses, IPv4 and IPv6, from the system's resolver. The loop runs the lookup
    in a thread, so it never holds up the backend."""
    infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    return sorted({str(info[4][0]) for info in infos})


def is_public(address: str) -> bool:
    """A globally reachable address. Never loopback, private, link-local, shared (100.64/10),
    reserved, multicast or unspecified. An IPv4 address carried in IPv6 (`::ffff:10.0.0.1`, or
    NAT64's `64:ff9b::`) is checked as that IPv4 address."""
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])  # an IPv6 zone, like %eth0, goes
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        elif ip in NAT64:
            ip = ipaddress.IPv4Address(int(ip) & 0xFFFF_FFFF)
        elif ip.is_site_local:
            return False
    return ip.is_global and not ip.is_multicast


async def check_host(address: str, resolve: Resolver) -> None:
    """`FeedProblem` `private_address` when the address's host is, or looks up to, any address
    that isn't public, before anything is sent to it. A host that can't be looked up is
    `unreachable`."""
    host = urlsplit(address).hostname or ""
    try:
        ipaddress.ip_address(host)
        found: Sequence[str] = [host]  # an address already: nothing to look up
    except ValueError:
        try:
            found = await resolve(host)
        except OSError:  # socket.gaierror is one: no such host
            raise FeedProblem("unreachable") from None
    if not found or not all(is_public(one) for one in found):
        raise FeedProblem("private_address")


# --- Reading one file ---------------------------------------------------------------------------


def make_client(transport: httpx2.AsyncBaseTransport | None = None) -> httpx2.AsyncClient:
    """The client the reader uses: our timeout, no redirects of its own (each is checked here)."""
    return httpx2.AsyncClient(
        timeout=httpx2.Timeout(TIMEOUT_SECONDS),
        headers=HEADERS,
        follow_redirects=False,
        transport=transport,
    )


async def fetch(
    client: httpx2.AsyncClient,
    address: str,
    *,
    seconds: float = TIMEOUT_SECONDS,
    max_bytes: int = MAX_BYTES,
    resolve: Resolver | None = None,
) -> bytes:
    """The file at an https address, in `seconds` at most, or `FeedProblem`. Each host is looked
    up first (`resolve`, the system's resolver when None) and refused unless it is public."""
    if not is_https(address):
        raise FeedProblem("not_https")
    try:
        async with asyncio.timeout(seconds):
            return await _get(client, address, max_bytes, resolve or resolve_host)
    except (TimeoutError, httpx2.TimeoutException):
        raise FeedProblem("too_slow") from None
    except httpx2.HTTPError:
        raise FeedProblem("unreachable") from None


async def _get(
    client: httpx2.AsyncClient, address: str, max_bytes: int, resolve: Resolver
) -> bytes:
    for _ in range(MAX_REDIRECTS + 1):
        await check_host(address, resolve)  # the first request and each redirect
        async with client.stream("GET", address) as response:
            if response.is_redirect:
                target = response.headers.get("location")
                if not target:
                    raise FeedProblem("refused", response.status_code)
                address = urljoin(address, target)
                if not is_https(address):
                    raise FeedProblem("not_https")
                continue
            if response.status_code != 200:
                raise FeedProblem("refused", response.status_code)
            declared = response.headers.get("content-length", "")
            if declared.isdigit() and int(declared) > max_bytes:
                raise FeedProblem("too_big")
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body += chunk
                if len(body) > max_bytes:
                    raise FeedProblem("too_big")
            return bytes(body)
    raise FeedProblem("too_many_redirects")


# --- Parsing ------------------------------------------------------------------------------------


class _PlainText(HTMLParser):
    """The words of a piece of HTML: no tags, no scripts or styles, entities turned to text."""

    SKIP: Final = frozenset({"script", "style", "template", "noscript"})
    BREAKS: Final = frozenset(
        {"br", "p", "div", "li", "ul", "ol", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"}
    )

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skipping = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self.SKIP:
            self.skipping += 1
        elif tag in self.BREAKS:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag in self.SKIP:
            self.skipping = max(0, self.skipping - 1)
        elif tag in self.BREAKS:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        if not self.skipping:
            self.parts.append(data)


def plain_text(value: str) -> str:
    """One line of plain text, with emails and phone numbers hidden."""
    parser = _PlainText()
    parser.feed(value)
    parser.close()
    return hide_contacts(" ".join("".join(parser.parts).split()))


def cut(text: str, limit: int) -> str:
    """At most `limit` characters, cut at a word where one is near, with "…" when cut."""
    if len(text) <= limit:
        return text
    head = text[: limit - 1]
    space = head.rfind(" ")
    if space >= limit * 0.6:
        head = head[:space]
    return head.rstrip(" ,;:-") + "…"


def clean_link(value: str | None) -> str | None:
    """A web link as we keep it: http or https with a host, no `utm_` parts and no `#` part. None
    when it isn't one."""
    if not value:
        return None
    text = value.strip()
    parts = urlsplit(text)
    if (
        parts.scheme.lower() not in ("http", "https")
        or not parts.hostname
        or parts.username is not None
        or any(character.isspace() for character in text)
    ):
        return None
    query = parts.query
    pairs = parse_qsl(query, keep_blank_values=True)
    if any(key.lower().startswith("utm_") for key, _ in pairs):
        query = urlencode([(key, val) for key, val in pairs if not key.lower().startswith("utm_")])
    link = urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path, query, ""))
    return link if len(link) <= ITEM_LINK_MAX else None


def when(value: str | None) -> datetime | None:
    """An item's date in UTC: RSS's RFC 822 dates, or Atom's and Dublin Core's ISO dates. A date
    with no zone is taken as UTC. None when it can't be read."""
    if not value or not value.strip():
        return None
    text = value.strip()
    moment: datetime | None = None
    try:
        moment = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError):
        try:
            moment = datetime.fromisoformat(text)
        except ValueError:
            return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    if not 1990 <= moment.year <= 2100:
        return None
    return moment.astimezone(UTC)


def _find(element: Element, *names: str) -> Element | None:
    for name in names:
        found = element.find(name)
        if found is not None:
            return found
    return None


def _words(element: Element | None) -> str:
    """The plain text of an element, whatever it holds: text, escaped HTML or XHTML."""
    if element is None:
        return ""
    return plain_text("".join(element.itertext()))


def _item(outlet: str, title: str, link: str | None, summary: str, date: str | None) -> NewsItem:
    return NewsItem(
        outlet=outlet,
        title=cut(title, ITEM_TITLE_MAX),
        link=cast(str, link),
        published_at=when(date),
        summary=cut(summary, ITEM_SUMMARY_MAX),
    )


def _rss_item(entry: Element, outlet: str, ns: str) -> NewsItem | None:
    title = _words(_find(entry, f"{ns}title"))
    link_element = _find(entry, f"{ns}link")
    link = clean_link(link_element.text if link_element is not None else None)
    if link is None:  # an RSS 2.0 guid can be the item's link
        guid = _find(entry, "guid")
        if guid is not None and guid.get("isPermaLink", "true").lower() != "false":
            link = clean_link(guid.text)
    if not title or link is None:
        return None
    summary = _words(_find(entry, f"{ns}description", f"{CONTENT}encoded"))
    date_element = _find(entry, "pubDate", f"{DUBLIN_CORE}date")
    date = date_element.text if date_element is not None else None
    return _item(outlet, title, link, summary, date)


def _atom_link(entry: Element) -> str | None:
    links = entry.findall(f"{ATOM}link")
    pages = [link for link in links if link.get("rel", "alternate") == "alternate"]
    for link in [*pages, *links]:
        found = clean_link(link.get("href"))
        if found is not None:
            return found
    return None


def _atom_entry(entry: Element, outlet: str) -> NewsItem | None:
    title = _words(_find(entry, f"{ATOM}title"))
    link = _atom_link(entry)
    if not title or link is None:
        return None
    summary = _words(_find(entry, f"{ATOM}summary", f"{ATOM}content"))
    date_element = _find(entry, f"{ATOM}published", f"{ATOM}updated")
    date = date_element.text if date_element is not None else None
    return _item(outlet, title, link, summary, date)


def parse(data: bytes, outlet: str) -> list[NewsItem]:
    """The items of an RSS or Atom file, each link once, or `FeedProblem("bad_file")`."""
    try:
        root = cast(Element, SafeXml.fromstring(data))
    except (ParseError, ValueError):  # defusedxml's refusals are ValueErrors
        raise FeedProblem("bad_file") from None
    atom = root.tag == f"{ATOM}feed"
    namespace = ""
    if atom:
        entries = root.findall(f"{ATOM}entry")
    elif root.tag == f"{RDF}RDF":  # RSS 1.0
        namespace = RSS1
        entries = root.findall(f"{RSS1}item")
    elif root.tag == "rss" and (channel := root.find("channel")) is not None:  # RSS 2.0
        entries = channel.findall("item")
    else:
        raise FeedProblem("bad_file")
    items: dict[str, NewsItem] = {}
    for entry in entries[:ITEMS_MAX]:
        item = _atom_entry(entry, outlet) if atom else _rss_item(entry, outlet, namespace)
        if item is not None and item.link not in items:
            items[item.link] = item
    return list(items.values())


# --- Reading every outlet that is on ------------------------------------------------------------


@dataclass(frozen=True)
class OutletRead:
    """How one outlet's read went."""

    outlet: str
    items: int = 0  # the items its file gave us
    new: int = 0  # of those, the ones saved for the first time
    problem: str | None = None  # why it was skipped (a key of PROBLEMS). None: it was read


@dataclass(frozen=True)
class ReadDone:
    outlets: tuple[OutletRead, ...]

    @property
    def new_items(self) -> int:
        return sum(read.new for read in self.outlets)

    @property
    def skipped(self) -> int:
        return sum(read.problem is not None for read in self.outlets)


async def _read_one(
    outlet: Outlet,
    client: httpx2.AsyncClient,
    sessions: async_sessionmaker[AsyncSession],
    now: datetime,
    seconds: float,
    max_bytes: int,
    resolve: Resolver | None,
) -> OutletRead:
    started = time.monotonic()
    items: list[NewsItem] = []
    try:
        data = await fetch(
            client, outlet.rss or "", seconds=seconds, max_bytes=max_bytes, resolve=resolve
        )
        items = await asyncio.to_thread(parse, data, outlet.id)  # off the event loop
        async with sessions.begin() as session:  # opened after the file is read
            new = await save_items(session, items, read_at=now)
            await mark_outlet_read(session, outlet.id, now)  # for Admin's list (T3-4)
    except FeedProblem as problem:
        log.warning(
            "newsletter_skipped",
            extra={
                "job": JOB_KEY,
                "outlet": outlet.id,
                "reason": problem.code,
                "status": problem.status,
                "words": problem.words,
            },
        )
        return OutletRead(outlet.id, problem=problem.code)
    except Exception as error:  # a fault of ours: this outlet only, and its type only
        log.warning(
            "newsletter_skipped",
            extra={
                "job": JOB_KEY,
                "outlet": outlet.id,
                "reason": "failed",
                "error": type(error).__name__,
                "words": PROBLEMS["failed"],
            },
        )
        return OutletRead(outlet.id, problem="failed")
    log.info(
        "newsletter_read",
        extra={
            "job": JOB_KEY,
            "outlet": outlet.id,
            "items": len(items),
            "new_items": new,
            "ms": int((time.monotonic() - started) * 1000),
        },
    )
    return OutletRead(outlet.id, items=len(items), new=new)


async def read_newsletters(
    outlets: Sequence[Outlet],
    *,
    sessions: async_sessionmaker[AsyncSession],
    client: httpx2.AsyncClient | None = None,
    now: datetime | None = None,
    seconds: float = TIMEOUT_SECONDS,
    max_bytes: int = MAX_BYTES,
    resolve: Resolver | None = None,
) -> ReadDone:
    """Reads each outlet that is on, one after the other, and keeps its new items. An outlet that
    is off is never asked. One that fails is skipped, with its line in the log. `resolve` looks
    each host up (the system's resolver when None)."""
    moment = now or datetime.now(UTC)
    own = client is None
    http = client or make_client()
    try:
        done = [
            await _read_one(outlet, http, sessions, moment, seconds, max_bytes, resolve)
            for outlet in outlets
            if outlet.on
        ]
    finally:
        if own:
            await http.aclose()
    result = ReadDone(tuple(done))
    log.info(
        "newsletters_read",
        extra={
            "job": JOB_KEY,
            "outlets": len(done),
            "skipped": result.skipped,
            "new_items": result.new_items,
        },
    )
    return result
