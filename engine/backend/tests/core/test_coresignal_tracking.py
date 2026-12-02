"""Core Signal's monthly tracking (PLAN-V30 T2-3, choice 15): which companies, in which order,
inside its share of the month, one snapshot each a month, and a big move that makes "Jump on this
now" in My accounts and a line in Today, from one place the Overview reads too.

Plan's Done when: the monthly job reads only tracked companies, inside its share of the budget,
saves one snapshot per company per month, and a big move makes "Jump on this now" and a Today
line. Also: nothing in our HubSpot copy goes to Core Signal while `coresignal_hubspot_ok` is off,
and a key alone reads nothing while no project has Core Signal switched on.

A fake Core Signal answers; no key is used. Made-up companies only. The pure parts are fast; the
rest needs the database (`integration`).
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import httpx2
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.accounts import rank
from apps.companies.accounts.models import AccountPick
from apps.companies.accounts.scan import free_pass
from apps.companies.accounts.scan import month_of as scan_month
from apps.companies.accounts.store import Owner
from apps.companies.accounts.tracked import tracked_picks
from apps.companies.today import my_moves
from apps.lead_finder.company_leads import COMPANY_LEADS
from apps.lead_finder.coresignal_tracked import tracked_leads
from core.config import Settings
from core.coresignal.changes import (
    ChangeCompany,
    fresh_moves,
    moves_for_person,
    recent_moves,
    same_move_key,
    save_change,
)
from core.coresignal.client import CREDITS_PER_COMPANY, HttpCoreSignal, Pace
from core.coresignal.errors import CoreSignalError, CoreSignalMonthSpent
from core.coresignal.growth import save_snapshot, snapshots_of
from core.coresignal.ledger import MemoryLedger
from core.coresignal.models import CompanyGrowth, CoreSignalCall, CoreSignalChange
from core.coresignal.moves import Move
from core.coresignal.record import GrowthRecord, LeaderMove, read_record
from core.coresignal.tracked import TrackedCompany
from core.coresignal.tracking import (
    DESCRIBE,
    HUBSPOT_OFF,
    JOB,
    NO_KEY,
    SWITCHED_OFF,
    Outcome,
    Tracker,
    check_tracking_settings,
    describe_tracking,
    share_credits,
    start_tracking,
)
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotDealStage
from core.schedules.jobs import JobContext, JobSettingsError, JobSkipped
from tests.core.coresignal_fake import FakeCoreSignal, FakeCoreSignalServer, Ticks
from tests.lead_finder.factories import make_lead

db = pytest.mark.integration
Factory = async_sessionmaker[AsyncSession]

# Monday 7 Dec 2026, 6:30 am in Melbourne (UTC+11): the schedule's time.
NOW = datetime(2026, 12, 6, 19, 30, tzinfo=UTC)
NOVEMBER = datetime(2026, 11, 2, 0, 0, tzinfo=UTC)  # the last month's read, 2 Nov in Melbourne
ALPHA, BETA, WATCH = "samplealpha.com.au", "samplebeta.com.au", "samplewatch.com.au"
FREIGHT, PICKED, KNOWN = "samplefreight.com.au", "samplepicked.com.au", "sampleknown.com.au"
LISTED = "samplelisted.com.au"
FREIGHT_ID = 7001


def answer(
    name: str,
    website: str,
    headcount: int,
    *,
    company_id: int | None = None,
    leaders: Sequence[tuple[str, str]] = (),
    cities: Sequence[str] = ("Sydney",),
) -> dict[str, Any]:
    """A company answer in Core Signal's shape: its headcount, offices and new executives."""
    data: dict[str, Any] = {
        "company_name": name,
        "website_domain": website,
        "hq_country": "Australia",
        "hq_city": cities[0] if cities else None,
        "employees_count": headcount,
        "company_locations_full": [{"city": city, "country": "Australia"} for city in cities],
        "key_executive_arrivals": [
            {"member_position_title": title, "arrival_date": day, "member_full_name": "Jo Sample"}
            for title, day in leaders
        ],
    }
    if company_id is not None:
        data["id"] = company_id
    return data


ANSWERS: dict[str, dict[str, Any]] = {
    ALPHA: answer("Sample Alpha Pty Ltd", ALPHA, 120),
    BETA: answer("Sample Beta Pty Ltd", BETA, 80),
    WATCH: answer("Sample Watch Pty Ltd", WATCH, 60),
    PICKED: answer("Sample Picked Pty Ltd", PICKED, 300),
    FREIGHT: answer("Sample Freight Pty Ltd", FREIGHT, 200, company_id=FREIGHT_ID),
    KNOWN: answer("Sample Known Pty Ltd", KNOWN, 90),
    LISTED: answer("Sample Listed Pty Ltd", LISTED, 70),
    "sampleuntracked.com.au": answer("Sample Untracked Pty Ltd", "sampleuntracked.com.au", 999),
}


def settings(**values: Any) -> Settings:
    base: dict[str, Any] = {"coresignal_hubspot_ok": True, "coresignal_tracking_share": 0.5}
    return Settings(_env_file=None, **(base | values))


def lead(kind: str, name: str, domain: str, **more: Any) -> TrackedCompany:
    return TrackedCompany(
        kind=cast(Any, kind),
        domain=domain,
        name=name,
        link=f"/leads/{name}",
        app="lead_finder",
        **more,
    )


LEADS = (
    lead("lead_watch", "Sample Watch Pty Ltd", WATCH),
    lead("lead_b", "Sample Beta Pty Ltd", BETA),
    lead("lead_a", "Sample Alpha Pty Ltd", ALPHA),
)
PICKS = (
    TrackedCompany(
        kind="pick", domain=PICKED, hubspot_id="302", from_hubspot=True, name="Sample Picked"
    ),
)


def tracker(
    factory: Factory,
    fake: FakeCoreSignal,
    *lists: Sequence[TrackedCompany],
    on: bool = True,
) -> Tracker:
    """A tracker with these projects' lists, a fake Core Signal and a fixed clock."""

    def source_of(items: Sequence[TrackedCompany]) -> Any:
        async def source(session: AsyncSession) -> list[TrackedCompany]:
            return list(items)

        return source

    return Tracker(
        sessions=factory,
        sources=lambda: [source_of(items) for items in lists],
        switched_on=lambda: on,
        coresignal=lambda _: fake,
        clock=lambda: NOW,
    )


def asked(fake: FakeCoreSignal) -> list[tuple[str, str]]:
    return [(item.kind, item.what) for item in fake.asked]


async def add(factory: Factory, *rows: object) -> None:
    async with factory() as session:
        session.add_all(rows)
        await session.commit()


async def a_hubspot_copy(factory: Factory) -> None:
    """Sample Freight (301) with an active deal, owned by o1; Sample Picked (302), o1's pick;
    Sample Known (303), whose website a lead has too."""
    await add(
        factory,
        HubSpotCompany(
            hubspot_id="301",
            name="Sample Freight Pty Ltd",
            source="api",
            domain=FREIGHT,
            owner_id="o1",
        ),
        HubSpotCompany(
            hubspot_id="302",
            name="Sample Picked Pty Ltd",
            source="api",
            domain=PICKED,
            owner_id="o1",
        ),
        HubSpotCompany(hubspot_id="303", name="Sample Known Pty Ltd", source="api", domain=KNOWN),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="presentationscheduled",
            pipeline="Sales Pipeline",
            label="Qualified Deal",
            closed=False,
        ),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="closedwon",
            pipeline="Sales Pipeline",
            label="Ordered - Contract Signed",
            closed=True,
        ),
        HubSpotDeal(
            hubspot_deal_id="601",
            hubspot_company_id="301",
            name="Freight fitout",
            stage="Qualified Deal",
            pipeline_id="default",
            stage_id="presentationscheduled",
            owner_id="o1",
        ),
        HubSpotDeal(  # a won deal isn't active: Sample Known isn't tracked for it
            hubspot_deal_id="602",
            hubspot_company_id="303",
            name="Known fitout",
            stage="Ordered - Contract Signed",
            pipeline_id="default",
            stage_id="closedwon",
        ),
    )


async def snapshot(
    factory: Factory,
    domain: str,
    data: dict[str, Any],
    *,
    at: datetime = NOVEMBER,
    purpose: str = "tracking",
    hubspot_id: str | None = None,
) -> None:
    async with factory() as session:
        await save_snapshot(
            session,
            domain=domain,
            record=read_record(data),
            purpose=cast(Any, purpose),
            read_at=at,
            hubspot_company_id=hubspot_id,
        )
        await session.commit()


# --- Fast: the share, the job's words, a move's reason ----------------------------------------


def test_the_share_is_half_the_months_credits_rounded_down() -> None:
    assert share_credits(settings()) == 1000
    assert share_credits(settings(coresignal_monthly_credits=2001)) == 1000
    assert share_credits(settings(coresignal_tracking_share=0.3)) == 600  # never 600.0000001
    assert share_credits(settings(coresignal_tracking_share=0.0)) == 0


def test_the_job_is_off_every_monday_with_plain_words() -> None:
    assert JOB.key == "core.coresignal_tracking" and JOB.project == "core"
    assert JOB.default is not None and not JOB.default.enabled
    assert describe_tracking({}) == DESCRIBE + HUBSPOT_OFF  # the tests' switch is off
    assert check_tracking_settings({}) == {}
    with pytest.raises(JobSettingsError):
        check_tracking_settings({"cities": ["Sydney"]})
    for words in (NO_KEY, SWITCHED_OFF, DESCRIBE, HUBSPOT_OFF):
        assert "CORESIGNAL" not in words and "_" not in words  # no setting's name on screen


def coo(on: date | None = date(2026, 11, 20)) -> Move:
    return Move(
        kind="new_leader",
        words="Jump on this now: a new COO",
        on=on,
        role="COO",
        title="Chief Operating Officer",
    )


def test_a_move_is_saved_once_whether_an_alert_or_the_tracking_saw_it_first() -> None:
    jump = Move(kind="headcount_jump", words="Jump on this now: staff up 20%", on=None)
    office = Move(
        kind="new_office", words="Jump on this now: a new office in Perth", on=None, place="Perth"
    )
    known = [(NOW - timedelta(days=40), coo()), (NOW - timedelta(days=10), jump)]
    assert same_move_key(coo()) == ("new_leader", "chief operating officer")
    assert same_move_key(jump) is None
    # The COO and the jump were saved; the office is new.
    assert fresh_moves([coo(None), jump, office], known, NOW) == [office]
    # A jump found 40 days ago no longer hides a new one.
    old_jump = [(NOW - timedelta(days=40), jump)]
    assert fresh_moves([jump], old_jump, NOW) == [jump]


def test_a_move_is_a_jump_on_this_now_reason_for_31_days() -> None:
    """Its words are Today's for the same move: no "Jump on this now", and no Core Signal, which
    the source under them names."""
    today = date(2026, 12, 7)
    reason = rank.move_reason(coo(), found_on=date(2026, 12, 7), today=today)
    assert reason is not None
    assert (reason.kind, reason.text, reason.source, reason.jump) == (
        "leader",
        "A new COO.",
        "Core Signal",
        True,
    )
    assert reason.day == date(2026, 11, 20) and reason.url is None
    assert reason.points == rank.MOVE_POINTS
    assert rank.move_reason(coo(), found_on=today - timedelta(days=31), today=today) is not None
    assert rank.move_reason(coo(), found_on=today - timedelta(days=32), today=today) is None


def test_every_kind_of_move_reads_as_its_change_only() -> None:
    today = date(2026, 12, 7)
    moves = [
        Move(
            kind="headcount_jump",
            words="Jump on this now: staff in Australia up 18% since 3 Nov (220 to 260)",
            on=None,
        ),
        Move(kind="new_office", words="Jump on this now: a new office in Perth", on=None),
        Move(kind="capital_raise", words="Jump on this now: a capital raise (Series B)", on=None),
    ]
    reasons = [rank.move_reason(move, found_on=today, today=today) for move in moves]
    assert [reason.text for reason in reasons if reason is not None] == [
        "Staff in Australia up 18% since 3 Nov (220 to 260).",
        "A new office in Perth.",
        "A capital raise (Series B).",
    ]
    assert rank.sentence("a new CFO.") == "A new CFO."  # one full stop, and CFO kept


# --- Which companies, in which order, inside the share ----------------------------------------


@db
async def test_the_tracking_reads_only_tracked_companies_in_order_once_a_month(
    session_factory: Factory,
) -> None:
    await a_hubspot_copy(session_factory)
    fake = FakeCoreSignal(ANSWERS, companies={FREIGHT_ID: ANSWERS[FREIGHT]})
    work = tracker(session_factory, fake, LEADS, PICKS)

    outcome = await work.run(settings(), NOW)

    # A, B, Watch, the pick, then the company with an active deal: never one not tracked.
    assert [what for _, what in asked(fake)] == [ALPHA, BETA, WATCH, PICKED, FREIGHT]
    assert {item.purpose for item in fake.asked} == {"tracking"}
    assert (outcome.tracked, outcome.read, outcome.credits) == (5, 5, 5 * CREDITS_PER_COMPANY)
    assert fake.credits_used == outcome.credits
    async with session_factory() as session:
        rows = (await session.execute(select(CompanyGrowth))).scalars().all()
    assert sorted((row.domain, row.month, row.purpose) for row in rows) == sorted(
        (domain, date(2026, 12, 1), "tracking") for domain in (ALPHA, BETA, WATCH, PICKED, FREIGHT)
    )
    freight = next(row for row in rows if row.domain == FREIGHT)
    assert freight.hubspot_company_id == "301"  # a HubSpot company's snapshot keeps its id

    again = await work.run(settings(), NOW + timedelta(days=7))  # the next Monday
    assert again.read == 0 and again.read_already == 5
    assert len(fake.asked) == 5  # one snapshot a company a month: nothing asked twice


@db
async def test_the_oldest_snapshot_reads_first_and_a_known_id_reads_by_id(
    session_factory: Factory,
) -> None:
    fake = FakeCoreSignal(ANSWERS, companies={FREIGHT_ID: ANSWERS[FREIGHT]})
    newer = lead("lead_a", "Sample Alpha Pty Ltd", ALPHA)
    older = lead("lead_a", "Sample Freight Pty Ltd", FREIGHT)
    await snapshot(session_factory, ALPHA, ANSWERS[ALPHA], at=NOVEMBER)
    await snapshot(session_factory, FREIGHT, ANSWERS[FREIGHT], at=NOVEMBER - timedelta(days=30))
    await tracker(session_factory, fake, [newer, older]).run(settings(), NOW)
    # Sample Freight's snapshot is older, and holds Core Signal's id: it is read first, by id.
    assert asked(fake) == [("collect", str(FREIGHT_ID)), ("enrich", ALPHA)]


@db
async def test_a_company_read_this_month_for_any_purpose_is_not_read_again(
    session_factory: Factory,
) -> None:
    await snapshot(
        session_factory, ALPHA, ANSWERS[ALPHA], at=NOW - timedelta(days=3), purpose="research"
    )
    fake = FakeCoreSignal(ANSWERS)
    outcome = await tracker(session_factory, fake, LEADS).run(settings(), NOW)
    assert [what for _, what in asked(fake)] == [BETA, WATCH]
    assert outcome.read_already == 1


@db
async def test_the_tracking_stays_inside_its_share_of_the_month(session_factory: Factory) -> None:
    """2,000 credits a month and a 2% share: 40 credits. 14 were used by tracking already this
    month (a research's 1,000 don't count), so one read of 14 fits and the next doesn't."""
    await add(
        session_factory,
        CoreSignalCall(at=NOW - timedelta(days=1), purpose="tracking", kind="collect", credits=14),
        CoreSignalCall(at=NOW - timedelta(days=1), purpose="research", kind="enrich", credits=1000),
        CoreSignalCall(at=NOVEMBER, purpose="tracking", kind="enrich", credits=500),  # last month
    )
    fake = FakeCoreSignal(ANSWERS)
    small = settings(coresignal_tracking_share=0.02)
    outcome = await tracker(session_factory, fake, LEADS).run(small, NOW)
    assert [what for _, what in asked(fake)] == [ALPHA]
    assert (outcome.share, outcome.used_before, outcome.read, outcome.left) == (40, 14, 1, 2)
    assert outcome.stopped is not None and "tracking share is used (28 of 40 credits)" in (
        outcome.stopped
    )
    assert "1 Jan" in outcome.stopped

    # A start finds the share used and begins nothing.
    await add(
        session_factory,
        CoreSignalCall(at=NOW, purpose="tracking", kind="enrich", credits=CREDITS_PER_COMPANY),
    )
    with pytest.raises(JobSkipped, match="tracking share is used"):
        await tracker(session_factory, FakeCoreSignal(ANSWERS), LEADS).begin(small, NOW)
    with pytest.raises(JobSkipped, match="share of Core Signal's credits is 0"):
        await tracker(session_factory, fake, LEADS).begin(
            settings(coresignal_tracking_share=0.0), NOW
        )


# --- Privacy: nothing in our HubSpot copy while its switch is off -------------------------------


@db
async def test_while_hubspot_companies_may_not_go_nothing_in_our_copy_is_read(
    session_factory: Factory,
) -> None:
    await a_hubspot_copy(session_factory)
    leads = (
        lead("lead_a", "Sample Known Pty Ltd", KNOWN),  # its website is a HubSpot company's
        lead("lead_a", "Sample Listed Pty Ltd", LISTED, from_hubspot=True),  # a watchlist lead
        lead("lead_watch", "Sample Watch Pty Ltd", WATCH),
    )
    fake = FakeCoreSignal(ANSWERS, companies={FREIGHT_ID: ANSWERS[FREIGHT]})
    off = settings(coresignal_hubspot_ok=False)
    outcome = await tracker(session_factory, fake, leads, PICKS).run(off, NOW)
    # No pick, no deal, no lead whose website is a HubSpot company's, no watchlist lead.
    assert asked(fake) == [("enrich", WATCH)]
    assert (outcome.held_back, outcome.read) == (4, 1)

    on = await tracker(session_factory, fake, leads, PICKS).run(settings(), NOW)
    assert sorted(what for _, what in asked(fake)[1:]) == sorted([KNOWN, LISTED, PICKED, FREIGHT])
    assert on.held_back == 0
    async with session_factory() as session:
        known = await session.scalar(
            select(CompanyGrowth.hubspot_company_id).where(CompanyGrowth.domain == KNOWN)
        )
    assert known == "303"  # the lead's website found its HubSpot company


# --- A key alone reads nothing (Core Signal isn't switched on) ----------------------------------


@db
async def test_a_key_alone_reads_nothing_while_no_project_lists_core_signal(
    session_factory: Factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The live app has a key before Levi's OK: neither the job nor the tracker reads or pays
    until a project switches Core Signal on (`AppSpec.uses_coresignal`, Health's own test)."""
    fake = FakeCoreSignal(ANSWERS)
    off = tracker(session_factory, fake, LEADS, on=False)
    with pytest.raises(JobSkipped, match="switched off"):
        await off.begin(settings(), NOW)
    stopped = await off.run(settings(), NOW)
    assert stopped.stopped == SWITCHED_OFF and fake.asked == []

    # Through the schedule's own start, with a key and the real client: nothing is sent.
    server = FakeCoreSignalServer()
    keyed = settings(coresignal_api_key="cs-test-key-1234567890abcdef")
    real = HttpCoreSignal(
        "cs-test-key-1234567890abcdef",
        ledger=MemoryLedger(),
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(5.0, clock=Ticks()),
    )

    async def keyed_settings(app: FastAPI) -> Settings:
        return keyed

    monkeypatch.setattr("core.coresignal.tracking._settings", keyed_settings)
    app = FastAPI()
    app.state.session_factory = session_factory
    app.state.apps = [
        SimpleNamespace(name="lead_finder", uses_coresignal=lambda: False, coresignal_tracked=None)
    ]
    app.state.coresignal_tracker = Tracker(
        sessions=session_factory,
        sources=lambda: [],
        switched_on=lambda: False,
        coresignal=lambda _: real,
    )
    context = JobContext(app=app, schedule_id=uuid.uuid4(), settings={}, now=NOW)
    with pytest.raises(JobSkipped, match="switched off"):
        await start_tracking(context)
    assert server.requests == []

    blank = settings(coresignal_api_key=None)
    monkeypatch.setattr("core.coresignal.tracking._settings", lambda app: _same(blank))
    with pytest.raises(JobSkipped, match="isn't set up yet"):
        await start_tracking(context)
    await real.aclose()


async def _same(value: Settings) -> Settings:
    return value


# --- When Core Signal fails ---------------------------------------------------------------------


@db
async def test_a_spent_month_stops_the_tracking_and_failures_in_a_row_too(
    session_factory: Factory,
) -> None:
    spent = CoreSignalMonthSpent(
        "This month's Core Signal budget is used", "Paid reads start again on 1 Jan."
    )
    fake = FakeCoreSignal(ANSWERS, failure=spent)
    outcome = await tracker(session_factory, fake, LEADS).run(settings(), NOW)
    assert len(fake.asked) == 1 and outcome.left == 3
    assert (
        outcome.stopped
        == "This month's Core Signal budget is used. Paid reads start again on 1 Jan."
    )

    broken = FakeCoreSignal(ANSWERS, failure=CoreSignalError("Core Signal is busy", "Later."))
    many = (*LEADS, lead("lead_watch", "Sample Untracked Pty Ltd", "sampleuntracked.com.au"))
    outcome = await tracker(session_factory, broken, many).run(settings(), NOW)
    assert len(broken.asked) == 3 and (outcome.failed, outcome.left) == (3, 1)
    assert outcome.stopped is not None and "several times in a row" in outcome.stopped

    unknown = FakeCoreSignal({})  # Core Signal knows none of them: free, and nothing saved
    outcome = await tracker(session_factory, unknown, LEADS).run(settings(), NOW)
    assert (outcome.unknown, outcome.read, outcome.credits) == (3, 0, 0)


# --- A big move: Jump on this now, a Today line, and the Overview's read ------------------------


@db
async def test_a_big_move_makes_jump_on_this_now_and_a_today_line(
    session_factory: Factory,
) -> None:
    await a_hubspot_copy(session_factory)
    await snapshot(session_factory, FREIGHT, ANSWERS[FREIGHT], hubspot_id="301")
    grown = answer(
        "Sample Freight Pty Ltd",
        FREIGHT,
        240,
        company_id=FREIGHT_ID,
        leaders=[("Chief Operating Officer", "2026-11-20")],
        cities=("Sydney", "Brisbane"),
    )
    fake = FakeCoreSignal({}, companies={FREIGHT_ID: grown})
    outcome = await tracker(session_factory, fake).run(settings(), NOW)  # the deal only
    assert asked(fake) == [("collect", str(FREIGHT_ID))]
    assert outcome.moves == 3

    # The one place: core.coresignal_changes, which the Overview reads free.
    async with session_factory() as session:
        found = await recent_moves(session, NOW - timedelta(days=31))
    (change,) = found
    assert (change.source, change.hubspot_id, change.name) == (
        "tracking",
        "301",
        "Sample Freight Pty Ltd",
    )
    assert [move.kind for move in change.moves] == ["headcount_jump", "new_leader", "new_office"]
    assert change.headline == "Jump on this now: staff up 20% since 2 Nov (200 to 240)"
    assert [move.words for move in change.moves][1:] == [
        "Jump on this now: a new COO",
        "Jump on this now: a new office in Brisbane",
    ]
    async with session_factory() as session:
        row = await session.scalar(select(CoreSignalChange))
    assert row is not None and row.changed == [
        "employees_count",
        "key_executive_arrivals",
        "company_locations_full",
    ]
    assert "Jo Sample" not in str(row.moves) + str(row.numbers)  # never a person's name

    # A line in Today: o1 owns Sample Freight (and its deal); o2 doesn't.
    async with session_factory() as session:
        mine = await moves_for_person(session, owner_id="o1", apps=[], since=NOVEMBER)
        theirs = await moves_for_person(session, owner_id="o2", apps=[], since=NOVEMBER)
        lines = await my_moves(session, None, me=None, leads=[], now=NOW)  # sign-in off
    assert [item.id for item in mine] == [change.id] and theirs == []
    assert [line.words for line in lines][1] == "Jump on this now: a new COO"
    assert {(line.name, line.hubspot_id, line.link) for line in lines} == {
        ("Sample Freight Pty Ltd", "301", None)
    }

    # Jump on this now in My accounts: o1's free pass puts Sample Freight first, as a jump.
    today = date(2026, 12, 7)
    async with session_factory() as session:
        listed = await free_pass(
            session,
            Owner("o1", property_ok=False),
            month=scan_month(NOW),
            today=today,
            now=NOW,
            settings=settings(),
        )
    first = listed.ranked[0]
    assert first.candidate.hubspot_id == "301" and first.jump
    assert "A new COO." in [reason.text for reason in first.reasons]

    # The next month's read finds nothing new: the COO and the office aren't saved twice.
    again = await tracker(session_factory, FakeCoreSignal({}, companies={FREIGHT_ID: grown})).run(
        settings(), NOW + timedelta(days=31)
    )
    assert again.read == 1 and again.moves == 0


@db
async def test_a_record_of_another_company_is_kept_but_makes_no_move(
    session_factory: Factory,
) -> None:
    await snapshot(session_factory, ALPHA, ANSWERS[ALPHA])
    other = answer("Southwind Holdings", ALPHA, 400, leaders=[("CEO", "2026-11-25")])
    fake = FakeCoreSignal({ALPHA: other})
    outcome = await tracker(session_factory, fake, [LEADS[2]]).run(settings(), NOW)
    assert (outcome.read, outcome.moves) == (1, 0)
    async with session_factory() as session:
        assert len(await snapshots_of(session, ALPHA)) == 2
        assert await session.scalar(select(func.count()).select_from(CoreSignalChange)) == 0


@db
async def test_a_lead_move_shows_only_with_the_projects_tick(session_factory: Factory) -> None:
    async with session_factory() as session:
        await save_change(
            session,
            source="tracking",
            at=NOW,
            company=ChangeCompany(
                domain=ALPHA, app="lead_finder", name="Sample Alpha Pty Ltd", link="/leads/1"
            ),
            moves=[coo()],
        )
        await session.commit()
    async with session_factory() as session:
        with_tick = await my_moves(session, None, me=None, leads=[COMPANY_LEADS], now=NOW)
        without = await my_moves(session, None, me=None, leads=[], now=NOW)
        overview = await recent_moves(session, NOW - timedelta(days=1))
    assert [(line.name, line.link, line.hubspot_id) for line in with_tick] == [
        ("Sample Alpha Pty Ltd", "/leads/1", None)
    ]
    assert without == []
    assert overview[0].app == "lead_finder"  # the Overview can leave it out without the tick


@db
async def test_recent_moves_are_newest_first_and_an_alert_without_a_move_isnt_one(
    session_factory: Factory,
) -> None:
    async with session_factory() as session:
        for days, name in ((3, "Sample Older"), (1, "Sample Newer")):
            await save_change(
                session,
                source="tracking",
                at=NOW - timedelta(days=days),
                company=ChangeCompany(domain=f"{name.split()[1].lower()}.com.au", hubspot_id=name),
                moves=[coo()],
            )
        saved = await save_change(  # an alert is kept as the event it was, with no move
            session,
            source="alerts",
            at=NOW,
            company=ChangeCompany(domain="samplequiet.com.au"),
            moves=[],
            changed=["employees_count"],
            numbers={"headcount": 12},
        )
        await session.commit()
        found = await recent_moves(session, NOW - timedelta(days=7), limit=5)
        assert [item.hubspot_id for item in found] == ["Sample Newer", "Sample Older"]
        assert saved is not None and saved.moves == []
        assert len(await recent_moves(session, NOW - timedelta(days=2))) == 1


# --- The projects' lists -------------------------------------------------------------------------


@db
async def test_the_lead_finders_open_leads_are_tracked(session_factory: Factory) -> None:
    rows = [
        make_lead("Sample Alpha Pty Ltd", domain=ALPHA, tier="A"),
        make_lead("Sample Beta Pty Ltd", domain=BETA, tier="B", result="director_review"),
        make_lead("Sample Watch Pty Ltd", domain=WATCH, result="watch", tier="C"),
        make_lead(
            "Sample Watched Pty Ltd", domain="samplewatched.com.au", tier="C", status="watching"
        ),
        make_lead("Sample Listed Pty Ltd", domain=LISTED, tier="A", origin="hubspot"),
        # Its HubSpot match is still a maybe: held back like a HubSpot company (PLAN-V30's review)
        make_lead(
            "Sample Maybe Pty Ltd",
            domain="samplemaybe.com.au",
            tier="B",
            hubspot_status="possible_match",
        ),
        make_lead("Sample Cee Pty Ltd", domain="samplecee.com.au", tier="C"),
        make_lead("Sample Drop Pty Ltd", domain="sampledrop.com.au", tier="A", result="drop"),
        make_lead(
            "Sample Rejected Pty Ltd", domain="samplerej.com.au", tier="A", status="rejected"
        ),
        make_lead("Sample Sent Pty Ltd", domain="samplesent.com.au", tier="A", status="sent"),
        make_lead("Sample Test Pty Ltd", domain="sampletest.com.au", tier="A", is_test=True),
        make_lead("Sample Nosite Pty Ltd", tier="A", domain=None),
    ]
    async with session_factory() as session:
        session.add_all(rows)
        await session.commit()
        # A newer research of Sample Beta that drops it: the newest decides.
        session.add(make_lead("Sample Beta Pty Ltd", domain=BETA, tier="A", result="drop"))
        await session.commit()
        found = await tracked_leads(session)
    assert sorted((item.name, item.kind, item.from_hubspot) for item in found) == [
        ("Sample Alpha Pty Ltd", "lead_a", False),
        ("Sample Listed Pty Ltd", "lead_a", True),
        ("Sample Maybe Pty Ltd", "lead_b", True),
        ("Sample Watch Pty Ltd", "lead_watch", False),
        ("Sample Watched Pty Ltd", "lead_watch", False),
    ]
    alpha = next(item for item in found if item.domain == ALPHA)
    assert (alpha.app, alpha.link) == ("lead_finder", f"/leads/{rows[0].id}")


@db
async def test_each_owners_newest_picks_are_tracked(session_factory: Factory) -> None:
    await a_hubspot_copy(session_factory)

    def pick(month: date, owner: str, hubspot_id: str, rank_: int) -> AccountPick:
        return AccountPick(
            month=month,
            owner_id=owner,
            hubspot_id=hubspot_id,
            company_name=f"Sample {hubspot_id}",
            rank=rank_,
            score=40,
        )

    await add(
        session_factory,
        pick(date(2026, 11, 1), "o1", "302", 1),
        pick(date(2026, 10, 1), "o1", "303", 1),  # an older list: not tracked
        pick(date(2026, 10, 1), "o2", "301", 1),  # o2's newest is October
        pick(date(2026, 10, 1), "o2", "999", 2),  # a company our copy doesn't have
    )
    async with session_factory() as session:
        found = await tracked_picks(session)
    # Best first (rank, then id): o2's 301, o1's 302, then o2's second. 303 was an older list.
    assert [(item.hubspot_id, item.domain, item.name) for item in found] == [
        ("301", FREIGHT, "Sample Freight Pty Ltd"),
        ("302", PICKED, "Sample Picked Pty Ltd"),
        ("999", None, "Sample 999"),  # left out at reading: no website
    ]
    assert {(item.kind, item.from_hubspot) for item in found} == {("pick", True)}


def test_an_outcome_logs_counts_only() -> None:
    outcome = Outcome(month="2026-12", read=2, done=[ALPHA, BETA])
    fields = outcome.log_fields()
    assert ALPHA not in str(fields) and "done" not in fields
    assert fields["read"] == 2


def test_a_record_reads_its_leaders_title_and_day_only() -> None:
    record: GrowthRecord = read_record(
        answer("Sample Freight Pty Ltd", FREIGHT, 1, leaders=[("COO", "2026-11-20")])
    )
    assert record.leaders_joined == (LeaderMove(title="COO", on=date(2026, 11, 20)),)
