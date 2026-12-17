"""Remind's table (`strategy_meeting.reminders`, PLAN-V38 choice 21): at most one Remind email a
person and Melbourne day. The caller commits.
"""

import uuid
from collections.abc import Iterable
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Reminder


async def claim(
    session: AsyncSession,
    *,
    person_id: uuid.UUID,
    sent_by: uuid.UUID | None,
    sent_on: date,
    meeting_on: date,
) -> uuid.UUID | None:
    """Takes today's one Remind for this person, in one statement, so two presses at once send
    one email. None when they were reminded today already."""
    made: uuid.UUID | None = await session.scalar(
        insert(Reminder)
        .values(
            id=uuid.uuid4(),
            person_id=person_id,
            sent_by=sent_by,
            sent_on=sent_on,
            meeting_on=meeting_on,
        )
        .on_conflict_do_nothing(index_elements=[Reminder.person_id, Reminder.sent_on])
        .returning(Reminder.id)
    )
    return made


async def let_go(session: AsyncSession, reminder_id: uuid.UUID) -> None:
    """The email didn't go: the person may be reminded again today."""
    await session.execute(delete(Reminder).where(Reminder.id == reminder_id))


async def reminded_on(
    session: AsyncSession, person_ids: Iterable[uuid.UUID], day: date
) -> set[uuid.UUID]:
    """Who of these people was reminded on this Melbourne day."""
    wanted = list(person_ids)
    if not wanted:
        return set()
    rows = await session.scalars(
        select(Reminder.person_id).where(Reminder.person_id.in_(wanted), Reminder.sent_on == day)
    )
    return {person_id for person_id in rows if person_id is not None}
