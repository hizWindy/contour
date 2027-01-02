"""Booking starts the pre-read (PLAN-V35 choice 43): Companies' side of the core's
`meeting_booked` hook (`core/booked_meetings.py`).

Calendar tells every project once a meeting is booked. Companies starts the pre-read's draft
here and answers its id, which Calendar keeps on the booking. Neither project imports the other.

- **The week's summary first** (PLAN-V41 T2-6): a meeting booked, moved or cancelled changes the
  week of the person who booked it, whatever happens to its pre-read. Their summary is looked at
  in the background (`week_summary_job.meetings_changed`), and nothing here waits for it.
- **A cancelled meeting** (`BookedMeeting.what`, PLAN-V41 T2-1) starts no pre-read and changes
  none: it needs none, and one it has stays as it was.
- **Only while pre-reads are on** (`meeting_forms_enabled`) and the meeting has a HubSpot
  company. Else nothing starts, and the booking stands as it is.
- **One pre-read a meeting.** With the booking's HubSpot meeting in our copy, the pre-read is
  that meeting's own: one that exists already (the morning job, or a person) is answered, and
  nothing is drafted twice. Without it (HubSpot's half is off, waiting or failed), the pre-read
  is for the meeting as booked: its company, title, time and place.
- **Told again** (`BookedMeeting.form_id`), when the meeting moved or its HubSpot meeting
  arrived later: the pre-read keeps the new time and place, and takes the HubSpot meeting as
  its own unless another pre-read has it. Nothing is drafted again.
- **The new day and place are said everywhere** (PLAN-V41 T2-11): When and Where are two of its
  saved facts, and the page, the email and HubSpot's note show those. So a move says both again, by
  code (`meeting_form.day_and_place`). The booking decides them, whoever drafted the pre-read.
  What a person wrote, and the summaries, stay as they are: a summary AI wrote can still name the
  old day, until it is drafted again. New words are a new version, so their email is a new one. A
  pre-read that was sent stays sent, with who got it: a move emails nobody.
- **What it's about** (PLAN-V41 T2-8) isn't told here: each draft reads it from the booking itself
  (`meeting_form.booking_of`), so a pre-read drafted again, or started later by someone else, has
  it too.
- **Cost.** A new pre-read is one Claude request, under the pre-read's own cap and the daily
  limit, like one started from Meetings. Its maker is the person who booked.
- **A failure never changes the booking.** What goes wrong here is answered as None, or raised
  to the core, which logs its kind and carries on.

The title is kept with emails and phone numbers blanked, like every pre-read's.
"""

import logging
import uuid

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import meeting_form, meeting_store
from apps.companies.meeting_form import day_and_place, held_at, when_words, where_words
from apps.companies.meeting_job import _runner, _source
from apps.companies.schemas import MeetingFormStart
from apps.companies.tables import MeetingForm
from apps.companies.week_summary_job import meetings_changed
from core.api.errors import Problem
from core.booked_meetings import BookedMeeting
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)


async def _in_our_copy(app: FastAPI, session: AsyncSession, meeting_id: str | None) -> bool:
    """Whether our copy of HubSpot has this meeting as a client meeting."""
    if meeting_id is None:
        return False
    meeting = await _source(app).get(session, meeting_id)
    if meeting is None:
        return False
    return bool(await meeting_store.client_meetings(session, [meeting]))


async def _told_again(session: AsyncSession, booked: BookedMeeting) -> uuid.UUID | None:
    """The meeting's pre-read, brought up to date with a moved or newly logged meeting."""
    form = await session.get(
        MeetingForm, booked.form_id, with_for_update=True, populate_existing=True
    )
    if form is None:
        return None
    before = (form.starts_at, form.ends_at, form.where, form.facts)
    where, words = held_at(booked.place_kind, booked.place, booked.online_with)
    when = when_words(booked.starts_at, booked.ends_at)
    form.starts_at, form.ends_at, form.where = booked.starts_at, booked.ends_at, where
    form.facts = day_and_place(form.facts, when, where_words(where, words))
    if (form.starts_at, form.ends_at, form.where, form.facts) != before and form.status != "sent":
        form.version += 1
    meeting_id = booked.hubspot_meeting_id
    if meeting_id is not None and form.meeting_id is None:
        taken = await session.scalar(
            select(MeetingForm.id).where(MeetingForm.meeting_id == meeting_id)
        )
        if taken is None:  # one pre-read a HubSpot meeting: another one keeps it
            form.meeting_id = meeting_id
    await session.commit()
    return form.id


async def meeting_booked(
    app: FastAPI, session: AsyncSession, booked: BookedMeeting
) -> uuid.UUID | None:
    """Starts the booked meeting's pre-read and answers its id, or None when none starts."""
    settings = await effective_settings(session)
    meetings_changed(app, settings, booked.user_id, booked.starts_at)
    if booked.what == "cancelled":
        return None
    if not settings.meeting_forms_enabled or booked.company_id is None:
        return None
    if booked.form_id is not None:
        return await _told_again(session, booked)
    if await _in_our_copy(app, session, booked.hubspot_meeting_id):
        body = MeetingFormStart(meeting_id=booked.hubspot_meeting_id)
    else:
        body = MeetingFormStart(
            company_key=booked.company_id,
            title=booked.title,
            starts_at=booked.starts_at,
            ends_at=booked.ends_at,
            where=held_at(booked.place_kind, booked.place, booked.online_with)[0],
        )
    try:
        form, new = await meeting_form.start_form_for(
            session, body, booked.user_id, source=_source(app), runner=_runner(app), leads=()
        )
    except Problem as problem:  # like a company that isn't in our copy: no pre-read
        log.info(
            "pre_read_not_started",
            extra={"booking_id": str(booked.booking_id), "why": problem.code},
        )
        return None
    log.info("pre_read_started", extra={"booking_id": str(booked.booking_id), "new": new})
    return form.id
