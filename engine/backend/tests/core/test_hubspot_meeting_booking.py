"""A meeting booked, moved or cancelled in HubSpot (PLAN-V35 T6-1): the activity writer's
`book`, `move` and `cancel` steps, on the fake HubSpot and the test database. Each has a
`hubspot_writes` row and keeps the never-twice rule. Also `outcome` (T6-8: how a meeting went),
and our own copy of HubSpot's meetings, changed in the same step (T6-4).

Every company, person and meeting here is made up.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot import meetings
from core.hubspot.activities import (
    BOOKED_DETAIL,
    CANCELLED_DETAIL,
    CHANGE_GONE_DETAIL,
    CHANGE_THERE_DETAIL,
    FOUND_DETAIL,
    MOVED_DETAIL,
    OUTCOME_DETAIL,
    PATCH_UNSURE_DETAIL,
    ActivityRequest,
    MeetingBookIn,
    MeetingChangeIn,
    NoteIn,
    TaskIn,
    apply_activity,
    planned_steps,
    preview_activity,
)
from core.hubspot.client import HubSpotRejected
from core.hubspot.models import HubSpotMeeting
from core.hubspot.writer import WriteOut
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.test_hubspot_activities import (
    COMPANY,
    DEAL,
    PERSON,
    REP,
    TIMED_OUT,
    Waits,
    contour,
    ms,
    only,
    row_of,
)

db = pytest.mark.integration

START = datetime(2026, 12, 8, 23, 0, tzinfo=UTC)
END = START + timedelta(hours=1)
LATER = START + timedelta(days=2)
TITLE = "Sample Logistics and Contour"
PLACE = "Level 3, 1 Sample Street, Melbourne VIC 3000"
INVITE = "Sample Logistics and Contour\n\nAt your office: Level 3, 1 Sample Street"


def booking(**parts: Any) -> ActivityRequest:
    book = MeetingBookIn(title=TITLE, start=START, end=END, place=PLACE, body=INVITE)
    return only(app="calendar", subject="booking:1", book=book, **parts)


def change(meeting_id: str, kind: str = "move", **parts: Any) -> ActivityRequest:
    times = {"start": LATER, "end": LATER + timedelta(hours=1)} if kind == "move" else {}
    values: dict[str, Any] = {"meeting_id": meeting_id, "kind": kind, **times, **parts}
    found = MeetingChangeIn(**values)
    return only(app="calendar", subject=f"booking:1:{kind}:key-1", change=found)


NOW = START - timedelta(days=1)  # the day it is booked: the meeting is inside our copy's window


async def sent(
    session: AsyncSession,
    fake: FakeHubSpot,
    request: ActivityRequest,
    *,
    now: datetime = NOW,
) -> WriteOut:
    write = await preview_activity(session, fake, request)
    return await apply_activity(session, fake, write.id, pause=Waits(), clock=lambda: now)


async def copy_of(session: AsyncSession, meeting_id: str) -> HubSpotMeeting | None:
    return await session.get(HubSpotMeeting, meeting_id, populate_existing=True)


def test_the_steps_and_the_checks() -> None:
    assert planned_steps(booking()) == ["book"]
    assert planned_steps(change("601")) == ["move"]
    assert planned_steps(change("601", "cancel")) == ["cancel"]
    with pytest.raises(ValidationError):
        MeetingBookIn(title=TITLE, start=END, end=START)
    with pytest.raises(ValidationError):
        MeetingChangeIn(meeting_id="601", kind="move")  # a move needs its new times
    assert planned_steps(change("601", "outcome", outcome="COMPLETED")) == ["outcome"]
    with pytest.raises(ValidationError):
        MeetingChangeIn(meeting_id="601", kind="outcome")  # an outcome says how it went
    with pytest.raises(ValidationError):
        MeetingChangeIn(meeting_id="601", kind="cancel", outcome="COMPLETED")
    with pytest.raises(ValidationError):  # only held or a no-show: never a made-up value
        MeetingChangeIn.model_validate({"meeting_id": "601", "kind": "outcome", "outcome": "WON"})


@db
async def test_a_booked_meeting_is_linked_to_the_person_the_company_and_the_deal(
    session: AsyncSession,
) -> None:
    fake = contour()
    preview = await preview_activity(session, fake, booking())
    assert preview.status == "previewed" and preview.plan.booking is not None
    assert preview.plan.booking.startswith(f"Adds the meeting: {TITLE}.")
    assert not fake.meetings  # a preview writes nothing
    out = await apply_activity(session, fake, preview.id, pause=Waits())
    assert out.status == "done"
    [step] = out.steps
    assert (step.step, step.status, step.detail) == ("book", "done", BOOKED_DETAIL)
    [record] = fake.meetings.values()
    assert record.id == step.hubspot_id
    assert record.properties["hs_meeting_title"] == TITLE
    assert record.properties["hs_timestamp"] == ms(START)
    assert record.properties["hs_meeting_start_time"] == ms(START)
    assert record.properties["hs_meeting_end_time"] == ms(END)
    assert record.properties["hs_meeting_location"] == PLACE
    assert record.properties["hs_meeting_outcome"] == "SCHEDULED"
    assert record.properties["hubspot_owner_id"] == REP
    assert (record.companies, record.contacts, record.deals) == ((COMPANY,), (PERSON,), (DEAL,))
    row = await row_of(session, out.id)
    assert (row.app, row.subject, row.status) == ("calendar", "booking:1", "done")

    # The same subject again gives the same write back: nothing is written twice.
    again = await sent(session, fake, booking())
    assert again.id == out.id and len(fake.meetings) == 1


@db
async def test_a_meeting_is_created_once_after_a_timeout(session: AsyncSession) -> None:
    """HubSpot made the meeting but its answer never came: the writer looks for it (by its
    start, owner and title, linked to this company) and never sends it again."""
    fake = contour()
    fake.fail_after["create_meetings"] = [TIMED_OUT]
    out = await sent(session, fake, booking())
    assert out.status == "done"
    [step] = out.steps
    assert (step.status, step.detail) == ("done", FOUND_DETAIL)
    assert len(fake.meetings) == 1 and fake.calls.count("create_meetings") == 1
    assert step.hubspot_id == next(iter(fake.meetings))


@db
async def test_a_create_hubspot_never_shows_stays_uncertain_and_is_not_sent_again(
    session: AsyncSession,
) -> None:
    fake = contour()
    fake.fail["create_meetings"] = [TIMED_OUT]  # it never arrived
    out = await sent(session, fake, booking())
    assert out.status == "uncertain" and not fake.meetings
    again = await apply_activity(session, fake, out.id, pause=Waits())
    assert again.status == "uncertain"  # looked for again, never sent blind
    assert fake.calls.count("create_meetings") == 1


@db
async def test_a_move_reads_first_and_sends_only_the_times_the_place_and_the_outcome(
    session: AsyncSession,
) -> None:
    fake = contour()
    made = await sent(session, fake, booking())
    meeting_id = made.steps[0].hubspot_id or ""
    before = dict(fake.meetings[meeting_id].properties)
    out = await sent(session, fake, change(meeting_id))
    assert out.status == "done" and out.plan.booking is not None
    assert out.plan.booking.startswith("Moves the meeting to ")
    [step] = out.steps
    assert (step.step, step.detail, step.hubspot_id) == ("move", MOVED_DETAIL, meeting_id)
    after = fake.meetings[meeting_id].properties
    assert after["hs_meeting_start_time"] == ms(LATER) and after["hs_timestamp"] == ms(LATER)
    assert after["hs_meeting_end_time"] == ms(LATER + timedelta(hours=1))
    assert after["hs_meeting_outcome"] == "RESCHEDULED"
    changed = {name for name in after if after[name] != before.get(name)}
    assert changed == {
        "hs_timestamp",
        "hs_meeting_start_time",
        "hs_meeting_end_time",
        "hs_meeting_outcome",
    }  # never the title, the text or the notes
    assert fake.calls.count("update_meetings") == 1


@db
async def test_a_move_that_timed_out_is_read_again_not_sent_again(session: AsyncSession) -> None:
    fake = contour()
    made = await sent(session, fake, booking())
    meeting_id = made.steps[0].hubspot_id or ""
    fake.fail_after["update_meetings"] = [TIMED_OUT]  # it landed, the answer didn't come
    out = await sent(session, fake, change(meeting_id))
    assert out.status == "done" and out.steps[0].detail == FOUND_DETAIL
    assert fake.calls.count("update_meetings") == 1

    # One that never landed is failed, and sending it again is safe: it reads first.
    fake.fail["update_meetings"] = [TIMED_OUT]
    other = only(
        app="calendar",
        subject="booking:1:move:key-2",
        change=MeetingChangeIn(
            meeting_id=meeting_id, kind="move", start=START, end=END, place="Online"
        ),
    )
    write = await preview_activity(session, fake, other)
    failed = await apply_activity(session, fake, write.id, pause=Waits())
    assert failed.status == "failed" and failed.steps[0].detail == PATCH_UNSURE_DETAIL
    done = await apply_activity(session, fake, write.id, pause=Waits())
    assert done.status == "done"
    assert fake.meetings[meeting_id].properties["hs_meeting_location"] == "Online"
    # Applied once more, the meeting already holds it: nothing is sent.
    updates = fake.calls.count("update_meetings")
    same = only(
        app="calendar",
        subject="booking:1:move:key-3",
        change=MeetingChangeIn(
            meeting_id=meeting_id, kind="move", start=START, end=END, place="Online"
        ),
    )
    there = await sent(session, fake, same)
    assert there.steps[0].detail == CHANGE_THERE_DETAIL
    assert fake.calls.count("update_meetings") == updates


@db
async def test_a_cancel_marks_the_meeting_cancelled_and_never_deletes_it(
    session: AsyncSession,
) -> None:
    fake = contour()
    made = await sent(session, fake, booking())
    meeting_id = made.steps[0].hubspot_id or ""
    out = await sent(session, fake, change(meeting_id, "cancel"))
    assert out.status == "done" and out.steps[0].detail == CANCELLED_DETAIL
    assert out.plan.booking == "Marks the meeting cancelled."
    record = fake.meetings[meeting_id]
    assert record.properties["hs_meeting_outcome"] == "CANCELED"
    assert record.properties["hs_meeting_start_time"] == ms(START)  # the rest is as it was


@db
async def test_a_meeting_that_is_gone_or_not_hubspots(session: AsyncSession) -> None:
    fake = contour()
    out = await sent(session, fake, change("999"))
    assert out.status == "failed" and out.steps[0].detail == CHANGE_GONE_DETAIL
    assert "update_meetings" not in fake.calls
    with pytest.raises(HubSpotRejected):
        await preview_activity(session, fake, change("not-an-id"))


@db
async def test_how_a_meeting_went_sets_only_its_outcome_and_only_once(
    session: AsyncSession,
) -> None:
    fake = contour()
    made = await sent(session, fake, booking())
    meeting_id = made.steps[0].hubspot_id or ""
    held = MeetingChangeIn(meeting_id=meeting_id, kind="outcome", outcome="COMPLETED")
    request = only(
        app="calendar",
        subject="booking:1:follow_up",
        change=held,
        note=NoteIn(body="They want a quote for level 3."),
        tasks=[TaskIn(subject="Send the quote", due=LATER.date())],
    )
    assert planned_steps(request) == ["task:1", "note", "outcome"]
    preview = await preview_activity(session, fake, request)
    assert preview.plan.booking == "Marks the meeting as held."
    updates = fake.calls.count("update_meetings")
    out = await apply_activity(session, fake, preview.id, pause=Waits(), clock=lambda: NOW)
    assert out.status == "done"
    assert [(step.step, step.status) for step in out.steps] == [
        ("task:1", "done"),
        ("note", "done"),
        ("outcome", "done"),
    ]
    assert out.steps[2].detail == OUTCOME_DETAIL
    record = fake.meetings[meeting_id]
    assert record.properties["hs_meeting_outcome"] == "COMPLETED"
    assert record.properties["hs_meeting_start_time"] == ms(START)  # nothing else is sent
    assert fake.calls.count("update_meetings") == updates + 1
    assert len(fake.tasks) == 1 and len(fake.notes) == 1

    # Sent again under the same subject: the first write comes back, and nothing is added.
    again = await sent(session, fake, request)
    assert again.id == out.id and again.status == "done"
    assert fake.calls.count("update_meetings") == updates + 1
    assert len(fake.tasks) == 1 and len(fake.notes) == 1

    # A no-show reads the meeting first too: one already marked so sends nothing.
    missed = MeetingChangeIn(meeting_id=meeting_id, kind="outcome", outcome="NO_SHOW")
    first = await sent(session, fake, only(app="calendar", subject="booking:2:f", change=missed))
    assert first.plan.booking == "Marks the meeting as a no-show."
    there = await sent(session, fake, only(app="calendar", subject="booking:3:f", change=missed))
    assert there.steps[0].detail == CHANGE_THERE_DETAIL
    assert fake.calls.count("update_meetings") == updates + 2


@db
async def test_our_copy_of_the_meeting_changes_in_the_same_step(session: AsyncSession) -> None:
    """Booked, moved, held and cancelled: `core.hubspot_meetings` follows at once, so Meetings,
    Today and the pre-read don't wait for the 15-minute refresh."""
    fake = contour()
    made = await sent(session, fake, booking())
    meeting_id = made.steps[0].hubspot_id or ""
    copy = await copy_of(session, meeting_id)
    assert copy is not None
    assert (copy.hubspot_company_id, copy.contact_ids, copy.owner_id) == (COMPANY, [PERSON], REP)
    assert (copy.title, copy.starts_at, copy.ends_at) == (TITLE, START, END)
    assert (copy.where, copy.location, copy.outcome) == ("in_person", PLACE, "SCHEDULED")
    assert copy.hubspot_url and copy.notes is None and copy.more_companies is False

    await sent(session, fake, change(meeting_id, place="Online"))
    copy = await copy_of(session, meeting_id)
    assert copy is not None
    assert (copy.starts_at, copy.ends_at) == (LATER, LATER + timedelta(hours=1))
    assert (copy.where, copy.location, copy.outcome) == ("unknown", "Online", "RESCHEDULED")

    held = MeetingChangeIn(meeting_id=meeting_id, kind="outcome", outcome="COMPLETED")
    await sent(session, fake, only(app="calendar", subject="booking:1:follow_up", change=held))
    copy = await copy_of(session, meeting_id)
    assert copy is not None and copy.outcome == "COMPLETED"
    assert copy.starts_at == LATER and copy.title == TITLE  # only the outcome changed

    await sent(session, fake, change(meeting_id, "cancel"))
    copy = await copy_of(session, meeting_id)
    assert copy is not None and copy.outcome == "CANCELED"


@db
async def test_a_meeting_outside_the_window_our_copy_keeps_is_not_added(
    session: AsyncSession,
) -> None:
    """Our copy keeps 90 days back to 60 ahead. A meeting booked further out isn't added (the
    next full read would only remove it); the refresh brings it when it comes into the window."""
    fake = contour()
    made = await sent(session, fake, booking(), now=START - timedelta(days=61))
    meeting_id = made.steps[0].hubspot_id or ""
    assert made.status == "done" and meeting_id in fake.meetings
    assert await copy_of(session, meeting_id) is None
    # Moving one our copy doesn't have changes HubSpot, and leaves our copy as it is.
    out = await sent(session, fake, change(meeting_id), now=START - timedelta(days=61))
    assert out.status == "done" and await copy_of(session, meeting_id) is None


@db
async def test_a_copy_the_refresh_brought_first_is_left_as_hubspot_has_it(
    session: AsyncSession,
) -> None:
    values: dict[str, Any] = {
        "meeting_id": "777",
        "company_id": COMPANY,
        "contact_id": PERSON,
        "owner_id": REP,
        "starts_at": START,
        "ends_at": END,
        "place": PLACE,
        "outcome": "SCHEDULED",
        "url": None,
        "now": NOW,
    }
    assert await meetings.keep_booked(session, title="As HubSpot has it", **values) is True
    assert await meetings.keep_booked(session, title=TITLE, **values) is False
    await session.commit()
    copy = await copy_of(session, "777")
    assert copy is not None and copy.title == "As HubSpot has it"
    # A change to a meeting our copy doesn't have says so, and adds nothing.
    assert await meetings.keep_changed(session, "778", outcome="CANCELED") is False
    assert await copy_of(session, "778") is None
