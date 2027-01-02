"""Admin's newsletters list (PLAN-V34 T3-4's backend): `GET /sources/newsletters`.

- The reader keeps when each outlet was last read without a problem (`core.settings` row
  `newsletter_reads`, no migration): a failed read leaves the outlet's moment as it was, and one
  outlet's read never wipes another's.
- The route gives each outlet, its kind, on or off, its last read, and the items read and the
  companies found in the last 30 days. A wrong outlets file empties it, with one plain sentence.

Made-up outlets, items and companies only, on the test database. Who may call the route is in
`tests/core/test_v19_access_passwords.py` (Platform admin only, as Sources).
"""

import logging
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any, Final

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.api.app import create_app
from core.db.engine import get_session
from core.prefs.models import Setting
from core.prefs.service import effective_settings
from core.sources.models import NewsletterItem, PropertyRecordRow
from core.sources.newsletters import listing, read
from core.sources.newsletters.listing import FILE_PROBLEM
from core.sources.newsletters.outlets import Outlet, OutletKind, OutletsFile
from core.sources.newsletters.read import read_newsletters
from core.sources.newsletters.store import READS_KEY, last_reads, mark_outlet_read
from tests.core import newsletter_files as files
from tests.core.test_newsletters_job import Sites

pytestmark = pytest.mark.integration
Factory = async_sessionmaker[AsyncSession]
NOW: Final = datetime(2026, 12, 6, 19, 30, tzinfo=UTC)  # Monday 7 Dec, 6:30 am in Melbourne


@pytest.fixture(autouse=True)
def made_up_hosts_look_up_to_a_public_address(monkeypatch: pytest.MonkeyPatch) -> None:
    """No real lookup: the reader's private-address check (T3-5) sees a public address."""
    monkeypatch.setattr(read, "resolve_host", files.public_host)


NEWSLETTERS: Final = "/api/v1/sources/newsletters"


def outlet(
    name: str, kind: OutletKind = "growth", *, on: bool = True, covers: str | None = None
) -> Outlet:
    return Outlet(
        id=name,
        name=f"Sample {name.title()}",
        kind=kind,
        covers=covers,
        rss=f"https://{name}.example.test/feed",
        terms=f"https://{name}.example.test/terms",
        on=on,
    )


GROWTH = outlet("growth")
PROPERTY = outlet("property", "property")
TRADE = outlet("trade", "trade", on=False, covers="Defence")


# --- The last read, kept by the reader ------------------------------------------------------------


async def test_the_reader_keeps_each_outlets_last_good_read(session_factory: Factory) -> None:
    sites = Sites({"growth": files.RSS, "broken": files.BROKEN})
    later = NOW + timedelta(days=1)
    async with sites.client() as client:
        await read_newsletters([GROWTH], sessions=session_factory, client=client, now=NOW)
        await read_newsletters([outlet("broken")], sessions=session_factory, client=client, now=NOW)
    async with session_factory() as session:
        assert await last_reads(session) == {"growth": NOW}  # a failed read keeps none

    sites.answers["growth"] = files.BROKEN  # the next morning, its file breaks
    sites.answers["broken"] = files.RSS  # and the other one's is fixed
    async with sites.client() as client:
        await read_newsletters(
            [GROWTH, outlet("broken")], sessions=session_factory, client=client, now=later
        )
    async with session_factory() as session:
        assert await last_reads(session) == {"growth": NOW, "broken": later}
        # It is a row of the settings table that no setting reads
        assert await session.scalar(select(Setting.value).where(Setting.key == READS_KEY)) == {
            "growth": NOW.isoformat(),
            "broken": later.isoformat(),
        }
        assert (await effective_settings(session)).newsletters_find_companies is True


async def test_a_moment_that_cant_be_read_is_left_out(session: AsyncSession) -> None:
    session.add(
        Setting(key=READS_KEY, value={"growth": "not a moment", "trade": 7, "plain": "2026-12-06"})
    )
    await session.commit()
    assert await last_reads(session) == {}  # a day with no time and zone isn't a moment
    await mark_outlet_read(session, "trade", NOW)
    await session.commit()
    assert await last_reads(session) == {"trade": NOW}


# --- The route ------------------------------------------------------------------------------------


@pytest.fixture
def outlets(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[Outlet]]:
    """The outlets file the list reads: made up."""
    chosen = [GROWTH, PROPERTY, TRADE]
    monkeypatch.setattr(listing, "newsletter_outlets", lambda: OutletsFile(outlets=chosen))
    yield chosen


@pytest.fixture
def app(session_factory: Factory) -> FastAPI:
    created = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    created.dependency_overrides[get_session] = test_session
    created.state.clock = lambda: NOW
    return created


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as test_client:
        yield test_client


def item(outlet_id: str, days_ago: float) -> NewsletterItem:
    return NewsletterItem(
        outlet=outlet_id,
        title=f"Sample item of {outlet_id}",
        link=f"https://news.example.test/{uuid.uuid4().hex}",
        read_at=NOW - timedelta(days=days_ago),
    )


def record(outlet_id: str, company: str, days_ago: float, what: str = "fast_growth") -> Any:
    return PropertyRecordRow(
        source="newsletter",
        kind="news",
        via="rss",
        company=company,
        company_key=company.lower(),
        summary=f"{company} will hire 100 people.",
        url=f"https://news.example.test/{uuid.uuid4().hex}",
        ref=f"{outlet_id}:{what}",
        record_key=uuid.uuid4().hex,
        read_at=NOW - timedelta(days=days_ago),
    )


async def a_month_of_news(session: AsyncSession) -> None:
    """The growth outlet: 3 items and 2 companies in 30 days (one named twice), and an older item
    and company. The property outlet: 1 item and 1 company. The trade outlet: nothing."""
    session.add_all(
        [
            item("growth", 1),
            item("growth", 2),
            item("growth", 29),
            item("growth", 31),  # too old
            item("property", 3),
            record("growth", "Sample Robotics", 1),
            record("growth", "Sample Robotics", 2, what="capital_raise"),  # the same company
            record("growth", "Sample Labs", 5),
            record("growth", "Sample Old Co", 40),  # too old
            record("property", "Sample Bank", 3, what="lease"),
        ]
    )
    await mark_outlet_read(session, "growth", NOW - timedelta(hours=24))
    await mark_outlet_read(session, "property", NOW - timedelta(hours=1))
    await session.commit()


async def test_the_list_has_each_outlet_its_last_read_and_its_months_counts(
    client: httpx.AsyncClient, session: AsyncSession, outlets: list[Outlet]
) -> None:
    await a_month_of_news(session)
    answer = await client.get(NEWSLETTERS)
    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "days": 30,
        "problem": None,
        "items": [
            {
                "id": "growth",
                "name": "Sample Growth",
                "kind": "growth",
                "covers": None,
                "on": True,
                "last_read_at": "2026-12-05T19:30:00Z",
                "items_30_days": 3,
                "companies_30_days": 2,
            },
            {
                "id": "property",
                "name": "Sample Property",
                "kind": "property",
                "covers": None,
                "on": True,
                "last_read_at": "2026-12-06T18:30:00Z",
                "items_30_days": 1,
                "companies_30_days": 1,
            },
            {
                "id": "trade",
                "name": "Sample Trade",
                "kind": "trade",
                "covers": "Defence",
                "on": False,
                "last_read_at": None,
                "items_30_days": 0,
                "companies_30_days": 0,
            },
        ],
    }


async def test_with_no_outlets_the_list_is_empty(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(listing, "newsletter_outlets", lambda: OutletsFile(outlets=[]))
    answer = await client.get(NEWSLETTERS)
    assert answer.json() == {"days": 30, "items": [], "problem": None}


async def test_a_wrong_outlets_file_empties_the_list_and_says_so_plainly(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken() -> OutletsFile:
        raise ValueError("two outlets have the same id: growth")

    monkeypatch.setattr(listing, "newsletter_outlets", broken)
    with caplog.at_level(logging.WARNING, logger=listing.__name__):
        answer = await client.get(NEWSLETTERS)
    assert answer.status_code == 200
    assert answer.json() == {"days": 30, "items": [], "problem": FILE_PROBLEM}
    assert "yaml" not in FILE_PROBLEM and "outlets.yaml" not in answer.text  # no file name
    assert "same id" not in answer.text  # the detail goes to the log only
    logged = [r for r in caplog.records if r.getMessage() == "newsletter_outlets_unreadable"]
    assert len(logged) == 1 and logged[0].exc_info is not None
    assert "same id" in str(logged[0].exc_info[1])


async def test_the_list_of_the_repos_own_file_answers(client: httpx.AsyncClient) -> None:
    answer = await client.get(NEWSLETTERS)
    assert answer.status_code == 200
    assert [(one["id"], one["on"]) for one in answer.json()["items"]] == [
        ("startup_daily", True),  # both are on since 8 Dec 2026 (`e0db5e24`)
        ("smartcompany", True),
    ]
