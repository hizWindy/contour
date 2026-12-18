"""The demo's block on outside hosts (PLAN-V39 choice 8): no call leaves the demo.

The demo's runner switches this on before the app is built and before a sample is made. From
then on this process refuses every connection to a host that isn't this computer, in plain words.
It is the last guard, behind the others: the demo holds no key, Claude, HubSpot and Outlook are
stand-ins, and what reads real pages is switched off. If one of those ever slips, the call still
goes nowhere.

**Two levels.**

- **Python's sockets.** `socket.socket.connect`, `connect_ex`, `sendto` and `sendmsg` (where the
  system has it) refuse an address that isn't this computer's own (`localhost`, `127.0.0.1`,
  `::1`) or a local socket file. The name lookups (`socket.getaddrinfo`, `gethostbyname`,
  `gethostbyname_ex`, `gethostbyaddr`) refuse every other name, and `socket.getnameinfo` refuses
  to ask for another address's name, so no question about an outside host leaves either.
  Everything written in Python goes through these: the web clients, the WebSocket client that
  live voice uses, and `urllib`.
- **The web clients' own transport.** `httpx2`'s network transports (and classic `httpx`'s, where
  it is installed) refuse a request to another host before they open anything. The Anthropic
  client uses `httpx2` too. A stand-in's transport (a mock, or the app itself in a test) isn't a
  network transport, so it isn't touched.

**What it lets through.**

- **This computer:** the backend's own listener and the event loop's own socket pair.
- **The database's host, for a name lookup only.** psycopg looks the host up in Python and then
  connects through libpq, in C, which this block never sees. So the runner names the database's
  host (`install(lookups=...)`) and nothing else.

**What it can't see:** code that connects without Python's sockets. The database driver is one,
on purpose. A browser would be another, so the browser worker never starts in demo mode
(`core.browser.worker`). The memory model is read from the disk (`HF_HUB_OFFLINE`).

The event loop must be asyncio's selector loop (`WATCHED_LOOPS`): it connects through Python's
sockets. The backend runs on `core.runtime.loop_factory()`, which is. Windows' other loop
(Proactor) and uvloop connect in C, where this block can't see. `watched_loop` says whether the
running loop is one it can watch.

Every refusal is kept (`refusals()`), and written to the log with the host's name. Never a key:
a host's name is all that is read.
"""

import asyncio
import contextlib
import errno
import importlib
import ipaddress
import logging
import socket
import threading
from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any, Final, Literal

import httpx2

log = logging.getLogger(__name__)

WORDS: Final = "The demo site makes no call to an outside service."
KEPT: Final = 200  # the newest refusals kept in memory
type How = Literal["connect", "lookup", "request"]
# The lookups by name: the host is the first thing each is given.
NAME_LOOKUPS: Final = ("getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr")
ADDRESS_LOOKUP: Final = "getnameinfo"  # the other way round: an address's name
LOOKUPS: Final = (*NAME_LOOKUPS, ADDRESS_LOOKUP)
# `sendmsg` is not on every system (Windows has none): it is guarded where it is.
SOCKET_METHODS: Final = tuple(
    name for name in ("connect", "connect_ex", "sendto", "sendmsg") if hasattr(socket.socket, name)
)
# The event loops this block can watch, by class and never by where a class says it lives: only
# asyncio's selector loop connects, and sends, through Python's own sockets.
WATCHED_LOOPS: Final[tuple[type[asyncio.AbstractEventLoop], ...]] = (asyncio.SelectorEventLoop,)


@dataclass(frozen=True)
class Refusal:
    """One call the block stopped: how it was tried, and the host it was for."""

    how: How
    host: str


class OutsideCall:
    """Marks an error as this block's own refusal, whatever kind of error the caller expects."""


class ConnectRefused(ConnectionRefusedError, OutsideCall):
    """A socket was asked to reach another host."""


class LookupRefused(socket.gaierror, OutsideCall):
    """Another host's name was looked up."""


class RequestRefused(httpx2.ConnectError, OutsideCall):
    """A web request was for another host."""


@dataclass
class _Installed:
    lookups: frozenset[str]  # names that may be looked up besides this computer's own
    socket_methods: dict[str, Any]  # what `socket.socket` had under each name, or None
    lookup_functions: dict[str, Any]
    transports: list[tuple[Any, str, Any]]  # (class, method name, the method before)
    guards: list[tuple[Any, str, Any]]  # (owner, name, this block's own function there)
    refusals: deque[Refusal]


_installed: _Installed | None = None
_lock = threading.Lock()


# --- Which hosts ---------------------------------------------------------------------------------


def clean(host: object) -> str:
    """A host as plain text: no brackets, no zone, no closing dot, lower case."""
    if isinstance(host, bytes | bytearray):
        host = bytes(host).decode("ascii", "replace")
    name = str(host).strip().lower()
    return name.strip("[]").split("%", 1)[0].rstrip(".")


def is_local(host: object) -> bool:
    """This computer: `localhost`, or one of its loopback addresses."""
    name = clean(host)
    if name == "localhost":
        return True
    try:
        address = ipaddress.ip_address(name)
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        return address.ipv4_mapped.is_loopback
    return address.is_loopback


def _may_look_up(host: object, lookups: frozenset[str]) -> bool:
    if host is None or host in ("", b""):
        return True  # no host: a listener asking for its own addresses
    name = clean(host)
    if is_local(name) or name in lookups:
        return True
    try:
        return ipaddress.ip_address(name).is_unspecified  # 0.0.0.0 and ::, for a listener
    except ValueError:
        return False


def _host_of(address: object) -> str | None:
    """The host in a socket address, or None when it has none (a local socket file)."""
    if isinstance(address, tuple) and address:
        return clean(address[0])
    return None


# --- Refusing ------------------------------------------------------------------------------------


def _note(how: How, host: str) -> None:
    state = _installed
    if state is not None:
        with _lock:
            state.refusals.append(Refusal(how, host))
    log.warning("demo_outside_call_refused", extra={"how": how, "host": host})


def _check_address(sock: socket.socket, address: object) -> None:
    if sock.family == getattr(socket, "AF_UNIX", None):
        return  # a socket file on this computer
    host = _host_of(address)
    if host is not None and sock.family in (socket.AF_INET, socket.AF_INET6) and is_local(host):
        return
    named = host or "another kind of address"
    _note("connect", named)
    raise ConnectRefused(errno.ECONNREFUSED, f"{WORDS} Refused: a connection to {named}.")


def _check_lookup(host: object) -> None:
    state = _installed
    if state is None or _may_look_up(host, state.lookups):
        return
    named = clean(host)
    _note("lookup", named)
    raise LookupRefused(socket.EAI_NONAME, f"{WORDS} Refused: looking up {named}.")


def _check_address_lookup(address: object) -> None:
    """An address's name may be asked for only when the address is this computer's own."""
    host = _host_of(address)
    if _installed is None or (host is not None and is_local(host)):
        return
    named = host or "another kind of address"
    _note("lookup", named)
    raise LookupRefused(socket.EAI_NONAME, f"{WORDS} Refused: looking up {named}.")


def _check_request(host: str, error: Callable[[str], Exception]) -> None:
    if is_local(host):
        return
    named = clean(host)
    _note("request", named)
    raise error(f"{WORDS} Refused: a request to {named}.")


# --- Switching it on -----------------------------------------------------------------------------


def _guard_socket_method(name: str, before: Any) -> Any:
    if name == "sendto":

        def sendto(self: socket.socket, data: Any, *rest: Any) -> Any:
            _check_address(self, rest[-1] if rest else None)  # the address is the last one
            return before(self, data, *rest)

        return sendto

    if name == "sendmsg":

        def sendmsg(self: socket.socket, buffers: Any, *rest: Any) -> Any:
            # (buffers, ancdata, flags, address): with no address the socket is already
            # connected, and `connect` checked where to.
            if len(rest) >= 3 and rest[2] is not None:
                _check_address(self, rest[2])
            return before(self, buffers, *rest)

        return sendmsg

    def connect(self: socket.socket, address: Any) -> Any:
        _check_address(self, address)
        return before(self, address)

    connect.__name__ = name
    return connect


def _guard_lookup(before: Any) -> Any:
    def lookup(host: Any, *rest: Any, **named: Any) -> Any:
        _check_lookup(host)
        return before(host, *rest, **named)

    lookup.__name__ = before.__name__
    return lookup


def _guard_address_lookup(before: Any) -> Any:
    """`socket.getnameinfo(address, flags)`: asking for an address's name is a question to a name
    server. Asked for the number only (`NI_NUMERICHOST`), nothing leaves, so that goes through."""

    def getnameinfo(address: Any, flags: Any, *rest: Any) -> Any:
        numbers_only = isinstance(flags, int) and bool(flags & socket.NI_NUMERICHOST)
        if not numbers_only:
            _check_address_lookup(address)
        return before(address, flags, *rest)

    return getnameinfo


def _guard_transports(library: Any) -> list[tuple[Any, str, Any]]:
    """The network transports of `httpx2`, or of classic `httpx`: both have the same two."""

    def error(request: Any) -> Callable[[str], Exception]:
        if library is httpx2:
            return lambda words: RequestRefused(words, request=request)
        return lambda words: library.ConnectError(words, request=request)

    before_async = library.AsyncHTTPTransport.handle_async_request
    before_sync = library.HTTPTransport.handle_request

    async def handle_async_request(self: Any, request: Any) -> Any:
        _check_request(request.url.host, error(request))
        return await before_async(self, request)

    def handle_request(self: Any, request: Any) -> Any:
        _check_request(request.url.host, error(request))
        return before_sync(self, request)

    library.AsyncHTTPTransport.handle_async_request = handle_async_request
    library.HTTPTransport.handle_request = handle_request
    return [
        (library.AsyncHTTPTransport, "handle_async_request", before_async),
        (library.HTTPTransport, "handle_request", before_sync),
    ]


def _classic_httpx() -> Any | None:
    """Classic `httpx`, where it is installed (the tests use it; live's image doesn't hold it)."""
    try:
        return importlib.import_module("httpx")
    except ModuleNotFoundError:
        return None


def install(lookups: Iterable[str] = ()) -> None:
    """Switches the block on for this process. `lookups`: the hosts whose names may still be
    looked up, which is the database's host and nothing else. Calling it again only replaces
    that list."""
    global _installed
    names = frozenset(clean(name) for name in lookups if clean(name))
    with _lock:
        if _installed is not None:
            _installed.lookups = names
            return
        socket_methods: dict[str, Any] = {}
        for name in SOCKET_METHODS:
            socket_methods[name] = vars(socket.socket).get(name)  # None: it comes from C
            setattr(socket.socket, name, _guard_socket_method(name, getattr(socket.socket, name)))
        lookup_functions: dict[str, Any] = {}
        for name in LOOKUPS:
            lookup_functions[name] = getattr(socket, name)
            guard = _guard_address_lookup if name == ADDRESS_LOOKUP else _guard_lookup
            setattr(socket, name, guard(lookup_functions[name]))
        transports = _guard_transports(httpx2)
        classic = _classic_httpx()
        if classic is not None:
            transports += _guard_transports(classic)
        guards = [
            *((socket.socket, name, vars(socket.socket)[name]) for name in SOCKET_METHODS),
            *((socket, name, getattr(socket, name)) for name in LOOKUPS),
            *((owner, name, vars(owner)[name]) for owner, name, _ in transports),
        ]
        _installed = _Installed(
            lookups=names,
            socket_methods=socket_methods,
            lookup_functions=lookup_functions,
            transports=transports,
            guards=guards,
            refusals=deque(maxlen=KEPT),
        )
    log.info("demo_block_on", extra={"lookups": len(names)})


def uninstall() -> None:
    """Puts everything back as it was. For the tests: the demo itself never switches it off."""
    global _installed
    with _lock:
        state, _installed = _installed, None
        if state is None:
            return
        for name, before in state.socket_methods.items():
            if before is None:
                with contextlib.suppress(AttributeError):
                    delattr(socket.socket, name)
            else:
                setattr(socket.socket, name, before)
        for name, function in state.lookup_functions.items():
            setattr(socket, name, function)
        for owner, name, method in state.transports:
            setattr(owner, name, method)


def installed() -> bool:
    """True while the block is on, with each of its guards still in its place: nothing has put
    another function over one since."""
    state = _installed
    if state is None:
        return False
    return all(vars(owner).get(name) is guard for owner, name, guard in state.guards)


def refusals() -> list[Refusal]:
    """The newest calls the block stopped, oldest first."""
    state = _installed
    if state is None:
        return []
    with _lock:
        return list(state.refusals)


def watched_loop() -> bool:
    """Whether the running event loop is one of `WATCHED_LOOPS`: asyncio's selector loop, which
    connects through Python's sockets. Every other loop connects in C, where this block can't
    see: Windows' Proactor loop (asyncio's own too), uvloop, or a class made from the selector
    loop that may connect its own way."""
    return type(asyncio.get_running_loop()) in WATCHED_LOOPS
