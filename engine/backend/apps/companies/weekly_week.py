"""A rep's week, read from our own tables (PLAN-V35 T5-2, choice 33): the week itself, code's four
numbers, and the rep's own notes that AI may read. Nothing here asks Claude or HubSpot.

- **The week** (`Week`) runs from Monday 00:00 to the next Monday 00:00 in Melbourne, as Today's
  My week starts it (`today_tiles.week_window`).
- **The numbers** (`count_week`) are code's, counted the way Today and Reporting count them
  (`core/bd_counts.py`): calls (each once, HubSpot's and Contour's), first meetings with new
  leads, pre-reads the rep sent, and the rep's active deals that entered their stage. Up to now
  while the week runs, and the whole week once it has ended.
- **The notes** (`week_notes`): the rep's own call notes (Contour's, and the ones written in
  HubSpot that Contour didn't send) and the rep's meetings that weren't cancelled, oldest first.
  They are read as they are kept: the weekly report blanks emails and phone numbers and hides
  names before Claude sees a word (`weekly_report.py`). A meeting comes with the names of its
  HubSpot contacts, so they can be hidden too. Each note has an id that stays the same, so the
  daily fill reads it once (`weekly_fill.py`, PLAN-V41 T3-6).
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any, Final, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import String, any_, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import dashboard_facts, today_store
from apps.companies.tables import CallNote, MeetingForm
from apps.companies.today_tiles import just_before, my_calls, my_first_meetings
from core.auth.models import User
from core.bd_counts import is_cancelled
from core.hubspot.models import HubSpotCall, HubSpotCompany, HubSpotContact, HubSpotMeeting

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
MOST_CALLS: Final = 40  # the newest call notes of the week that AI reads
MOST_MEETINGS: Final = 20
TRANSCRIPT: Final = "transcript"


@dataclass(frozen=True)
class Week:
    """One week, by its Monday (Melbourne time)."""

    start: date

    @classmethod
    def of(cls, now: datetime) -> "Week":
        today = now.astimezone(MELBOURNE).date()
        return cls(today - timedelta(days=today.weekday()))

    @property
    def end(self) -> date:
        """Its Sunday."""
        return self.start + timedelta(days=6)

    @property
    def starts_at(self) -> datetime:
        return datetime.combine(self.start, time(0), tzinfo=MELBOURNE)

    @property
    def ends_at(self) -> datetime:
        """00:00 on the next Monday: the first moment that isn't in the week."""
        return datetime.combine(self.start + timedelta(days=7), time(0), tzinfo=MELBOURNE)

    @property
    def friday_noon(self) -> datetime:
        """When the week's report is ready to check (choice 33)."""
        return datetime.combine(self.start + timedelta(days=4), time(12), tzinfo=MELBOURNE)

    def until(self, now: datetime) -> datetime:
        """The last moment to count: now while the week runs, else the week's last moment."""
        return min(now, just_before(self.ends_at))

    def over(self, now: datetime) -> bool:
        return now >= self.ends_at

    def previous(self) -> "Week":
        return Week(self.start - timedelta(days=7))

    def following(self) -> "Week":
        return Week(self.start + timedelta(days=7))


@dataclass(frozen=True)
class WeekNumbers:
    """Code's four numbers for one rep's week."""

    calls: int = 0
    first_meetings: int = 0
    pre_reads_sent: int = 0
    deals_moved: int = 0

    def as_json(self) -> dict[str, int]:
        return {
            "calls": self.calls,
            "first_meetings": self.first_meetings,
            "pre_reads_sent": self.pre_reads_sent,
            "deals_moved": self.deals_moved,
        }

    @classmethod
    def of(cls, saved: Mapping[str, Any] | None) -> "WeekNumbers":
        """The numbers as a row keeps them. A number that is missing or isn't one is 0."""

        def number(key: str) -> int:
            value = (saved or {}).get(key)
            return value if isinstance(value, int) and not isinstance(value, bool) else 0

        return cls(
            number("calls"),
            number("first_meetings"),
            number("pre_reads_sent"),
            number("deals_moved"),
        )


async def pre_reads_sent_by(
    session: AsyncSession, user_id: uuid.UUID, since: datetime, until: datetime
) -> int:
    """How many pre-reads this person sent from `since` up to `until`."""
    count = await session.scalar(
        select(func.count())
        .select_from(MeetingForm)
        .where(
            MeetingForm.status == "sent",
            MeetingForm.sent_by == user_id,
            MeetingForm.sent_at >= since,
            MeetingForm.sent_at <= until,
        )
    )
    return count or 0


async def count_week(session: AsyncSession, user: User, week: Week, now: datetime) -> WeekNumbers:
    """Code's numbers for this person's week (see the module text). A person with no HubSpot user
    has no calls, meetings or deals of their own in our copy: only their pre-reads count."""
    since, until = week.starts_at, week.until(now)
    if until < since:
        return WeekNumbers()
    sent = await pre_reads_sent_by(session, user.id, since, until)
    me = user.hubspot_owner_id
    if not me:
        return WeekNumbers(pre_reads_sent=sent)
    _, moved = await today_store.deals_moved(
        session, owner_id=me, since=since, until=until, limit=1
    )
    return WeekNumbers(
        calls=await my_calls(session, me, since, until),
        first_meetings=await my_first_meetings(session, me, since, until),
        pre_reads_sent=sent,
        deals_moved=moved,
    )


# --- The rep's own notes -------------------------------------------------------------------------

NoteKind = Literal["call", "meeting"]


@dataclass(frozen=True)
class WeekNote:
    """One call or meeting of the rep's week, in the rep's own words, as our tables keep it."""

    kind: NoteKind
    at: datetime
    company: str | None  # the company's name, when we know it
    person: str | None  # who the rep spoke to, when the note says
    title: str | None  # a meeting's title
    text: str  # the note. Empty: a meeting with a title only
    people: tuple[str, ...] = ()  # a meeting's HubSpot contacts, by name: hidden with the rest
    # "contour:<our call note>", "call:<HubSpot's call>" or "meeting:<HubSpot's meeting>"
    id: str = ""


async def week_notes(
    session: AsyncSession,
    user: User,
    week: Week,
    now: datetime,
    *,
    most_calls: int = MOST_CALLS,
    most_meetings: int = MOST_MEETINGS,
) -> list[WeekNote]:
    """The rep's calls with a note and meetings of the week, oldest first: at most `most_calls`
    calls and `most_meetings` meetings, the newest kept."""
    since, until = week.starts_at, week.until(now)
    if until < since:
        return []
    notes: list[WeekNote] = []
    logged = await session.execute(
        select(
            CallNote.id,
            CallNote.called_at,
            CallNote.company_name,
            CallNote.person_name,
            CallNote.text,
            CallNote.source,
            CallNote.meeting_id,
        )
        .where(
            CallNote.made_by == user.id, CallNote.called_at >= since, CallNote.called_at <= until
        )
        .order_by(CallNote.called_at.desc(), CallNote.id)
        .limit(most_calls)
    )
    for note_id, at, company, person, text, source, meeting_id in logged.all():
        if not (text or "").strip():
            continue
        from_meeting = source == TRANSCRIPT or meeting_id is not None
        kind: NoteKind = "meeting" if from_meeting else "call"
        notes.append(WeekNote(kind, at, company, person, None, text, id=f"contour:{note_id}"))
    me = user.hubspot_owner_id
    if me:
        # A call Contour sent is in our HubSpot copy too: it is read once, as the rep wrote it.
        sent = await dashboard_facts.calls_logged_by(session, [me], since, until)
        landed = {call.hubspot_call_id for call in sent if call.hubspot_call_id}
        copied = await session.execute(
            select(
                HubSpotCall.hubspot_id,
                HubSpotCall.called_at,
                HubSpotCall.note,
                HubSpotCompany.name,
                HubSpotContact.name,
            )
            .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotCall.hubspot_company_id)
            .outerjoin(HubSpotContact, HubSpotContact.hubspot_id == HubSpotCall.hubspot_contact_id)
            .where(
                HubSpotCall.owner_id == me,
                HubSpotCall.called_at >= since,
                HubSpotCall.called_at <= until,
                HubSpotCall.note.is_not(None),
            )
            .order_by(HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id)
            .limit(most_calls)
        )
        for call_id, called_at, note, call_company, contact in copied.all():
            if call_id in landed or called_at is None or not (note or "").strip():
                continue
            words = note or ""
            notes.append(
                WeekNote(
                    "call", called_at, call_company, contact, None, words, id=f"call:{call_id}"
                )
            )
        calls = sorted(notes, key=lambda note: note.at, reverse=True)[:most_calls]
        meetings = await session.execute(
            select(
                HubSpotMeeting.starts_at,
                HubSpotMeeting.title,
                HubSpotMeeting.notes,
                HubSpotMeeting.outcome,
                HubSpotCompany.name,
                HubSpotMeeting.contact_ids,
                HubSpotMeeting.hubspot_id,
            )
            .outerjoin(
                HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotMeeting.hubspot_company_id
            )
            .where(
                or_(
                    HubSpotMeeting.owner_id == me,
                    literal(me, String()) == any_(HubSpotMeeting.attendee_owner_ids),
                ),
                HubSpotMeeting.starts_at >= since,
                HubSpotMeeting.starts_at <= until,
            )
            .order_by(HubSpotMeeting.starts_at.desc(), HubSpotMeeting.hubspot_id)
            .limit(most_meetings)
        )
        held = [row for row in meetings.all() if not is_cancelled(row[3])]
        # Who was on each meeting, by name: a title or a note often names them, so the weekly
        # report hides them with the rest while names may not go to Claude.
        on_them = {contact for row in held for contact in row[5] or ()}
        names: dict[str, str] = {}
        if on_them:
            found = await session.execute(
                select(HubSpotContact.hubspot_id, HubSpotContact.name).where(
                    HubSpotContact.hubspot_id.in_(sorted(on_them))
                )
            )
            names = {contact: name for contact, name in found.all() if (name or "").strip()}
        notes = calls + [
            WeekNote(
                "meeting",
                at,
                company,
                None,
                title,
                notes_text or "",
                tuple(names[contact] for contact in contacts or () if contact in names),
                id=f"meeting:{hubspot_id}",
            )
            for at, title, notes_text, _, company, contacts, hubspot_id in held
        ]
    return sorted(notes, key=lambda note: note.at)
