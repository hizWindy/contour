"""The thank-you emails, from our own tables (PLAN-V41 T3-4): which meeting a note is about, that
meeting's notes, and the rows in `companies.thank_yous`. Table code only: what an email may say is
in `thank_you.py`. It asks HubSpot and Claude nothing.

- **One draft a meeting,** by HubSpot's meeting id or by our booking's id, whichever we know. The
  row keeps both when it can, so it is found from Meetings and from Calendar.
- **It is the person's** who sent the notes first, or answered "How did it go?". A teammate's notes
  about the same meeting never change it.
- **Taking a row** (`take`) is what starts a writing, and only one can have it. A draft the person
  changed is never taken again. New notes of theirs make an unchanged one again, from all the
  meeting's notes, and the old words stay until the new ones are ready. The same notes never do:
  the row's `facts` keep which ones it was written from, by HubSpot's id.
- **The save at the end** leaves the words alone when the person changed them in the meantime.
"""

import re
import uuid
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Final, Literal

from sqlalchemy import ColumnElement, case, func, not_, null, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.dashboard_facts import TRANSCRIPT, hubspot_company
from apps.companies.helper_models import ThankYou
from apps.companies.promises_store import Answered, Note, follow_up_notes, sent_notes
from apps.companies.tables import CallNote
from core.apps import AppSpec
from core.auth.models import User
from core.auth.users import first_name
from core.booked_meetings import BookingsAsk, MeetingWent, read_bookings
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotMeeting, HubSpotOwner

# The steps done (the top bar counts them): the notes are read, and the email is written.
READING: Final = 0
WRITING: Final = 1
STEPS: Final = 2

Trigger = Literal["notes", "follow_up", "person"]


@dataclass(frozen=True)
class Held:
    """A meeting that was held, as its thank-you email needs it."""

    meeting_id: str | None  # HubSpot's
    booking_id: uuid.UUID | None  # ours, when it was booked in Contour HQ
    user_id: uuid.UUID | None  # whose email it is
    company_key: str
    company_name: str
    contact_id: str | None  # the one person it greets. None: nobody, or several
    person_name: str | None
    title: str
    held_at: datetime
    ends_at: datetime | None = None
    sorted_from: str = field(default="", repr=False)  # as `MeetingWent` has it: never saved


# --- Which meeting -------------------------------------------------------------------------------


async def only_contact(
    session: AsyncSession, contact_ids: Sequence[str]
) -> tuple[str | None, str | None]:
    """The client's one person on a meeting, (id, name). None: there are several, or none."""
    if len(contact_ids) != 1:
        return None, None
    name = await session.scalar(
        select(HubSpotContact.name).where(HubSpotContact.hubspot_id == contact_ids[0])
    )
    return (contact_ids[0], name) if name else (None, None)


async def logged(
    session: AsyncSession, specs: Sequence[AppSpec], note_id: uuid.UUID
) -> Held | None:
    """The meeting these sent notes are about. None: they are a call's, or the meeting is gone."""
    note = await session.get(CallNote, note_id)
    if note is None or note.source != TRANSCRIPT or note.meeting_id is None:
        return None
    company, met = hubspot_company(note.company_key), None
    if company is not None and note.company_name:
        met = await session.get(HubSpotMeeting, note.meeting_id)
    if met is None or company is None or not note.company_name:
        return None
    booked = await read_bookings(session, specs, BookingsAsk(meeting_ids=[met.hubspot_id]))
    booking = next(iter(booked), None)
    contact_id, name = await only_contact(session, met.contact_ids)
    if booking is not None and booking.contact_name:
        contact_id, name = booking.contact_id, booking.contact_name
    return Held(
        meeting_id=met.hubspot_id,
        booking_id=booking.id if booking is not None else None,
        user_id=note.made_by,
        company_key=company,
        company_name=note.company_name,
        contact_id=contact_id,
        person_name=name,
        title=met.title,
        held_at=met.starts_at,
        ends_at=met.ends_at,
    )


def answered(went: MeetingWent) -> Held | None:
    """The booked meeting that somebody just answered "How did it go?" about. None: it wasn't held,
    or its company has no name."""
    if went.went != "held" or not went.company_name:
        return None
    return Held(
        meeting_id=went.hubspot_meeting_id,
        booking_id=went.booking_id,
        user_id=went.user_id,
        company_key=went.company_id,
        company_name=went.company_name,
        contact_id=went.contact_id,
        person_name=went.contact_name,
        title=went.title,
        held_at=went.starts_at,
        ends_at=went.ends_at,
        sorted_from=went.sorted_from,
    )


def again(row: ThankYou) -> Held:
    """The same meeting, as its row keeps it."""
    return Held(
        meeting_id=row.meeting_id,
        booking_id=row.booking_id,
        user_id=row.user_id,
        company_key=row.company_key,
        company_name=row.company_name,
        contact_id=row.contact_id,
        person_name=row.person_name,
        title=row.title,
        held_at=row.held_at,
    )


async def notes_about(session: AsyncSession, held: Held) -> list[Note]:
    """What was written about this meeting since, the newest first: its logged notes and the answer
    to "How did it go?", once HubSpot has them. Empty: nothing is there, or it wasn't held."""
    notes: list[Note] = []
    if held.meeting_id is not None:
        logged_ids = await session.scalars(
            select(CallNote.id).where(
                CallNote.meeting_id == held.meeting_id,
                CallNote.source == TRANSCRIPT,
                CallNote.write_id.is_not(None),
            )
        )
        notes += await sent_notes(session, list(logged_ids))
    if held.booking_id is not None:
        booked = Answered(
            booking_id=held.booking_id,
            company_key=held.company_key,
            company_name=held.company_name,
            starts_at=held.held_at,
            user_id=held.user_id,
            meeting_id=held.meeting_id,
        )
        notes += await follow_up_notes(session, [booked])
    return sorted(notes, key=lambda note: note.written_at or note.said_at, reverse=True)


async def greeted(session: AsyncSession, held: Held) -> str | None:
    """The first name of the person the email greets, as HubSpot has it."""
    if held.contact_id is not None:
        first = await session.scalar(
            select(HubSpotContact.first_name).where(HubSpotContact.hubspot_id == held.contact_id)
        )
        if first and first.strip():
            return first.strip()
    return first_name(held.person_name) if held.person_name else None


async def names_of_people(session: AsyncSession, text: str) -> list[str]:
    """Names in these notes that are somebody's and no company's, so "James" isn't read as "James
    Sample & Co" (`other_clients.py`): our own people, and each word that is a contact's first name.
    Not a contact whose own company starts with it: a mailbox "Northwind Reception" is nobody."""
    words = {word for word in re.findall(r"\w+(?:['\u2019-]\w+)*", text) if word[0].isupper()}
    first, company = HubSpotContact.first_name, HubSpotCompany.name
    contacts = await session.scalars(
        select(first)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotContact.hubspot_company_id)
        .where(
            first.in_(words),
            or_(company.is_(None), not_(func.starts_with(func.lower(company), func.lower(first)))),
        )
        .distinct()
    )
    ours = await session.scalars(select(User.name).union(select(HubSpotOwner.name)))
    return [name for name in (*contacts, *ours) if name]


# --- One row -------------------------------------------------------------------------------------


def _is(meeting_id: str | None, booking_id: uuid.UUID | None) -> ColumnElement[bool]:
    """The draft of this meeting, by either id. At least one is given."""
    wanted: list[ColumnElement[bool]] = []
    if meeting_id is not None:
        wanted.append(ThankYou.meeting_id == meeting_id)
    if booking_id is not None:
        wanted.append(ThankYou.booking_id == booking_id)
    return or_(*wanted)


def ids_of(notes: Iterable[Note]) -> list[str]:
    """Which notes an email is written from: HubSpot's ids."""
    return sorted({note.source_id for note in notes})


def _may_write(
    row: ThankYou, held: Held, notes: Sequence[Note] | None, stuck_before: datetime
) -> bool:
    """Whether this draft may be written (again) from these notes (see the module text)."""
    if row.edited_at is not None:
        return False
    if row.status == "drafting" and row.started_at >= stuck_before:
        return False
    if row.status == "ready" and notes is not None:
        read = (row.facts or {}).get("read") or []
        if set(ids_of(notes)) <= set(read):
            return False
    return row.user_id == held.user_id or row.body is None


async def take(
    session: AsyncSession,
    held: Held,
    *,
    trigger: Trigger,
    notes: Sequence[Note] | None,
    now: datetime,
    stuck_before: datetime,
) -> uuid.UUID | None:
    """Takes the meeting's draft to write it from these notes ("Try again" has none: it reads them
    after). None: it isn't to be written now. The caller commits."""
    found = list(
        await session.scalars(
            select(ThankYou)
            .where(_is(held.meeting_id, held.booking_id))
            .order_by(ThankYou.created_at, ThankYou.id)
            .with_for_update()
        )
    )
    facts: dict[str, Any] = {
        "user_id": held.user_id,
        "trigger": trigger,
        "company_key": held.company_key,
        "company_name": held.company_name,
        "contact_id": held.contact_id,
        "person_name": held.person_name,
        "title": held.title,
        "held_at": held.held_at,
        "status": "drafting",
        "stage": READING,
        "started_at": now,
        "finished_at": None,
        "error": None,
    }
    if not found:
        made: uuid.UUID | None = await session.scalar(
            insert(ThankYou)
            .values(
                id=uuid.uuid4(), meeting_id=held.meeting_id, booking_id=held.booking_id, **facts
            )
            .on_conflict_do_nothing()  # somebody took it in the same moment
            .returning(ThankYou.id)
        )
        return made
    row = found[0]
    if not _may_write(row, held, notes, stuck_before):
        return None
    if len(found) == 1:  # the other id is new to us
        row.meeting_id = row.meeting_id or held.meeting_id
        row.booking_id = row.booking_id or held.booking_id
    for name, value in facts.items():
        setattr(row, name, value)
    await session.flush()
    return row.id


async def reached(session: AsyncSession, row_id: uuid.UUID, stage: int) -> None:
    """One more step is done. The caller commits."""
    await session.execute(
        update(ThankYou)
        .where(ThankYou.id == row_id, ThankYou.status == "drafting")
        .values(stage=stage)
        .execution_options(synchronize_session=False)
    )


async def add_cost(session: AsyncSession, row_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to the draft. The caller commits."""
    await session.execute(
        update(ThankYou)
        .where(ThankYou.id == row_id)
        .values(cost_usd=ThankYou.cost_usd + cost_usd)
        .execution_options(synchronize_session=False)
    )


async def save(
    session: AsyncSession,
    row_id: uuid.UUID,
    *,
    draft: Mapping[str, Any],
    subject: str,
    body: str,
    ai_written: bool,
    facts: Mapping[str, Any],
    now: datetime,
) -> None:
    """Ends a writing with its email. What the person changed meanwhile stays as they left it. The
    caller commits."""
    row = ThankYou
    changed = row.edited_at.is_not(None)
    await session.execute(
        update(row)
        .where(row.id == row_id, row.status == "drafting")
        .values(
            status="ready",
            stage=STEPS,
            draft=dict(draft),
            subject=case((changed, row.subject), else_=subject),
            body=case((changed, row.body), else_=body),
            ai_written=ai_written,
            written_at=now,
            facts=dict(facts),
            error=None,
            finished_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def fail(
    session: AsyncSession, row_id: uuid.UUID, why: str, *, code: str, now: datetime
) -> None:
    """Ends a writing that didn't work, in plain words. Words written before stay. When the person
    changed them meanwhile, nothing is missing, so nothing failed. The caller commits."""
    row = ThankYou
    changed = row.edited_at.is_not(None)
    await session.execute(
        update(row)
        .where(row.id == row_id, row.status == "drafting")
        .values(
            status=case((changed, "ready"), else_="failed"),
            error=case((changed, null()), else_=why),
            facts={"error_code": code},
            finished_at=now,
        )
        .execution_options(synchronize_session=False)
    )


# --- What the pages read -------------------------------------------------------------------------


async def of_meeting(
    session: AsyncSession, meeting_id: str | None, booking_id: uuid.UUID | None
) -> ThankYou | None:
    """This meeting's draft, whoever's it is."""
    found: ThankYou | None = await session.scalar(
        select(ThankYou)
        .where(_is(meeting_id, booking_id))
        .order_by(ThankYou.created_at, ThankYou.id)
        .limit(1)
    )
    return found


async def persons(
    session: AsyncSession, user_id: uuid.UUID | None, meeting_ids: Collection[str]
) -> set[str]:
    """Which of these HubSpot meetings have a draft of this person's. None: of nobody signed in."""
    if not meeting_ids:
        return set()
    found = await session.scalars(
        select(ThankYou.meeting_id).where(
            ThankYou.meeting_id.in_(sorted(meeting_ids)), ThankYou.user_id == user_id
        )
    )
    return {meeting_id for meeting_id in found if meeting_id is not None}


async def get(session: AsyncSession, row_id: uuid.UUID) -> ThankYou | None:
    """One draft, held until the caller commits."""
    return await session.get(ThankYou, row_id, with_for_update=True)
