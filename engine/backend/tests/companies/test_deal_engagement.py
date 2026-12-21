"""The engagement facts and the three engagement checks (PLAN-V40 T1-3, choices 6 and 7).

Done when (PLAN-V40 T1-3): tests show each new check flags and clears, sits last, and never
counts toward the rating; the list loads its engagement facts in two queries, not one a deal; and
Today's and the Assistant's tests still pass (their own files, unchanged).

First the pure code (the checks, and the facts from a company's calls and meetings), then the
test database: which calls and meetings count, the two queries, the Deals list and Today.
Made-up names only (Northwind, Sample Logistics Pty Ltd, Mia Sample, Jo Sample, Dana Reid).
"""

from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine

from apps.companies.deals import store
from apps.companies.deals.checks import (
    CHECK_IDS,
    MEETINGS_KEPT_DAYS,
    MELBOURNE,
    RULES_FILE,
    CheckResult,
    DealFacts,
    EngagementFacts,
    Reached,
    Touch,
    check_deal,
    engagement_facts,
    lease_end_ahead,
    load_rules,
    read_rules,
)
from apps.companies.deals.scores import score_deal
from core.api.deps import settings_dependency
from core.config import Settings
from core.hubspot.mapping import load_field_map
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOwner,
)
from tests.companies.helpers import API, add, company, office
from tests.companies.test_deal_checks import GOOD, QUIET, TODAY
from tests.companies.test_deals_tab import TICK, a_copy, deal
from tests.companies.test_today import signed_in, today
from tests.companies.test_today_deal_steps import WITH_DEALS
from tests.core.auth_world import START, World

RULES = load_rules()
NEW = ("no_meeting", "one_person", "close_after_lease")
DEALS = f"{API}/deals"


def days_ago(days: int) -> date:
    return TODAY - timedelta(days=days)


def talk(*, meetings: tuple[int, ...] = (), people: tuple[int, ...] = ()) -> EngagementFacts:
    """Engagement facts, each as days ago."""
    return EngagementFacts(
        last_call=days_ago(min(people)) if people else None,
        meetings=tuple(days_ago(days) for days in sorted(meetings)),
        people=tuple(Reached(last=days_ago(days)) for days in sorted(people)),
    )


def run(**changes: Any) -> dict[str, CheckResult]:
    facts = GOOD.model_copy(update=changes)
    return {r.id: r for r in check_deal(facts, today=TODAY, quiet_days=QUIET).results}


def flagged(result: CheckResult, words: str, action: str) -> bool:
    return (result.state, result.words, result.action) == ("flag", words, action)


# --- Each new check flags and clears -------------------------------------------------------------


def test_no_meeting_flags_with_no_held_meeting_in_90_days_and_clears_with_one() -> None:
    book = "Book a meeting with the decision maker"
    none = run(engagement=talk(people=(3, 10)))["no_meeting"]
    assert flagged(none, "No meeting in 90 days", book)
    assert flagged(
        run(engagement=talk(meetings=(91,), people=(3, 10)))["no_meeting"], none.words or "", book
    )
    assert run(engagement=talk(meetings=(90,), people=(3, 10)))["no_meeting"].state == "clear"
    assert run(engagement=talk(meetings=(0,), people=(3, 10)))["no_meeting"].state == "clear"


def test_the_check_and_the_lost_point_say_one_person_in_the_same_words() -> None:
    """PLAN-V40 T1-5, finding 12a: the check said "Only one person..." and the Engagement
    score's lost point "Only 1 person...". Both say "one" now."""
    facts = GOOD.model_copy(update={"engagement": talk(meetings=(5,), people=(5,))})
    check = run(engagement=facts.engagement)["one_person"]
    lost = {p.kind: p.words for p in score_deal(facts, today=TODAY).engagement.lost}
    assert check.words == lost["people"] == "Only one person reached in 90 days"
    assert lost["meetings"] == "Only one meeting in 90 days"


def test_one_person_flags_when_one_person_was_reached_and_clears_with_two() -> None:
    reach = "Reach a second person at the client"
    one = run(engagement=talk(meetings=(5,), people=(5,)))["one_person"]
    assert flagged(one, "Only one person reached in 90 days", reach)
    assert run(engagement=talk(meetings=(5,), people=(5, 60)))["one_person"].state == "clear"
    # The second person was reached too long ago: one person in 90 days.
    assert run(engagement=talk(meetings=(5,), people=(5, 91)))["one_person"].state == "flag"
    assert run(engagement=talk(meetings=(5,), people=(5, 90)))["one_person"].state == "clear"
    # Nobody reached at all: there is no second person to ask for. The other checks say it.
    assert run(engagement=talk(meetings=(5,)))["one_person"].state == "clear"


def test_close_after_lease_flags_a_close_date_after_the_earliest_lease_end_still_ahead() -> None:
    ask = "Ask when they must move, and set the close date to fit"
    june, march = date(2027, 6, 30), date(2028, 3, 19)

    late = run(close_date=march, lease_ends=(june,))["close_after_lease"]
    assert flagged(late, "The close date is after their lease ends in June 2027", ask)
    assert run(close_date=june, lease_ends=(june,))["close_after_lease"].state == "clear"  # the day
    assert (
        run(close_date=date(2027, 5, 1), lease_ends=(june,))["close_after_lease"].state == "clear"
    )
    # With no close date, no lease end, or only one that has passed, there is nothing to compare.
    assert run(close_date=None, lease_ends=(june,))["close_after_lease"].state == "clear"
    assert run(close_date=march, lease_ends=())["close_after_lease"].state == "clear"
    assert run(close_date=march, lease_ends=(days_ago(30),))["close_after_lease"].state == "clear"
    # Several offices: the earliest end still ahead (TBC: which office).
    offices = (days_ago(400), date(2027, 9, 30), june, date(2029, 1, 31))
    assert lease_end_ahead(GOOD.model_copy(update={"lease_ends": offices}), TODAY) == june
    between = run(close_date=date(2027, 8, 1), lease_ends=offices)["close_after_lease"]
    assert between.state == "flag" and "June 2027" in (between.words or "")


def test_with_no_calls_or_meetings_copied_the_two_checks_cant_say_and_never_guess() -> None:
    found = run(engagement=None, close_date=date(2028, 3, 19), lease_ends=(date(2027, 6, 30),))
    for check in ("no_meeting", "one_person"):
        assert (found[check].state, found[check].action) == ("not_known", None)
        assert found[check].words == "Not known yet. Our HubSpot copy has no calls or meetings."
    assert found["close_after_lease"].state == "flag"  # it reads the offices, not the calls


def test_calls_and_meetings_are_judged_each_on_their_own() -> None:
    """PLAN-V40 T1-5, finding 2: engagement counted as known once either table had a row, so
    with calls copied and meetings not, every deal was told "No meeting in 90 days"."""
    calls_only = talk(people=(2, 9)).model_copy(update={"meetings_known": False})
    found = run(engagement=calls_only)
    assert (found["no_meeting"].state, found["no_meeting"].action) == ("not_known", None)
    assert found["no_meeting"].words == "Not known yet. Our HubSpot copy has no meetings."
    assert found["one_person"].state == "clear"  # two people by calls alone: nothing to add

    # One person by calls, and meetings unseen: a meeting may hold the second, so it can't say.
    one = run(engagement=talk(people=(2,)).model_copy(update={"meetings_known": False}))
    assert (one["one_person"].state, one["one_person"].action) == ("not_known", None)
    assert one["one_person"].words == "Not known yet. Our HubSpot copy has no meetings."

    # The other way round: meetings copied, calls not.
    meetings_only = talk(meetings=(5,), people=(5,)).model_copy(update={"calls_known": False})
    found = run(engagement=meetings_only)
    assert found["no_meeting"].state == "clear"  # a held meeting is a held meeting
    assert found["one_person"].state == "not_known"
    assert found["one_person"].words == "Not known yet. Our HubSpot copy has no calls."
    assert run(engagement=EngagementFacts(calls_known=False))["no_meeting"].state == "flag"

    # With both copied, nothing changes: the checks flag as before.
    whole = run(engagement=talk(people=(2,)))
    assert (whole["no_meeting"].state, whole["one_person"].state) == ("flag", "flag")
    assert all(not result.counts for result in (found["no_meeting"], one["one_person"]))
    # Neither copied is still "nothing known", whatever the two flags say.
    assert engagement_facts((), calls_known=False, meetings_known=False) is None
    assert engagement_facts((), meetings_known=False) == EngagementFacts(meetings_known=False)


# --- They sit last, and never count toward the rating --------------------------------------------


def test_the_three_checks_sit_last_and_are_the_only_ones_that_dont_count() -> None:
    order = [rule.id for rule in RULES.checks]
    assert tuple(order[-3:]) == NEW == CHECK_IDS[-3:]
    assert [rule.id for rule in RULES.checks if not rule.counts] == list(NEW)
    assert (RULES.rule("no_meeting").days, RULES.rule("one_person").days) == (90, 90)
    results = check_deal(GOOD, today=TODAY, quiet_days=QUIET).results
    assert [r.id for r in results][-3:] == list(NEW)
    assert [r.counts for r in results] == [True] * 8 + [False] * 3


ALL_THREE: dict[str, Any] = {
    "engagement": EngagementFacts(last_call=days_ago(3), people=(Reached(last=days_ago(3)),)),
    "close_date": date(2028, 3, 19),
    "lease_ends": (date(2027, 6, 30),),
}


def test_the_new_checks_never_count_toward_the_rating() -> None:
    # All three flag a deal with nothing else wrong: it stays green, and has a top flag.
    only = check_deal(GOOD.model_copy(update=ALL_THREE), today=TODAY, quiet_days=QUIET)
    assert [r.id for r in only.results if r.state == "flag"] == list(NEW)
    assert (only.rating, only.flags) == ("green", 3)
    assert only.top is not None and (only.top.id, only.top.counts) == ("no_meeting", False)
    assert only.top.action == "Book a meeting with the decision maker"

    # With one flag that counts, the deal is amber, not red: 1 counts, 3 don't.
    one = check_deal(
        GOOD.model_copy(update=ALL_THREE | {"contacts_count": 1}), today=TODAY, quiet_days=QUIET
    )
    assert (one.rating, one.flags) == ("amber", 4)
    assert one.top is not None and (one.top.id, one.top.counts) == ("few_contacts", True)

    # Two that count make it red, as before.
    two = check_deal(
        GOOD.model_copy(update=ALL_THREE | {"contacts_count": 1, "last_contact": days_ago(20)}),
        today=TODAY,
        quiet_days=QUIET,
    )
    assert (two.rating, two.flags) == ("red", 5)
    assert two.top is not None and two.top.id == "no_contact"


def shipped() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(RULES_FILE.read_text(encoding="utf-8"))
    return data


def write(tmp_path: Path, data: dict[str, Any]) -> Path:
    path = tmp_path / "rules.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    return path


def test_a_check_that_counts_after_one_that_doesnt_is_refused(tmp_path: Path) -> None:
    data = shipped()
    data["checks"].append(data["checks"].pop(0))  # close_date_passed moves to the very end
    with pytest.raises(ValidationError, match="close_date_passed counts toward the rating"):
        read_rules(write(tmp_path, data), load_field_map())

    # Any check may be told not to count, as long as the ones that count come first.
    data = shipped()
    data["checks"][7]["counts"] = False  # few_contacts, the last of the eight
    rules = read_rules(write(tmp_path, data), load_field_map())
    quiet = check_deal(
        GOOD.model_copy(update={"contacts_count": 1}), today=TODAY, quiet_days=QUIET, rules=rules
    )
    assert (quiet.rating, quiet.flags) == ("green", 1)


@pytest.mark.parametrize(
    "spoil",
    [
        lambda data: data["checks"][8].pop("days"),  # no_meeting needs its days
        lambda data: data["checks"][9].pop("most"),  # one_person needs its number
        lambda data: data["checks"][10].update(words="After the lease ends in {span}"),
        lambda data: data["waiting"].pop("no_calls"),
        lambda data: data["checks"].pop(),  # close_after_lease isn't listed
    ],
)
def test_a_wrong_entry_for_a_new_check_is_refused(spoil: Any, tmp_path: Path) -> None:
    data = shipped()
    spoil(data)
    with pytest.raises(ValidationError):
        read_rules(write(tmp_path, data), load_field_map())


@pytest.mark.parametrize("check", [8, 9])  # no_meeting and one_person, by their place
def test_a_check_cant_look_further_back_than_our_copy_of_meetings_keeps(
    check: int, tmp_path: Path
) -> None:
    """PLAN-V40 T1-5, finding 10: our copy keeps the last 90 days of meetings, so a longer
    look-back would say "no meeting" of one that was held. The backend won't start with it."""
    assert MEETINGS_KEPT_DAYS == 90
    data = shipped()
    assert data["checks"][check]["id"] in ("no_meeting", "one_person")
    data["checks"][check]["days"] = 91
    with pytest.raises(ValidationError, match="keeps only the last 90 days"):
        read_rules(write(tmp_path, data), load_field_map())
    data["checks"][check]["days"] = 60  # a shorter look-back is fine
    read_rules(write(tmp_path, data), load_field_map())
    # A check that reads no meetings keeps its own days: a stage may be stuck for longer.
    data["checks"][3]["days"] = 120
    assert read_rules(write(tmp_path, data), load_field_map()).rule("stuck_in_stage").days == 120


# --- The facts, from a company's calls and meetings ----------------------------------------------


def utc(month: int, day: int, hour: int = 1) -> datetime:
    return datetime(2026, month, day, hour, tzinfo=UTC)


def test_the_engagement_facts_count_each_person_once_by_their_newest_day() -> None:
    touches = [
        Touch(at=utc(11, 2, 14), contact="201", title="Chief Financial Officer"),  # 3 Nov there
        Touch(at=utc(10, 1), contact="201", title="Chief Financial Officer"),
        Touch(at=utc(11, 20)),  # a connected call with nobody on it
        Touch(at=utc(11, 10), meeting="m1", contact="201", title="Chief Financial Officer"),
        Touch(at=utc(11, 10), meeting="m1", contact="202", title="Office Coordinator"),
        Touch(at=utc(9, 15), meeting="m2"),  # a meeting with nobody on it
    ]
    facts = engagement_facts(touches)

    assert facts is not None
    assert facts.last_call == date(2026, 11, 20)
    assert facts.meetings == (date(2026, 11, 10), date(2026, 9, 15))  # each meeting once
    assert facts.people == (
        Reached(last=date(2026, 11, 10), senior="the CFO"),  # Jo: the meeting is the newest
        Reached(last=date(2026, 11, 10)),
    )
    assert facts.last_contact == date(2026, 11, 20)
    assert (facts.meetings_since(date(2026, 11, 10)), facts.meetings_since(date(2026, 11, 11))) == (
        1,
        0,
    )
    assert "201" not in repr(facts.model_dump())  # an id never reaches the facts


def test_no_touches_is_a_quiet_client_and_none_is_not_known() -> None:
    assert engagement_facts(None) is None
    quiet = engagement_facts(())
    assert quiet == EngagementFacts()
    assert (quiet.last_contact, quiet.meetings, quiet.people) == (None, (), ())


# --- The test database: which calls and meetings count -------------------------------------------

NOW = START  # 8 pm on Wednesday 4 Nov 2026 in Melbourne


def a_call(call_id: str, company_id: str, when: datetime | None, **more: Any) -> HubSpotCall:
    return HubSpotCall(hubspot_id=call_id, hubspot_company_id=company_id, called_at=when, **more)


def a_meeting(meeting_id: str, company_id: str, when: datetime, **more: Any) -> HubSpotMeeting:
    return HubSpotMeeting(
        hubspot_id=meeting_id,
        hubspot_company_id=company_id,
        title=f"Meeting {meeting_id}",
        starts_at=when,
        **more,
    )


def a_contact(contact_id: str, name: str, title: str | None) -> HubSpotContact:
    return HubSpotContact(
        hubspot_id=contact_id, hubspot_company_id="102", name=name, job_title=title
    )


@pytest.mark.integration
async def test_only_connected_calls_and_held_meetings_count(world: World) -> None:
    await add(
        world,
        company("101", "Northwind"),
        company("102", "Sample Logistics Pty Ltd"),
        company("103", "Sample Freight Pty Ltd"),
        a_contact("201", "Jo Sample", "CFO"),
        a_contact("202", "Dana Reid", "Office Coordinator"),
        # Calls with 102. Only "Connected" counts, however HubSpot writes it.
        a_call("c1", "102", utc(10, 20), hubspot_contact_id="201", outcome="Connected"),
        a_call("c2", "102", utc(10, 28), hubspot_contact_id="201", outcome=" connected "),
        a_call("c3", "102", utc(11, 3), hubspot_contact_id="201", outcome="No answer"),
        a_call("c4", "102", utc(11, 2), hubspot_contact_id="202", outcome="Left voicemail"),
        a_call("c5", "102", utc(11, 1), outcome="CONNECTED"),  # nobody on it
        a_call("c6", "102", None, hubspot_contact_id="202", outcome="Connected"),  # no time
        a_call("c7", "102", NOW + timedelta(days=1), outcome="Connected"),  # after now
        a_call("c8", "102", utc(11, 3), hubspot_contact_id="999", outcome="Connected"),  # not ours
        # Meetings with 102. A past one counts unless it was cancelled, missed or moved.
        a_meeting("m1", "102", utc(10, 15), contact_ids=["201", "202"], outcome="COMPLETED"),
        a_meeting("m2", "102", utc(10, 22), outcome="SCHEDULED"),  # still "Scheduled": counts
        a_meeting("m3", "102", utc(10, 25), contact_ids=["202"]),  # no outcome: counts
        a_meeting("m4", "102", utc(10, 26), contact_ids=["202"], outcome="CANCELED"),
        a_meeting("m5", "102", utc(10, 27), contact_ids=["202"], outcome="No_Show"),
        a_meeting("m6", "102", utc(10, 29), contact_ids=["202"], outcome="RESCHEDULED"),
        a_meeting("m7", "102", NOW + timedelta(days=2), contact_ids=["202"]),  # ahead: not held
        a_meeting("m8", "103", utc(11, 1), contact_ids=["201"], outcome="COMPLETED"),
    )
    async with world.factory() as session:
        read = await store.company_touches(session, ["101", "102", "103", "102"], now=NOW)

    assert (read.calls_copied, read.meetings_copied) == (True, True)
    found = read.companies
    assert sorted(found) == ["102", "103"]  # 101 has neither
    assert read.of("101") == () and read.of("103") == found["103"]
    assert {(t.contact, t.at, t.title) for t in found["102"] if t.meeting is None} == {
        ("201", utc(10, 28), "CFO"),  # Jo's newest connected call only
        (None, utc(11, 1), None),
        ("999", utc(11, 3), None),  # a contact our copy doesn't hold: no title
    }
    meetings = sorted((t.meeting, t.contact, t.title) for t in found["102"] if t.meeting)
    assert meetings == [
        ("m1", "201", "CFO"),
        ("m1", "202", "Office Coordinator"),
        ("m2", None, None),  # nobody on it: still a held meeting
        ("m3", "202", "Office Coordinator"),
    ]
    assert [(t.meeting, t.contact) for t in found["103"]] == [("m8", "201")]

    # What the checks and the scores then read for company 102.
    facts = engagement_facts(found["102"])
    assert facts is not None
    assert facts.last_call == date(2026, 11, 3)
    assert facts.meetings == (date(2026, 10, 25), date(2026, 10, 22), date(2026, 10, 15))
    assert sorted((p.last, p.senior) for p in facts.people) == [
        (date(2026, 10, 25), None),  # Dana, from the meeting: her calls weren't connected
        (date(2026, 10, 28), "the CFO"),  # Jo
        (date(2026, 11, 3), None),  # the contact our copy doesn't hold
    ]


@pytest.mark.integration
async def test_with_no_calls_and_no_meetings_in_our_copy_nothing_is_known(world: World) -> None:
    await a_copy(world)
    async with world.factory() as session:
        none = await store.company_touches(session, ["101", "102"], now=NOW)
        assert (none.calls_copied, none.meetings_copied, none.companies) == (False, False, {})
        assert none.of("101") is None
        assert (await store.company_touches(session, [], now=NOW)).companies == {}
        records = await store.active_records(session, owner_id=None, now=NOW)
        one = await store.one_deal(session, "502", now=NOW)
    assert records and all(record.touches is None for record in records)
    assert all(record.facts.engagement is None for record in records)
    assert one is not None and one.touches is None

    # One call anywhere in our copy, even one that doesn't count: now a company with none is
    # quiet on calls (no touches), not unknown. Meetings still aren't copied, so they aren't
    # judged (T1-5, finding 2): meetings have their own HubSpot permission.
    await add(world, a_call("c1", "103", utc(11, 1), outcome="No answer"))
    async with world.factory() as session:
        calls = await store.company_touches(session, ["101", "102"], now=NOW)
        assert (calls.calls_copied, calls.meetings_copied, calls.companies) == (True, False, {})
        records = await store.active_records(session, owner_id=None, now=NOW)
        one = await store.one_deal(session, "502", now=NOW)
    assert all(record.touches == () for record in records)
    calls_only = EngagementFacts(meetings_known=False)
    assert all(record.facts.engagement == calls_only for record in records)
    assert one is not None and one.touches == () and one.lease_ends == ()
    assert (one.calls_copied, one.meetings_copied) == (True, False)

    # A meeting anywhere too (with a company that has no deal here): now both are judged.
    await add(world, a_meeting("m1", "999", utc(10, 20)))
    async with world.factory() as session:
        both = await store.company_touches(session, ["101", "102"], now=NOW)
        records = await store.active_records(session, owner_id=None, now=NOW)
    assert (both.calls_copied, both.meetings_copied) == (True, True)
    assert all(record.facts.engagement == EngagementFacts() for record in records)


@pytest.mark.integration
async def test_with_calls_copied_and_no_meetings_no_deal_is_told_to_book_a_meeting(
    world: World,
) -> None:
    """PLAN-V40 T1-5, finding 2. Calls are copied and meetings aren't (their permission is
    waiting). A client called 2 days ago, with 2 people reached, was flagged "No meeting in 90
    days", got a Today step to book one, and could score 75 at most. Now the meetings part
    isn't judged: no flag, and the score is out of the 75 points that can be."""
    await a_copy(world)
    await add(
        world,
        a_contact("201", "Jo Sample", "CFO"),
        a_contact("202", "Dana Reid", "Office Coordinator"),
        a_call("c1", "102", NOW - timedelta(days=2), hubspot_contact_id="201", outcome="Connected"),
        a_call("c2", "102", NOW - timedelta(days=9), hubspot_contact_id="202", outcome="Connected"),
    )
    async with world.factory() as session:
        record = await store.one_deal(session, "502", now=NOW)
    assert record is not None and (record.calls_copied, record.meetings_copied) == (True, False)
    facts = record.facts
    assert facts.engagement is not None and facts.engagement.meetings_known is False

    today = NOW.astimezone(MELBOURNE).date()
    found = {r.id: r for r in check_deal(facts, today=today, quiet_days=QUIET).results}
    assert (found["no_meeting"].state, found["no_meeting"].action) == ("not_known", None)
    assert found["no_meeting"].words == "Not known yet. Our HubSpot copy has no meetings."
    assert found["one_person"].state == "clear"  # two people reached by calls alone

    score = score_deal(facts, today=today).engagement
    assert (score.value, score.band, score.got, score.of) == (100, "strong", 75, 75)
    assert [lost.kind for lost in score.lost] == []
    assert score.note == "Our HubSpot copy has no meetings yet, so this score leaves meetings out."


# --- Two queries for the whole list, never one a deal --------------------------------------------


async def statements(engine: AsyncEngine, read: Callable[[], Awaitable[Any]]) -> list[str]:
    """Every statement the database ran while `read` ran."""
    seen: list[str] = []

    def count(*args: Any) -> None:
        seen.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        await read()
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)
    return seen


def about(seen: list[str], table: str) -> int:
    return sum(f"core.{table}" in statement for statement in seen)


@pytest.mark.integration
async def test_the_list_loads_its_engagement_facts_in_two_queries_not_one_a_deal(
    world: World, engine: AsyncEngine
) -> None:
    await a_copy(world)  # four active deals at three companies
    await add(
        world,
        a_call("c1", "101", utc(11, 1), outcome="Connected"),
        a_meeting("m1", "102", utc(10, 20), outcome="COMPLETED"),
        office("102", "Sydney", lease_expiry=date(2027, 6, 30)),
        office("102", "Perth", lease_expiry=date(2026, 12, 31)),
        office("102", "Hobart"),  # no lease end
    )

    async def read() -> list[store.DealRecord]:
        async with world.factory() as session:
            return await store.active_records(session, owner_id=None, now=NOW)

    few = await statements(engine, read)
    assert (about(few, "hubspot_calls"), about(few, "hubspot_meetings")) == (1, 1)

    # Twenty more deals at ten more companies, each with a call and a meeting.
    await add(world, *(company(f"3{n:02}", f"Sample Company {n} Pty Ltd") for n in range(10)))
    await add(
        world,
        *(deal(f"7{n:02}", f"3{n % 10:02}", "o1", name=f"Sample deal {n}") for n in range(20)),
        *(a_call(f"k{n}", f"3{n:02}", utc(10, 1 + n), outcome="Connected") for n in range(10)),
        *(a_meeting(f"n{n}", f"3{n:02}", utc(10, 2 + n)) for n in range(10)),
    )
    many = await statements(engine, read)
    records = await read()

    assert len(records) == 24
    assert (about(many, "hubspot_calls"), about(many, "hubspot_meetings")) == (1, 1)
    assert len(many) == len(few)  # no statement at all is added by a deal
    by_id = {record.deal.hubspot_deal_id: record for record in records}
    assert all(record.touches is not None for record in records)
    assert [len(by_id[f"7{n:02}"].touches or ()) for n in (0, 10)] == [2, 2]  # the same company
    assert by_id["502"].lease_ends == (date(2026, 12, 31), date(2027, 6, 30))  # with the deals
    assert by_id["501"].lease_ends == ()
    assert about(many, "hubspot_offices") == 1  # in the deals' own query


# --- Through the app: the Deals list and Today ---------------------------------------------------


@pytest.fixture
def settings(world: World) -> Iterator[None]:
    def made() -> Settings:
        return Settings(
            _env_file=None, auth_required=True, anthropic_api_key=None, deal_review_enabled=False
        )

    world.app.dependency_overrides[settings_dependency] = made
    yield


async def a_quiet_client(world: World) -> None:
    """Two deals of Mia's with nothing wrong by the eight checks. Our copy has calls, and none
    with Sample Logistics; Northwind has a meeting and two people reached."""
    clear: dict[str, Any] = {
        "next_step": "Send the floor plan",
        "contacts_count": 3,
        "custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "No"},
        "last_contacted": date(2026, 11, 2),
        "stage_entered_at": utc(10, 25),
    }
    await add(
        world,
        company("101", "Northwind"),
        company("102", "Sample Logistics Pty Ltd"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="presentationscheduled",
            pipeline="Sales Pipeline",
            label="Qualified Deal",
            closed=False,
        ),
        HubSpotContact(
            hubspot_id="201", hubspot_company_id="101", name="Jo Sample", job_title="CFO"
        ),
        HubSpotContact(hubspot_id="202", hubspot_company_id="101", name="Dana Reid"),
    )
    await add(
        world,
        deal("601", "101", "o1", name="Northwind - Fitout", close_date=date(2027, 3, 31), **clear),
        deal(
            "602",
            "102",
            "o1",
            name="Sample Logistics - Level 3",
            close_date=date(2028, 3, 19),
            **clear,
        ),
        a_call("c1", "101", utc(11, 3), hubspot_contact_id="201", outcome="Connected"),
        a_meeting("m1", "101", utc(10, 20), contact_ids=["201", "202"], outcome="COMPLETED"),
        office("102", "Sydney", lease_expiry=date(2027, 6, 30)),
    )


@pytest.mark.integration
@pytest.mark.usefixtures("settings")
async def test_the_deals_list_and_page_show_the_new_flags_last_and_keep_the_rating(
    world: World,
) -> None:
    await a_quiet_client(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        listed = (await client.get(DEALS, params={"owner": "me"})).json()
        page = (await client.get(f"{DEALS}/602")).json()
        only = (await client.get(DEALS, params={"owner": "me", "flag": "no_meeting"})).json()

    rows = {row["deal_id"]: row for row in listed["items"]}
    # Northwind talks to us: nothing flags it.
    assert (rows["601"]["rating"], rows["601"]["flags"], rows["601"]["flag_ids"]) == (
        "green",
        0,
        [],
    )
    assert rows["601"]["top_flag"] is None and rows["601"]["next_step"] == "open"
    # Sample Logistics is quiet, and its close date is after its lease ends: green all the same.
    quiet = rows["602"]
    assert (quiet["rating"], quiet["flags"]) == ("green", 2)
    assert quiet["flag_ids"] == ["no_meeting", "close_after_lease"]
    assert quiet["top_flag"]["id"] == "no_meeting"
    assert quiet["top_flag"]["words"] == "No meeting in 90 days"
    assert quiet["top_flag"]["action"] == "Book a meeting with the decision maker"
    assert quiet["next_step"] == "call_now"
    assert listed["counts"] == {"red": 0, "amber": 0, "green": 2}  # the rating didn't move
    assert [row["deal_id"] for row in only["items"]] == ["602"]  # the flag filter knows it

    states = {check["id"]: check["state"] for check in page["checks"]}
    assert [check["id"] for check in page["checks"]][-3:] == list(NEW)
    assert (states["no_meeting"], states["one_person"], states["close_after_lease"]) == (
        "flag",
        "clear",  # nobody reached at all
        "flag",
    )
    lease = next(check for check in page["checks"] if check["id"] == "close_after_lease")
    assert lease["words"] == "The close date is after their lease ends in June 2027"
    assert lease["action"] == "Ask when they must move, and set the close date to fit"


@pytest.mark.integration
@pytest.mark.usefixtures("settings")
async def test_an_engagement_step_reaches_today_only_when_nothing_else_flags(world: World) -> None:
    await a_quiet_client(world)
    async with signed_in(world, "mia", owner="o1", features=WITH_DEALS) as (client, _):
        mine = await today(client)

        # 602 has no flag that counts, so its engagement check is its top one. 601 has no flag.
        assert [step["id"] for step in mine["deal_steps"]] == ["602"]
        (step,) = mine["deal_steps"]
        assert (step["rating"], step["flags"], step["check"]) == ("green", 2, "no_meeting")
        assert step["words"] == "No meeting in 90 days"
        assert step["action"] == "Book a meeting with the decision maker"
        assert step["task_kind"] == "todo"

        # Once a check that counts flags the deal, that one is the step, as before.
        async with world.factory() as session:
            row = await session.get(HubSpotDeal, "602")
            assert row is not None
            row.contacts_count = 1
            await session.commit()
        (step,) = (await today(client))["deal_steps"]
    assert (step["id"], step["rating"], step["flags"]) == ("602", "amber", 3)
    assert (step["check"], step["action"]) == ("few_contacts", "Add a second contact to the deal")


def test_the_scores_read_the_same_facts() -> None:
    """The quiet client of the checks is Weak on engagement, by the same facts."""
    facts = GOOD.model_copy(update=ALL_THREE)
    scores = score_deal(facts, today=TODAY)
    assert (scores.engagement.value, scores.engagement.band) == (50, "fair")  # 40 + 10
    assert scores.engagement.lost[0].words == "No meeting in 90 days"
    known = score_deal(DealFacts(), today=TODAY)
    assert known.engagement.value is None
