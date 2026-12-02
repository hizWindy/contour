"""Core Signal's change alerts, built but off (PLAN-V30 T2-5, choice 17).

Plan's Done when: a wrong secret gets 404 and saves nothing; a right one saves the event; a big
change makes "Jump on this now"; nothing subscribes while the switch is off. Also: with the alerts
off every call is a 404; the route needs no session (the secret is its check); the body is capped
and read as untrusted; and the secret never reaches a log.

No key, no Core Signal: a fake answers. Made-up companies only. The readers are fast; the route
and the store need the database (`integration`).
"""

import json
import logging
from datetime import date, timedelta
from typing import Any

import httpx
import httpx2
import pytest
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.api import coresignal as coresignal_api
from core.config import Settings
from core.coresignal.alerts import (
    MAX_BODY_BYTES,
    RENEW_DAYS,
    AlertsUnreadable,
    alerts_address,
    alerts_open,
    laid_over,
    read_alerts,
    secret_matches,
    subscribe_due,
    subscribe_tracked,
    usable_secret,
)
from core.coresignal.changes import recent_moves
from core.coresignal.client import (
    SUBSCRIBE_KEYS,
    SUBSCRIBE_PATH,
    WATCHED_FIELDS,
    HttpCoreSignal,
    Pace,
)
from core.coresignal.growth import save_snapshot
from core.coresignal.ledger import MemoryLedger
from core.coresignal.models import CoreSignalCall, CoreSignalChange
from core.coresignal.moves import moves_between
from core.coresignal.record import read_record
from core.coresignal.tracked import TrackedCompany
from core.coresignal.tracking import Tracker
from core.logs import REDACTED, JsonFormatter
from tests.core.auth_world import START, World
from tests.core.coresignal_fake import KEY, FakeCoreSignal, FakeCoreSignalServer, Ticks

db = pytest.mark.integration
Factory = async_sessionmaker[AsyncSession]

SECRET = "sample-alerts-secret-0123456789-abcdefghijklmnop"  # made up, 48 characters
WRONG = "sample-alerts-secret-0123456789-abcdefghijklmnoq"
ROUTE = "/api/v1/coresignal/changes"
PUBLIC = "https://hq.example.com"
FREIGHT, FREIGHT_ID = "samplefreight.com.au", 7001


def alerts_settings(**values: Any) -> Settings:
    base: dict[str, Any] = {
        "coresignal_alerts_enabled": True,
        "coresignal_alerts_secret": SECRET,
        "public_origin": PUBLIC,
    }
    return Settings(_env_file=None, **(base | values))


def freight(headcount: int, **more: Any) -> dict[str, Any]:
    """Sample Freight Pty Ltd as Core Signal's record has it."""
    return {
        "id": FREIGHT_ID,
        "company_name": "Sample Freight Pty Ltd",
        "website_domain": FREIGHT,
        "hq_city": "Sydney",
        "employees_count": headcount,
        "company_locations_full": [{"city": "Sydney", "country": "Australia"}],
        **more,
    }


ALERT = {
    "company_id": FREIGHT_ID,
    "changed_fields": ["key_executive_arrivals", "employees_count", "a_field_we_dont_know"],
    "data": {
        "employees_count": 240,
        "key_executive_arrivals": [
            {
                "member_position_title": "Chief Operating Officer",
                "arrival_date": "2026-10-28",
                "member_full_name": "Jo Sample",
                "member_professional_network_url": "https://network.example/jo-sample",
                "member_email": "jo@samplefreight.example",
            }
        ],
        "description": "Call Jo Sample on 0400 000 000",
    },
}


# --- Fast: the secret and the reader -----------------------------------------------------------


def test_the_alerts_are_off_and_a_weak_secret_opens_nothing() -> None:
    assert not Settings(_env_file=None).coresignal_alerts_enabled  # off by default
    off = Settings(_env_file=None, coresignal_alerts_secret=SECRET)
    assert not alerts_open(off) and not secret_matches(SECRET, off)
    assert alerts_address(off) is None
    for weak in ("short", "x" * 31, "has a space" + "x" * 30, "slash/" + "x" * 30, "x" * 201):
        settings = alerts_settings(coresignal_alerts_secret=weak)
        assert usable_secret(settings) is None and not alerts_open(settings)
        assert not secret_matches(weak, settings)
    assert Settings(_env_file=None, coresignal_alerts_secret="  ").coresignal_alerts_secret is None


def test_the_switch_turns_on_only_with_the_exact_text_true(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CORESIGNAL_ALERTS_ENABLED", "true")
    assert Settings(_env_file=None).coresignal_alerts_enabled is True
    for stray in ("1", "yes", "on"):
        monkeypatch.setenv("CORESIGNAL_ALERTS_ENABLED", stray)
        with pytest.raises(ValidationError):
            Settings(_env_file=None)


def test_a_settings_error_never_repeats_the_secret() -> None:
    """Its shape is checked where it is used, so no settings error can quote it."""
    weak = Settings(_env_file=None, coresignal_alerts_secret="weak secret")
    assert weak.coresignal_alerts_secret is not None and usable_secret(weak) is None
    assert "weak secret" not in repr(weak)


def test_only_the_right_secret_matches_and_the_address_holds_it() -> None:
    on = alerts_settings()
    assert alerts_open(on) and usable_secret(on) == SECRET
    assert secret_matches(SECRET, on)
    assert not secret_matches(WRONG, on) and not secret_matches("", on)
    assert not secret_matches(SECRET[:-1], on)
    assert alerts_address(on) == f"{PUBLIC}{ROUTE}/{SECRET}"
    assert alerts_address(alerts_settings(public_origin=None)) is None  # a laptop: no address


def test_an_alert_keeps_only_company_numbers_and_the_fields_we_know() -> None:
    (alert,) = read_alerts(json.dumps(ALERT).encode())
    assert alert.coresignal_id == FREIGHT_ID
    assert alert.changed == ("employees_count", "key_executive_arrivals")  # in the watched order
    assert alert.record.headcount_now == 240
    assert [(move.title, move.on) for move in alert.record.leaders_joined] == [
        ("Chief Operating Officer", date(2026, 10, 28))
    ]
    kept = str(alert)
    for person in ("Jo Sample", "network.example", "jo@", "0400"):
        assert person not in kept


def test_the_reader_takes_a_list_or_one_object_and_refuses_anything_else() -> None:
    many = [
        {"company_id": 1, "data": {"employees_count": 10}},
        {"website": "https://www.Sample-Two.com.au/about", "employees_count": 20},
        {"nothing": "to tell who it is"},
        "not an object",
    ]
    found = read_alerts(json.dumps({"data": many}).encode())
    assert [(alert.coresignal_id, alert.domain) for alert in found] == [
        (1, None),
        (None, "sample-two.com.au"),
    ]
    assert found[1].changed == ("employees_count",)  # none named: those with a value
    for bad in (b"not json", b"\xff\xfe", b"12", b'"text"'):
        with pytest.raises(AlertsUnreadable):
            read_alerts(bad)
    assert read_alerts(b"[]") == []
    long_list = json.dumps([{"company_id": n + 1} for n in range(900)]).encode()
    assert len(read_alerts(long_list)) == 500  # at most 500 companies a body


def test_an_alerts_new_values_over_the_snapshot_make_the_same_moves() -> None:
    older = read_record(freight(200))
    (alert,) = read_alerts(json.dumps(ALERT).encode())
    newer = laid_over(older, alert)
    assert newer.offices == older.offices  # what the alert didn't change stays
    moves = moves_between(older, newer, newer_read_on=date(2026, 11, 4))
    assert [move.words for move in moves] == [
        "Jump on this now: staff up 20% since the last read (200 to 240)",
        "Jump on this now: a new COO",
    ]


# --- The route ---------------------------------------------------------------------------------


async def post(client: httpx.AsyncClient, secret: str, body: Any) -> httpx.Response:
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return await client.post(
        f"{ROUTE}/{secret}", content=content, headers={"content-type": "application/json"}
    )


async def changes(world: World) -> int:
    async with world.factory() as session:
        return int(await session.scalar(select(func.count()).select_from(CoreSignalChange)) or 0)


def use(world: World, settings: Settings) -> None:
    world.app.dependency_overrides[coresignal_api.alert_settings_dependency] = lambda: settings


@db
async def test_with_the_alerts_off_every_call_is_a_404_and_saves_nothing(world: World) -> None:
    """Off is the default: even the right secret is turned away, as an address that doesn't
    exist is, with no session needed and nothing read or saved."""
    async with world.browser() as client:
        for settings in (
            Settings(_env_file=None),  # off, no secret
            Settings(_env_file=None, coresignal_alerts_secret=SECRET),  # a secret, but off
            alerts_settings(coresignal_alerts_secret=None),  # on, with no secret
        ):
            use(world, settings)
            answer = await post(client, SECRET, ALERT)
            assert answer.status_code == 404, answer.text
            assert answer.json()["title"] == "Not Found"
    assert await changes(world) == 0


@db
async def test_a_wrong_secret_is_a_404_and_saves_nothing(world: World) -> None:
    use(world, alerts_settings())
    async with world.browser() as client:
        for secret in (WRONG, SECRET.upper(), "x"):
            answer = await post(client, secret, ALERT)
            assert answer.status_code == 404
        unknown = await client.post(f"{ROUTE}/{WRONG}/more", content=b"{}")
        assert unknown.status_code == 401  # not the route: refused like any other address
    assert await changes(world) == 0


@db
async def test_a_right_secret_saves_the_event_and_a_big_change_makes_jump_on_this_now(
    world: World,
) -> None:
    use(world, alerts_settings())
    async with world.factory() as session:
        await save_snapshot(
            session,
            domain=FREIGHT,
            record=read_record(freight(200)),
            purpose="tracking",
            read_at=START - timedelta(days=20),
            hubspot_company_id="301",
        )
        await session.commit()
    quiet = {"company_id": 9999, "changed_fields": ["hq_city"], "data": {"hq_city": "Hobart"}}
    async with world.browser() as client:  # sign-in is required in this world: no session
        answer = await post(client, SECRET, [ALERT, quiet])
    assert answer.status_code == 200, answer.text
    assert answer.json() == {"saved": 2}

    async with world.factory() as session:
        rows = (await session.scalars(select(CoreSignalChange).order_by(CoreSignalChange.id))).all()
        found = await recent_moves(session, START - timedelta(days=1))
    big, other = rows
    assert (big.source, big.coresignal_id, big.domain, big.hubspot_company_id) == (
        "alerts",
        FREIGHT_ID,
        FREIGHT,
        "301",
    )
    assert big.changed == ["employees_count", "key_executive_arrivals"]
    assert big.numbers == {
        "headcount": 240,
        "leaders_joined": [{"title": "Chief Operating Officer", "on": "2026-10-28"}],
    }
    assert big.note == "Jump on this now: staff up 20% since 15 Oct (200 to 240)"
    assert "Jo Sample" not in json.dumps([big.numbers, big.moves])
    # The company we have no snapshot of is saved as the event it was, with no move.
    assert (other.coresignal_id, other.domain, other.moves, other.changed) == (
        9999,
        None,
        [],
        ["hq_city"],
    )
    # Jump on this now: the same place the monthly tracking saves, which every screen reads.
    (change,) = found
    assert [move.words for move in change.moves] == [
        "Jump on this now: staff up 20% since 15 Oct (200 to 240)",
        "Jump on this now: a new COO",
    ]

    # The same alert again saves the event, but no move twice.
    async with world.browser() as client:
        again = await post(client, SECRET, ALERT)
    assert again.json() == {"saved": 1}
    async with world.factory() as session:
        assert len(await recent_moves(session, START - timedelta(days=1))) == 1


@db
async def test_a_body_too_big_or_unreadable_saves_nothing(world: World) -> None:
    use(world, alerts_settings())
    async with world.browser() as client:
        big = b"[" + b" " * MAX_BODY_BYTES + b"]"
        answer = await post(client, SECRET, big)
        assert answer.status_code == 413
        assert answer.json()["detail"] == "An alert can be at most 256 KB."
        unreadable = await post(client, SECRET, b"not json")
        assert unreadable.status_code == 400
        assert unreadable.json()["code"] == "alert_unreadable"
        # A body sent in pieces with no length said is cut off at the cap too.

        async def pieces() -> Any:
            for _ in range(MAX_BODY_BYTES // 1024 + 2):
                yield b" " * 1024

        streamed = await client.post(f"{ROUTE}/{SECRET}", content=pieces())
        assert streamed.status_code == 413
    assert await changes(world) == 0


@db
async def test_the_secret_never_reaches_the_log(
    world: World, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The request line logs the route as written in the code. An error inside the route logs
    the route too, never the address. (The server's own access log is off: test_request_id.py.)"""
    use(world, alerts_settings())

    async def broken(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("a fault")

    with caplog.at_level(logging.INFO):
        async with world.browser() as client:
            assert (await post(client, SECRET, ALERT)).status_code == 200
            assert (await post(client, WRONG, ALERT)).status_code == 404
            monkeypatch.setattr(coresignal_api, "save_alerts", broken)
            assert (await post(client, SECRET, ALERT)).status_code == 500
    text = caplog.text + " ".join(str(record.__dict__) for record in caplog.records)
    assert SECRET not in text and WRONG not in text
    done = [record for record in caplog.records if record.getMessage() == "request_done"]
    assert {getattr(record, "route", None) for record in done} == {f"{ROUTE}/{{secret}}"}
    fault = [record for record in caplog.records if record.getMessage() == "Unexpected error"]
    assert [getattr(record, "path", None) for record in fault] == [f"{ROUTE}/{{secret}}"]


def test_the_log_redacts_the_secret_from_any_text(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.logs.get_settings", lambda: alerts_settings())
    line = logging.LogRecord("x", logging.INFO, "", 0, f"posted to {ROUTE}/{SECRET}", None, None)
    written = JsonFormatter().format(line)
    assert SECRET not in written and REDACTED in written


# --- Subscribing ---------------------------------------------------------------------------------


def tracker(factory: Factory, fake: FakeCoreSignal, *, on: bool = True) -> Tracker:
    company = TrackedCompany(kind="lead_a", domain=FREIGHT, name="Sample Freight Pty Ltd")

    async def source(session: AsyncSession) -> list[TrackedCompany]:
        return [company]

    return Tracker(
        sessions=factory,
        sources=lambda: [source],
        switched_on=lambda: on,
        coresignal=lambda _: fake,
        clock=lambda: START,
    )


@db
async def test_nothing_subscribes_while_the_alerts_are_off(session_factory: Factory) -> None:
    fake = FakeCoreSignal({FREIGHT: freight(200)})
    for off in (
        Settings(_env_file=None, coresignal_hubspot_ok=True),  # the switch is off
        alerts_settings(public_origin=None),  # on, but a laptop has no public address
        alerts_settings(coresignal_alerts_secret="too-short"),  # on, with no usable secret
    ):
        await tracker(session_factory, fake).run(off, START)
    assert [item.kind for item in fake.asked] == ["enrich"]  # the month's read, and no more
    assert fake.subscribed == []

    # Core Signal switched off: nothing is read, so nothing subscribes either.
    stopped = FakeCoreSignal({FREIGHT: freight(200)})
    await tracker(session_factory, stopped, on=False).run(alerts_settings(), START)
    assert stopped.asked == []


@db
async def test_with_the_alerts_on_the_tracking_subscribes_and_renews_when_due(
    session_factory: Factory,
) -> None:
    fake = FakeCoreSignal({FREIGHT: freight(200)})
    outcome = await tracker(session_factory, fake).run(alerts_settings(), START)
    assert outcome.subscribed == 1 and outcome.subscribe_problem is None
    ((ids, url, fields),) = fake.subscribed
    assert (ids, url, fields) == ([FREIGHT_ID], f"{PUBLIC}{ROUTE}/{SECRET}", list(WATCHED_FIELDS))

    # A subscription that worked 10 days ago isn't due: nothing more is sent.
    async with session_factory() as session:
        session.add(
            CoreSignalCall(
                at=START - timedelta(days=10),
                purpose="alerts",
                kind="subscribe",
                status=200,
                credits=0,
                ms=40,
            )
        )
        await session.commit()
        assert not await subscribe_due(session, START)
        assert await subscribe_due(session, START + timedelta(days=RENEW_DAYS - 10))
    await tracker(session_factory, fake).run(alerts_settings(), START + timedelta(days=1))
    assert len(fake.subscribed) == 1


async def test_the_real_client_sends_the_address_the_ids_and_the_fields_and_logs_none(
    caplog: pytest.LogCaptureFixture,
) -> None:
    server = FakeCoreSignalServer()
    ledger = MemoryLedger()
    client = HttpCoreSignal(
        KEY,
        ledger=ledger,
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(5.0, clock=Ticks()),
    )
    url = f"{PUBLIC}{ROUTE}/{SECRET}"
    with caplog.at_level(logging.INFO):
        async with client:
            sent = await subscribe_tracked(client, alerts_settings(), [3, 2, 2, 0, 1], due=True)
    assert sent.ids == 3 and sent.problem is None
    (request,) = server.requests
    assert request.method == "POST" and request.url.path.endswith(SUBSCRIBE_PATH)
    body = json.loads(request.content)
    assert body == {
        SUBSCRIBE_KEYS["url"]: url,
        SUBSCRIBE_KEYS["ids"]: [1, 2, 3],
        SUBSCRIBE_KEYS["fields"]: list(WATCHED_FIELDS),
    }
    (row,) = ledger.rows
    assert (row.kind, row.purpose, row.credits, row.status) == ("subscribe", "alerts", 0, 200)
    assert SECRET not in caplog.text

    # Refused: said in plain words, and nothing more is sent.
    server.fail = [(403, {})]
    async with HttpCoreSignal(
        KEY,
        ledger=MemoryLedger(),
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(5.0, clock=Ticks()),
    ) as refused:
        failed = await subscribe_tracked(refused, alerts_settings(), [1], due=True)
    assert failed.ids == 0 and failed.problem is not None
    assert failed.problem.startswith("Core Signal said no.")
    assert not (await subscribe_tracked(client, alerts_settings(), [1], due=False)).ids
