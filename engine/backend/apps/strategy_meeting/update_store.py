"""The status updates' tables (`strategy_meeting.updates` and `update_fields`), and the list's
history rows a saved update writes. Part 1 reads them for the Now tile and Today; Part 3 adds the
drafts and saving (PLAN-V38 T3-1, T3-2).

The caller commits. Nothing here asks Claude or HubSpot.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Update, UpdateField

# An update a rep still has to check: a draft, or one HubSpot didn't take (Try again). Key
# projects' rows read it ("Your update: draft ready"); the Now tile counts with `now.to_check_of`.
TO_CHECK: Final = ("draft", "not_saved")


@dataclass(frozen=True)
class Value:
    """One deal field's value, in its own typed column (`update_fields`). At most one is set; none
    is a rep's "clear it"."""

    on: date | None = None  # close_date, strategy_on
    cents: int | None = None  # amount
    number: int | None = None  # rating
    text: str | None = None  # group
    flag: bool | None = None  # focus, take_off

    @classmethod
    def of(cls, row: UpdateField) -> "Value":
        return cls(row.value_on, row.value_cents, row.value_int, row.value_text, row.value_flag)

    @property
    def empty(self) -> bool:
        return all(
            item is None for item in (self.on, self.cents, self.number, self.text, self.flag)
        )


# --- Reads ---------------------------------------------------------------------------------------


async def last_saved(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, datetime]:
    """When each project's update was last saved. A project never saved is left out."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.execute(
        select(Update.project_id, func.max(Update.saved_at))
        .where(Update.project_id.in_(wanted), Update.saved_at.is_not(None))
        .group_by(Update.project_id)
    )
    return {project_id: saved_at for project_id, saved_at in rows.all() if saved_at}


async def latest_saved(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Update]:
    """Each project's last saved update, for any meeting: what the card shows as "now", and what
    code's own draft starts from.

    A project whose update was never saved may still have a next action a card on Key projects
    saved on its own (PLAN-V40 T6-7, `card_save.py`): then it is the update that keeps it, with
    `saved_at` still empty, so every reader sees that next action and none takes the update for
    a saved one. A saved update always comes before it."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Update)
        .where(
            Update.project_id.in_(wanted),
            or_(Update.saved_at.is_not(None), Update.saved_next_action.is_not(None)),
        )
        .ext(distinct_on(Update.project_id))
        .order_by(
            Update.project_id,
            Update.saved_at.desc().nulls_last(),
            Update.meeting_on.desc(),
            Update.id,
        )
    )
    return {row.project_id: row for row in rows}


async def of_meeting(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], meeting_on: date
) -> dict[uuid.UUID, Update]:
    """These projects' updates for the meeting on `meeting_on`, by project."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Update).where(Update.project_id.in_(wanted), Update.meeting_on == meeting_on)
    )
    return {row.project_id: row for row in rows}


async def not_saved(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], meeting_on: date
) -> set[uuid.UUID]:
    """The projects whose update for this meeting HubSpot didn't take (Try again)."""
    wanted = list(project_ids)
    if not wanted:
        return set()
    rows = await session.scalars(
        select(Update.project_id).where(
            Update.project_id.in_(wanted),
            Update.meeting_on == meeting_on,
            Update.state == "not_saved",
        )
    )
    return set(rows)


async def fields_of(
    session: AsyncSession, update_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[UpdateField]]:
    """Each update's suggested fills and the rep's own changes, in the table's field order."""
    wanted = list(update_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(UpdateField).where(UpdateField.update_id.in_(wanted)).order_by(UpdateField.field)
    )
    found: defaultdict[uuid.UUID, list[UpdateField]] = defaultdict(list)
    for row in rows:
        found[row.update_id].append(row)
    return dict(found)


async def locked(session: AsyncSession, project_id: uuid.UUID, meeting_on: date) -> Update | None:
    """The project's update for this meeting, held until the caller commits, so two saves or
    edits of one update take turns."""
    found: Update | None = await session.scalar(
        select(Update)
        .where(Update.project_id == project_id, Update.meeting_on == meeting_on)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return found


async def by_id(session: AsyncSession, update_id: uuid.UUID) -> Update | None:
    found: Update | None = await session.get(Update, update_id, populate_existing=True)
    return found


# --- Writes --------------------------------------------------------------------------------------


async def add_draft(
    session: AsyncSession,
    *,
    project_id: uuid.UUID,
    meeting_on: date,
    owner_id: uuid.UUID | None,
    code_text: str,
) -> bool:
    """A new update with code's own draft, unless the project has one for this meeting already
    (two starts make one). True when this call made it."""
    made = await session.scalar(
        insert(Update)
        .values(
            id=uuid.uuid4(),
            project_id=project_id,
            meeting_on=meeting_on,
            owner_id=owner_id,
            code_text=code_text,
        )
        .on_conflict_do_nothing(index_elements=[Update.project_id, Update.meeting_on])
        .returning(Update.id)
    )
    return made is not None


async def remove(session: AsyncSession, update_id: uuid.UUID) -> None:
    """An update a card's save made for its record, when HubSpot then didn't take the change
    (PLAN-V40 T6-7, `card_save.py`): gone again, so the project is as it was. Nothing else has
    touched it: it was "saving" all along."""
    await session.execute(delete(Update).where(Update.id == update_id))


async def claim_for_ai(
    session: AsyncSession,
    update_id: uuid.UUID,
    *,
    version: int,
    at: datetime,
    stale_before: datetime,
) -> bool:
    """Takes a draft for AI's words before Claude is asked, in one statement, so two starts at once
    ask once and pay once. It takes only a draft still at `version` (nobody has touched it since
    it was checked) with no AI words, that no other start holds: `ai_made_at` is empty, or a
    claim from before `stale_before` that a stopped backend left. The claim is `ai_made_at`, while
    `ai_text` stays empty. True when this call took it. The caller commits."""
    taken = await session.scalar(
        update(Update)
        .where(
            Update.id == update_id,
            Update.version == version,
            Update.state == "draft",
            Update.ai_text.is_(None),
            or_(Update.ai_made_at.is_(None), Update.ai_made_at < stale_before),
        )
        .values(ai_made_at=at)
        .returning(Update.id)
        .execution_options(synchronize_session=False)
    )
    return taken is not None


async def put_field(
    session: AsyncSession,
    update_id: uuid.UUID,
    field: str,
    value: Value,
    *,
    old_text: str | None,
    now: datetime,
) -> None:
    """The rep's own value for one of the deal's fields (Edit), in place of any suggestion."""
    values = {
        "value_on": value.on,
        "value_cents": value.cents,
        "value_int": value.number,
        "value_text": value.text,
        "value_flag": value.flag,
        "source": "rep",
        "old_text": old_text,
        "why": None,
        "fill": True,
        "updated_at": now,
    }
    await session.execute(
        insert(UpdateField)
        .values(id=uuid.uuid4(), update_id=update_id, field=field, **values)
        .on_conflict_do_update(
            index_elements=[UpdateField.update_id, UpdateField.field], set_=values
        )
    )


async def add_suggestion(
    session: AsyncSession,
    update_id: uuid.UUID,
    field: str,
    value: Value,
    *,
    old_text: str | None,
    why: str,
) -> None:
    """AI's suggested fill for one empty field. A rep's own value for the field wins: it stays."""
    await session.execute(
        insert(UpdateField)
        .values(
            id=uuid.uuid4(),
            update_id=update_id,
            field=field,
            source="ai",
            value_on=value.on,
            value_cents=value.cents,
            value_int=value.number,
            value_text=value.text,
            value_flag=value.flag,
            old_text=old_text,
            why=why,
        )
        .on_conflict_do_nothing(index_elements=[UpdateField.update_id, UpdateField.field])
    )


async def set_fill(
    session: AsyncSession, update_id: uuid.UUID, field: str, fill: bool, now: datetime
) -> bool:
    """ "Don't fill" (False) or "Fill it" (True) on AI's suggestion. False when there is none."""
    row: UpdateField | None = await session.scalar(
        select(UpdateField).where(
            UpdateField.update_id == update_id,
            UpdateField.field == field,
            UpdateField.source == "ai",
        )
    )
    if row is None:
        return False
    row.fill, row.updated_at = fill, now
    return True


async def drop_field(session: AsyncSession, update_id: uuid.UUID, field: str) -> None:
    """The rep's own value for a field is gone: the draft's stands again."""
    await session.execute(
        delete(UpdateField).where(
            UpdateField.update_id == update_id,
            UpdateField.field == field,
            UpdateField.source == "rep",
        )
    )


# --- Part 2: the key projects grid (lane K; it also reads `latest_saved` above) ------------------


async def waiting_owners(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], meeting_on: date
) -> dict[uuid.UUID, frozenset[uuid.UUID]]:
    """Whose updates for the meeting on `meeting_on` wait for their check, by project."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.execute(
        select(Update.project_id, Update.owner_id).where(
            Update.project_id.in_(wanted),
            Update.meeting_on == meeting_on,
            Update.state.in_(TO_CHECK),
            Update.owner_id.is_not(None),
        )
    )
    found: dict[uuid.UUID, set[uuid.UUID]] = {}
    for project_id, owner_id in rows.all():
        if owner_id is not None:
            found.setdefault(project_id, set()).add(owner_id)
    return {project_id: frozenset(owners) for project_id, owners in found.items()}
