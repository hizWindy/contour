"""The notes Contour HQ wrote in HubSpot, read back from our own writes (PLAN-V41 T3-3).

Our copy of HubSpot holds calls and meetings, and no notes. The write that made a note
(`core.hubspot_writes`, one of `core/hubspot/activities.py`'s) keeps its text, the tasks that went
with it, and the id HubSpot gave each. So a note can be read again here, and no request goes out.

Nothing is changed: these are reads.
"""

from collections.abc import Collection, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.models import HubSpotWrite

NOTE_STEP: Final = "note"
CALL_STEP: Final = "call"
LANDED: Final = ("done", "partial")  # a write that put something in HubSpot


@dataclass(frozen=True)
class WrittenTask:
    """A task that went with a note or a call, and is in HubSpot."""

    id: str
    subject: str
    due: date | None


@dataclass(frozen=True)
class WrittenNote:
    """One note in HubSpot, as it was written."""

    id: str  # HubSpot's id of the note
    text: str = field(repr=False)
    written_at: datetime
    tasks: tuple[WrittenTask, ...] = ()


def steps_done(result: Mapping[str, Any] | None) -> dict[str, str | None]:
    """The steps of a write that are in HubSpot, each with HubSpot's id of what it made. None: a
    person said that it is there (`activities.resolve_step`), and HubSpot never gave us its id."""
    return {
        str(step.get("step")): str(step["hubspot_id"]) if step.get("hubspot_id") else None
        for step in (result or {}).get("steps") or []
        if isinstance(step, Mapping) and step.get("status") == "done"
    }


def step_ids(result: Mapping[str, Any] | None) -> dict[str, str]:
    """The HubSpot id of each record a write made, by its step: only the steps that are done."""
    return {step: made for step, made in steps_done(result).items() if made is not None}


def _day(value: object) -> date | None:
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        return None


def tasks_of(write: HubSpotWrite) -> tuple[WrittenTask, ...]:
    """The tasks a write made in HubSpot, in the order they were asked for."""
    asked = ((write.plan or {}).get("request") or {}).get("tasks") or []
    ids = step_ids(write.result)
    return tuple(
        WrittenTask(
            id=ids[f"task:{number}"],
            subject=str(task.get("subject") or ""),
            due=_day(task.get("due")),
        )
        for number, task in enumerate(asked, start=1)
        if f"task:{number}" in ids
    )


def note_of(write: HubSpotWrite) -> WrittenNote | None:
    """The note a write made, or None when it made none or the note didn't land."""
    note_id = step_ids(write.result).get(NOTE_STEP)
    text = (write.plan or {}).get("note")
    if note_id is None or not isinstance(text, str):
        return None
    return WrittenNote(
        id=note_id,
        text=text,
        written_at=write.applied_at or write.created_at,
        tasks=tasks_of(write),
    )


async def notes_by_subject(
    session: AsyncSession, app: str, subjects: Collection[str]
) -> dict[str, WrittenNote]:
    """The note of each of these writes, by its subject. A write with no note is left out."""
    if not subjects:
        return {}
    writes = await session.scalars(
        select(HubSpotWrite)
        .where(
            HubSpotWrite.app == app,
            HubSpotWrite.subject.in_(sorted(set(subjects))),
            HubSpotWrite.status.in_(LANDED),
        )
        .order_by(HubSpotWrite.created_at, HubSpotWrite.id)
    )
    found = {write.subject: note_of(write) for write in writes}
    return {subject: note for subject, note in found.items() if note is not None}


async def notes_on_meetings(
    session: AsyncSession, meeting_ids: Collection[str], *, since: datetime
) -> dict[str, list[str]]:
    """What Contour HQ wrote about each of these HubSpot meetings since then. While
    `meeting_note_on_meeting` is on, it is in the meeting's own internal notes too, so what a
    person typed there can be told from it. A meeting with none is left out."""
    if not meeting_ids:
        return {}
    meeting_id = HubSpotWrite.plan["request"]["meeting_id"].astext
    text = HubSpotWrite.plan["note"].astext
    rows = await session.execute(
        select(meeting_id, text).where(
            HubSpotWrite.created_at >= since,
            HubSpotWrite.status.in_(LANDED),
            meeting_id.in_(sorted(set(meeting_ids))),
            text.is_not(None),
        )
    )
    found: dict[str, list[str]] = {}
    for about, note in rows.all():
        found.setdefault(about, []).append(note)
    return found
