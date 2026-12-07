"""PLAN-V35 T5-6: Leads that worked, under BD pipeline.

- a lead worked when its company had a meeting that wasn't cancelled, or a deal opened, within
  4 weeks of being sent; one lead a company; counted by source, sign and industry;
- a month counts the leads sent two months before, in Melbourne's months;
- "Not enough data yet" before 3 saved months, and then nothing is ranked or suggested;
- small numbers say so: a group with fewer than 5 leads is never the best, never suggested, and
  never named to Claude;
- Claude's lines pass the number check, and its suggestions are ids from code's own list;
- AI off, an empty month and the job twice each behave; the page reads saved rows only;
- the Lead Finder hands over what found each lead through core's hook.

Every name is made up, and Claude is a fake: no request leaves the test.
"""

import re
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select

from apps.dashboards import jobs
from apps.dashboards import leads_worked as lw
from apps.dashboards.leads_worked import LeadsWorkedAnswer
from apps.dashboards.note_runner import NOTHING_KEPT
from apps.dashboards.tables import DashboardNote
from apps.dashboards.words import MELBOURNE
from apps.lead_finder.dashboard_facts import found_leads
from core.ai_notes import HELPERS, off_words
from core.auth.models import User
from core.bd_counts import Deal, Meeting
from core.claude.forms import form_size
from core.config import Settings
from core.dashboard_facts import FoundLead
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotMeeting, HubSpotWrite
from core.schedules.jobs import JobContext, JobSkipped
from tests.core.auth_world import World, make_platform_admin
from tests.dashboards.ai_fakes import FakeClaude, use_claude
from tests.dashboards.samples import NOW
from tests.dashboards.test_api import API, add, as_person, person
from tests.lead_finder.factories import make_lead

ON = Settings(
    _env_file=None, ai_leads_worked_enabled=True, anthropic_api_key=None, auth_required=True
)
OFF = Settings(_env_file=None, anthropic_api_key=None, auth_required=True)
AUG, SEP, OCT = date(2026, 8, 1), date(2026, 9, 1), date(2026, 10, 1)


def at(month: int, day: int, hour: int = 10) -> datetime:
    """A moment in 2026, on Melbourne's clock."""
    return datetime(2026, month, day, hour, tzinfo=MELBOURNE)


def lead(
    company: str,
    sent: datetime,
    *,
    sign: str | None = "fast_growth",
    source: str = "web",
    industry: str | None = None,
) -> FoundLead:
    words = {"web": "Web search", "property_daily": "Property Daily"}
    return FoundLead(
        id=f"lead-{company}-{sent:%m%d}",
        hubspot_company_id=company,
        sent_at=sent,
        source=source,
        source_label=words.get(source, source),
        sign=sign,
        sign_label=sign.replace("_", " ").capitalize() if sign else None,
        industry=industry,
        industry_label=industry.capitalize() if industry else None,
    )


def held(company: str, starts: datetime, *, cancelled: bool = False) -> Meeting:
    return Meeting(
        id=f"m-{company}-{starts:%m%d}",
        company_id=company,
        owner_id="o1",
        starts_at=starts,
        cancelled=cancelled,
    )


# --- Pure code: months, outcomes and counts ------------------------------------------------------


def test_a_period_is_melbournes_month_and_counts_the_leads_of_two_months_before() -> None:
    assert lw.month_of(NOW) == date(2026, 12, 1)
    # 30 Nov, 1:30 pm in UTC is already 1 Dec in Melbourne.
    assert lw.month_of(datetime(2026, 11, 30, 13, 30, tzinfo=UTC)) == date(2026, 12, 1)
    assert lw.cohort_of(date(2026, 12, 1)) == OCT
    assert lw.cohort_of(date(2027, 1, 1)) == date(2026, 11, 1)
    assert lw.cohort_of(date(2027, 2, 1)) == date(2026, 12, 1)
    assert lw.months_before(date(2026, 12, 1), -1) == date(2027, 1, 1)
    since, until = lw.month_window(OCT)
    first, next_first = at(10, 1, 0), at(11, 1, 0)
    assert since < first <= until  # the month's first midnight is inside the window
    assert not since < next_first <= until  # the next month's isn't
    assert lw.span_words([AUG, SEP, OCT]) == "August 2026 to October 2026"
    assert lw.span_words([OCT]) == "October 2026"


def test_a_lead_worked_with_a_held_meeting_or_a_deal_within_4_weeks() -> None:
    sent = at(10, 5)
    leads = [lead(str(n), sent) for n in range(1, 8)]
    meetings = [
        held("1", sent + timedelta(days=15)),  # met
        held("2", sent + timedelta(days=15), cancelled=True),  # cancelled: not met
        held("3", sent + timedelta(days=29)),  # too late
        held("4", sent - timedelta(days=3)),  # before it was sent
        held("5", sent + timedelta(days=28)),  # the last day counts
    ]
    deals = [
        Deal(id="d6", company_id="6", opened=date(2026, 11, 2)),  # 28 days after: a deal
        Deal(id="d2", company_id="2", opened=date(2026, 11, 3)),  # 29 days after: too late
        Deal(id="d7", company_id="7", opened=date(2026, 9, 1)),  # opened before: not this lead's
        Deal(id="d1", company_id="1", opened=None),  # no day: can't count
    ]
    found = {one.lead.hubspot_company_id: one for one in lw.outcomes_of(leads, meetings, deals)}
    assert [key for key, one in found.items() if one.met] == ["1", "5"]
    assert [key for key, one in found.items() if one.deal] == ["6"]


def test_a_company_sent_twice_in_a_month_is_one_lead_its_first_send() -> None:
    first = lead("1", at(10, 5), sign="fast_growth")
    again = lead("1", at(10, 20), sign="lease_ending")
    (one,) = lw.outcomes_of([again, first], [], [])
    assert one.lead is first
    counts = lw.count_month(OCT, [one])
    assert (counts.sent, [group.key for group in counts.sign]) == (1, ["fast_growth"])


def test_a_month_is_counted_by_source_sign_and_industry() -> None:
    sent = at(10, 5)
    leads = [
        lead("1", sent, sign="fast_growth", industry="logistics"),
        lead("2", sent, sign="fast_growth"),
        lead("3", sent, sign="lease_ending", source="property_daily"),
        lead("4", sent, sign=None, source="unknown"),
    ]
    meetings = [held("1", sent + timedelta(days=5)), held("3", sent + timedelta(days=9))]
    deals = [Deal(id="d1", company_id="1", opened=date(2026, 10, 30))]
    counts = lw.count_month(OCT, lw.outcomes_of(leads, meetings, deals))
    assert (counts.sent, counts.met, counts.deals) == (4, 2, 1)
    assert [(g.key, g.sent, g.met, g.deals) for g in counts.source] == [
        ("property_daily", 1, 1, 0),
        ("unknown", 1, 0, 0),
        ("web", 2, 1, 1),
    ]
    assert [(g.key, g.sent, g.met) for g in counts.sign] == [
        ("fast_growth", 2, 1),
        ("lease_ending", 1, 1),
    ]  # the lead with no sign is in no sign's group
    assert [(g.key, g.label, g.sent) for g in counts.industry] == [("logistics", "Logistics", 1)]
    # It goes into the row and comes back the same.
    assert lw.MonthCounts.model_validate(counts.model_dump(mode="json")) == counts


def month(first: date, signs: dict[str, tuple[int, int]]) -> lw.MonthCounts:
    """A month's counts with only signs: each sign's (sent, met)."""
    groups = [
        lw.GroupCount(key=key, label=key.replace("_", " ").capitalize(), sent=sent, met=met)
        for key, (sent, met) in signs.items()
    ]
    return lw.MonthCounts(
        month=first,
        sent=sum(sent for sent, _ in signs.values()),
        met=sum(met for _, met in signs.values()),
        sign=groups,
    )


def three_months() -> lw.Window:
    """Fast growth: 6 leads, 3 met. Lease ending: 5 leads, 1 met. New ceo: 2 leads, both met."""
    return lw.window_of(
        [
            month(AUG, {"fast_growth": (2, 1), "lease_ending": (2, 0)}),
            month(SEP, {"fast_growth": (2, 1), "lease_ending": (2, 1), "new_ceo": (1, 1)}),
            month(OCT, {"fast_growth": (2, 1), "lease_ending": (1, 0), "new_ceo": (1, 1)}),
        ]
    )


def test_before_three_months_it_says_not_enough_data_and_ranks_nothing() -> None:
    two = lw.window_of(
        [
            month(AUG, {"fast_growth": (6, 3), "lease_ending": (5, 0)}),
            month(SEP, {"fast_growth": (6, 3), "lease_ending": (5, 0)}),
        ]
    )
    assert not two.enough_months
    assert two.best("sign") is None and lw.code_look_for(two) == []
    assert lw.ask_of(two, NOW) is None  # Claude isn't asked
    (line,) = lw.code_lines(two)
    assert line.startswith("Not enough data yet: 2 of the 3 months it needs are counted.")
    (one,) = lw.code_lines(lw.window_of([month(AUG, {})]))
    assert one == "Not enough data yet: 1 of the 3 months it needs is counted."
    assert lw.code_lines(lw.window_of([])) == [
        "Not enough data yet: 0 of the 3 months it needs are counted."
    ]


def test_a_group_with_too_few_leads_is_never_the_best_however_well_it_did() -> None:
    window = three_months()
    signs = {group.key: group for group in window.groups["sign"]}
    assert (signs["new_ceo"].sent, signs["new_ceo"].met, signs["new_ceo"].enough) == (2, 2, False)
    assert signs["new_ceo"].too_few_words == "Only 2 leads: too few to judge."
    best = window.best("sign")
    assert best is not None and best.key == "fast_growth"  # half its 6 leads, not New ceo's 2 of 2
    # It shows last, after the groups that can be judged.
    assert [group.key for group in window.groups["sign"]] == [
        "fast_growth",
        "lease_ending",
        "new_ceo",
    ]
    assert [group.key for group in lw.code_look_for(window)] == ["fast_growth"]
    lines = lw.code_lines(window)
    assert lines[0] == (
        "13 leads went to HubSpot in August 2026 to October 2026: 6 had a meeting within 4 "
        "weeks, and 0 a deal."
    )
    assert lines[1] == ("By sign, Fast growth did best so far: 3 of its 6 leads had a meeting.")
    assert "New ceo" not in " ".join(lines)


def test_nothing_is_the_best_without_two_groups_to_compare_or_on_a_tie() -> None:
    alone = lw.window_of(
        [month(first, {"fast_growth": (2, 1), "new_ceo": (1, 1)}) for first in (AUG, SEP, OCT)]
    )
    assert alone.best("sign") is None
    assert "only Fast growth has 5 leads or more" in lw.code_lines(alone)[1]
    tie = lw.window_of(
        [month(first, {"fast_growth": (2, 1), "lease_ending": (2, 1)}) for first in (AUG, SEP, OCT)]
    )
    assert tie.best("sign") is None
    assert "no group is clearly ahead" in lw.code_lines(tie)[1]
    none_met = lw.window_of(
        [month(first, {"fast_growth": (2, 0), "lease_ending": (2, 0)}) for first in (AUG, SEP, OCT)]
    )
    assert none_met.best("sign") is None and lw.code_look_for(none_met) == []
    small = lw.window_of([month(first, {"new_ceo": (1, 1)}) for first in (AUG, SEP, OCT)])
    assert lw.ask_of(small, NOW) is None  # nothing can be judged, so Claude isn't asked
    assert lw.code_lines(small)[1] == "No sign has 5 leads yet: too few to say which works best."


def test_claude_sees_the_groups_that_can_be_judged_and_small_ones_only_as_a_count() -> None:
    ask = lw.ask_of(three_months(), NOW)
    assert ask is not None
    for block in ("today", "period", "groups", "too_few"):
        assert f"<{block}>" in ask.text and f"</{block}>" in ask.text
    assert "Fast growth" in ask.text and "Lease ending" in ask.text
    assert "New ceo" not in ask.text  # too few leads: never named, so never ranked
    assert '"groups_with_too_few_leads": "1"' in ask.text
    assert '"their_leads_together": "2"' in ask.text
    assert {key: group.key for key, group in ask.listed.items()} == {
        "g1": "fast_growth",
        "g2": "lease_ending",
    }
    assert '"share_with_a_meeting": "50%"' in ask.text
    assert '"a_lead_worked_within": "4 weeks of being sent"' in ask.text


def test_claudes_lines_pass_the_number_check_and_its_ids_must_be_on_the_list() -> None:
    ask = lw.ask_of(three_months(), NOW)
    assert ask is not None
    kept = lw.keep(
        LeadsWorkedAnswer(
            lines=[
                "Fast growth did best: 3 of its 6 leads had a meeting within four weeks.",
                "Lease ending brought 5 leads. It converts at 77%.",
                "New leads doubled to 400 this quarter.",
            ],
            look_for=["g1", "g9", "G1", "new_ceo", "g2"],
        ),
        ask,
    )
    assert kept.lines == (
        "Fast growth did best: 3 of its 6 leads had a meeting within four weeks.",
        "Lease ending brought 5 leads.",
    )
    assert kept.extra["look_for"] == [
        {"by": "sign", "key": "fast_growth", "label": "Fast growth"},
        {"by": "sign", "key": "lease_ending", "label": "Lease ending"},
    ]
    assert kept.extra["look_for_by"] == "ai"
    assert kept.dropped == 2 + 3  # two sentences, and three ids that aren't code's or repeat


def test_the_form_claude_fills_in_is_small() -> None:
    size = form_size(LeadsWorkedAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)


# --- The Lead Finder's hook, the job and the page, on the test database --------------------------


@pytest.fixture
def claude(world: World) -> Iterator[FakeClaude]:
    for fake in use_claude(world):
        fake.answers[LeadsWorkedAnswer] = good
        yield fake


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al-khair Pama")


def good(prompt: str) -> LeadsWorkedAnswer:
    """An answer that uses only what the request gave, and suggests the first group."""
    sent = re.search(r'"leads_sent": "(\d+)"', prompt)
    assert sent is not None, prompt
    return LeadsWorkedAnswer(
        lines=[
            f"{sent.group(1)} leads went to HubSpot in the months counted.",
            "Fast growth brought the most meetings.",
            "Look for more companies that are growing fast.",
        ],
        look_for=["g1"],
    )


async def send_lead(
    world: World,
    hubspot_id: str,
    sent: datetime,
    found_by: dict[str, Any] | None,
    *,
    met: bool = False,
    deal: bool = False,
    **changes: Any,
) -> None:
    """One made-up lead sent to HubSpot then, with what found it; a meeting 10 days later and a
    deal 20 days later when asked."""
    row = make_lead(
        f"Sample Company {hubspot_id}",
        status="sent",
        hubspot_id=hubspot_id,
        hubspot_status="in_hubspot",
        found_by=found_by,
        **changes,
    )
    rows: list[object] = [
        row,
        HubSpotCompany(hubspot_id=hubspot_id, name=f"Sample Company {hubspot_id}", source="api"),
    ]
    if met:
        rows.append(
            HubSpotMeeting(
                hubspot_id=f"m{hubspot_id}",
                hubspot_company_id=hubspot_id,
                owner_id="o1",
                title="Intro",
                starts_at=sent + timedelta(days=10),
            )
        )
    if deal:
        rows.append(
            HubSpotDeal(
                hubspot_deal_id=f"d{hubspot_id}",
                hubspot_company_id=hubspot_id,
                name=f"Sample deal {hubspot_id}",
                created_in_hubspot=(sent + timedelta(days=20)).date(),
            )
        )
    await add(world, *rows)
    await add(
        world,
        HubSpotWrite(
            app="lead_finder",
            subject=f"lead:{row.id}",
            status="done",
            plan={},
            result={},
            hubspot_company_id=hubspot_id,
            finished_at=sent,
        ),
    )


WEB_GROWTH = {"source": "web", "sign": "fast_growth"}
DAILY_LEASE = {"source": "property_daily", "sign": "lease_ending"}


async def a_month_of_leads(world: World, number: int, *, extra: bool = False) -> None:
    """A month's leads, sent on its 10th: two fast growth leads from the web (one met, and with a
    deal) and two lease endings from Property Daily (none met). `extra`: one new CEO lead that
    met."""
    sent = at(number, 10)
    await send_lead(world, f"{number}01", sent, WEB_GROWTH, met=True, deal=True)
    await send_lead(world, f"{number}02", sent, WEB_GROWTH)
    await send_lead(world, f"{number}03", sent, DAILY_LEASE)
    await send_lead(world, f"{number}04", sent, DAILY_LEASE)
    if extra:
        await send_lead(world, f"{number}05", sent, {"source": "web", "sign": "new_ceo"}, met=True)


async def three_months_of_leads(world: World) -> None:
    await a_month_of_leads(world, 8)
    await a_month_of_leads(world, 9)
    await a_month_of_leads(world, 10, extra=True)


# The job's three starts: on the 1st of October, November and December (9:00 in Melbourne).
STARTS = (at(10, 1, 9), at(11, 1, 9), at(12, 1, 9))


async def rows_of(world: World) -> list[DashboardNote]:
    async with world.factory() as db:
        found = await db.scalars(
            select(DashboardNote)
            .where(DashboardNote.kind == "leads_worked")
            .order_by(DashboardNote.period_start)
        )
        return list(found.all())


async def shown(world: World, login: str = "alkhair") -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(f"{API}/bd/leads-worked")
    assert answer.status_code == 200, answer.text
    body: dict[str, Any] = answer.json()
    return body


def group(body: dict[str, Any], by: str, key: str) -> dict[str, Any]:
    return next(item for item in body[f"by_{by}"] if item["key"] == key)


@pytest.mark.integration
async def test_the_lead_finder_hands_over_what_found_each_sent_lead(world: World) -> None:
    sent = at(10, 10)
    await send_lead(world, "701", sent, WEB_GROWTH)
    await send_lead(world, "702", sent, DAILY_LEASE)
    await send_lead(world, "703", sent, None)  # an older lead: nothing kept what found it
    await send_lead(world, "704", sent, {"odd": "shape"})  # can't be read: not known
    await send_lead(world, "705", sent, WEB_GROWTH, is_test=True)  # a test lead never counts
    await send_lead(world, "706", at(11, 2), WEB_GROWTH)  # the next month's
    since, until = lw.month_window(OCT)
    async with world.factory() as db:
        found = {one.hubspot_company_id: one for one in await found_leads(db, since, until)}
    assert sorted(found) == ["701", "702", "703", "704"]
    assert (found["701"].source, found["701"].source_label) == ("web", "Web search")
    assert (found["701"].sign, found["701"].sign_label) == ("fast_growth", "Fast growth")
    assert (found["702"].source_label, found["702"].sign_label) == (
        "Property Daily",
        "Lease ending",
    )
    for unknown in (found["703"], found["704"]):
        assert (unknown.source, unknown.sign) == ("unknown", None)
        assert unknown.source_label == "The watchlist, a typed name or an older lead"
    assert found["701"].sent_at == sent


@pytest.mark.integration
async def test_three_months_of_made_up_leads_give_the_counts_and_what_to_look_for(
    world: World, boss: User, claude: FakeClaude
) -> None:
    await three_months_of_leads(world)

    await jobs.write_month(world.app, ON, STARTS[0])
    first = await shown(world)
    assert (first["status"], first["status_words"]) == ("not_enough", "Not enough data yet")
    assert (first["months"], first["months_needed"], first["sent"], first["met"]) == (1, 3, 4, 1)
    assert first["lines"][0].startswith(
        "Not enough data yet: 1 of the 3 months it needs is counted."
    )
    assert first["look_for"] == [] and first["ai_written"] is False
    assert not any(item["best"] for item in first["by_sign"] + first["by_source"])
    await jobs.write_month(world.app, ON, STARTS[1])
    assert (await shown(world))["status"] == "not_enough"
    assert claude.asked == []  # nothing to write about before the third month

    done = await jobs.write_month(world.app, ON, STARTS[2])

    assert (done.made, done.skipped, done.failed) == (1, 0, 0)
    assert len(claude.of(LeadsWorkedAnswer)) == 1
    body = await shown(world)
    assert (body["title"], body["status"], body["status_words"]) == (
        "Leads that worked",
        "ready",
        None,
    )
    assert (body["months"], body["first_month"], body["last_month"], body["period_words"]) == (
        3,
        "2026-08-01",
        "2026-10-01",
        "August 2026 to October 2026",
    )
    assert (body["sent"], body["met"], body["deals"]) == (13, 4, 3)
    growth = group(body, "sign", "fast_growth")
    assert (growth["label"], growth["sent"], growth["met"], growth["deals"]) == (
        "Fast growth",
        6,
        3,
        3,
    )
    assert (growth["enough"], growth["met_share_text"], growth["best"], growth["note"]) == (
        True,
        "50%",
        True,
        None,
    )
    lease = group(body, "sign", "lease_ending")
    assert (lease["sent"], lease["met"], lease["best"], lease["met_share_text"]) == (
        6,
        0,
        False,
        "0%",
    )
    # Small numbers say so: 1 lead that met is not "the best".
    new_ceo = group(body, "sign", "new_ceo")
    assert (new_ceo["sent"], new_ceo["met"], new_ceo["enough"], new_ceo["best"]) == (
        1,
        1,
        False,
        False,
    )
    assert new_ceo["note"] == "Only 1 lead: too few to judge."
    assert (new_ceo["met_share"], new_ceo["met_share_text"]) == (None, None)
    assert [item["key"] for item in body["by_sign"]] == ["fast_growth", "lease_ending", "new_ceo"]
    web = group(body, "source", "web")
    assert (web["label"], web["sent"], web["met"], web["best"]) == ("Web search", 7, 4, True)
    daily = group(body, "source", "property_daily")
    assert (daily["label"], daily["sent"], daily["met"]) == ("Property Daily", 6, 0)
    assert body["by_industry"] == []
    # Claude's lines, checked, and its suggestion from code's own list.
    assert body["ai_written"] is True and body["reason"] is None
    assert body["lines"] == [
        "13 leads went to HubSpot in the months counted.",
        "Fast growth brought the most meetings.",
        "Look for more companies that are growing fast.",
    ]
    assert body["look_for"] == [{"by": "sign", "key": "fast_growth", "label": "Fast growth"}]
    assert (body["min_leads"], body["within_days"], body["link"]) == (5, 28, "/reporting/bd")
    # What Claude was given: counts and code's labels. No company, and no small group's name.
    (request,) = claude.of(LeadsWorkedAnswer)
    assert "Sample Company" not in request["prompt"] and "New CEO" not in request["prompt"]
    assert "Fast growth" in request["prompt"] and "Property Daily" in request["prompt"]
    # Reading it again asks Claude nothing.
    await shown(world)
    assert len(claude.asked) == 1
    rows = await rows_of(world)
    assert [(row.period_start, row.status, row.module) for row in rows] == [
        (date(2026, 10, 1), "ready", "bd"),
        (date(2026, 11, 1), "ready", "bd"),
        (date(2026, 12, 1), "ready", "bd"),
    ]
    assert rows[0].extra["month"]["month"] == "2026-08-01"


@pytest.mark.integration
async def test_a_wrong_number_from_claude_leaves_codes_lines_and_codes_suggestions(
    world: World, boss: User, claude: FakeClaude
) -> None:
    await three_months_of_leads(world)
    claude.answers[LeadsWorkedAnswer] = LeadsWorkedAnswer(
        lines=["Fast growth converts at 91%.", "It brought 250 leads.", "Web search won 88 deals."],
        look_for=["g2"],
    )
    for start in STARTS:
        await jobs.write_month(world.app, ON, start)
    body = await shown(world)
    assert body["ai_written"] is False and body["reason"] == NOTHING_KEPT
    assert body["lines"][0] == (
        "13 leads went to HubSpot in August 2026 to October 2026: 4 had a meeting within 4 "
        "weeks, and 3 a deal."
    )
    assert (
        "By sign, Fast growth did best so far: 3 of its 6 leads had a meeting." in (body["lines"])
    )
    assert not any("91" in line or "250" in line or "88" in line for line in body["lines"])
    # Code's own suggestions stay: a sign first, then a source. Never a group that had no meeting.
    assert body["look_for"] == [
        {"by": "sign", "key": "fast_growth", "label": "Fast growth"},
        {"by": "source", "key": "web", "label": "Web search"},
    ]


@pytest.mark.integration
async def test_with_ai_off_the_month_is_still_counted_with_codes_lines(
    world: World, boss: User, claude: FakeClaude
) -> None:
    await three_months_of_leads(world)
    for start in STARTS:
        await jobs.write_month(world.app, OFF, start)
    assert claude.asked == []
    body = await shown(world)
    assert (body["status"], body["ai_written"]) == ("ready", False)
    assert body["reason"] == off_words(HELPERS["leads_worked"])
    assert len(body["lines"]) == 3 and body["look_for"]


@pytest.mark.integration
async def test_a_month_written_while_ai_was_off_is_written_by_ai_once_it_is_on(
    world: World, boss: User, claude: FakeClaude
) -> None:
    """The review's case: Leads that worked said "switched off" for a month."""
    await three_months_of_leads(world)
    for start in STARTS:
        await jobs.write_month(world.app, OFF, start)
    before = [(row.id, row.period_start) for row in await rows_of(world)]
    assert claude.asked == [] and len(before) == 3
    # Still off the next morning: the start on time leaves the month as it is
    still = await jobs.write_month(world.app, OFF, STARTS[2] + timedelta(days=1))
    assert (still.made, still.skipped) == (0, 1)
    # Switched on: the next start on time takes this month's row, and AI writes it
    done = await jobs.write_month(world.app, ON, STARTS[2] + timedelta(days=2))
    assert (done.made, done.skipped) == (1, 0)
    assert len(claude.asked) == 1
    rows = await rows_of(world)
    assert [(row.id, row.period_start) for row in rows] == before  # no new row
    assert [row.ai_written for row in rows] == [False, False, True]  # this month's only
    body = await shown(world)
    assert (body["ai_written"], body["reason"]) == (True, None)
    # ... and once: with AI text it is never asked for again, by a start on time or by hand
    for by_hand in (False, True):
        again = await jobs.write_month(
            world.app, ON, STARTS[2] + timedelta(days=3), by_hand=by_hand
        )
        assert (again.made, again.skipped) == (0, 1)
    assert len(claude.asked) == 1


@pytest.mark.integration
async def test_an_empty_month_is_saved_with_zeros_and_asks_claude_nothing(
    world: World, boss: User, claude: FakeClaude
) -> None:
    nothing = await shown(world)  # before any month is saved
    assert (nothing["status"], nothing["months"], nothing["made_at"]) == ("not_enough", 0, None)
    assert nothing["lines"] == ["Not enough data yet: 0 of the 3 months it needs are counted."]
    for start in STARTS:
        await jobs.write_month(world.app, ON, start)
    assert claude.asked == []
    body = await shown(world)
    assert (body["status"], body["months"], body["sent"], body["met"]) == ("ready", 3, 0, 0)
    assert body["lines"] == [
        "No leads went to HubSpot in August 2026 to October 2026, so nothing is ranked."
    ]
    assert body["look_for"] == [] and body["by_source"] == [] and body["ai_written"] is False
    (first, *_rest) = await rows_of(world)
    assert first.extra["month"] == {
        "month": "2026-08-01",
        "sent": 0,
        "met": 0,
        "deals": 0,
        "source": [],
        "sign": [],
        "industry": [],
    }


@pytest.mark.integration
async def test_the_job_twice_in_a_month_writes_one_row_and_pays_once(
    world: World, boss: User, claude: FakeClaude
) -> None:
    await three_months_of_leads(world)
    for start in STARTS:
        await jobs.write_month(world.app, ON, start)
    again = await jobs.write_month(world.app, ON, STARTS[2] + timedelta(days=3))
    assert (again.made, again.skipped) == (0, 1)
    assert len(await rows_of(world)) == 3 and len(claude.asked) == 1
    context = JobContext(world.app, uuid.uuid4(), {}, STARTS[2] + timedelta(days=3))
    with pytest.raises(JobSkipped) as skipped:
        await jobs.start_leads_worked(context)
    assert skipped.value.reason == jobs.MONTH_WRITTEN
    month_job = jobs.JOBS[1]
    assert month_job.estimate is not None
    estimate = await month_job.estimate(context)
    assert estimate.typical_usd == 0 and "written already" in estimate.basis


@pytest.mark.integration
async def test_the_schedules_start_counts_the_month_in_the_background(
    world: World, boss: User, claude: FakeClaude
) -> None:
    await a_month_of_leads(world, 10)
    context = JobContext(world.app, uuid.uuid4(), {}, STARTS[2])
    result = await jobs.start_leads_worked(context)
    assert result.ref == "leads-worked:2026-12-01"
    await world.app.state.leads_worked_job
    assert not await jobs.leads_worked_running(context)
    (row,) = await rows_of(world)
    assert (row.status, row.extra["month"]["sent"], row.extra["month"]["met"]) == ("ready", 4, 1)


@pytest.mark.integration
async def test_leads_that_worked_needs_the_bd_pipeline_tick(world: World, boss: User) -> None:
    await person(world, "sales", ["dashboards.sales"])
    await person(world, "bdrep", ["dashboards.bd"])
    async with as_person(world, "sales") as browser:
        refused = await browser.get(f"{API}/bd/leads-worked")
    assert refused.status_code == 403, refused.text
    assert refused.json()["code"] == "feature_not_allowed"
    assert (await shown(world, "bdrep"))["status"] == "not_enough"
