"""No call leaves the demo (PLAN-V39 T1-2, choice 8): the demo's app, started as its runner
starts it, on the test database.

The fixture does the runner's steps in the runner's order: the settings as given, the database
and its mark, the runner's own values, the block on outside hosts, the app with its stand-ins,
and the app's real start-up. Then the tests try each outside service, and a whole run.

**How the network is watched.** A recorder stands where Python's real socket functions are,
under the demo's block (`tests/demo/network.py`). Whatever the block let through for another host
would reach it and be written down. Each test ends with `left == []`: nothing left the demo. The
block's own list of what it refused shows that the calls were really tried.

Integration: the test database and the memory model. Every key here is made up.
"""

import threading
import uuid
from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime
from typing import Any
from urllib.parse import urlsplit

import anthropic
import httpx
import httpx2
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar import microsoft
from apps.calendar.deps import outlook_of_app
from apps.companies.live_voice import google_live
from core.abn import client as abn
from core.auth import admin
from core.browser.sites import Site
from core.browser.worker import BrowserError, BrowserWorker
from core.config import DEMO_OFF, EDITABLE_KEYS, get_settings
from core.coresignal import client as coresignal
from core.coresignal.errors import CoreSignalError
from core.coresignal.ledger import MemoryLedger
from core.db.engine import get_engine
from core.email import sender as email
from core.health.checks import claude_models
from core.hubspot import client as hubspot
from core.hubspot.connection import hubspot_provider
from core.prefs.models import Setting
from core.prefs.service import effective_settings
from core.signalhire import client as signalhire
from core.sources import service as sources
from core.sources.newsletters import read as newsletters
from demo import block, guard
from demo.app import build_app
from demo.block import Refusal
from demo.claude import DemoClaude
from tests.core.auth_world import FAST, GOOD
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.runs_fakes import wait_until_idle
from tests.demo.network import Recorder
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration

API = "/api/v1"
type Factory = async_sessionmaker[AsyncSession]
NEWS = "https://news.example.com/feed.xml"
SITE = Site(id="property_daily", name="Sample Site", hosts=frozenset({"www.example.com"}))


async def no_wait(seconds: float) -> None:
    """A client's pause between tries, without the wait."""


def host_of(address: str) -> str:
    return urlsplit(address).hostname or ""


@pytest.fixture
async def demo_app(
    recorder: Recorder,
    session_factory: Factory,
    server_env: Callable[..., None],
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[FastAPI]:
    """The demo's app, started. The test database stands in for `contour_demo` (the test set-up
    forces its name), and this computer's own Claude key is blanked, as the laptop's flag does."""
    monkeypatch.setattr(guard, "DATABASE", get_settings().postgres_db)
    # The server asks for everything the demo turns off, and for no sign-in. None of it holds.
    server_env(
        DEMO_MODE="true",
        ANTHROPIC_API_KEY="",
        AUTH_REQUIRED="false",
        PROPERTY_DAILY_ENABLED="true",
        LIVE_VOICE_OK="true",
        CONTACTS_ON_CLICK_OK="true",
        CORESIGNAL_ALERTS_ENABLED="true",
    )
    guard.require_settings(get_settings())
    async with session_factory() as db:
        assert (await guard.require_database(db)).new
        assert await guard.write_mark(db, datetime.now(UTC))
        await db.commit()
    server_env(**guard.RUNNER_ENV)
    block.install(lookups=[get_settings().postgres_host])
    await get_engine().dispose()  # no connection from another test's loop
    app = build_app(date.today(), delay_seconds=0)
    app.state.hasher = FAST  # cheap passwords, as the sign-in tests use
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
async def browser(demo_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=demo_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as client:
        yield client


async def sign_in(browser: httpx.AsyncClient, factory: Factory) -> None:
    async with factory() as db:
        await admin.create_admin(
            db,
            email="jo.sample@example.com",
            username="josample",
            name="Jo Sample",
            password=GOOD,
            now=datetime.now(UTC),
            hasher=FAST,
            role="platform_admin",
        )
    answer = await browser.post(f"{API}/auth/login", json={"login": "josample", "password": GOOD})
    assert answer.status_code == 200, answer.text


async def ok(browser: httpx.AsyncClient, method: str, path: str, **more: Any) -> Any:
    answer = await browser.request(method, f"{API}{path}", **more)
    assert answer.status_code < 300, answer.text
    return answer.json()


# --- The app as it starts ------------------------------------------------------------------------


async def test_the_demo_starts_with_sign_in_on_and_each_service_faked_or_off(
    demo_app: FastAPI, browser: httpx.AsyncClient, session_factory: Factory, recorder: Recorder
) -> None:
    settings = get_settings()
    assert (settings.demo_mode, settings.auth_required) == (True, True)
    assert [name for name in DEMO_OFF if getattr(settings, name) is not False] == []
    # Sign-in is on: nothing is served without a session.
    assert (await browser.get(f"{API}/runs")).status_code == 401
    await sign_in(browser, session_factory)
    assert (await browser.get(f"{API}/auth/me")).status_code == 200

    # Faked: Claude, HubSpot and Outlook.
    stand_in = demo_app.state.claude_provider()
    # The demo's own stand-in (call prep, pre-reads, the weekly report), in front of the
    # made-up Claude, which answers the rest.
    assert isinstance(stand_in, DemoClaude) and isinstance(stand_in.inner, FakeClaude)
    assert isinstance(hubspot_provider(demo_app)(), FakeHubSpot)
    outlook = outlook_of_app(demo_app, settings)
    assert outlook is demo_app.state.outlook
    # The real Calendar client, answered by the made-up Microsoft: its transport opens nothing.
    assert isinstance(outlook.client._http._transport, httpx2.MockTransport)
    status = await ok(browser, "GET", "/hubspot/status", params={"refresh": "true"})
    assert status["check"]["connected"] is True  # the made-up HubSpot answers the page

    # Off: no key, so no client is ever made.
    assert hubspot.get_hubspot(settings) is None
    assert signalhire.get_signalhire(settings) is None
    assert coresignal.get_coresignal(settings, ledger=MemoryLedger()) is None
    assert abn.get_abn_lookup(settings) is None
    with pytest.raises(google_live.GoogleUnavailable, match="no_key"):
        google_live.endpoint_for(settings)
    async with session_factory() as db:
        tools = await sources.availability(db, settings)
    assert [(tool.on, tool.ready) for tool in tools.values()] == [(False, False)] * len(tools)

    # Email: the log sender only.
    assert email.get_sender(settings) is email.log_sender()

    # Starting, signing in and looking tried nothing outside, and nothing left.
    assert block.refusals() == []
    assert recorder.left == []
    assert recorder.local > 0  # the recorder is in the path: this computer's own sockets pass it


# --- A whole run ---------------------------------------------------------------------------------


async def test_a_run_finishes_on_the_stand_in_and_reads_nothing_outside(
    demo_app: FastAPI, browser: httpx.AsyncClient, session_factory: Factory, recorder: Recorder
) -> None:
    # Someone saved "on" for every switch the Settings page holds that reads real pages.
    saved = sorted(set(DEMO_OFF) & set(EDITABLE_KEYS))
    assert len(saved) == 4
    async with session_factory() as db:
        db.add_all([Setting(key=name, value=True) for name in saved])
        await db.commit()
        in_use = await effective_settings(db)
    assert [name for name in saved if getattr(in_use, name) is not False] == []

    await sign_in(browser, session_factory)
    options = await ok(browser, "GET", "/lead-finder/run-options")
    defaults = options["defaults"]
    params = {key: defaults[key] for key in ("cities", "triggers", "since_days", "area")}
    params["target_companies"] = options["target_companies"]["default"]
    body = {"app": "lead_finder", "mode": "discovery", "params": params}
    run = await ok(
        browser, "POST", "/runs", json=body, headers={"Idempotency-Key": str(uuid.uuid4())}
    )
    await wait_until_idle(demo_app.state.run_manager, timeout=180)
    finished = await ok(browser, "GET", f"/runs/{run['id']}")
    assert finished["status"] == "done", finished
    assert finished["counts"]["researched"] > 0  # the stand-in for Claude answered
    leads = await ok(browser, "GET", "/lead-finder/leads", params={"run_id": run["id"]})
    assert leads["total"] > 0

    # The run, its research, its memory model and its HubSpot matching tried nothing outside.
    assert block.refusals() == []
    assert recorder.left == []
    assert "contour-browser" not in {thread.name for thread in threading.enumerate()}


# --- Each outside service, tried for real --------------------------------------------------------


async def test_each_outside_service_tried_for_real_is_refused_and_nothing_leaves(
    demo_app: FastAPI, recorder: Recorder
) -> None:
    """What would happen if a key ever got in, or a switch ever slipped: the real clients, with
    made-up keys, asked to make their real calls. Each fails in its own usual way, as if the
    service couldn't be reached, and nothing goes out."""
    tried: list[str] = []

    # Claude: the Anthropic client's own transport.
    with pytest.raises(anthropic.APIConnectionError):
        await claude_models("sk-ant-made-up-for-a-test")
    tried.append("api.anthropic.com")

    # HubSpot.
    async with hubspot.HttpHubSpot("pat-na1-made-up-for-a-test", pause=no_wait) as crm:
        with pytest.raises(hubspot.HubSpotError):
            await crm.account()
    tried.append(host_of(hubspot.BASE_URL))

    # Signal Hire.
    async with signalhire.HttpSignalHire("made-up-signal-hire-key", pause=no_wait) as people:
        with pytest.raises(signalhire.SignalHireError):
            await people.credits()
    tried.append(host_of(signalhire.BASE_URL))

    # Core Signal.
    ledger = MemoryLedger()
    async with coresignal.HttpCoreSignal(
        "made-up-core-signal-key", ledger=ledger, pause=no_wait
    ) as growth:
        with pytest.raises(CoreSignalError):
            await growth.check()
    tried.append(host_of(coresignal.BASE_URL))

    # ABN Lookup.
    register = abn.HttpAbnLookup("0f0f0f0f-1111-2222-3333-444444444444", pause=no_wait)
    try:
        with pytest.raises(abn.AbnLookupError):
            await register.search_names("Sample Logistics")
    finally:
        await register.aclose()
    tried.append(host_of(abn.BASE_URL))

    # Email: the real sender, if one were ever chosen.
    resend = email.ResendSender("re_made_up_for_a_test", "Demo <demo@example.com>", pause=no_wait)
    letter = email.Email(to=["jo.sample@example.com"], subject="A test", text="Made up.")
    with pytest.raises(email.EmailError):
        await resend.deliver(letter, "made-up-key-for-one-send")
    tried.append(host_of(email.RESEND_URL))

    # Microsoft: the real client with the runner's made-up values, past the stand-in.
    outlook = microsoft.get_microsoft(get_settings())
    assert outlook is not None
    try:
        with pytest.raises(microsoft.MicrosoftError):
            await outlook.refresh("made-up-refresh-token")
    finally:
        await outlook.aclose()
    tried.append(host_of(microsoft.AUTHORITY))

    # Gemini: live voice's WebSocket to Google.
    place = google_live.Endpoint(
        url=google_live.GEMINI_API_URL, key=SecretStr("made-up-gemini-key"), model="models/made-up"
    )
    with pytest.raises(google_live.GoogleUnavailable):
        await google_live.open_link(place, {"model": place.model}, seconds=5)
    tried.append(host_of(google_live.GEMINI_API_URL))

    # A newsletter's file: the reader's own fetch.
    async with newsletters.make_client() as reader:
        with pytest.raises(newsletters.FeedProblem) as problem:
            await newsletters.fetch(reader, NEWS)
    assert problem.value.code == "unreachable"
    tried.append(host_of(NEWS))

    # The tools' browser never starts.
    worker = BrowserWorker()
    with pytest.raises(BrowserError, match="demo mode"):
        await worker.open(SITE, "https://www.example.com/")
    assert "contour-browser" not in {thread.name for thread in threading.enumerate()}

    refused = {refusal.host for refusal in block.refusals()}
    assert sorted(set(tried) - refused) == []  # every one was really tried, and refused
    assert Refusal("request", "api.anthropic.com") in block.refusals()
    assert recorder.left == []
