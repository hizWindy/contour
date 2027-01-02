"""One meeting, one row (PLAN-V41 choice 13), and whose it is, as pure code: made-up meetings from
HubSpot, from bookings and from typed pre-reads, joined with no database.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from apps.companies.meeting_range import (
    Asking,
    ClientMeeting,
    days_from,
    join,
    what_is_missing,
    within,
)
from apps.companies.meeting_store import Person, ShortForm
from core.booked_meetings import BookingRow
from core.hubspot.meetings import Meeting, MeetingsStatus

START = datetime(2027, 1, 5, 23, 0, tzinfo=UTC)  # Wednesday 6 Jan, 10:00 am in Melbourne
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
TITLE = "Northwind and Contour"
NORTHWIND, LABS = "101", "102"
JO, SAM = uuid.UUID(int=1), uuid.UUID(int=2)
JO_OWNER, SAM_OWNER = "901", "902"
PEOPLE = {JO: Person("Jo Sample", JO_OWNER), SAM: Person("Sam Sample", SAM_OWNER)}


def hub(number: int = 1, **changes: Any) -> Meeting:
    values: dict[str, Any] = {
        "id": str(9100 + number),
        "company_id": NORTHWIND,
        "owner_id": JO_OWNER,
        "title": TITLE,
        "starts_at": START,
        "ends_at": START + HOUR,
        "outcome": "SCHEDULED",
    }
    return Meeting(**(values | changes))


def booking(number: int = 1, **changes: Any) -> BookingRow:
    values: dict[str, Any] = {
        "id": uuid.UUID(int=100 + number),
        "user_id": JO,
        "what": "booked",
        "title": TITLE,
        "starts_at": START,
        "ends_at": START + HOUR,
        "place_kind": "their_office",
        "place": "1 Sample Street",
        "online_with": None,
        "company_id": NORTHWIND,
        "company_name": "Northwind",
        "contact_id": None,
        "contact_name": None,
        "deal_id": None,
        "hubspot_meeting_id": None,
        "hubspot_done": False,
        "form_id": None,
        "follow_up": "none",
    }
    return BookingRow(**(values | changes))


def form(number: int = 1, **changes: Any) -> ShortForm:
    values: dict[str, Any] = {
        "id": uuid.UUID(int=200 + number),
        "meeting_id": None,
        "company_key": NORTHWIND,
        "company_name": "Northwind",
        "title": TITLE,
        "starts_at": START,
        "ends_at": None,
        "where": "unknown",
        "status": "draft",
        "sent_at": None,
    }
    return ShortForm(**(values | changes))


def shape(items: list[ClientMeeting]) -> list[tuple[list[str], int | None, list[int]]]:
    """Each joined meeting as its HubSpot ids, its booking and its typed pre-reads."""
    return [
        (
            [copy.id for copy in item.copies],
            item.booking.id.int - 100 if item.booking is not None else None,
            [one.id.int - 200 for one in item.forms],
        )
        for item in items
    ]


# --- A booking and HubSpot -----------------------------------------------------------------------


def test_a_booking_and_its_hubspot_meeting_are_one_by_the_link_alone() -> None:
    # Another title, time and company in HubSpot: still the same meeting.
    there = hub(title="Site visit", starts_at=START + DAY, company_id=LABS)
    found = join([there], [booking(hubspot_meeting_id="9101")], [], PEOPLE)
    assert shape(found) == [(["9101"], 1, [])]
    assert found[0].key == f"booking:{booking().id}"
    assert found[0].booker == PEOPLE[JO]


@pytest.mark.parametrize(
    "changes",
    [
        {},
        {"title": "  northwind   AND contour "},
        {"starts_at": START + timedelta(seconds=20)},
        {"ends_at": START + 2 * HOUR},
        {"owner_id": SAM_OWNER},
    ],
    ids=["the same", "spaces and capitals", "a few seconds", "another end", "another owner"],
)
def test_without_the_link_the_same_start_and_title_are_one(changes: dict[str, Any]) -> None:
    assert shape(join([hub(**changes)], [booking()], [], PEOPLE)) == [(["9101"], 1, [])]


@pytest.mark.parametrize(
    "changes",
    [{"title": "Northwind"}, {"starts_at": START + timedelta(minutes=1)}, {"company_id": LABS}],
    ids=["another title", "another minute", "another company"],
)
def test_any_difference_that_counts_keeps_them_apart(changes: dict[str, Any]) -> None:
    found = join([hub(**changes)], [booking()], [], PEOPLE)
    assert shape(found) == [(["9101"], None, []), ([], 1, [])]


def test_with_no_company_on_one_side_the_person_who_booked_it_must_be_on_the_other() -> None:
    no_company = booking(company_id=None)
    assert shape(join([hub()], [no_company], [], PEOPLE)) == [(["9101"], 1, [])]
    on_it = hub(owner_id=SAM_OWNER, attendee_owner_ids=[JO_OWNER])
    assert shape(join([on_it], [no_company], [], PEOPLE)) == [(["9101"], 1, [])]
    # HubSpot made its own copy from Outlook, and linked no company to it.
    assert shape(join([hub(company_id=None)], [booking()], [], PEOPLE)) == [(["9101"], 1, [])]
    # Sam's "Intro call" at 10:00 isn't Jo's, when nothing says they are one.
    assert len(join([hub(owner_id=SAM_OWNER)], [no_company], [], PEOPLE)) == 2
    assert len(join([hub(owner_id=None)], [no_company], [], PEOPLE)) == 2
    assert len(join([hub()], [booking(company_id=None, user_id=None)], [], PEOPLE)) == 2


def test_hubspots_second_copy_of_a_meeting_is_the_same_meeting() -> None:
    """HubSpot can log an Outlook event by itself, beside the meeting our own booking wrote."""
    own, second = hub(1), hub(2)
    linked = booking(hubspot_meeting_id="9101")
    assert shape(join([second, own], [linked], [], PEOPLE)) == [(["9101", "9102"], 1, [])]
    assert shape(join([own, second], [], [], PEOPLE)) == [(["9101", "9102"], None, [])]
    # With another company, or with none on either, they aren't known to be one.
    assert len(join([own, hub(2, company_id=LABS)], [], [], PEOPLE)) == 2
    assert len(join([hub(company_id=None), hub(2, company_id=None)], [], [], PEOPLE)) == 2


def test_a_cancelled_meeting_booked_again_for_the_same_time_stays_apart() -> None:
    gone, again = hub(1, outcome="CANCELED"), hub(2)
    first, second = booking(1, what="cancelled"), booking(2)
    for meetings in ([gone, again], [again, gone]):
        for bookings in ([first, second], [second, first]):
            found = join(meetings, bookings, [], PEOPLE)
            pairs = {(tuple(ids), number) for ids, number, _ in shape(found)}
            assert pairs == {(("9101",), 1), (("9102",), 2)}
            assert {item.booking.id: item.cancelled for item in found if item.booking} == {
                first.id: True,
                second.id: False,
            }
    # The same with the links.
    linked = [booking(1, what="cancelled", hubspot_meeting_id="9101"), booking(2)]
    found = join([gone, again], linked, [], PEOPLE)
    assert {(tuple(ids), number) for ids, number, _ in shape(found)} == {
        (("9101",), 1),
        (("9102",), 2),
    }


def test_cancelled_in_one_place_only_is_still_one_meeting_and_cancelled() -> None:
    in_hubspot = join([hub(outcome="CANCELED")], [booking()], [], PEOPLE)
    here = join([hub()], [booking(what="cancelled")], [], PEOPLE)
    for found in (in_hubspot, here):
        assert shape(found) == [(["9101"], 1, [])] and found[0].cancelled


def test_two_bookings_are_never_made_one() -> None:
    found = join([hub()], [booking(1), booking(2, user_id=SAM)], [], PEOPLE)
    assert shape(found) == [(["9101"], 1, []), ([], 2, [])]


# --- Typed pre-reads -----------------------------------------------------------------------------


def test_a_typed_pre_read_joins_the_booking_it_was_started_for_at_any_time() -> None:
    mine = booking(form_id=form().id, starts_at=START + 3 * DAY, ends_at=START + 3 * DAY + HOUR)
    found = join([], [mine], [form()], PEOPLE)
    assert shape(found) == [([], 1, [1])]
    assert found[0].says.starts_at == START + 3 * DAY and not found[0].by_hand


def test_a_typed_pre_read_joins_a_meeting_that_looks_the_same() -> None:
    assert shape(join([hub()], [], [form()], PEOPLE)) == [(["9101"], None, [1])]
    assert shape(join([], [booking()], [form()], PEOPLE)) == [([], 1, [1])]
    # The one that isn't cancelled, when there are two.
    found = join([hub(1, outcome="CANCELED"), hub(2)], [], [form()], PEOPLE)
    assert shape(found) == [(["9101"], None, []), (["9102"], None, [1])]
    # Another company, title or time: a meeting of its own.
    for other in ({"company_key": LABS}, {"title": "Fit-out"}, {"starts_at": START + HOUR}):
        alone = join([hub()], [], [form(**other)], PEOPLE)
        assert shape(alone) == [(["9101"], None, []), ([], None, [1])]
        assert alone[1].by_hand and alone[1].key == f"form:{form().id}"


# --- Which record is believed --------------------------------------------------------------------


def test_a_booking_says_its_own_time_until_hubspot_is_newer() -> None:
    later = hub(starts_at=START + DAY, ends_at=START + DAY + HOUR)
    waiting = join([later], [booking(hubspot_meeting_id="9101")], [], PEOPLE)[0]
    assert waiting.says is waiting.booking and not waiting.moved_there
    done = join([later], [booking(hubspot_meeting_id="9101", hubspot_done=True)], [], PEOPLE)[0]
    assert done.says is later and done.moved_there
    # A few seconds aren't a move.
    near = hub(starts_at=START + timedelta(seconds=59))
    same = join([near], [booking(hubspot_meeting_id="9101", hubspot_done=True)], [], PEOPLE)[0]
    assert same.says is same.booking


def test_the_company_is_named_from_our_copy_then_from_what_was_kept() -> None:
    def settled(
        item: ClientMeeting, **names: str
    ) -> tuple[str | None, str | None, bool, str | None]:
        item.settle({key.removeprefix("c"): name for key, name in names.items()})
        return item.company_key, item.company_name, item.company_here, item.meeting_id

    joined = join([hub()], [booking()], [], PEOPLE)[0]
    assert settled(joined, c101="Northwind Pty Ltd") == (
        NORTHWIND,
        "Northwind Pty Ltd",
        True,
        "9101",
    )
    # A company our copy doesn't have: its HubSpot meeting can't have a pre-read or a log.
    joined = join([hub()], [booking()], [], PEOPLE)[0]
    assert settled(joined) == (NORTHWIND, "Northwind", False, None)
    assert settled(join([hub()], [], [], PEOPLE)[0]) == (None, None, False, None)
    assert settled(join([], [booking(company_id=None)], [], PEOPLE)[0]) == (None, None, False, None)
    lead = form(company_key="lead:7", company_name="Sample Labs")
    assert settled(join([], [], [lead], PEOPLE)[0]) == ("lead:7", "Sample Labs", False, None)


# --- Whose it is ---------------------------------------------------------------------------------


def one(
    meetings: list[Meeting], bookings: list[BookingRow], typed: list[ShortForm] | None = None
) -> ClientMeeting:
    (found,) = join(meetings, bookings, typed or [], PEOPLE)
    found.settle({NORTHWIND: "Northwind"})
    return found


def test_mine_team_and_all() -> None:
    jo = Asking(JO, "Jo Sample", JO_OWNER, frozenset({JO_OWNER}))
    sams = one([hub(owner_id=SAM_OWNER)], [])
    assert sams.is_for("all", jo) and not sams.is_for("mine", jo) and not sams.is_for("team", jo)
    with_sam = Asking(JO, "Jo Sample", JO_OWNER, frozenset({JO_OWNER, SAM_OWNER}))
    assert sams.is_for("team", with_sam) and not sams.is_for("mine", with_sam)
    # A booking that isn't in HubSpot is in the team of the person who booked it.
    sams_booking = one([], [booking(user_id=SAM)])
    assert sams_booking.is_for("team", with_sam) and not sams_booking.is_for("team", jo)
    assert not sams_booking.is_mine(with_sam)
    # Mine: I own it, I'm on it, I booked it, or I typed its pre-read.
    for mine in (
        one([hub()], []),
        one([hub(owner_id=SAM_OWNER, attendee_owner_ids=[JO_OWNER])], []),
        one([hub(owner_id=SAM_OWNER)], [booking()]),
        one([hub(owner_id=SAM_OWNER)], [], [form()]),
        one([], [], [form()]),
    ):
        assert mine.is_mine(jo) and all(mine.is_for(who, jo) for who in ("mine", "team", "all"))
    # Nobody signed in: an account that is gone isn't theirs.
    assert not one([], [booking(user_id=None)]).is_mine(Asking())


def test_a_booking_with_no_company_is_for_the_person_who_booked_it_only() -> None:
    alone = one([], [booking(company_id=None, company_name=None)])
    assert alone.is_for("mine", Asking(JO)) and alone.is_for("all", Asking(JO))
    sam = Asking(SAM, "Sam Sample", SAM_OWNER, frozenset({JO_OWNER, SAM_OWNER}))
    assert not any(alone.is_for(who, sam) for who in ("mine", "team", "all"))
    # A HubSpot meeting whose company we don't know is nobody's client meeting, not even mine.
    unknown = one([hub(company_id="999")], [])
    assert not any(unknown.is_for(who, Asking(JO, None, JO_OWNER)) for who in ("mine", "all"))


# --- Days and words ------------------------------------------------------------------------------


def test_days_run_from_midnight_to_midnight_in_the_persons_own_zone() -> None:
    perth, melbourne = ZoneInfo("Australia/Perth"), ZoneInfo("Australia/Melbourne")
    week = days_from(date(2027, 1, 4), 7, melbourne)
    assert week == (datetime(2027, 1, 3, 13, tzinfo=UTC), datetime(2027, 1, 10, 13, tzinfo=UTC))
    assert days_from(date(2027, 1, 4), 1, perth) == (
        datetime(2027, 1, 3, 16, tzinfo=UTC),
        datetime(2027, 1, 4, 16, tzinfo=UTC),
    )
    # Melbourne's clocks go back on 4 April 2027: that day is 25 hours long.
    start, end = days_from(date(2027, 4, 4), 1, melbourne)
    assert end - start == timedelta(hours=25)
    assert within(start, [(start, end)]) and not within(end, [(start, end)])


def test_why_it_cant_show_everything() -> None:
    ready, waiting = (
        MeetingsStatus(state="ready"),
        MeetingsStatus(state="waiting", sentence="Wait."),
    )
    signed_in: Any = object()
    assert what_is_missing(ready, "all", signed_in, None, "no_team") is None
    assert what_is_missing(ready, "mine", signed_in, JO_OWNER, "no_team") is None
    assert what_is_missing(waiting, "mine", signed_in, None, "ready") == (
        "Wait. The ones booked or typed in here still show."
    )
    unlinked = what_is_missing(ready, "mine", signed_in, None, "not_linked") or ""
    assert (
        unlinked.startswith("Your account isn't linked") and "booked or typed in here" in unlinked
    )
    nobody = what_is_missing(ready, "mine", None, None, "not_linked") or ""
    assert nobody.startswith("Nobody is signed in")
    # With no team there is nothing to show, whatever HubSpot says.
    for status in (ready, waiting):
        assert "HubSpot team yet" in (
            what_is_missing(status, "team", signed_in, "1", "no_team") or ""
        )
    assert what_is_missing(ready, "team", signed_in, "1", "ready") is None
