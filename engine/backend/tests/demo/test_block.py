"""The demo's block on outside hosts, by itself (PLAN-V39 T1-2, choice 8). No database here.

On, this process refuses every connection, name lookup and web request for a host that isn't
this computer, and still talks to itself. A recorder under the block shows that nothing got past
it. Off again, everything is as it was. The demo's app is built only while it is on, the browser
never starts in demo mode, and the client's export is never opened.
"""

import asyncio
import socket
import sys
import threading
import urllib.error
import urllib.request
from collections.abc import Callable
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import httpx2
import pytest

from core.api.app import create_app
from core.browser.sites import Site
from core.browser.worker import BrowserError, BrowserWorker
from core.config import get_settings
from core.demo import DemoRefused
from core.runtime import loop_factory
from demo import block, guard
from demo.app import build_app
from demo.block import Refusal
from tests.demo.network import Recorder
from tests.e2e import samples as shared_samples
from tests.e2e import serve as fake_backend

OUTSIDE = "outside.example.com"
OUTSIDE_ADDRESS = "192.0.2.1"  # an address kept for examples: it belongs to nobody (RFC 5737)
DATABASE_HOST = "db.example.com"


LOCAL_HOSTS = (
    "localhost",
    "LOCALHOST",
    "localhost.",
    "127.0.0.1",
    "127.8.9.10",
    "::1",
    "[::1]",
    "::ffff:127.0.0.1",
    b"127.0.0.1",
)
OTHER_HOSTS = (
    "example.com",
    "localhost.example.com",
    "notlocalhost",
    "10.0.0.5",
    "192.168.1.10",
    "169.254.169.254",
    "0.0.0.0",
    "::",
    "::ffff:10.0.0.5",
    OUTSIDE_ADDRESS,
    "",
    "127.0.0.1.nip.io",
)


@pytest.mark.parametrize("host", LOCAL_HOSTS)
def test_this_computer_is_local(host: object) -> None:
    assert block.is_local(host)


@pytest.mark.parametrize("host", OTHER_HOSTS)
def test_every_other_host_is_not(host: str) -> None:
    """A private address on the network, the cloud's own address and a name that only looks
    local are all another computer."""
    assert not block.is_local(host)


def test_off_nothing_is_changed_and_on_then_off_puts_everything_back() -> None:
    before = {
        **{name: vars(socket.socket).get(name) for name in block.SOCKET_METHODS},
        **{name: getattr(socket, name) for name in block.LOOKUPS},
        "httpx2": httpx2.AsyncHTTPTransport.handle_async_request,
        "httpx2 sync": httpx2.HTTPTransport.handle_request,
        "httpx": httpx.AsyncHTTPTransport.handle_async_request,
        "httpx sync": httpx.HTTPTransport.handle_request,
    }

    def now() -> dict[str, Any]:
        return {
            **{name: vars(socket.socket).get(name) for name in block.SOCKET_METHODS},
            **{name: getattr(socket, name) for name in block.LOOKUPS},
            "httpx2": httpx2.AsyncHTTPTransport.handle_async_request,
            "httpx2 sync": httpx2.HTTPTransport.handle_request,
            "httpx": httpx.AsyncHTTPTransport.handle_async_request,
            "httpx sync": httpx.HTTPTransport.handle_request,
        }

    assert not block.installed()
    assert block.refusals() == []
    block.install()
    assert block.installed()
    assert [name for name, value in now().items() if value is before[name]] == []
    block.install(lookups=[DATABASE_HOST])  # a second call changes the list and nothing else
    assert block.installed()
    block.uninstall()
    assert not block.installed()
    assert now() == before
    block.uninstall()  # twice is fine


def test_a_function_put_over_one_of_its_guards_means_it_is_not_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    block.install()
    assert block.installed()
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [])
    assert not block.installed()
    monkeypatch.undo()
    assert block.installed()


def test_a_socket_to_another_host_is_refused_and_nothing_reaches_the_network(
    recorder: Recorder,
) -> None:
    block.install()
    for address in ((OUTSIDE, 443), (OUTSIDE_ADDRESS, 443), ("10.0.0.5", 5432)):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            with pytest.raises(block.ConnectRefused, match="no call to an outside service"):
                sock.connect(address)
            with pytest.raises(ConnectionRefusedError):
                sock.connect_ex(address)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        with pytest.raises(block.ConnectRefused):
            sock.sendto(b"hello", (OUTSIDE_ADDRESS, 53))
        with pytest.raises(block.ConnectRefused):
            sock.sendto(b"hello", 0, (OUTSIDE_ADDRESS, 53))
    with pytest.raises(OSError, match="no call to an outside service"):
        socket.create_connection((OUTSIDE, 443), timeout=2)
    assert recorder.left == []
    assert Refusal("connect", OUTSIDE_ADDRESS) in block.refusals()
    assert Refusal("lookup", OUTSIDE) in block.refusals()  # create_connection looks it up first


def test_a_message_sent_to_another_hosts_address_is_refused() -> None:
    """`sendmsg` can name an address on a socket that never connected, like `sendto`. Windows
    has no `sendmsg`, so the guard itself is tried here, on any system."""
    passed_on: list[tuple[Any, ...]] = []

    def before(sock: socket.socket, buffers: Any, *rest: Any) -> int:
        passed_on.append(rest)
        return 5

    guarded = block._guard_socket_method("sendmsg", before)
    block.install()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        for address in ((OUTSIDE_ADDRESS, 53), (OUTSIDE, 53), ("10.0.0.5", 53)):
            with pytest.raises(block.ConnectRefused, match="no call to an outside service"):
                guarded(sock, [b"hello"], [], 0, address)
        assert passed_on == []
        # This computer, and a socket that is already connected (no address), go through.
        assert guarded(sock, [b"hello"], [], 0, ("127.0.0.1", 9)) == 5
        assert guarded(sock, [b"hello"]) == 5
        assert guarded(sock, [b"hello"], [], 0) == 5
        assert guarded(sock, [b"hello"], [], 0, None) == 5
    assert passed_on == [([], 0, ("127.0.0.1", 9)), (), ([], 0), ([], 0, None)]
    assert Refusal("connect", OUTSIDE_ADDRESS) in block.refusals()
    assert ("sendmsg" in block.SOCKET_METHODS) == hasattr(socket.socket, "sendmsg")


@pytest.mark.skipif(not hasattr(socket.socket, "sendmsg"), reason="this system has no sendmsg")
def test_the_systems_own_sendmsg_is_guarded_where_it_has_one(recorder: Recorder) -> None:
    block.install()
    with (
        socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock,
        pytest.raises(block.ConnectRefused),
    ):
        sendmsg: Any = getattr(sock, "sendmsg")  # noqa: B009 - not on every system
        sendmsg([b"hello"], [], 0, (OUTSIDE_ADDRESS, 53))
    assert recorder.left == []
    assert Refusal("connect", OUTSIDE_ADDRESS) in block.refusals()


def test_asking_for_another_addresss_name_is_refused(recorder: Recorder) -> None:
    """`getnameinfo` asks a name server whose address this is: a question about an outside host.
    Asked for the number only, nothing leaves, so that still answers."""
    block.install(lookups=[DATABASE_HOST])
    for address in ((OUTSIDE_ADDRESS, 443), ("10.0.0.5", 5432), ("0.0.0.0", 80), ("::", 80, 0, 0)):
        with pytest.raises(block.LookupRefused, match="no call to an outside service"):
            socket.getnameinfo(address, 0)
        with pytest.raises(socket.gaierror):
            socket.getnameinfo(address, socket.NI_NUMERICSERV)
    assert recorder.left == []
    assert Refusal("lookup", OUTSIDE_ADDRESS) in block.refusals()
    numbers = socket.NI_NUMERICHOST | socket.NI_NUMERICSERV
    assert socket.getnameinfo((OUTSIDE_ADDRESS, 443), numbers) == (OUTSIDE_ADDRESS, "443")
    assert socket.getnameinfo(("127.0.0.1", 80), socket.NI_NUMERICSERV)[1] == "80"
    assert recorder.left == []
    assert recorder.local >= 1  # the recorder saw this computer's: it is in the path


def test_looking_up_another_hosts_name_is_refused_but_the_databases_is_not(
    recorder: Recorder, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[str] = []
    real = socket.getaddrinfo

    def stand_in(host: Any, *args: Any, **named: Any) -> Any:
        """The resolver, for the database's made-up name only (the recorder is above it)."""
        asked.append(str(host))
        return real("127.0.0.1", *args, **named)

    block.install(lookups=[f" {DATABASE_HOST.upper()}. "])
    for lookup in (socket.gethostbyname, socket.gethostbyname_ex, socket.gethostbyaddr):
        with pytest.raises(block.LookupRefused):
            lookup(OUTSIDE)
    with pytest.raises(socket.gaierror, match="no call to an outside service"):
        socket.getaddrinfo(OUTSIDE, 443)
    with pytest.raises(block.LookupRefused):
        socket.getaddrinfo(f"other.{DATABASE_HOST}", 5432)
    assert recorder.left == []
    assert asked == []
    # This computer, a listener's own addresses, and the database's host go through.
    assert socket.getaddrinfo("localhost", 80)
    assert socket.getaddrinfo(None, 80, flags=socket.AI_PASSIVE)
    assert socket.getaddrinfo("0.0.0.0", 80)
    assert recorder.local >= 3
    block.uninstall()
    monkeypatch.setattr(socket, "getaddrinfo", stand_in)  # under the block, as the system's is
    block.install(lookups=[DATABASE_HOST])
    assert socket.getaddrinfo(DATABASE_HOST, 5432)
    assert asked == [DATABASE_HOST]
    # Its name may be looked up. A Python socket to it is still refused: the driver connects
    # through its own library.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock, pytest.raises(OSError):
        sock.connect((DATABASE_HOST, 5432))


async def test_a_web_request_to_another_host_is_refused_by_both_web_clients(
    recorder: Recorder,
) -> None:
    block.install()
    async with httpx2.AsyncClient(timeout=2) as client:
        with pytest.raises(block.RequestRefused, match="no call to an outside service"):
            await client.get(f"https://{OUTSIDE}/feed.xml")
        with pytest.raises(httpx2.ConnectError):
            await client.post(f"http://{OUTSIDE_ADDRESS}/hook", json={"made": "up"})
    async with httpx.AsyncClient(timeout=2) as classic:
        with pytest.raises(httpx.ConnectError, match="no call to an outside service"):
            await classic.get(f"https://{OUTSIDE}/")
    assert recorder.left == []
    seen = block.refusals()
    assert seen.count(Refusal("request", OUTSIDE)) == 2
    assert Refusal("request", OUTSIDE_ADDRESS) in seen


def test_a_blocking_web_request_is_refused_too(recorder: Recorder) -> None:
    block.install()
    with httpx2.Client(timeout=2) as client, pytest.raises(block.RequestRefused):
        client.get(f"https://{OUTSIDE}/")
    with httpx.Client(timeout=2) as classic, pytest.raises(httpx.ConnectError):
        classic.get(f"https://{OUTSIDE}/")
    with pytest.raises(urllib.error.URLError):
        urllib.request.urlopen(f"https://{OUTSIDE}/", timeout=2)
    assert recorder.left == []
    seen = block.refusals()
    assert seen.count(Refusal("request", OUTSIDE)) == 2
    assert Refusal("lookup", OUTSIDE) in seen  # urllib has no transport of ours: its lookup


async def test_a_stand_ins_transport_is_not_a_network_one(recorder: Recorder) -> None:
    """A mock, or the app itself in a test, answers for any host: nothing is opened."""
    block.install()
    answer = httpx2.MockTransport(lambda request: httpx2.Response(200, text="made up"))
    async with httpx2.AsyncClient(transport=answer) as client:
        assert (await client.get(f"https://{OUTSIDE}/")).text == "made up"
    assert block.refusals() == []
    assert recorder.left == []


async def test_this_computer_still_talks_to_itself(recorder: Recorder) -> None:
    block.install()

    async def answer(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        await reader.readuntil(b"\r\n\r\n")
        writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nlocal")
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(answer, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    try:
        async with httpx2.AsyncClient(timeout=5) as client:
            assert (await client.get(f"http://127.0.0.1:{port}/")).text == "local"
            assert (await client.get(f"http://localhost:{port}/")).text == "local"
    finally:
        server.close()
        await server.wait_closed()
    assert block.refusals() == []
    assert recorder.left == []
    assert recorder.local >= 2  # the recorder saw them: it is in the path
    assert block.watched_loop()


async def _watched() -> bool:
    return block.watched_loop()


def test_only_asyncios_selector_loop_is_one_the_block_can_watch() -> None:
    """PLAN-V39 T4-3: the loops are named, by class. Where a class says it lives decides
    nothing: Windows' Proactor loop lives in asyncio too, and connects in C."""

    class Other(asyncio.SelectorEventLoop):
        """A loop made from asyncio's own, which may connect its own way."""

    Other.__module__ = "asyncio.made_up"
    assert list(block.WATCHED_LOOPS) == [asyncio.SelectorEventLoop]
    assert asyncio.run(_watched(), loop_factory=asyncio.SelectorEventLoop)
    assert not asyncio.run(_watched(), loop_factory=Other)

    async def start() -> None:
        guard.require_wired(SimpleNamespace(state=SimpleNamespace()))

    block.install()
    with pytest.raises(DemoRefused, match="only asyncio's selector loop"):
        asyncio.run(start(), loop_factory=Other)
    with pytest.raises(DemoRefused, match="doesn't hold its stand-ins"):  # the next check
        asyncio.run(start(), loop_factory=asyncio.SelectorEventLoop)


@pytest.mark.skipif(sys.platform != "win32", reason="the Proactor loop is Windows' own")
def test_windows_other_loop_is_not_one_the_block_can_watch() -> None:
    proactor: Any = getattr(asyncio, "ProactorEventLoop")  # noqa: B009 - not on every system
    assert proactor.__module__.startswith("asyncio.")
    assert not asyncio.run(_watched(), loop_factory=proactor)


def test_the_backends_own_loop_is_one_the_block_can_watch() -> None:
    assert asyncio.run(_watched(), loop_factory=loop_factory())


def test_the_recorder_itself_stops_and_notes_what_reaches_it(recorder: Recorder) -> None:
    """Without the block on top, a call for another host reaches the recorder: it is noted and
    goes no further. So an empty list in the other tests means the block stopped it first."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock, pytest.raises(OSError):
        sock.connect((OUTSIDE_ADDRESS, 443))
    with pytest.raises(OSError):
        socket.getaddrinfo(OUTSIDE, 443)
    assert recorder.left == [("connect", OUTSIDE_ADDRESS), ("getaddrinfo", OUTSIDE)]


# --- The app is built and started only behind the block ------------------------------------------


def passed(monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]) -> None:
    """The demo's settings and database have passed, as the runner's checks leave them."""
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, ANTHROPIC_API_KEY="")
    guard.require_settings(get_settings())
    monkeypatch.setattr(guard._runner, "database_passed", True)  # `write_mark` sets it
    server_env(**guard.RUNNER_ENV)


def test_the_demos_app_is_not_built_without_the_block(
    monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]
) -> None:
    passed(monkeypatch, server_env)
    with pytest.raises(DemoRefused, match="block on outside hosts isn't on"), guard.building():
        create_app()
    with pytest.raises(DemoRefused, match="block on outside hosts isn't on"):
        build_app(date.today())
    block.install()
    app = build_app(date.today())
    for name in guard.STAND_INS:
        assert getattr(app.state, name) is not None


async def test_the_demos_app_starts_only_wired_and_behind_the_block(
    monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]
) -> None:
    passed(monkeypatch, server_env)
    block.install()
    with guard.building():
        bare = create_app()  # built by the runner, but never given its stand-ins
    with pytest.raises(DemoRefused, match="doesn't hold its stand-ins"):
        async with bare.router.lifespan_context(bare):
            pass
    wired = build_app(date.today())
    guard.require_wired(wired)
    block.uninstall()
    with pytest.raises(DemoRefused, match="block on outside hosts isn't on"):
        async with wired.router.lifespan_context(wired):
            pass


async def test_live_starts_with_no_look_at_the_demos_checks() -> None:
    """Off, the start-up asks nothing of the demo: no block, no stand-ins."""
    assert get_settings().demo_mode is False
    from core import demo as core_demo

    core_demo.app_may_start(create_app(), get_settings())


# --- The browser, and the export -----------------------------------------------------------------

SITE = Site(id="property_daily", name="Sample Site", hosts=frozenset({"www.example.com"}))


async def test_in_demo_mode_the_browser_never_starts(server_env: Callable[..., None]) -> None:
    server_env(DEMO_MODE="true")
    worker = BrowserWorker()
    with pytest.raises(BrowserError, match="demo mode"):
        await worker.open(SITE, "https://www.example.com/")
    with pytest.raises(BrowserError, match="demo mode"):
        await worker.fill_and_submit(SITE, "https://www.example.com/", {"#name": "x"}, "#go")
    with pytest.raises(BrowserError, match="demo mode"):
        await worker.save_signed_in(SITE)
    assert worker.running is False
    assert worker._thread is None  # no thread for a browser was made
    assert "contour-browser" not in {thread.name for thread in threading.enumerate()}
    await worker.close()


async def test_in_demo_mode_the_export_is_never_opened(
    monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None], tmp_path: Path
) -> None:
    """Choice 9. The fake backend loads the export when it is on the computer. The demo never
    does, even when it is there and even when a caller forgets to say so."""
    from core.hubspot import importer

    there = tmp_path / "COMPANIES.xlsx"
    there.write_bytes(b"not a real export")
    opened: list[object] = []

    class Empty:
        companies: tuple[()] = ()
        offices: tuple[()] = ()
        deals: tuple[()] = ()

    def read_export(source: object) -> Empty:
        opened.append(source)
        return Empty()

    monkeypatch.setattr(fake_backend, "EXPORT", there)
    monkeypatch.setattr(importer, "read_export", read_export)
    # Off, the fake backend is as it was: the export is read when it is there.
    assert fake_backend.export_file() == there
    fake_backend.fake_hubspot()
    assert opened == [there]
    opened.clear()
    fake_backend.fake_hubspot(export=False)
    assert opened == []
    # In demo mode it is never read, asked for or not.
    server_env(DEMO_MODE="true")
    assert fake_backend.export_file() is None
    hubspot = fake_backend.fake_hubspot()
    assert opened == []
    assert (await fake_backend.load_hubspot()).startswith("No HubSpot export")
    assert opened == []
    # Its made-up companies are still there.
    assert {name for _, name in shared_samples.SAMPLE_COMPANIES} <= {
        company.properties["name"] for company in hubspot.companies.values()
    }
