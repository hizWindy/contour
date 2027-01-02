"""PLAN-V41 T3-3: a note Contour HQ wrote in HubSpot, read back from the write that made it
(`core/hubspot/written_notes.py`). Each note here is written by the real writer, on the fake
HubSpot, so a change of what a write keeps breaks these tests.

Every company, person and address here is made up.
"""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import get_settings
from core.hubspot.activities import NoteIn, apply_activity, preview_activity, resolve_step
from core.hubspot.models import HubSpotWrite
from core.hubspot.written_notes import (
    WrittenTask,
    note_of,
    notes_by_subject,
    notes_on_meetings,
    step_ids,
    steps_done,
    tasks_of,
)
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.test_hubspot_activities import (
    REFUSED,
    TIMED_OUT,
    Waits,
    a_request,
    contour,
    row_of,
)

pytestmark = pytest.mark.integration

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)


@pytest.fixture
async def on_meetings(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[None]:
    """Our notes go on the meeting too (`meeting_note_on_meeting`)."""
    on = get_settings().model_copy(update={"meeting_note_on_meeting": True})
    monkeypatch.setattr("core.hubspot.activities.get_settings", lambda: on)
    yield


async def written(session: AsyncSession, fake: FakeHubSpot, **parts: Any) -> HubSpotWrite:
    """One write, sent."""
    preview = await preview_activity(session, fake, a_request(**parts))
    await apply_activity(session, fake, preview.id)
    return await row_of(session, preview.id)


async def test_a_note_comes_back_with_its_id_its_words_and_the_tasks_that_went_with_it(
    session: AsyncSession,
) -> None:
    fake = contour()
    write = await written(session, fake, note=NoteIn(body="Meeting held: x\n\nI'll ring Jo."))
    found = await notes_by_subject(session, "companies", ["call_note:1", "call_note:2"])
    assert set(found) == {"call_note:1"}
    note = found["call_note:1"]
    assert [note.id] == list(fake.notes)
    assert note.text == "Meeting held: x\n\nI'll ring Jo."
    assert note.written_at == write.applied_at
    first, second = fake.tasks
    assert note.tasks == (
        WrittenTask(first, "Send the floor plan", date(2026, 11, 20)),
        WrittenTask(second, "Call back about the lease", date(2026, 11, 27)),
    )
    assert "I'll ring Jo" not in repr(note)  # a note's words never land in a log by themselves
    # Each project reads its own writes only, and no subject asks for nothing.
    assert await notes_by_subject(session, "calendar", ["call_note:1"]) == {}
    assert await notes_by_subject(session, "companies", []) == {}


async def test_only_what_landed_in_hubspot_counts(session: AsyncSession) -> None:
    fake = contour()
    fake.fail["create_notes"] = [REFUSED]
    write = await written(session, fake)
    assert write.status == "partial"
    assert (
        note_of(write) is None
        and await notes_by_subject(session, "companies", ["call_note:1"]) == {}
    )
    # Its call and its tasks are in HubSpot.
    assert step_ids(write.result)["call"] in fake.call_log
    assert [task.id for task in tasks_of(write)] == list(fake.tasks)

    fake.fail["create_tasks"] = [REFUSED]
    write = await written(session, fake, subject="call_note:2")
    (landed,) = tasks_of(write)  # the first one didn't
    assert landed.subject == "Call back about the lease"

    preview = await preview_activity(session, fake, a_request(subject="call_note:3"))
    waiting = await row_of(session, preview.id)
    assert (note_of(waiting), tasks_of(waiting), step_ids(waiting.result)) == (None, (), {})
    assert await notes_by_subject(session, "companies", ["call_note:3"]) == {}


async def test_a_note_that_a_person_found_there_is_done_and_has_no_id(
    session: AsyncSession,
) -> None:
    """HubSpot didn't answer, so we never got its id (T3-9)."""
    fake = contour()
    fake.fail["create_notes"] = [TIMED_OUT]
    preview = await preview_activity(session, fake, a_request(note=NoteIn(body="Met Jo.")))
    await apply_activity(session, fake, preview.id, pause=Waits())
    unsure = await row_of(session, preview.id)
    assert unsure.status == "uncertain" and "note" not in steps_done(unsure.result)
    await resolve_step(session, preview.id, "note", landed=True)
    there = await row_of(session, preview.id)
    assert there.status == "done" and steps_done(there.result)["note"] is None
    assert steps_done(there.result)["call"] == step_ids(there.result)["call"]
    assert "note" not in step_ids(there.result)


@pytest.mark.parametrize(
    "result", [None, {}, {"steps": None}, {"steps": ["odd", {"step": "call"}]}]
)
def test_an_odd_result_has_no_ids(result: Any) -> None:
    assert step_ids(result) == {} and steps_done(result) == {}


async def test_what_we_wrote_about_a_meeting_is_found_by_the_meeting(
    session: AsyncSession, on_meetings: None
) -> None:
    fake = contour()
    await written(session, fake, note=NoteIn(body="Meeting held: x"), meeting_id="901")
    await written(session, fake, subject="call_note:2", note=NoteIn(body="More."), meeting_id="901")
    await written(session, fake, subject="call_note:3", note=NoteIn(body="No meeting."))
    assert await notes_on_meetings(session, ["901", "902"], since=LONG_AGO) == {
        "901": ["Meeting held: x", "More."]
    }
    soon = datetime.now(UTC) + timedelta(days=1)
    assert await notes_on_meetings(session, ["901"], since=soon) == {}
    assert await notes_on_meetings(session, [], since=LONG_AGO) == {}
