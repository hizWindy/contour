"""The database code for `calendar.connections` (PLAN-V35 T6-1): one row a person.

Nothing here calls Microsoft, and nothing here commits: the service does both. The token columns
hold locked text only (`apps/calendar/lock.py`); this module never sees a token in the open.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.tables import Connection


@dataclass(frozen=True)
class PendingSignIn:
    """A sign-in on its way, as it was the moment its state was used."""

    user_id: uuid.UUID
    browser_hash: str | None
    verifier: str | None  # locked
    expires_at: datetime | None


@dataclass(frozen=True)
class Counts:
    connected: int
    reconnect: int
    last_error: str | None
    last_error_at: datetime | None


async def get(session: AsyncSession, user_id: uuid.UUID) -> Connection | None:
    """The person's row as the database has it now (never a copy the session kept)."""
    return await session.get(Connection, user_id, populate_existing=True)


async def start_sign_in(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    state_hash: str,
    browser_hash: str,
    verifier: str,
    expires_at: datetime,
    now: datetime,
) -> None:
    """Keeps a sign-in on its way. A person has one at a time: starting again replaces the
    last. A connection the person already has stays as it is until the new one is back."""
    values = {
        "state_hash": state_hash,
        "state_browser_hash": browser_hash,
        "state_verifier": verifier,
        "state_expires_at": expires_at,
        "updated_at": now,
    }
    statement = insert(Connection).values(user_id=user_id, status="connecting", **values)
    await session.execute(
        statement.on_conflict_do_update(index_elements=[Connection.user_id], set_=values)
    )


async def take_sign_in(session: AsyncSession, state_hash: str) -> PendingSignIn | None:
    """Uses a state, once: the row is locked, read, and its state cleared in one step, so a
    second request with the same state finds nothing. The caller checks the time and the
    browser. None when no sign-in has this state."""
    row = await session.scalar(
        select(Connection).where(Connection.state_hash == state_hash).with_for_update()
    )
    if row is None:
        return None
    found = PendingSignIn(
        user_id=row.user_id,
        browser_hash=row.state_browser_hash,
        verifier=row.state_verifier,
        expires_at=row.state_expires_at,
    )
    await _clear_sign_in(session, row.user_id)
    return found


async def _clear_sign_in(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(
        update(Connection)
        .where(Connection.user_id == user_id)
        .values(
            state_hash=None, state_browser_hash=None, state_verifier=None, state_expires_at=None
        )
        .execution_options(synchronize_session=False)
    )


async def drop_unfinished(session: AsyncSession, user_id: uuid.UUID) -> None:
    """A row that was only ever a sign-in on its way (never connected) goes once its state is
    spent, so "not connected" is no row at all."""
    await session.execute(
        delete(Connection)
        .where(Connection.user_id == user_id, Connection.status == "connecting")
        .execution_options(synchronize_session=False)
    )


async def tidy_sign_ins(session: AsyncSession, now: datetime) -> None:
    """Sign-ins nobody finished (the person closed Microsoft's page, or came back with a state
    that wasn't theirs): once a state's time is up it can't be used, so what it left goes. A
    row that was only ever a sign-in is deleted. A connection keeps everything but the state.
    One still inside its time is left alone, so a slow sign-in can finish."""
    over = and_(Connection.state_expires_at.is_not(None), Connection.state_expires_at <= now)
    await session.execute(
        delete(Connection)
        .where(over, Connection.status == "connecting")
        .execution_options(synchronize_session=False)
    )
    await session.execute(
        update(Connection)
        .where(over)
        .values(
            state_hash=None, state_browser_hash=None, state_verifier=None, state_expires_at=None
        )
        .execution_options(synchronize_session=False)
    )


async def save_connected(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    email: str,
    microsoft_id: str,
    access_token: str,
    refresh_token: str,
    expires_at: datetime,
    time_zone: str,
    teams_ok: bool | None,
    teams_checked_at: datetime | None,
    now: datetime,
) -> None:
    """The person is connected: who they are at Microsoft, the locked tokens, the time zone, and
    whether the account can make Teams meetings. An answer about another account goes."""
    await session.execute(
        update(Connection)
        .where(Connection.user_id == user_id)
        .values(
            status="connected",
            email=email[:254],
            microsoft_id=microsoft_id[:64],
            access_token=access_token,
            refresh_token=refresh_token,
            expires_at=expires_at,
            time_zone=time_zone[:64],
            teams_ok=teams_ok,
            teams_checked_at=teams_checked_at,
            last_error=None,
            last_error_at=None,
            connected_at=now,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def save_renewed(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    old_refresh_token: str,
    access_token: str,
    refresh_token: str,
    expires_at: datetime,
    now: datetime,
) -> bool:
    """Keeps renewed tokens, only while the row still holds the refresh token they came from:
    a row disconnected or connected again meanwhile is left alone. True when saved."""
    done = await session.execute(
        update(Connection)
        .where(
            Connection.user_id == user_id,
            Connection.status == "connected",
            Connection.refresh_token == old_refresh_token,
        )
        .values(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_at=expires_at,
            last_error=None,
            last_error_at=None,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    return bool(getattr(done, "rowcount", 0))


async def mark_reconnect(
    session: AsyncSession, user_id: uuid.UUID, words: str, now: datetime
) -> None:
    """Microsoft refused the saved sign-in for good. The tokens are useless now, so they are
    deleted, and nothing asks Microsoft again until the person connects again."""
    await session.execute(
        update(Connection)
        .where(Connection.user_id == user_id, Connection.status == "connected")
        .values(
            status="reconnect",
            access_token=None,
            refresh_token=None,
            expires_at=None,
            last_error=words,
            last_error_at=now,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def note_error(session: AsyncSession, user_id: uuid.UUID, words: str, now: datetime) -> None:
    """The last thing that went wrong, in plain words, for the person and Admin's Health row."""
    await session.execute(
        update(Connection)
        .where(Connection.user_id == user_id)
        .values(last_error=words, last_error_at=now)
        .execution_options(synchronize_session=False)
    )


async def save_teams(
    session: AsyncSession,
    user_id: uuid.UUID,
    account: str | None,
    since: datetime | None,
    *,
    teams_ok: bool | None,
    now: datetime,
) -> None:
    """Whether the account can make Teams meetings, as Outlook said just now. None: it didn't say,
    so the last answer stays, and it is asked again a day from now. Only on the sign-in it was
    asked for (`account`, connected `since`): someone who connected again has their own answer."""
    values: dict[str, Any] = {"teams_checked_at": now}
    if teams_ok is not None:
        values["teams_ok"] = teams_ok
    await session.execute(
        update(Connection)
        .where(
            Connection.user_id == user_id,
            Connection.microsoft_id == account,
            Connection.connected_at == since,
        )
        .values(**values)
        .execution_options(synchronize_session=False)
    )


async def set_time_zone(session: AsyncSession, user_id: uuid.UUID, time_zone: str) -> None:
    await session.execute(
        update(Connection)
        .where(Connection.user_id == user_id)
        .values(time_zone=time_zone[:64])
        .execution_options(synchronize_session=False)
    )


async def remove(session: AsyncSession, user_id: uuid.UUID) -> bool:
    """Deletes the person's row, tokens and all. True when there was one."""
    done = await session.execute(
        delete(Connection)
        .where(Connection.user_id == user_id)
        .execution_options(synchronize_session=False)
    )
    return bool(getattr(done, "rowcount", 0))


async def counts(session: AsyncSession) -> Counts:
    """How many people are connected, how many must connect again, and the newest error."""
    rows = await session.execute(
        select(Connection.status, func.count()).group_by(Connection.status)
    )
    by_status = {status: int(count) for status, count in rows.all()}
    newest = (
        await session.execute(
            select(Connection.last_error, Connection.last_error_at)
            .where(Connection.last_error.is_not(None))
            .order_by(Connection.last_error_at.desc().nulls_last())
            .limit(1)
        )
    ).first()
    return Counts(
        connected=by_status.get("connected", 0),
        reconnect=by_status.get("reconnect", 0),
        last_error=newest[0] if newest else None,
        last_error_at=newest[1] if newest else None,
    )
