"""What we promised, from our own tables (PLAN-V41 T3-3): the notes to read, and the rows in
`companies.promise_reads` and `companies.promises`. Table code only: what a promise may say is in
`promises.py`, and its HubSpot task in `promises_tasks.py`. It asks HubSpot and Claude nothing.

- **The notes** (`Note`), each under HubSpot's own id, so one is read once whichever table it comes
  from. One that HubSpot never answered about, and that a person found there, has no such id, so it
  is under our own:
    - a `call` somebody picked up (`deals/scores.yaml`'s `connected_outcomes`), from our copy of
      HubSpot, or from Contour's own call notes, where it is in the rep's own words;
    - a `meeting` that was held, from the notes our copy has on it, without the lines Contour HQ
      put there itself;
    - a `note`: a meeting logged with "Log meeting", and what was written under "How did it go?".
      Our copy holds no notes, so these come from our own writes. AI sorts that answer, and a "I'll
      send the plan" in it becomes a task, so the tasks that went with it are read too, a "To do:"
      line each. Their days aren't: code picks one when nobody said one.
- **Held:** HubSpot doesn't say cancelled, no-show or rescheduled. A move made in Contour HQ writes
  "rescheduled" too (`meeting_step.py`), so there it says nothing. And somebody who logged the
  meeting says that it was held.
- **A read is taken in one statement** (`take`), so two starts at once read a note once. One that
  failed is tried again, 3 times at most. A failure that isn't the note's fault (Claude was busy,
  the day's limit) doesn't count. Every save after that is an UPDATE of that row.
- **A promise shows for 90 days** after it was said, while it is open.
"""

import logging
import uuid
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final, Literal

from pydantic import ValidationError
from sqlalchemy import ColumnElement, and_, exists, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from apps.companies.call_tips_store import got_through
from apps.companies.dashboard_facts import LEAD_PREFIX, TRANSCRIPT, hubspot_company
from apps.companies.deals.scores import load_scores
from apps.companies.helper_models import Promise, PromiseRead
from apps.companies.known_names import candidates_for
from apps.companies.notes import NoteCard
from apps.companies.tables import CallNote, MeetingForm
from core.ai_notes import MELBOURNE
from core.auth.models import User
from core.booked_meetings import CALENDAR, follow_up_subject, held_words
from core.hubspot.meetings import without_contact_details
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotMeeting,
    HubSpotWrite,
)
from core.hubspot.written_notes import (
    CALL_STEP,
    NOTE_STEP,
    WrittenTask,
    notes_by_subject,
    notes_on_meetings,
    steps_done,
    tasks_of,
)

log = logging.getLogger(__name__)

# What a note is, as the prompt (`promises.md`) names it.
NoteKind = Literal["call", "meeting", "transcript", "after_meeting"]
TRIES: Final = 3  # how often one note is asked about, at most
CONTACTS_READ: Final = 500  # a company's people, whose names are looked for in a note
MOVED: Final = "rescheduled"  # HubSpot's outcome, in lower case
TO_DO: Final = "To do: "  # how a task made from a note is said in it (`promises.md` names it)
SAVE_LOCK: Final = 7_244_503  # a Postgres advisory lock key, used with the company
# A pre-read's copy goes on its meeting before the meeting: this long before, at most.
PUT_BEFORE: Final = timedelta(days=60)


@dataclass(frozen=True)
class Note:
    """One note to read. Its words never go to a log."""

    source: str  # call, meeting or note
    source_id: str  # HubSpot's own id, or ours where it gave none
    kind: NoteKind  # what Claude is told it is
    company_key: str
    company_name: str
    text: str = field(repr=False)
    said_at: datetime  # when the call or the meeting was
    written_at: datetime | None = None  # when the note was typed, if we know it was later
    user_id: uuid.UUID | None = None  # whose call or meeting it was
    owner_id: str | None = None  # the same person in HubSpot
    meeting_id: str | None = None  # the HubSpot meeting it is about
    tasks: tuple[WrittenTask, ...] = ()  # the tasks that went to HubSpot with it

    @property
    def counted_from(self) -> date:
        """The day its words are counted from ("tomorrow"), in Melbourne: the day it was typed, as a
        call note's own tasks are. What was said in a meeting counts from the meeting, whenever
        somebody logged it."""
        typed = self.said_at if self.kind == "transcript" else self.written_at or self.said_at
        return max(self.said_at, typed).astimezone(MELBOURNE).date()


# --- Which companies are met soon ----------------------------------------------------------------


async def typed_soon(
    session: AsyncSession, start: datetime, end: datetime
) -> list[tuple[str, datetime]]:
    """The HubSpot companies with a pre-read typed by hand for a meeting between these, and when.
    Everyone's. HubSpot's meetings and the bookings come from `meeting_range.py`."""
    form = MeetingForm
    found = await session.execute(
        select(form.company_key, form.starts_at).where(
            form.meeting_id.is_(None),
            form.starts_at >= start,
            form.starts_at < end,
            form.company_key.not_like(f"{LEAD_PREFIX}%"),
        )
    )
    return [(key, at) for key, at in found.all()]


# --- The notes -----------------------------------------------------------------------------------


def _held(
    outcome: InstrumentedAttribute[str | None], moved_here: ColumnElement[bool]
) -> ColumnElement[bool]:
    """Whether a meeting that is over was held (see the module text)."""
    said = func.lower(func.btrim(func.coalesce(outcome, "")))
    not_held = load_scores().engagement.not_held_outcomes
    return or_(said.not_in(not_held), and_(said == MOVED, moved_here))


def logged_as_held(outcome: str | None) -> bool:
    """Whether a meeting somebody logged was held: HubSpot doesn't say cancelled or no-show."""
    said = (outcome or "").strip().lower()
    return said == MOVED or said not in load_scores().engagement.not_held_outcomes


def _settled(stuck_before: datetime) -> ColumnElement[bool]:
    """A read that leaves nothing to do: it is done, it is under way, or it was tried enough."""
    return or_(
        PromiseRead.status == "read",
        PromiseRead.tries >= TRIES,
        and_(PromiseRead.status == "reading", PromiseRead.started_at >= stuck_before),
    )


def _to_read(
    source: str, source_id: InstrumentedAttribute[str], stuck_before: datetime
) -> ColumnElement[bool]:
    return ~exists().where(
        PromiseRead.source == source, PromiseRead.source_id == source_id, _settled(stuck_before)
    )


async def _accounts(session: AsyncSession, owners: Iterable[str | None]) -> dict[str, uuid.UUID]:
    """The account linked to each of these HubSpot users. The newest, if two are."""
    wanted = sorted({owner for owner in owners if owner})
    if not wanted:
        return {}
    rows = await session.execute(
        select(User.hubspot_owner_id, User.id)
        .where(User.hubspot_owner_id.in_(wanted))
        .order_by(User.created_at, User.id)
    )
    return {owner: user_id for owner, user_id in rows.all() if owner}


async def copied_calls(
    session: AsyncSession,
    companies: Collection[str],
    *,
    since: datetime,
    now: datetime,
    stuck_before: datetime,
) -> list[Note]:
    """The calls somebody picked up at these companies since then, that have a note nobody read."""
    if not companies:
        return []
    call, contact = HubSpotCall, HubSpotContact
    company_id = func.coalesce(call.hubspot_company_id, contact.hubspot_company_id)
    found = await session.execute(
        select(
            call.hubspot_id,
            company_id,
            HubSpotCompany.name,
            call.note,
            call.called_at,
            call.owner_id,
        )
        .outerjoin(contact, contact.hubspot_id == call.hubspot_contact_id)
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == company_id)
        .where(
            company_id.in_(sorted(companies)),
            call.called_at >= since,
            call.called_at <= now,
            func.btrim(call.note) != "",
            func.lower(func.btrim(call.outcome)).in_(load_scores().engagement.connected_outcomes),
            _to_read("call", call.hubspot_id, stuck_before),
        )
    )
    rows = found.all()
    accounts = await _accounts(session, (row.owner_id for row in rows))
    return [
        Note(
            source="call",
            source_id=call_id,
            kind="call",
            company_key=company,
            company_name=name,
            text=said,
            said_at=at,
            user_id=accounts.get(owner or ""),
            owner_id=owner,
        )
        for call_id, company, name, said, at, owner in rows
        if said is not None and at is not None
    ]


async def copied_meetings(
    session: AsyncSession,
    companies: Collection[str],
    *,
    since: datetime,
    now: datetime,
    stuck_before: datetime,
    moved_here: Collection[str] = (),
) -> list[Note]:
    """The meetings held with these companies since then, that have notes nobody read.
    `moved_here`: the HubSpot meetings that were moved in Contour HQ."""
    if not companies:
        return []
    met = HubSpotMeeting
    found = await session.execute(
        select(
            met.hubspot_id,
            met.hubspot_company_id,
            HubSpotCompany.name,
            met.notes,
            met.starts_at,
            met.owner_id,
        )
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == met.hubspot_company_id)
        .where(
            met.hubspot_company_id.in_(sorted(companies)),
            met.starts_at >= since,
            func.coalesce(met.ends_at, met.starts_at) <= now,
            func.btrim(met.notes) != "",
            _held(met.outcome, met.hubspot_id.in_(sorted(moved_here))),
            _to_read("meeting", met.hubspot_id, stuck_before),
        )
    )
    rows = found.all()
    accounts = await _accounts(session, (row.owner_id for row in rows))
    ours = await notes_on_meetings(
        session, [row.hubspot_id for row in rows], since=since - PUT_BEFORE
    )
    return [
        Note(
            source="meeting",
            source_id=meeting_id,
            kind="meeting",
            company_key=company,
            company_name=name,
            text=typed_there(notes, ours.get(meeting_id, ())),
            said_at=at,
            user_id=accounts.get(owner or ""),
            owner_id=owner,
            meeting_id=meeting_id,
        )
        for meeting_id, company, name, notes, at, owner in rows
        if company is not None and notes is not None
    ]


def typed_there(notes: str, ours: Iterable[str]) -> str:
    """A meeting's internal notes without the lines Contour HQ put there itself (`ours`): a
    pre-read's copy, or an answer to "How did it go?", which is read under its own id."""
    put = {" ".join(line.split()) for note in ours for line in _as_copied(note)}
    return "\n".join(line for line in notes.splitlines() if " ".join(line.split()) not in put)


def _as_copied(note: str) -> list[str]:
    """A note's lines as our copy of HubSpot has them: with the contact details blanked."""
    return without_contact_details(note).splitlines()


async def sent_here(
    session: AsyncSession, companies: Collection[str], *, since: datetime
) -> list[uuid.UUID]:
    """The calls and meetings logged in Contour HQ at these companies since then, once HubSpot has
    something of them."""
    if not companies:
        return []
    note = CallNote
    found = await session.scalars(
        select(note.id)
        .where(
            note.company_key.in_(sorted(companies)),
            note.called_at >= since,
            note.write_id.is_not(None),
        )
        .order_by(note.called_at.desc(), note.id)
    )
    return list(found)


def _card(note: CallNote) -> NoteCard | None:
    """A call note's card. None: it isn't in a form we know, and one such note stops no other."""
    try:
        return NoteCard.model_validate(note.card or {})
    except ValidationError:
        log.warning("promise_note_unread", extra={"note_id": str(note.id)})
        return None


async def sent_notes(session: AsyncSession, note_ids: Collection[uuid.UUID]) -> list[Note]:
    """These call notes of Contour's, once HubSpot has them: a call somebody picked up, or a
    meeting that was held. In the rep's own words, never the summary AI made of them."""
    if not note_ids:
        return []
    rows = (
        await session.execute(
            select(CallNote, User.hubspot_owner_id, HubSpotMeeting.outcome)
            .outerjoin(User, User.id == CallNote.made_by)
            .outerjoin(HubSpotMeeting, HubSpotMeeting.hubspot_id == CallNote.meeting_id)
            .where(CallNote.id.in_(list(note_ids)))
        )
    ).all()
    cards = {note.id: card for note, _, _ in rows if (card := _card(note)) is not None}
    write_ids = {uuid.UUID(write.id) for card in cards.values() for write in card.writes}
    writes = {
        write.id: write
        for write in await session.scalars(
            select(HubSpotWrite).where(HubSpotWrite.id.in_(list(write_ids)))
        )
    }
    found: list[Note] = []
    for note, owner, outcome in rows:
        company, card = hubspot_company(note.company_key), cards.get(note.id)
        if card is None:
            continue
        is_meeting = note.source == TRANSCRIPT
        happened = logged_as_held(outcome) if is_meeting else got_through(card.call.outcome)
        sent = [writes[key] for write in card.writes if (key := uuid.UUID(write.id)) in writes]
        step = NOTE_STEP if is_meeting else CALL_STEP
        ids = [landed[step] for write in sent if step in (landed := steps_done(write.result))]
        if company is None or not note.company_name or not happened or not ids:
            continue
        found.append(
            Note(
                source="note" if is_meeting else "call",
                # With no id, our copy can hold the same call under another one. It is then read
                # once more, and its promises are kept once all the same.
                source_id=next((found for found in ids if found), str(note.id)),
                kind="transcript" if is_meeting else "call",
                company_key=company,
                company_name=note.company_name,
                text=note.text,
                said_at=note.called_at,
                written_at=note.created_at,
                user_id=note.made_by,
                owner_id=owner,
                meeting_id=note.meeting_id,
                tasks=tuple(task for write in sent for task in tasks_of(write)),
            )
        )
    return found


@dataclass(frozen=True)
class Answered:
    """A booked meeting whose "How did it go?" HubSpot has."""

    booking_id: uuid.UUID
    company_key: str
    company_name: str
    starts_at: datetime
    user_id: uuid.UUID | None
    meeting_id: str | None


def _with_to_dos(words: str, tasks: Iterable[WrittenTask]) -> str:
    """What was written, and what its person is going to do (see the module text)."""
    to_dos = [f"{TO_DO}{task.subject}" for task in tasks if task.subject.strip()]
    return "\n".join(line for line in (words, *to_dos) if line)


async def follow_up_notes(session: AsyncSession, answered: Sequence[Answered]) -> list[Note]:
    """What was written under "How did it go?" about these meetings, for the ones that were held."""
    subjects = {follow_up_subject(one.booking_id): one for one in answered}
    written = await notes_by_subject(session, CALENDAR, subjects)
    people = {one.user_id for one in answered if one.user_id is not None}
    owners: dict[uuid.UUID, str | None] = {
        user_id: owner
        for user_id, owner in (
            await session.execute(
                select(User.id, User.hubspot_owner_id).where(User.id.in_(list(people)))
            )
        ).all()
    }
    found: list[Note] = []
    for subject, note in written.items():
        one, words = subjects[subject], held_words(note.text)
        if words is None:
            continue
        found.append(
            Note(
                source="note",
                source_id=note.id,
                kind="after_meeting",
                company_key=one.company_key,
                company_name=one.company_name,
                text=_with_to_dos(words, note.tasks),
                said_at=one.starts_at,
                written_at=note.written_at,
                user_id=one.user_id,
                owner_id=owners.get(one.user_id) if one.user_id is not None else None,
                meeting_id=one.meeting_id,
                tasks=note.tasks,
            )
        )
    return found


async def settled(
    session: AsyncSession, source: str, source_ids: Collection[str], stuck_before: datetime
) -> set[str]:
    """Which of these notes leave nothing to do (`_settled`)."""
    if not source_ids:
        return set()
    return set(
        await session.scalars(
            select(PromiseRead.source_id).where(
                PromiseRead.source == source,
                PromiseRead.source_id.in_(sorted(source_ids)),
                _settled(stuck_before),
            )
        )
    )


async def people_named(session: AsyncSession, company_key: str, text: str) -> list[str]:
    """Who the notes about a company can name: its people in our copy first, then anybody else
    there whose whole name is in `text`. None of them goes to Claude while HubSpot's names may
    not. The plan's two limits: a first name on its own, and a name in lower case, go as typed."""
    people = await session.scalars(
        select(HubSpotContact.name)
        .where(HubSpotContact.hubspot_company_id == company_key)
        .order_by(HubSpotContact.hubspot_id)
        .limit(CONTACTS_READ)
    )
    others = await candidates_for(session, text)
    return list(dict.fromkeys((*people, *others.people)))


# --- One read ------------------------------------------------------------------------------------


async def take(
    session: AsyncSession, note: Note, *, now: datetime, stuck_before: datetime
) -> uuid.UUID | None:
    """Takes a note to read it. None: it was read, somebody is reading it, or it was tried enough.
    One statement, so two starts at once take it once. The caller commits."""
    read = PromiseRead
    taken: uuid.UUID | None = await session.scalar(
        insert(read)
        .values(
            id=uuid.uuid4(),
            source=note.source,
            source_id=note.source_id,
            company_key=note.company_key,
            status="reading",
            tries=1,
            started_at=now,
        )
        .on_conflict_do_update(
            index_elements=[read.source, read.source_id],
            set_={
                "status": "reading",
                "tries": read.tries + 1,
                "error": None,
                "started_at": now,
                "finished_at": None,
            },
            where=~_settled(stuck_before),
        )
        .returning(read.id)
    )
    return taken


async def add_cost(session: AsyncSession, read_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to the read. The caller commits."""
    await session.execute(
        update(PromiseRead)
        .where(PromiseRead.id == read_id)
        .values(cost_usd=PromiseRead.cost_usd + cost_usd)
        .execution_options(synchronize_session=False)
    )


async def fail(
    session: AsyncSession, read_id: uuid.UUID, why: str, *, code: str, counts: bool, now: datetime
) -> None:
    """Ends a read that didn't work. The next one may try again. `counts`: it is one of the note's
    3 tries. The caller commits."""
    tries = PromiseRead.tries if counts else func.greatest(PromiseRead.tries - 1, 1)
    await session.execute(
        update(PromiseRead)
        .where(PromiseRead.id == read_id, PromiseRead.status == "reading")
        .values(
            status="failed", tries=tries, error=why, facts={"error_code": code}, finished_at=now
        )
        .execution_options(synchronize_session=False)
    )


async def fail_stuck(session: AsyncSession, *, before: datetime, why: str, now: datetime) -> None:
    """Ends the reads a restart left under way. The caller commits."""
    await session.execute(
        update(PromiseRead)
        .where(PromiseRead.status == "reading", PromiseRead.started_at < before)
        .values(
            status="failed",
            tries=func.greatest(PromiseRead.tries - 1, 1),
            error=why,
            facts={"error_code": "stopped"},
            finished_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def keep_one_by_one(session: AsyncSession, company_key: str) -> None:
    """Two notes about one meeting can be read at the same time, with the same promise in both. So
    what a company's notes hold is saved one note after the other, until the caller commits."""
    lock = text("SELECT pg_advisory_xact_lock(CAST(:space AS integer), hashtext(:key))")
    await session.execute(lock, {"space": SAVE_LOCK, "key": company_key})


async def said_that_day(
    session: AsyncSession, company_key: str, said_at: datetime
) -> list[Promise]:
    """The promises already kept from that day at that company, whatever became of them: the same
    words can be in two notes, and somebody may have said it is no promise."""
    day = said_at.astimezone(MELBOURNE).date()
    start, end = (
        datetime.combine(day + timedelta(days=days), time(0), tzinfo=MELBOURNE).astimezone(UTC)
        for days in (0, 1)
    )
    return list(
        await session.scalars(
            select(Promise).where(
                Promise.company_key == company_key,
                Promise.said_at >= start,
                Promise.said_at < end,
            )
        )
    )


@dataclass(frozen=True)
class NewPromise:
    """One promise that passed the checks."""

    words: str
    quote: str
    due_on: date | None
    task_id: str | None = None  # the task made from the same note


async def save(
    session: AsyncSession,
    read_id: uuid.UUID,
    note: Note,
    found: Sequence[NewPromise],
    facts: Mapping[str, Any],
    now: datetime,
) -> bool:
    """Ends a read with what it found. False: the read isn't ours any more, and nothing is kept.
    The caller commits."""
    ended = await session.scalar(
        update(PromiseRead)
        .where(PromiseRead.id == read_id, PromiseRead.status == "reading")
        .values(status="read", found=len(found), facts=dict(facts), error=None, finished_at=now)
        .returning(PromiseRead.id)
        .execution_options(synchronize_session=False)
    )
    if ended is None:
        return False
    session.add_all(
        Promise(
            read_id=read_id,
            position=position,
            source=note.source,
            source_id=note.source_id,
            company_key=note.company_key,
            company_name=note.company_name,
            user_id=note.user_id,
            owner_id=note.owner_id,
            words=one.words,
            quote=one.quote,
            due_on=one.due_on,
            said_at=note.said_at,
            hubspot_task_id=one.task_id,
            task_link="made" if one.task_id else None,
            task_state="open" if one.task_id else None,
            task_checked_at=now if one.task_id else None,
        )
        for position, one in enumerate(found)
    )
    return True


# --- Their tasks ---------------------------------------------------------------------------------


async def to_check(
    session: AsyncSession, companies: Collection[str], *, since: datetime, every_task: bool
) -> list[Promise]:
    """The open promises to look for in HubSpot's tasks: these companies', and with `every_task`
    also any other that has a task, whose state can have changed."""
    wanted: ColumnElement[bool] = Promise.company_key.in_(sorted(companies))
    if every_task:
        wanted = or_(wanted, Promise.hubspot_task_id.is_not(None))
    return list(
        await session.scalars(
            select(Promise)
            .where(Promise.state == "open", Promise.said_at >= since, wanted)
            .order_by(Promise.said_at.desc(), Promise.id)
        )
    )


async def kept_by(session: AsyncSession, task_id: str) -> list[Promise]:
    """The open promises that this HubSpot task keeps, whoever's they are."""
    return list(
        await session.scalars(
            select(Promise)
            .where(Promise.hubspot_task_id == task_id, Promise.state == "open")
            .order_by(Promise.id)
        )
    )


async def save_task(
    session: AsyncSession,
    promise_id: uuid.UUID,
    *,
    was: str | None,
    task_id: str | None,
    link: str | None,
    state: str | None,
    checked_at: datetime | None,
) -> None:
    """A promise's task as HubSpot has it now. Nothing changes when somebody gave the promise
    another task meanwhile (`was` is the one it had). The caller commits."""
    await session.execute(
        update(Promise)
        .where(Promise.id == promise_id, Promise.hubspot_task_id.is_not_distinct_from(was))
        .values(
            hubspot_task_id=task_id, task_link=link, task_state=state, task_checked_at=checked_at
        )
        .execution_options(synchronize_session=False)
    )


async def tasks_not_read(session: AsyncSession, promise_ids: Collection[uuid.UUID]) -> None:
    """HubSpot didn't answer about these promises' tasks: what we knew stays, and the page says
    that it wasn't checked. The caller commits."""
    if promise_ids:
        await session.execute(
            update(Promise)
            .where(Promise.id.in_(list(promise_ids)))
            .values(task_checked_at=None)
            .execution_options(synchronize_session=False)
        )


# --- What the pages read -------------------------------------------------------------------------


async def open_at(session: AsyncSession, company_key: str, *, since: datetime) -> list[Promise]:
    """A company's open promises: the soonest day first, then the ones with no day, the newest
    first."""
    return list(
        await session.scalars(
            select(Promise)
            .where(
                Promise.company_key == company_key,
                Promise.state == "open",
                Promise.said_at >= since,
            )
            .order_by(
                Promise.due_on.asc().nulls_last(),
                Promise.said_at.desc(),
                Promise.position,
                Promise.id,
            )
        )
    )


async def counts(
    session: AsyncSession, companies: Collection[str], *, since: datetime
) -> dict[str, int]:
    """How many open promises each of these companies has. One with none is left out."""
    if not companies:
        return {}
    rows = await session.execute(
        select(Promise.company_key, func.count())
        .where(
            Promise.company_key.in_(sorted(set(companies))),
            Promise.state == "open",
            Promise.said_at >= since,
        )
        .group_by(Promise.company_key)
    )
    return {key: int(count) for key, count in rows.all()}


async def get(session: AsyncSession, promise_id: uuid.UUID) -> Promise | None:
    """One promise, held until the caller commits."""
    return await session.get(Promise, promise_id, with_for_update=True)
