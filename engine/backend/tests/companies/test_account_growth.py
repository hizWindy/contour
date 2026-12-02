"""My accounts reads Core Signal's saved numbers (PLAN-V30 T1-3, choice 13): the free pass adds a
growth reason when a company's newest snapshot meets the rules' growth marks. Nothing asks Core
Signal and nothing is paid.

The reason's words and points are pure code (fast); the scan runs on the test database
(`integration`), with a fake Claude. Made-up names only (Northwind, Sample Logistics Pty Ltd).
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from apps.companies.accounts import rank
from apps.companies.accounts.job import growth_marks_of, scanner_of
from apps.companies.notes import MELBOURNE
from core.coresignal import client as coresignal_client
from core.coresignal.growth import GrowthMarks, save_snapshot
from core.coresignal.record import read_record
from tests.companies.accounts_world import (
    WITH_RESEARCH,
    NewsClaude,
    linked,
    owned,
    picks_of,
    scan,
    scan_settings,
)
from tests.companies.helpers import add
from tests.core.auth_world import World
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    SAMPLE_HIRING,
    SAMPLE_HIRING_ANSWER,
    SAMPLE_LOGISTICS,
    SAMPLE_LOGISTICS_ANSWER,
    FakeCoreSignal,
)

MARKS = GrowthMarks(headcount_change_pct=20, open_jobs=10)  # the rules' (TBC with Levi)
NOW = datetime.now(UTC)
TODAY = NOW.astimezone(MELBOURNE).date()
# The source under the words names Core Signal, so the words don't say it again
WORDS = "Its headcount grew 24% in 12 months (250 to 310), and it has 14 job ads open."


# --- The reason (pure code) -----------------------------------------------------------------------


def test_the_growth_reason_is_core_signals_words_with_its_points_and_day() -> None:
    reason = rank.growth_reason(WORDS, read_on=TODAY - timedelta(days=3), today=TODAY)
    assert reason is not None
    assert (reason.kind, reason.source, reason.url, reason.points) == (
        "growth",
        "Core Signal",
        None,
        rank.GROWTH_POINTS,
    )
    assert reason.text == WORDS and reason.day == TODAY - timedelta(days=3)
    assert "Core Signal" not in reason.text  # once, as its source
    assert not reason.jump  # a big move between two snapshots is the tracking's (T2-3)
    assert rank.growth_reason(WORDS, read_on=TODAY - timedelta(days=92), today=TODAY) is not None
    assert rank.growth_reason(WORDS, read_on=TODAY - timedelta(days=93), today=TODAY) is None
    assert rank.growth_reason(WORDS, read_on=TODAY + timedelta(days=1), today=TODAY) is None


def test_the_scanner_gets_the_lead_finders_marks_through_its_hook() -> None:
    from core.api.app import create_app

    app = create_app()
    assert growth_marks_of(app) == MARKS  # criteria.yaml's size.growth_numbers
    assert scanner_of(app).growth_marks() == MARKS


# --- The free pass (integration) ------------------------------------------------------------------


@pytest.fixture
def fake_core_signal(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeCoreSignal]:
    """A Core Signal any code could reach, so a test can prove nothing asked it."""
    fake = FakeCoreSignal()
    monkeypatch.setattr(coresignal_client, "get_coresignal", lambda *args, **kwargs: fake)
    yield fake


async def snapshot(
    world: World,
    domain: str,
    answer: dict[str, Any],
    *,
    days_ago: int = 3,
    hubspot_id: str | None = None,
) -> None:
    async with world.factory() as db:
        await save_snapshot(
            db,
            domain=domain,
            record=read_record(answer),
            purpose="tracking" if hubspot_id else "research",
            read_at=NOW - timedelta(days=days_ago),
            hubspot_company_id=hubspot_id,
        )
        await db.commit()


def read_on(days_ago: int) -> date:
    return (NOW - timedelta(days=days_ago)).astimezone(MELBOURNE).date()


@pytest.mark.integration
async def test_my_accounts_reads_a_saved_snapshot_without_paying(
    world: World, fake_core_signal: FakeCoreSignal
) -> None:
    """Northwind's numbers meet the marks (24%, 14 job ads): a growth reason. Sample Logistics'
    don't (5%, 3 job ads), Sample Old's are 4 months old, and the record our copy's website
    finds for Sample Quiet is another company's: no reason for any of them."""
    await linked(world, "josample", "o1", WITH_RESEARCH)
    await add(
        world,
        owned("101", "Northwind Logistics", "o1", domain=NORTHWIND),
        owned("102", "Sample Logistics Pty Ltd", "o1", domain=SAMPLE_LOGISTICS),
        owned("103", "Sample Old Pty Ltd", "o1", domain="sampleold.example.com"),
        owned("104", "Sample Quiet Pty Ltd", "o1", domain=SAMPLE_HIRING),
    )
    await snapshot(world, NORTHWIND, NORTHWIND_ANSWER)
    await snapshot(world, SAMPLE_LOGISTICS, SAMPLE_LOGISTICS_ANSWER)
    old = {**NORTHWIND_ANSWER, "company_name": "Sample Old Pty Ltd"}
    await snapshot(world, "sampleold.example.com", old, days_ago=120)
    await snapshot(world, SAMPLE_HIRING, SAMPLE_HIRING_ANSWER)

    await scan(world, NewsClaude(), scan_settings(), now=NOW, marks=MARKS)

    (pick,) = await picks_of(world, "o1")
    assert pick.company_name == "Northwind Logistics"
    (reason,) = pick.reasons
    assert reason == {
        "kind": "growth",
        "text": WORDS,
        "day": read_on(3).isoformat(),
        "source": "Core Signal",
        "url": None,
        "jump": False,
    }
    assert fake_core_signal.asked == [] and fake_core_signal.credits_used == 0


@pytest.mark.integration
async def test_a_tracking_read_is_found_by_the_hubspot_id(
    world: World, fake_core_signal: FakeCoreSignal
) -> None:
    await linked(world, "josample", "o1", WITH_RESEARCH)
    await add(world, owned("101", "Northwind Logistics", "o1", domain="newsite.example.com"))
    await snapshot(world, NORTHWIND, NORTHWIND_ANSWER, hubspot_id="101")

    await scan(world, NewsClaude(), scan_settings(), now=NOW, marks=MARKS)

    (pick,) = await picks_of(world, "o1")
    assert [reason["source"] for reason in pick.reasons] == ["Core Signal"]
    assert fake_core_signal.credits_used == 0


@pytest.mark.integration
async def test_without_marks_saved_numbers_are_no_reason(world: World) -> None:
    """No project gives growth marks (the Lead Finder isn't loaded): nothing is read for it."""
    await linked(world, "josample", "o1", WITH_RESEARCH)
    await add(world, owned("101", "Northwind Logistics", "o1", domain=NORTHWIND))
    await snapshot(world, NORTHWIND, NORTHWIND_ANSWER)

    await scan(world, NewsClaude(), scan_settings(), now=NOW, marks=None)

    assert await picks_of(world, "o1") == []
