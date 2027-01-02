"""Call tips from our own tables (PLAN-V41 T3-8): my calls that got through and have a note, what
followed them, and the one row a person has in `companies.call_tips`. Table code only: what makes a
best call, and what a tip may say, is in `call_tips.py`. It asks HubSpot and Claude nothing.

- **My calls** are read as Try again reads them (`try_again_store.my_calls`): our HubSpot copy's
  and my own notes, each call once, and a meeting's notes are no call. **One that got through** has
  one of `deals/scores.yaml`'s `connected_outcomes`, as the deal review counts it.
- **Its words** are mine: my own note in Contour when I logged it there, else the note in HubSpot.
- **What followed** at the companies I rang: a meeting of anyone's that wasn't cancelled, missed or
  moved (`not_held_outcomes`), held or still to come; and a deal that is open now, or won by its
  stage's words (`core/hubspot/deal_stages.py`), with when it reached that stage. HubSpot marks won
  and lost deals alike as closed, so a closed one counts only when its stage says won.
- **The row** is taken for new tips in one statement (`take`), so two starts at once pay once. Every
  save after that is an UPDATE: a person deleted meanwhile took their row with them, and nothing
  may put it back.
"""

import uuid
from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import and_, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.dashboard_facts import hubspot_company
from apps.companies.deals.scores import load_scores
from apps.companies.helper_models import CallTips
from apps.companies.tables import CallNote
from apps.companies.try_again_store import my_calls
from apps.companies.weekly_report import has_hubspot_user, may_open_call_logs
from core.auth.models import User
from core.hubspot.deal_stages import won_stage_sql
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
)

NOTE_READ: Final = 4_000  # a note's first characters: more than anything that is made of it
MINE: Final = "contour:"  # a call's key: my own note of it, or
COPIED: Final = "hubspot:"  # the call in our HubSpot copy


async def people(session: AsyncSession) -> list[User]:
    """Everyone who gets call tips, by name: a HubSpot user and the Call logs tick. A weekly report
    that is switched off for someone changes nothing here."""
    found = await session.scalars(
        select(User)
        .where(User.active.is_(True), User.hubspot_owner_id.is_not(None))
        .order_by(func.lower(User.name), User.id)
    )
    return [user for user in found if has_hubspot_user(user) and may_open_call_logs(user)]


# --- My calls ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class MyCall:
    """One of my calls that got through, in my own words."""

    key: str  # "contour:<note id>" when I logged it in Contour, else "hubspot:<call id>"
    at: datetime
    note: str  # empty: no note
    company_key: str | None = None  # a HubSpot id, or lead:<id>
    company: str | None = None
    person: str | None = None
    hubspot_url: str | None = None

    @property
    def company_id(self) -> str | None:
        """Its HubSpot company. None: a lead that isn't in HubSpot, or no company."""
        return hubspot_company(self.company_key)

    @property
    def note_id(self) -> uuid.UUID | None:
        """My own note of it, which History opens."""
        return uuid.UUID(self.key.removeprefix(MINE)) if self.key.startswith(MINE) else None


def got_through(outcome: str | None) -> bool:
    return (outcome or "").strip().lower() in load_scores().engagement.connected_outcomes


async def calls_of(
    session: AsyncSession, user_id: uuid.UUID, owner: str, keys: Collection[str]
) -> dict[str, MyCall]:
    """These calls by their keys, with my words. A call that isn't mine, or is gone, isn't in it."""
    found: list[MyCall] = []
    notes = [uuid.UUID(key.removeprefix(MINE)) for key in keys if key.startswith(MINE)]
    if notes:
        note = CallNote
        mine = await session.execute(
            select(
                note.id,
                note.called_at,
                func.left(note.text, NOTE_READ),
                note.company_key,
                note.company_name,
                note.person_name,
                note.hubspot_url,
            ).where(note.id.in_(notes), note.made_by == user_id)
        )
        for note_id, at, text, *rest in mine.all():
            found.append(MyCall(f"{MINE}{note_id}", at, text.strip(), *rest))
    copied = [key.removeprefix(COPIED) for key in keys if key.startswith(COPIED)]
    if copied:
        call, contact = HubSpotCall, HubSpotContact
        company_id = func.coalesce(call.hubspot_company_id, contact.hubspot_company_id)
        logged = await session.execute(
            select(
                call.hubspot_id,
                call.called_at,
                func.left(call.note, NOTE_READ),
                company_id,
                HubSpotCompany.name,
                contact.name,
                call.hubspot_url,
            )
            .outerjoin(contact, contact.hubspot_id == call.hubspot_contact_id)
            .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == company_id)
            .where(call.hubspot_id.in_(copied), call.owner_id == owner, call.called_at.is_not(None))
        )
        for call_id, at, text, *rest in logged.all():
            found.append(MyCall(f"{COPIED}{call_id}", at, (text or "").strip(), *rest))
    return {call.key: call for call in found}


async def connected_calls(
    session: AsyncSession, user_id: uuid.UUID, owner: str, since: datetime, now: datetime
) -> list[MyCall]:
    """My calls since then that got through and have a note, each once. Four queries at most."""
    calls, _ = await my_calls(session, user_id, owner, since, now)
    keys = [
        f"{MINE}{call.note_id}" if call.note_id else call.id
        for call in calls
        if got_through(call.outcome)
    ]
    found = await calls_of(session, user_id, owner, keys)
    return [found[key] for key in keys if key in found and found[key].note]


# --- What followed them --------------------------------------------------------------------------


@dataclass
class After:
    """What happened at one company: when it was met, and when a deal there reached the stage it is
    in now, if that stage is open or won."""

    meetings: list[datetime] = field(default_factory=list)
    deals: list[datetime] = field(default_factory=list)


async def what_followed(
    session: AsyncSession, company_ids: Collection[str], *, since: datetime, until: datetime
) -> dict[str, After]:
    """What happened at these companies between the two moments, by company id. Two queries."""
    ids = sorted(set(company_ids))
    found: defaultdict[str, After] = defaultdict(After)
    if not ids:
        return found
    met, deal, stage = HubSpotMeeting, HubSpotDeal, HubSpotDealStage
    not_held = load_scores().engagement.not_held_outcomes
    meetings = await session.execute(
        select(met.hubspot_company_id, met.starts_at).where(
            met.hubspot_company_id.in_(ids),
            met.starts_at > since,
            met.starts_at <= until,
            or_(met.outcome.is_(None), func.lower(func.btrim(met.outcome)).not_in(not_held)),
        )
    )
    for company_id, at in meetings.all():
        if company_id is not None:
            found[company_id].meetings.append(at)
    deals = await session.execute(
        select(deal.hubspot_company_id, deal.stage_entered_at)
        .outerjoin(
            stage, and_(stage.pipeline_id == deal.pipeline_id, stage.stage_id == deal.stage_id)
        )
        .where(
            deal.hubspot_company_id.in_(ids),
            deal.stage_entered_at > since,
            deal.stage_entered_at <= until,
            or_(stage.closed.is_(False), won_stage_sql(deal.stage)),
        )
    )
    for company_id, moved in deals.all():
        if moved is not None:
            found[company_id].deals.append(moved)
    return found


# --- The one row a person has --------------------------------------------------------------------


async def of_person(session: AsyncSession, user_id: uuid.UUID) -> CallTips | None:
    return await session.scalar(select(CallTips).where(CallTips.user_id == user_id))


async def not_due(session: AsyncSession, *, after: datetime) -> set[uuid.UUID]:
    """Everyone whose tips were written after that moment: too new for new ones."""
    return set(await session.scalars(select(CallTips.user_id).where(CallTips.written_at > after)))


async def take(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    due_before: datetime,
    stuck_before: datetime,
    now: datetime,
) -> uuid.UUID | None:
    """Takes this person's row for new tips, and keeps the ones from before in it. None: theirs are
    newer than `due_before`, another start is writing them, or the account is deleted or switched
    off. One statement, so two starts at once take it once. The caller commits."""
    somebody = select(literal(uuid.uuid4()), User.id, literal("drafting"), literal(now)).where(
        User.id == user_id, User.active.is_(True)
    )
    taken: uuid.UUID | None = await session.scalar(
        insert(CallTips)
        .from_select(["id", "user_id", "status", "started_at"], somebody)
        .on_conflict_do_update(
            index_elements=[CallTips.user_id],
            set_={
                "status": "drafting",
                "started_at": now,
                "finished_at": None,
                "error": None,
                "updated_at": func.now(),
            },
            where=and_(
                or_(CallTips.written_at.is_(None), CallTips.written_at <= due_before),
                or_(CallTips.status != "drafting", CallTips.started_at < stuck_before),
            ),
        )
        .returning(CallTips.id)
    )
    return taken


async def add_cost(session: AsyncSession, tips_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to the row, if it is still there. The caller commits."""
    await session.execute(
        update(CallTips)
        .where(CallTips.id == tips_id)
        .values(cost_usd=CallTips.cost_usd + cost_usd)
        .execution_options(synchronize_session=False)
    )


async def save_tips(
    session: AsyncSession,
    tips_id: uuid.UUID,
    *,
    tips: Sequence[Mapping[str, Any]],
    best_calls: int,
    facts: Mapping[str, Any],
    note: str | None,
    copied_at: datetime | None,
    now: datetime,
) -> None:
    """The new tips take the old ones' place. `note`: one plain line on why there are none. The
    caller commits."""
    await session.execute(
        update(CallTips)
        .where(CallTips.id == tips_id, CallTips.status == "drafting")
        .values(
            status="ready",
            tips=[dict(tip) for tip in tips],
            best_calls=best_calls,
            facts=dict(facts),
            error=note,
            copied_at=copied_at,
            finished_at=now,
            written_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def fail(
    session: AsyncSession, tips_id: uuid.UUID, why: str, *, code: str, now: datetime
) -> None:
    """Ends a row whose new tips couldn't be written. The ones from before stay, and so does when
    they were written, so the next Monday tries again. The caller commits."""
    await session.execute(
        update(CallTips)
        .where(CallTips.id == tips_id, CallTips.status == "drafting")
        .values(status="failed", error=why, facts={"error_code": code}, finished_at=now)
        .execution_options(synchronize_session=False)
    )
