"""The meetings' tables (`strategy_meeting.meetings` and `meeting_projects`). Part 1 reads them for
the meeting's week; Part 2 reads the copies for what changed and the moved dates; Part 4 adds
Start, the steps, End and the minutes.

Part 4 also reads here what the meeting's copy of the list needs from tables other parts own,
read only: HubSpot's owners' names. (Each project's last saved update is Part 3's
`update_store.latest_saved`.)
It writes two of a project's own fields, the way a meeting changes them (choices 12 and 28): a
field the field map keeps in Contour HQ (`save_kept`), and "Put it first next week"
(`set_talk_first`), each with its line in the list's history (`project_changes`, via
`meeting`).
"""

import uuid
from collections.abc import Iterable, Sequence
from datetime import date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Meeting, MeetingProject, Project, ProjectChange
from core.auth.models import User
from core.hubspot.models import HubSpotDeal, HubSpotOwner

RECENT_MAX = 26  # the earlier meetings the Minutes page lists: half a year of weekly meetings


async def open_meeting(session: AsyncSession) -> Meeting | None:
    """The meeting that is open now (started and not ended). There is one at most."""
    found: Meeting | None = await session.scalar(
        select(Meeting).where(Meeting.state == "open").limit(1)
    )
    return found


async def last_ended(session: AsyncSession, *, before: datetime | None = None) -> Meeting | None:
    """The meeting that ended last (`before`: the last one that ended before then)."""
    query = select(Meeting).where(Meeting.state == "ended")
    if before is not None:
        query = query.where(Meeting.ended_at < before)
    found: Meeting | None = await session.scalar(
        query.order_by(Meeting.ended_at.desc(), Meeting.id).limit(1)
    )
    return found


async def get(
    session: AsyncSession, meeting_id: uuid.UUID, *, lock: bool = False
) -> Meeting | None:
    """One meeting. `lock` holds its row until the transaction ends, so two clicks take turns."""
    if lock:
        found: Meeting | None = await session.scalar(
            select(Meeting)
            .where(Meeting.id == meeting_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return found
    return await session.get(Meeting, meeting_id, populate_existing=True)


async def recent(session: AsyncSession, *, limit: int = RECENT_MAX) -> list[Meeting]:
    """The latest meetings, newest first."""
    rows = await session.scalars(
        select(Meeting).order_by(Meeting.started_at.desc(), Meeting.id).limit(limit)
    )
    return list(rows)


# --- The meeting's copy of the list ----------------------------------------------------------


async def items(session: AsyncSession, meeting_id: uuid.UUID) -> list[MeetingProject]:
    """The meeting's copy of the list, in its order."""
    rows = await session.scalars(
        select(MeetingProject)
        .where(MeetingProject.meeting_id == meeting_id)
        .order_by(MeetingProject.position, MeetingProject.id)
    )
    return list(rows)


async def item_of(
    session: AsyncSession, meeting_id: uuid.UUID, project_id: uuid.UUID
) -> MeetingProject | None:
    """The meeting's copy of one project."""
    found: MeetingProject | None = await session.scalar(
        select(MeetingProject).where(
            MeetingProject.meeting_id == meeting_id, MeetingProject.project_id == project_id
        )
    )
    return found


async def items_of(session: AsyncSession, meeting_ids: Sequence[uuid.UUID]) -> list[MeetingProject]:
    """The copies of these meetings' lists."""
    if not meeting_ids:
        return []
    rows = await session.scalars(
        select(MeetingProject).where(MeetingProject.meeting_id.in_(list(meeting_ids)))
    )
    return list(rows)


async def copies_since(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], since_on: date
) -> dict[uuid.UUID, list[MeetingProject]]:
    """Each project's copies in the meetings that ended, held on `since_on` or later, oldest
    first (Part 2: the moved dates)."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(MeetingProject)
        .join(Meeting, Meeting.id == MeetingProject.meeting_id)
        .where(
            MeetingProject.project_id.in_(wanted),
            Meeting.state == "ended",
            Meeting.meeting_on >= since_on,
        )
        .order_by(Meeting.meeting_on, Meeting.ended_at, MeetingProject.id)
    )
    found: dict[uuid.UUID, list[MeetingProject]] = {}
    for row in rows:
        if row.project_id is not None:
            found.setdefault(row.project_id, []).append(row)
    return found


# --- What the copy reads from other parts' tables, read only ---------------------------------


async def owner_names(session: AsyncSession, owner_ids: Iterable[str | None]) -> dict[str, str]:
    """HubSpot's owners' names, by their id."""
    wanted = [owner_id for owner_id in dict.fromkeys(owner_ids) if owner_id]
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotOwner.owner_id, HubSpotOwner.name).where(HubSpotOwner.owner_id.in_(wanted))
    )
    return {owner_id: name for owner_id, name in rows.all() if name}


# --- A meeting's changes to a project's own fields --------------------------------------------


def _text(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


async def save_kept(
    session: AsyncSession,
    project_id: uuid.UUID,
    field: str,
    value: Any,
    *,
    by: uuid.UUID | None,
    meeting_id: uuid.UUID,
    now: datetime,
) -> bool:
    """Saves a field the field map keeps in Contour HQ (`strategy_on` or `rating`), with its line
    in the list's history. False when the project is gone."""
    project = await session.get(Project, project_id, with_for_update=True)
    if project is None:
        return False
    before = getattr(project, field)
    if before != value:
        setattr(project, field, value)
        project.version += 1
        project.updated_at = now
        session.add(
            ProjectChange(
                project_id=project.id,
                changed_by=by,
                changed_at=now,
                field=field,
                from_value=_text(before),
                to_value=_text(value),
                via="meeting",
                meeting_id=meeting_id,
            )
        )
    return True


async def project(session: AsyncSession, project_id: uuid.UUID) -> Project | None:
    """One key project, with its row read again."""
    return await session.get(Project, project_id, populate_existing=True)


async def set_talk_first(
    session: AsyncSession,
    project_id: uuid.UUID,
    day: date | None,
    *,
    by: uuid.UUID | None,
    meeting_id: uuid.UUID,
    now: datetime,
) -> bool:
    """Sets the day a project is talked about first (None: not any more), with its line in the
    list's history. False when the project is gone."""
    project = await session.get(Project, project_id, with_for_update=True)
    if project is None:
        return False
    before = project.talk_first_on
    if before != day:
        project.talk_first_on = day
        project.version += 1
        project.updated_at = now
        session.add(
            ProjectChange(
                project_id=project.id,
                changed_by=by,
                changed_at=now,
                field="talk_first",
                from_value=_text(before),
                to_value=_text(day),
                via="meeting",
                meeting_id=meeting_id,
            )
        )
    return True


# --- What the minutes read to send, read only ------------------------------------------------


async def deals(session: AsyncSession, deal_ids: Iterable[str | None]) -> dict[str, HubSpotDeal]:
    """The deals in Contour HQ's copy of HubSpot, by their id: each one's company comes from
    here."""
    wanted = [deal_id for deal_id in dict.fromkeys(deal_ids) if deal_id]
    if not wanted:
        return {}
    rows = await session.scalars(select(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id.in_(wanted)))
    return {row.hubspot_deal_id: row for row in rows}


async def hubspot_users(
    session: AsyncSession, user_ids: Iterable[uuid.UUID | None]
) -> dict[uuid.UUID, str]:
    """Each account's HubSpot owner id, where it has one."""
    wanted = [user_id for user_id in dict.fromkeys(user_ids) if user_id is not None]
    if not wanted:
        return {}
    rows = await session.execute(
        select(User.id, User.hubspot_owner_id).where(
            User.id.in_(wanted), User.hubspot_owner_id.is_not(None)
        )
    )
    return {user_id: owner_id for user_id, owner_id in rows.all() if owner_id}
