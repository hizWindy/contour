"""Each part the minutes send (`strategy_meeting.sends`, PLAN-V38 choice 27), so a retry never
sends a part twice.

A part has its own key in the meeting, like `task:<action id>` or `email:<person id>`. Sending
claims it first (`claim`): only a part waiting or failed is taken, so two clicks can't both send
it, and a part sent stays sent. A part left "sending" for `STALE` (the backend stopped part way)
may be taken again: the HubSpot writers look before they write again, and an email keeps its
key.
"""

import uuid
from datetime import datetime, timedelta
from typing import Final

from sqlalchemy import and_, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Send

STALE: Final = timedelta(minutes=5)
ERROR_MAX: Final = 1000


async def of_meeting(session: AsyncSession, meeting_id: uuid.UUID) -> dict[str, Send]:
    """The meeting's parts that were sent, or tried, by their key, as they are now: another
    send beside this one may have sent some (the session keeps the rows it read before)."""
    rows = await session.scalars(
        select(Send).where(Send.meeting_id == meeting_id).execution_options(populate_existing=True)
    )
    return {row.key: row for row in rows}


async def claim(
    session: AsyncSession,
    *,
    meeting_id: uuid.UUID,
    key: str,
    kind: str,
    now: datetime,
    action_id: uuid.UUID | None = None,
    change_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    person_id: uuid.UUID | None = None,
    hubspot_deal_id: str | None = None,
) -> Send | None:
    """Takes a part to send it: None when it was sent, or another click is sending it. The
    caller commits."""
    await session.execute(
        insert(Send)
        .values(
            id=uuid.uuid4(),
            meeting_id=meeting_id,
            key=key,
            kind=kind,
            action_id=action_id,
            change_id=change_id,
            project_id=project_id,
            person_id=person_id,
            hubspot_deal_id=hubspot_deal_id,
            state="waiting",
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["meeting_id", "key"])
    )
    taken = await session.execute(
        update(Send)
        .where(
            Send.meeting_id == meeting_id,
            Send.key == key,
            or_(
                Send.state.in_(("waiting", "failed")),
                and_(Send.state == "sending", Send.updated_at < now - STALE),
            ),
        )
        .values(state="sending", tries=Send.tries + 1, error=None, kind=kind, updated_at=now)
        .returning(Send.id)
    )
    found = taken.first()
    if found is None:
        return None
    return await session.get(Send, found[0], populate_existing=True)


async def note_write(session: AsyncSession, send_id: uuid.UUID, write_id: uuid.UUID) -> None:
    """The HubSpot write a part's try planned, kept before it is written: a try cut short (the
    backend stopped, or HubSpot didn't answer) is finished by the next, never sent again blind.
    The caller commits."""
    await session.execute(update(Send).where(Send.id == send_id).values(hubspot_write_id=write_id))


async def finish(
    session: AsyncSession,
    send_id: uuid.UUID,
    *,
    error: str | None,
    now: datetime,
    hubspot_write_id: uuid.UUID | None = None,
) -> None:
    """Marks a part sent, or failed with plain words. The caller commits."""
    values: dict[str, object] = {"updated_at": now}
    if error is None:
        values.update(state="sent", sent_at=now, error=None)
    else:
        values.update(state="failed", error=error[:ERROR_MAX], sent_at=None)
    if hubspot_write_id is not None:
        values["hubspot_write_id"] = hubspot_write_id
    await session.execute(update(Send).where(Send.id == send_id).values(**values))
