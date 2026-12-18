"""The demo's samples (PLAN-V39 T1-3, T2-1): the shared made-up data, filled once.

The samples themselves are in `tests/e2e/samples.py`, the one home the fake backend fills from
too. Its `fill` owns their order. The demo calls it without the HubSpot export (choice 9), and
never wipes a table here.

**Once.** A second row of `core.settings` says where the samples stand (`SAMPLES_KEY`), beside
the demo's mark. Like the mark, it is not one of the Settings page's keys. It is written before
the first sample ("filling") and again after the last ("filled"), so:

- a start that finds "filled" adds nothing;
- a start that finds "filling" adds nothing either. An earlier fill stopped half way, or another
  start is filling now. The samples can't be added twice to the same rows, so a second try would
  double them or fail. The demo serves what is there and says so; the reset of the samples
  (T2-3) is what puts it right;
- two starts at once: only the one whose row went in fills.

**The demo's Platform admin** is the samples' "demo Admin" (choice 12): Pat in the made-up
HubSpot, the project manager of two Ops jobs, with claims, a connected Outlook calendar and
Strategy projects of their own. `fill` is told that person's email. With no Platform admin,
those samples are left out, as the fake backend leaves them out without `--auth`.

**Before it starts** the fill checks the demo's mark again (`guard.require_mark`): some samples
are written afresh, which deletes the rows written before, and two of them delete and remake a
sample person. So it also refuses an admin who has a sample person's email or username.
"""

import asyncio
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final, Literal

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import get_settings
from core.demo import DemoRefused
from core.prefs.models import Setting
from demo import guard
from tests.e2e import samples as shared

# Where the samples stand: one row of `core.settings`. Not one of the Settings page's keys.
SAMPLES_KEY: Final = "demo_samples"
type State = Literal["none", "filling", "filled"]

ALREADY_IN: Final = "The samples are in already: nothing was added."
NOT_FINISHED: Final = (
    "An earlier fill of the samples didn't finish, or another start is filling them now. "
    "Nothing was added, so some samples may be missing. A reset of the samples puts it right."
)
ADMIN_IS_PAT: Final = (
    "The Platform admin is Pat in the made-up HubSpot, and manages two of the Ops jobs."
)
ADMIN_IS_A_SAMPLE: Final = (
    "The demo's Platform admin has the email or the username of one of the sample people, "
    "which the samples delete and make again. Give the admin another email and username, then "
    "start the demo again. Nothing was added."
)


@dataclass(frozen=True)
class Start:
    """What the fill found before it began."""

    state: State  # where the samples stood. "none": this start fills them
    admin_email: str | None = None  # the demo's Platform admin, if there is one


async def samples_state(session: AsyncSession) -> State:
    """Where this database's samples stand: none yet, a fill that began, or all in."""
    value = await session.scalar(select(Setting.value).where(Setting.key == SAMPLES_KEY))
    if value is None:
        return "none"
    return "filled" if isinstance(value, dict) and value.get("state") == "filled" else "filling"


async def begin_fill(session: AsyncSession, now: datetime) -> bool:
    """Writes "filling". True when this call's row went in: this start, and no other, fills the
    samples. The caller commits."""
    written = await session.execute(
        insert(Setting)
        .values(key=SAMPLES_KEY, value={"state": "filling", "started_at": now.isoformat()})
        .on_conflict_do_nothing(index_elements=[Setting.key])
        .returning(Setting.key)
    )
    return written.scalar() is not None


async def end_fill(session: AsyncSession, now: datetime, *, admin: bool) -> None:
    """Writes "filled". The caller commits."""
    await session.execute(
        update(Setting)
        .where(Setting.key == SAMPLES_KEY)
        .values(value={"state": "filled", "filled_at": now.isoformat(), "admin": admin})
    )


def sample_people() -> tuple[set[str], set[str]]:
    """The sample people's emails and usernames: the samples delete and remake these accounts."""
    people = (shared.DASH_REP, shared.CLAIMS_APPROVER)
    return {email for email, _, _ in people}, {username for _, username, _ in people}


async def start_fill(session: AsyncSession, now: datetime) -> Start:
    """Checks the mark, then decides whether this start fills the samples, and for whom. When it
    does, "filling" is written and committed before it returns."""
    from core.auth import users

    await guard.require_mark(session, get_settings())
    state = await samples_state(session)
    if state != "none":
        return Start(state=state)
    person = await users.platform_admin(session)
    if person is not None:
        emails, usernames = sample_people()
        if person.email in emails or person.username in usernames:
            raise DemoRefused(ADMIN_IS_A_SAMPLE)
    email = person.email if person is not None else None
    if not await begin_fill(session, now):
        await session.rollback()
        return Start(state="filling")  # another start's row went in a moment ago
    await session.commit()
    return Start(state="none", admin_email=email)


async def fill_once(
    sessions: async_sessionmaker[AsyncSession], *, today: date, now: datetime
) -> list[str]:
    """Fills the samples on a database that has none, and says what it did, one line each. It
    runs in the caller's event loop, with the caller's sessions."""
    async with sessions() as db:
        start = await start_fill(db, now)
    if start.state == "filled":
        return [ALREADY_IN]
    if start.state == "filling":
        return [NOT_FINISHED]
    said = await shared.fill(sessions, today=today, now=now, admin_email=start.admin_email)
    admin = start.admin_email is not None
    if admin:
        said.append(ADMIN_IS_PAT)
    async with sessions() as db:
        await end_fill(db, now, admin=admin)
        await db.commit()
    return said


def fill_if_empty(today: date, now: datetime) -> list[str]:
    """`fill_once`, for the runner: on a loop of its own, before the app's loop starts, with the
    connection pool closed behind it."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.runtime import loop_factory

    async def work() -> list[str]:
        try:
            return await fill_once(get_sessionmaker(), today=today, now=now)
        finally:
            await get_engine().dispose()

    return asyncio.run(work(), loop_factory=loop_factory())
