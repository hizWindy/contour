"""What AI task 9, a head start, reads (PLAN-V38 T6-5), and its rows in `written_ahead`.

- **The actions:** one meeting's open actions, the first agreed first, each with its deal, its
  company (and the company's address, for a meeting at their office), its owner, and the
  meeting's own copy of its project: the value, the dates, the status and the next action.
- **Whether the owner may book:** an account that can sign in, isn't a Viewer, and has the "Book
  meetings in Outlook" tick (an Admin has every tick). Whether their Outlook calendar is
  connected is Calendar's to say, through core's hook.
- **What the meeting said** about each project: its notes, as they were saved (emails and phone
  numbers were cut out before saving).
- **The contacts** at each company, the deal's own first, then the newest activity: their names
  and job titles, and whether our copy has an email for them, so an invite could go. Never the
  email itself, and never a phone number.
- **The head starts** (`written_ahead`, kind `head_start`, one an action): the writer's rows, and
  the ones the Actions page may show: ready, written by AI, on an open action.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.strategy_meeting import note_store
from apps.strategy_meeting.action_store import deal_of
from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Project, WrittenAhead
from core.auth.features import effective_features, is_admin, is_viewer
from core.auth.models import User
from core.auth.users import expired
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotDeal, HubSpotDealContact

KIND: Final = "head_start"
ACTIONS_MAX: Final = 40  # a meeting's open actions one start reads (TBC: far above a week's)
CONTACTS_MAX: Final = 5  # people offered for one company
CONTACTS_READ: Final = 400  # people one start reads, for every company together
BOOK_TICK: Final = "calendar.book"


@dataclass(frozen=True)
class Subject:
    """One open action, with what its head start is written from."""

    id: uuid.UUID
    meeting_id: uuid.UUID
    meeting_on: date
    project_id: uuid.UUID | None
    what: str
    due_on: date
    owner_id: uuid.UUID | None
    owner_name: str | None
    owner_books: bool  # may book in Outlook: the tick, signs in, and isn't a Viewer
    deal_id: str | None
    deal_name: str | None
    company_id: str | None
    company_name: str | None
    address: str | None  # the company's address as one line, when our copy has a street
    city: str | None
    amount_cents: int | None  # the meeting's copy of the project
    close_on: date | None
    strategy_on: date | None
    status_text: str | None
    next_action: str | None


def address_of(street: str | None, city: str | None, state: str | None, post: str | None) -> str:
    """A company's address as one line, as Calendar's booking card writes it."""
    region = " ".join(part for part in (state, post) if part)
    parts = [street, city, region]
    return ", ".join(part.strip() for part in parts if part and part.strip())[:500]


def may_book(user: User | None, now: datetime) -> bool:
    if user is None or not user.active or user.deleted_at is not None or expired(user, now):
        return False
    if is_viewer(user.role):
        return False
    return is_admin(user.role) or BOOK_TICK in effective_features(user.role, user.features)


async def subjects(session: AsyncSession, meeting_id: uuid.UUID, now: datetime) -> list[Subject]:
    """The meeting's open actions (see the module text), the first agreed first."""
    copy = aliased(MeetingProject)
    rows = await session.execute(
        select(
            Action,
            Meeting.meeting_on,
            User,
            deal_of(),
            func.coalesce(HubSpotDeal.name, Project.deal_name),
            HubSpotDeal.hubspot_company_id,
            func.coalesce(HubSpotCompany.name, Project.company_name),
            HubSpotCompany.street,
            HubSpotCompany.city,
            HubSpotCompany.state,
            HubSpotCompany.postal_code,
            copy,
        )
        .join(Meeting, Meeting.id == Action.meeting_id)
        .outerjoin(Project, Project.id == Action.project_id)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == deal_of())
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .outerjoin(User, User.id == Action.owner_id)
        .outerjoin(
            copy, and_(copy.meeting_id == Action.meeting_id, copy.project_id == Action.project_id)
        )
        .where(Action.meeting_id == meeting_id, Action.status == "open")
        .order_by(Action.created_at, Action.id)
        .limit(ACTIONS_MAX)
    )
    found: list[Subject] = []
    for row in rows.all():
        action: Action = row[0]
        owner: User | None = row[2]
        item: MeetingProject | None = row[11]
        street = row[7]
        found.append(
            Subject(
                id=action.id,
                meeting_id=action.meeting_id,
                meeting_on=row[1],
                project_id=action.project_id,
                what=action.what,
                due_on=action.due_on,
                owner_id=action.owner_id,
                owner_name=owner.name if owner is not None and owner.deleted_at is None else None,
                owner_books=may_book(owner, now),
                deal_id=row[3],
                deal_name=row[4],
                company_id=row[5],
                company_name=row[6],
                address=address_of(street, row[8], row[9], row[10]) if street else None,
                city=" ".join((row[8] or "").split()) or None,
                amount_cents=item.amount_cents if item is not None else None,
                close_on=item.close_on if item is not None else None,
                strategy_on=item.strategy_on if item is not None else None,
                status_text=item.status_text if item is not None else None,
                next_action=item.next_action if item is not None else None,
            )
        )
    return found


async def said(session: AsyncSession, meeting_id: uuid.UUID) -> dict[uuid.UUID, list[str]]:
    """What the meeting's notes said about each project, oldest first."""
    found: defaultdict[uuid.UUID, list[str]] = defaultdict(list)
    for note in await note_store.of_meeting(session, meeting_id):
        if note.project_id is not None and note.body.strip():
            found[note.project_id].append(note.body.strip())
    return dict(found)


@dataclass(frozen=True)
class Contact:
    """A person at a company, as our copy of HubSpot has them. Never their email or phone."""

    id: str  # HubSpot's
    company_id: str
    name: str
    first_name: str | None
    job_title: str | None
    has_email: bool  # our copy has an address, so an invite could go to them


async def contacts(
    session: AsyncSession, companies: Iterable[str], deals: Iterable[str]
) -> dict[str, list[Contact]]:
    """The people at each company (see the module text), `CONTACTS_MAX` each at most."""
    wanted = sorted(set(companies))
    if not wanted:
        return {}
    on_deal = (
        select(HubSpotDealContact.hubspot_contact_id)
        .where(HubSpotDealContact.hubspot_deal_id.in_(sorted(set(deals)) or [""]))
        .scalar_subquery()
    )
    first = HubSpotContact.hubspot_id.in_(on_deal)
    rows = await session.execute(
        select(
            HubSpotContact.hubspot_id,
            HubSpotContact.hubspot_company_id,
            HubSpotContact.name,
            HubSpotContact.first_name,
            HubSpotContact.job_title,
            func.coalesce(func.strpos(HubSpotContact.email, "@"), 0) > 0,
        )
        .where(HubSpotContact.hubspot_company_id.in_(wanted))
        .order_by(
            HubSpotContact.hubspot_company_id,
            first.desc(),
            HubSpotContact.last_activity.desc().nulls_last(),
            HubSpotContact.name,
            HubSpotContact.hubspot_id,
        )
        .limit(CONTACTS_READ)
    )
    found: defaultdict[str, list[Contact]] = defaultdict(list)
    for contact_id, company_id, name, first_name, job_title, has_email in rows.all():
        if company_id is None or not name or not name.strip():
            continue
        if len(found[company_id]) < CONTACTS_MAX:
            found[company_id].append(
                Contact(
                    id=contact_id,
                    company_id=company_id,
                    name=" ".join(name.split()),
                    first_name=(first_name or "").strip() or None,
                    job_title=" ".join((job_title or "").split()) or None,
                    has_email=bool(has_email),
                )
            )
    return dict(found)


def deal_ids(found: Sequence[Subject]) -> list[str]:
    return [subject.deal_id for subject in found if subject.deal_id]


def company_ids(found: Sequence[Subject]) -> list[str]:
    return [subject.company_id for subject in found if subject.company_id]


# --- The head starts ---------------------------------------------------------------------------


async def rows(
    session: AsyncSession, action_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, WrittenAhead]:
    """These actions' head start rows, by action."""
    wanted = list(dict.fromkeys(action_ids))
    if not wanted:
        return {}
    found = await session.scalars(
        select(WrittenAhead).where(WrittenAhead.kind == KIND, WrittenAhead.action_id.in_(wanted))
    )
    return {row.action_id: row for row in found if row.action_id is not None}


@dataclass(frozen=True)
class Shown:
    """A head start the Actions page may show, with its action as it is now."""

    row: WrittenAhead
    what: str
    owner_id: uuid.UUID | None
    owner_name: str | None


async def shown(session: AsyncSession, action_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Shown]:
    """The head starts of these actions that are ready and written by AI, on an open action."""
    wanted = list(dict.fromkeys(action_ids))
    if not wanted:
        return {}
    found = await session.execute(
        select(WrittenAhead, Action.what, Action.owner_id, User.name)
        .join(Action, Action.id == WrittenAhead.action_id)
        .outerjoin(User, User.id == Action.owner_id)
        .where(
            WrittenAhead.kind == KIND,
            WrittenAhead.action_id.in_(wanted),
            WrittenAhead.status == "ready",
            WrittenAhead.ai_written.is_(True),
            Action.status == "open",
        )
    )
    return {
        row.action_id: Shown(row, what, owner_id, name)
        for row, what, owner_id, name in found.all()
        if row.action_id is not None
    }
