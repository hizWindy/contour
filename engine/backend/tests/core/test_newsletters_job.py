"""The newsletters' reader and job against the test database (PLAN-V34 T3-2, "Done when").

- New items are saved once: reading the same files again saves nothing new.
- An outlet that is off isn't read: its address is never asked.
- A bad file, a file over 2 MB or an outlet slower than its time is skipped with a line in the
  job's log, and the next outlet is still read.
- The job reads the files, then a made-up Claude reads the new headlines (T3-3).

The files are made up (`tests/core/newsletter_files.py`) and every address ends in `.test`: each
read goes through httpx2's mock transport.
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import httpx2
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.schedules.jobs import JobContext
from core.sources.models import NewsletterItem, PropertyRecordRow
from core.sources.newsletters import jobs, read
from core.sources.newsletters.outlets import Outlet, OutletKind, OutletsFile
from core.sources.newsletters.read import OutletRead, read_newsletters
from core.sources.newsletters.store import count_items
from tests.core import newsletter_files as files
from tests.core.test_newsletters_find import NewsClaude, Says

pytestmark = pytest.mark.integration
Factory = async_sessionmaker[AsyncSession]
NOW = datetime(2026, 12, 6, 19, 30, tzinfo=UTC)  # Monday 7 Dec, 6:30 am in Melbourne


@pytest.fixture(autouse=True)
def made_up_hosts_look_up_to_a_public_address(monkeypatch: pytest.MonkeyPatch) -> None:
    """No real lookup: the reader's private-address check (T3-5) sees a public address."""
    monkeypatch.setattr(read, "resolve_host", files.public_host)


READER = "core.sources.newsletters.read"


def outlet(
    name: str, *, on: bool = True, kind: OutletKind = "growth", covers: str | None = None
) -> Outlet:
    """A made-up outlet whose file is at https://<name>.example.test/feed."""
    return Outlet(
        id=name,
        name=f"Sample {name.title()}",
        kind=kind,
        covers=covers,
        rss=f"https://{name}.example.test/feed",
        terms=f"https://{name}.example.test/terms",
        on=on,
    )


class Sites:
    """The made-up sites: what each host answers, and every address asked, in order."""

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers
        self.asked: list[str] = []

    async def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.asked.append(str(request.url))
        host = str(request.url.host).split(".")[0]
        answer = self.answers[host]
        if answer == "slow":
            await asyncio.sleep(5)
            return httpx2.Response(200, content=files.RSS)
        assert isinstance(answer, bytes)
        return httpx2.Response(200, content=answer)

    def client(self) -> httpx2.AsyncClient:
        return read.make_client(httpx2.MockTransport(self))


async def items_by_outlet(factory: Factory) -> dict[str, list[str]]:
    async with factory() as session:
        rows = (
            await session.execute(
                select(NewsletterItem.outlet, NewsletterItem.title).order_by(
                    NewsletterItem.outlet, NewsletterItem.title
                )
            )
        ).all()
    found: dict[str, list[str]] = {}
    for name, title in rows:
        found.setdefault(name, []).append(title)
    return found


async def test_new_items_are_saved_once(session_factory: Factory) -> None:
    sites = Sites({"growth": files.RSS, "trade": files.ATOM})
    outlets = [outlet("growth"), outlet("trade", kind="trade", covers="Defence")]
    async with sites.client() as client:
        first = await read_newsletters(outlets, sessions=session_factory, client=client, now=NOW)
        again = await read_newsletters(outlets, sessions=session_factory, client=client, now=NOW)
    assert first.outlets == (
        OutletRead("growth", items=2, new=2),
        OutletRead("trade", items=3, new=3),
    )
    assert again.outlets == (
        OutletRead("growth", items=2, new=0),
        OutletRead("trade", items=3, new=0),
    )  # the same items, kept once by their links
    async with session_factory() as session:
        assert await count_items(session) == 5
        assert await count_items(session, "growth") == 2
        row = await session.scalar(
            select(NewsletterItem).where(NewsletterItem.title.startswith("Sample Analytics"))
        )
    assert row is not None
    assert row.link == "https://news.example.test/2026/12/sample-analytics"
    assert row.published_at == datetime(2026, 12, 3, 8, 0, tzinfo=UTC)
    assert row.read_at == NOW and row.checked_at is None  # Claude hasn't read it (T3-3)
    assert "press@" not in row.summary and "0412 345 678" not in row.summary


async def test_an_outlet_that_is_off_is_not_read(session_factory: Factory) -> None:
    sites = Sites({"first": files.RSS, "quiet": files.ATOM, "last": files.RSS1})
    outlets = [outlet("first"), outlet("quiet", on=False), outlet("last")]
    async with sites.client() as client:
        done = await read_newsletters(outlets, sessions=session_factory, client=client, now=NOW)
    assert sites.asked == ["https://first.example.test/feed", "https://last.example.test/feed"]
    assert [each.outlet for each in done.outlets] == ["first", "last"]
    assert set(await items_by_outlet(session_factory)) == {"first", "last"}


async def test_a_bad_file_a_big_file_and_a_slow_outlet_are_skipped_and_the_next_is_read(
    session_factory: Factory, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger=READER)
    sites = Sites(
        {
            "broken": files.BROKEN,
            "huge": b"x" * (read.MAX_BYTES + 1),
            "slow": "slow",
            "good": files.RSS,
        }
    )
    outlets = [outlet("broken"), outlet("huge"), outlet("slow"), outlet("good")]
    async with sites.client() as client:
        done = await read_newsletters(
            outlets, sessions=session_factory, client=client, now=NOW, seconds=0.2
        )
    assert [(each.outlet, each.problem, each.new) for each in done.outlets] == [
        ("broken", "bad_file", 0),
        ("huge", "too_big", 0),
        ("slow", "too_slow", 0),
        ("good", None, 2),  # still read, after the three
    ]
    assert (done.skipped, done.new_items) == (3, 2)
    skipped = [
        (line.__dict__["outlet"], line.__dict__["reason"], line.__dict__["job"])
        for line in caplog.records
        if line.message == "newsletter_skipped"
    ]
    assert skipped == [
        ("broken", "bad_file", "sources.newsletters.read"),
        ("huge", "too_big", "sources.newsletters.read"),
        ("slow", "too_slow", "sources.newsletters.read"),
    ]
    [summary] = [line.__dict__ for line in caplog.records if line.message == "newsletters_read"]
    assert (summary["outlets"], summary["skipped"], summary["new_items"]) == (4, 3, 2)
    assert await items_by_outlet(session_factory) == {
        "good": [
            "Northwind Robotics to create 200 jobs in Perth",
            "Sample Analytics raises $12,500,000 in a Series B",
        ]
    }
    # The log holds no item's words, no address, no email and no phone number.
    text = " ".join(str(line.__dict__) for line in caplog.records if line.name == READER)
    assert "Northwind" not in text and "example.test" not in text and "0412" not in text


async def test_a_fault_of_ours_skips_that_outlet_only(
    session_factory: Factory, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    caplog.set_level(logging.WARNING, logger=READER)
    real_parse = read.parse

    def parse_or_fail(data: bytes, name: str) -> Any:
        if name == "faulty":
            raise RuntimeError("a bug")
        return real_parse(data, name)

    monkeypatch.setattr(read, "parse", parse_or_fail)
    sites = Sites({"faulty": files.RSS, "good": files.ATOM})
    async with sites.client() as client:
        done = await read_newsletters(
            [outlet("faulty"), outlet("good")], sessions=session_factory, client=client, now=NOW
        )
    assert [(each.outlet, each.problem) for each in done.outlets] == [
        ("faulty", "failed"),
        ("good", None),
    ]
    [line] = [each.__dict__ for each in caplog.records if each.message == "newsletter_skipped"]
    assert (line["reason"], line["error"]) == ("failed", "RuntimeError")


async def test_the_job_reads_in_the_background_then_claude_reads_the_headlines(
    session_factory: Factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The whole morning (T3-2 and T3-3): the files are read and their items kept, then the
    made-up Claude reads the new headlines with the projects' signs, and a growth company
    becomes a record."""
    sites = Sites({"growth": files.RSS})
    claude = NewsClaude(says=[Says("Northwind", "Northwind Robotics", "fast_growth", city="Perth")])

    fake_sources = SimpleNamespace(tasks={})
    monkeypatch.setattr(jobs, "get_sources", lambda: fake_sources)
    monkeypatch.setattr(jobs, "get_claude", lambda: claude)
    monkeypatch.setattr(
        jobs,
        "newsletter_outlets",
        lambda: OutletsFile(outlets=[outlet("growth"), outlet("other", on=False)]),
    )
    client = sites.client()  # made before the reader's own maker is replaced by it
    monkeypatch.setattr(read, "make_client", lambda transport=None: client)
    app = FastAPI()
    app.state.session_factory = session_factory
    app.state.apps = [SimpleNamespace(name="sample", news_signs=lambda: [("fast_growth", "Grows")])]
    context = JobContext(app=app, schedule_id=uuid.uuid4(), settings={}, now=NOW)

    result = await jobs.start(context)
    await fake_sources.tasks[read.JOB_KEY]
    assert result.ref == "newsletters:2026-12-07"
    assert sites.asked == ["https://growth.example.test/feed"]
    assert await items_by_outlet(session_factory) == {
        "growth": [
            "Northwind Robotics to create 200 jobs in Perth",
            "Sample Analytics raises $12,500,000 in a Series B",
        ]
    }
    [asked] = claude.asked
    assert "- fast_growth: Grows" in asked["prompt"]
    async with session_factory() as session:
        rows = (
            await session.execute(select(PropertyRecordRow.company, PropertyRecordRow.ref))
        ).all()
        unread = await session.scalar(
            select(func.count()).where(NewsletterItem.checked_at.is_(None))
        )
    assert [tuple(row) for row in rows] == [("Northwind Robotics", "growth:fast_growth")]
    assert unread == 0
