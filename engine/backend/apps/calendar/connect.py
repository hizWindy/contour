"""Connecting a person's own Outlook calendar, and using it (PLAN-V35 T6-1 and T6-2, choice 40).

`Outlook` is the one service every Calendar route and the booking service use. The backend has
one (`app.state.outlook`), with the Microsoft client inside.

- **Start** (`start`): makes a `state` nobody can guess, a PKCE verifier and a cookie value for
  the browser that asked. Only their hashes (and the locked verifier) are saved, with a 10-minute
  end. The answer is Microsoft's address to go to.
- **Finish** (`finish`): the browser comes back from Microsoft with a code and the state. The
  session cookie doesn't come with it (it is `SameSite=Strict`, and the browser arrives from
  another site), so the state alone finds the person. A state is used once: a wrong, used or
  too-old one is refused, and nothing is saved. The state must also come back in the browser it
  left from (its own short-lived cookie), so nobody can hand a half-made sign-in to someone else
  and get that person's calendar. Then the code is exchanged, and the locked tokens, Microsoft's
  address for the person and their time zone are saved.
- **A token** (`token`): the person's access token, renewed when it has under 5 minutes left.
  One person renews at a time (a lock each), so two requests can't both spend the refresh token
  and lose the new one. A refresh Microsoft refuses for good marks the connection "reconnect",
  deletes the tokens, and nothing asks Microsoft again until the person connects again.
- **A call** (`call`): runs one calendar call with the person's token. A token Microsoft
  suddenly refuses is renewed once and the call run once more (a refused call did nothing).
- **A change** (`change`): a call that writes to the calendar. Every one goes through it, because
  it empties the person's kept events after.
- **Teams** (PLAN-V41 choice 23): whether the account can make Teams meetings (`teams_ok`) is
  asked when a person connects, and once a day after that, in the background (`keep_teams_fresh`).
  So the booking card knows before they pick, and nobody waits for it. Outlook not saying leaves
  the last answer.
- **Kept events** (`kept`, `kept_events.py`, PLAN-V41 T1-3): what was read from a person's
  calendar stays in memory for 30 seconds, so a second look asks Microsoft nothing. Connecting
  and disconnecting empty them. `sign_in_of` says which sign-in is the person's now, from our own
  table: kept events answer only for the sign-in that read them.

No database connection is held while Microsoft answers: each step commits first. No token, code
or state is ever logged, returned or put in an error.
"""

import asyncio
import hmac
import logging
import secrets
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar import connection_store as store
from apps.calendar import lock
from apps.calendar.kept_events import KeptEvents
from apps.calendar.links import return_address
from apps.calendar.microsoft import (
    Microsoft,
    MicrosoftError,
    MicrosoftSignInGone,
    challenge_of,
    hash_of,
    new_state,
    new_verifier,
    zone_of,
)
from apps.calendar.tables import Connection
from core.auth import audit, users
from core.auth.features import effective_features, is_admin, is_viewer
from core.auth.models import User
from core.config import Settings

log = logging.getLogger(__name__)

BOOK_TICK: Final = "calendar.book"
STATE_MINUTES: Final = 10
RENEW_MARGIN: Final = timedelta(minutes=5)
ZONE_WINDOW: Final = timedelta(hours=1)  # the short free/busy read that names the time zone
ASK_TEAMS_EVERY: Final = timedelta(days=1)

State = Literal["off", "not_connected", "connected", "reconnect"]

# What a person reads.
OFF_WORDS: Final = "Calendar isn't set up yet. An admin needs to add Contour's Microsoft app."
CONNECT_FIRST: Final = "Connect your Outlook calendar first."
RECONNECT_WORDS: Final = (
    "Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again."
)
KEY_CHANGED_WORDS: Final = (
    "The saved sign-in can't be read any more. Connect your Outlook calendar again."
)


class CalendarOff(Exception):
    """The Microsoft app's keys, or the key that locks tokens, aren't set on this server."""


class NotConnected(Exception):
    """This person hasn't connected their Outlook calendar."""


class NeedsReconnect(Exception):
    """Microsoft refused the saved sign-in: the person must connect again."""


class StateRefused(Exception):
    """The state that came back is wrong, used, too old or in another browser. `why` is for
    the log only: the person is told to start again."""

    def __init__(self, why: str) -> None:
        super().__init__(why)
        self.why = why


class SignInCancelled(Exception):
    """The person said no at Microsoft, or Microsoft sent them back with an error."""


@dataclass(frozen=True)
class Started:
    address: str  # Microsoft's sign-in address, for the browser to go to
    browser: str  # the value of the short-lived cookie this browser keeps until it is back


@dataclass(frozen=True)
class Status:
    """A person's connection, as a screen may show it. Never a token."""

    state: State
    email: str | None = None
    connected_at: datetime | None = None
    time_zone: str | None = None
    error: str | None = None
    # Locked tokens are still kept here, whatever the state: Disconnect deletes them.
    saved: bool = False
    # Whether the account can make Teams meetings, and when Outlook was last asked. None: not
    # asked yet, or Outlook didn't say. Only while connected.
    teams_ok: bool | None = None
    teams_checked_at: datetime | None = None


def may_book(user: User, now: datetime) -> bool:
    """Whether this account may connect and book: it can sign in, isn't a Viewer, and has the
    "Book meetings in Outlook" tick (an Admin has every tick)."""
    if not user.active or users.expired(user, now) or is_viewer(user.role):
        return False
    return is_admin(user.role) or BOOK_TICK in effective_features(user.role, user.features)


def status_of(row: Connection | None, settings: Settings) -> Status:
    known = row is not None and row.status != "connecting"
    # Locked tokens are kept here. A sign-in Microsoft refused has none left: only its row.
    saved = known and row is not None and bool(row.refresh_token or row.access_token)
    if settings.calendar_missing:
        # Calendar was switched off after people connected: what is saved is still here, so the
        # screen says whose it is and offers Disconnect.
        if row is not None and known:
            return Status(
                "off",
                email=row.email,
                connected_at=row.connected_at,
                time_zone=row.time_zone,
                error=OFF_WORDS,
                saved=saved,
            )
        return Status("off", error=OFF_WORDS)
    if row is None or not known:
        return Status("not_connected")
    if row.status == "reconnect":
        return Status(
            "reconnect",
            email=row.email,
            connected_at=row.connected_at,
            time_zone=row.time_zone,
            error=row.last_error or RECONNECT_WORDS,
            saved=saved,
        )
    return Status(
        "connected",
        email=row.email,
        connected_at=row.connected_at,
        time_zone=row.time_zone,
        error=row.last_error,
        saved=saved,
        teams_ok=row.teams_ok,
        teams_checked_at=row.teams_checked_at,
    )


async def status_for(session: AsyncSession, settings: Settings, user_id: uuid.UUID) -> Status:
    """The person's connection, as a screen may show it."""
    return status_of(await store.get(session, user_id), settings)


async def forget(session: AsyncSession, user_id: uuid.UUID) -> bool:
    """Deletes the person's row, tokens and all. True when they were connected. It needs no
    Microsoft keys: a server whose keys were taken away can still delete what it holds."""
    row = await store.get(session, user_id)
    await store.remove(session, user_id)
    return row is not None and row.status != "connecting"


def record(
    session: AsyncSession,
    user_id: uuid.UUID,
    what: Literal["connected", "disconnected"],
    now: datetime,
    *,
    ip: str | None = None,
    user_agent: str | None = None,
    by: dict[str, Any] | None = None,
) -> None:
    """A row for the person's Activity page: they connected or disconnected Outlook. The log's
    kinds are a fixed list in the database, so it is an `account_changed` whose field is
    `outlook_calendar`. `by`: who did it, when an admin did (`audit.made_by`). Never a token,
    and never the Microsoft address."""
    audit.add_entry(
        session,
        "account_changed",
        user_id=user_id,
        ip=ip,
        user_agent=user_agent,
        details={"fields": ["outlook_calendar"], "outlook": what, **(by or {})},
        at=now,
    )


class Outlook:
    """People's Outlook calendars, through one Microsoft client."""

    def __init__(self, client: Microsoft) -> None:
        self.client = client
        self.kept = KeptEvents()  # each person's events, for 30 seconds
        self._locks: dict[uuid.UUID, asyncio.Lock] = {}
        self._asking: dict[uuid.UUID, asyncio.Task[None]] = {}  # whether they can use Teams

    async def aclose(self) -> None:
        for task in list(self._asking.values()):
            task.cancel()
        await self.settled()
        await self.client.aclose()

    def _lock(self, user_id: uuid.UUID) -> asyncio.Lock:
        return self._locks.setdefault(user_id, asyncio.Lock())

    # --- Connecting ----------------------------------------------------------------------------

    async def start(
        self, session: AsyncSession, settings: Settings, user_id: uuid.UUID, now: datetime
    ) -> Started:
        """Begins a sign-in for this person. Commits. Sign-ins nobody finished, anyone's, are
        tidied away first: a state past its time can't be used."""
        if settings.calendar_missing:
            raise CalendarOff
        await store.tidy_sign_ins(session, now)
        state, verifier, browser = new_state(), new_verifier(), secrets.token_urlsafe(32)
        await store.start_sign_in(
            session,
            user_id,
            state_hash=hash_of(state),
            browser_hash=hash_of(browser),
            verifier=lock.seal(verifier, settings),
            expires_at=now + timedelta(minutes=STATE_MINUTES),
            now=now,
        )
        await session.commit()
        address = self.client.sign_in_address(
            state=state, challenge=challenge_of(verifier), redirect=return_address(settings)
        )
        return Started(address=address, browser=browser)

    async def finish(
        self,
        session: AsyncSession,
        settings: Settings,
        *,
        state: str | None,
        browser: str | None,
        code: str | None,
        signed_in_as: uuid.UUID | None,
        now: datetime,
    ) -> uuid.UUID:
        """Ends a sign-in: checks the state, exchanges the code, saves the locked tokens. Gives
        the person's id. Commits. Raises `StateRefused`, `SignInCancelled`, `CalendarOff` or a
        `MicrosoftError`, and then nothing is saved.

        `signed_in_as`: the session's person when the session cookie did come with the request
        (it usually doesn't): then it must be the state's own person."""
        if settings.calendar_missing:
            raise CalendarOff
        if not state:
            raise StateRefused("missing")
        pending = await store.take_sign_in(session, hash_of(state))
        if pending is None:
            await session.commit()
            raise StateRefused("unknown")
        verifier = lock.unseal(pending.verifier, settings)
        user = await session.get(User, pending.user_id)
        why: str | None = None
        if pending.expires_at is None or pending.expires_at <= now:
            why = "expired"
        elif (
            not browser
            or pending.browser_hash is None
            or not hmac.compare_digest(hash_of(browser), pending.browser_hash)
        ):
            why = "browser"
        elif signed_in_as is not None and signed_in_as != pending.user_id:
            why = "person"
        elif user is None or not may_book(user, now):
            why = "not_allowed"
        elif verifier is None:
            why = "key"
        if why is not None or not code:
            await store.drop_unfinished(session, pending.user_id)
            await session.commit()  # the state is spent either way
            if why is not None:
                raise StateRefused(why)
            raise SignInCancelled
        await session.commit()  # the state is spent, and no connection waits on Microsoft

        try:
            tokens = await self.client.exchange(
                code=code, verifier=verifier or "", redirect=return_address(settings)
            )
            account = await self.client.me(tokens.access)
        except MicrosoftError:
            await store.drop_unfinished(session, pending.user_id)
            await session.commit()
            raise
        time_zone, teams_ok = await asyncio.gather(
            self._zone(tokens.access, account.email, now), self._teams(tokens.access)
        )
        await store.save_connected(
            session,
            pending.user_id,
            email=account.email,
            microsoft_id=account.id,
            access_token=lock.seal(tokens.access, settings),
            refresh_token=lock.seal(tokens.refresh or "", settings),
            expires_at=now + timedelta(seconds=tokens.lasts_seconds),
            time_zone=time_zone,
            teams_ok=teams_ok,  # not known: the next look at the connection asks again
            teams_checked_at=now if teams_ok is not None else None,
            now=now,
        )
        await session.commit()
        self.kept.drop(pending.user_id)  # it may be another account than before
        log.info("outlook_connected", extra={"user_id": str(pending.user_id)})
        return pending.user_id

    async def _zone(self, access: str, email: str, now: datetime) -> str:
        """The person's time zone, from Outlook's free and busy answer (the three permissions
        don't cover the mailbox's settings). Melbourne when it can't be read (choice 44)."""
        try:
            schedule = await self.client.schedule(access, email, now, now + ZONE_WINDOW)
        except MicrosoftError:
            return zone_of(None)
        return zone_of(schedule.zone_name)

    # --- Teams ----------------------------------------------------------------------------------

    async def _teams(self, access: str) -> bool | None:
        """Whether this account can make Teams meetings. None when Outlook doesn't say now."""
        try:
            return await self.client.makes_teams(access)
        except MicrosoftError:
            return None

    async def makes_teams(self, session: AsyncSession, user_id: uuid.UUID) -> bool:
        """Whether to ask Outlook for a Teams link: not when it told us that this account can't
        make one. Read from our own table."""
        row = await store.get(session, user_id)
        return row is None or row.teams_ok is not False

    def keep_teams_fresh(
        self,
        sessions: async_sessionmaker[AsyncSession],
        settings: Settings,
        user_id: uuid.UUID,
        status: Status,
        now: datetime,
    ) -> None:
        """Asks Outlook again whether this account can make Teams meetings, when the last answer
        is a day old. In the background, one question at a time for each person: whoever looks at
        their connection gets the last answer at once."""
        asked = status.teams_checked_at
        if status.state != "connected" or user_id in self._asking:
            return
        if asked is not None and now - asked < ASK_TEAMS_EVERY:
            return
        task = asyncio.create_task(
            self._ask_teams(sessions, settings, user_id, now), name=f"outlook-teams-{user_id}"
        )
        self._asking[user_id] = task
        task.add_done_callback(lambda done: self._asked(user_id, done))

    def _asked(self, user_id: uuid.UUID, done: asyncio.Task[None]) -> None:
        if self._asking.get(user_id) is done:
            del self._asking[user_id]

    async def _ask_teams(
        self,
        sessions: async_sessionmaker[AsyncSession],
        settings: Settings,
        user_id: uuid.UUID,
        now: datetime,
    ) -> None:
        """One question, and its answer kept on the sign-in it was asked for. It never raises."""
        try:
            async with sessions() as session:
                account, since = await self.sign_in_of(session, settings, user_id)
                try:
                    teams_ok = await self.call(
                        session,
                        settings,
                        user_id,
                        now,
                        lambda client, access: client.makes_teams(access),
                    )
                except MicrosoftError:
                    teams_ok = None  # asked again tomorrow, and the last answer stays
                await store.save_teams(session, user_id, account, since, teams_ok=teams_ok, now=now)
                await session.commit()
        except (CalendarOff, NotConnected, NeedsReconnect):
            return  # disconnected meanwhile, or the sign-in is gone: nobody to ask for
        except Exception as error:
            log.warning("outlook_teams_not_asked", extra={"error": type(error).__name__})

    async def settled(self) -> None:
        """Waits for the questions on their way (a clean stop, and tests)."""
        while self._asking:
            await asyncio.gather(*list(self._asking.values()), return_exceptions=True)

    async def disconnect(self, session: AsyncSession, user_id: uuid.UUID) -> bool:
        """Deletes the person's saved tokens for good (our copy: Microsoft's own list of the
        apps a person allowed is theirs to change), and their kept events. True when they were
        connected. The caller records it and commits."""
        async with self._lock(user_id):  # never while a renewal is saving new tokens
            gone = await forget(session, user_id)
        self.kept.drop(user_id)
        return gone

    # --- Using the calendar ----------------------------------------------------------------------

    async def token(
        self,
        session: AsyncSession,
        settings: Settings,
        user_id: uuid.UUID,
        now: datetime,
        *,
        failed: str | None = None,
    ) -> str:
        """The person's access token, renewed first when it is about to run out, or when
        `failed` says Microsoft just refused the one we had. Commits before and after it asks
        Microsoft. Raises `CalendarOff`, `NotConnected`, `NeedsReconnect` or a
        `MicrosoftError` (Microsoft can't be reached: nothing changes)."""
        if settings.calendar_missing:
            raise CalendarOff
        row = await store.get(session, user_id)
        access = self._usable(row, settings, now, failed)
        if access is not None:
            return access
        await session.commit()
        async with self._lock(user_id):
            row = await store.get(session, user_id)  # another request may have renewed it
            access = self._usable(row, settings, now, failed)
            if access is not None:
                return access
            assert row is not None  # _usable raised otherwise
            sealed = row.refresh_token or ""
            refresh = lock.unseal(sealed, settings)
            if not refresh:  # the locking key changed: the saved sign-in can't be read
                await store.mark_reconnect(session, user_id, KEY_CHANGED_WORDS, now)
                await session.commit()
                raise NeedsReconnect
            await session.commit()  # no connection is held while Microsoft answers
            try:
                tokens = await self.client.refresh(refresh)
            except MicrosoftSignInGone:
                await store.mark_reconnect(session, user_id, RECONNECT_WORDS, now)
                await session.commit()
                log.warning("outlook_needs_reconnect", extra={"user_id": str(user_id)})
                raise NeedsReconnect from None
            except MicrosoftError as error:
                await store.note_error(session, user_id, f"{error.title}. {error.detail}", now)
                await session.commit()
                raise
            await store.save_renewed(
                session,
                user_id,
                old_refresh_token=sealed,
                access_token=lock.seal(tokens.access, settings),
                # Microsoft may send a new refresh token: it replaces the old one. If it sends
                # none, the old one still works.
                refresh_token=lock.seal(tokens.refresh, settings) if tokens.refresh else sealed,
                expires_at=now + timedelta(seconds=tokens.lasts_seconds),
                now=now,
            )
            await session.commit()
            return tokens.access

    async def sign_in_of(
        self, session: AsyncSession, settings: Settings, user_id: uuid.UUID
    ) -> tuple[str | None, datetime | None]:
        """Which sign-in is this person's now: Microsoft's id for the account, and when they
        connected it. From our own table, so Microsoft isn't asked. Raises `CalendarOff`,
        `NotConnected` or `NeedsReconnect`."""
        if settings.calendar_missing:
            raise CalendarOff
        row = self._connected(await store.get(session, user_id))
        return row.microsoft_id, row.connected_at

    @staticmethod
    def _connected(row: Connection | None) -> Connection:
        """The person's row, when they are connected. Raises when they aren't."""
        if row is None or row.status == "connecting":
            raise NotConnected
        if row.status != "connected":
            raise NeedsReconnect
        return row

    @staticmethod
    def _usable(
        row: Connection | None, settings: Settings, now: datetime, failed: str | None
    ) -> str | None:
        """The saved access token when it still has time left and isn't the one Microsoft just
        refused. None: renew it. Raises when the person isn't connected."""
        row = Outlook._connected(row)
        if row.expires_at is None or row.expires_at - now <= RENEW_MARGIN:
            return None
        access = lock.unseal(row.access_token, settings)
        if access is None or (failed is not None and hmac.compare_digest(access, failed)):
            return None
        return access

    async def call[T](
        self,
        session: AsyncSession,
        settings: Settings,
        user_id: uuid.UUID,
        now: datetime,
        run: Callable[[Microsoft, str], Awaitable[T]],
    ) -> T:
        """One calendar call as this person. A token Microsoft refuses is renewed once and the
        call is run once more: a refused call did nothing, so a repeat is safe. Refused again:
        the connection is marked "reconnect"."""
        access = await self.token(session, settings, user_id, now)
        await session.commit()
        try:
            return await run(self.client, access)
        except MicrosoftSignInGone:
            pass
        access = await self.token(session, settings, user_id, now, failed=access)
        try:
            return await run(self.client, access)
        except MicrosoftSignInGone:
            await store.mark_reconnect(session, user_id, RECONNECT_WORDS, now)
            await session.commit()
            log.warning("outlook_needs_reconnect", extra={"user_id": str(user_id)})
            raise NeedsReconnect from None

    async def change[T](
        self,
        session: AsyncSession,
        settings: Settings,
        user_id: uuid.UUID,
        now: datetime,
        run: Callable[[Microsoft, str], Awaitable[T]],
    ) -> T:
        """`call`, for a change to the calendar (an event made, moved or cancelled). The person's
        kept events go after it, however it ended: a change Outlook never answered may have
        landed."""
        try:
            return await self.call(session, settings, user_id, now, run)
        finally:
            self.kept.drop(user_id)

    async def time_zone(self, session: AsyncSession, user_id: uuid.UUID) -> str:
        """The person's time zone as saved when they connected, else Melbourne."""
        row = await store.get(session, user_id)
        return zone_of(row.time_zone if row is not None else None)
