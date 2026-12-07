"""A meeting booked, moved or cancelled in HubSpot (PLAN-V35 T6-1): the activity writer's
`book`, `move` and `cancel` steps, on the fake HubSpot and the test database. Each has a
`hubspot_writes` row and keeps the never-twice rule.

Every company, person and meeting here is made up.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.activities import (
    BOOKED_DETAIL,
    CANCELLED_DETAIL,
    CHANGE_GONE_DETAIL,
    CHANGE_THERE_DETAIL,
    FOUND_DETAIL,
    MOVED_DETAIL,
    PATCH_UNSURE_DETAIL,
    ActivityRequest,
    MeetingBookIn,
    MeetingChangeIn,
    apply_activity,
    planned_steps,
    preview_activity,
)
from core.hubspot.client import HubSpotRejected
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


async def sent(session: AsyncSession, fake: FakeHubSpot, request: ActivityRequest) -> WriteOut:
    write = await preview_activity(session, fake, request)
    return await apply_activity(session, fake, write.id, pause=Waits())


def test_the_steps_and_the_checks() -> None:
    assert planned_steps(booking()) == ["book"]
    assert planned_steps(change("601")) == ["move"]
    assert planned_steps(change("601", "cancel")) == ["cancel"]
    with pytest.raises(ValidationError):
        MeetingBookIn(title=TITLE, start=END, end=START)
    with pytest.raises(ValidationError):
        MeetingChangeIn(meeting_id="601", kind="move")  # a move needs its new times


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
