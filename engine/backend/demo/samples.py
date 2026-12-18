"""The demo's samples (PLAN-V39 T1-3): the fake backend's made-up data, filled once.

The fill runs the fake backend's own `seed_*` functions, as they are and in its own order
(`tests/e2e/serve.py`, `main`), with two things left out: it never wipes a table first, and it
never loads the HubSpot export (choice 9).

**Once.** A second row of `core.settings` says where the samples stand (`SAMPLES_KEY`), beside
the demo's mark. Like the mark, it is not one of the Settings page's keys. It is written before
the first sample ("filling") and again after the last ("filled"), so:

- a start that finds "filled" adds nothing;
- a start that finds "filling" adds nothing either. An earlier fill stopped half way, or another
  start is filling now. The seeds can't run twice on the same rows, so a second try would double
  the samples or fail. The demo serves what is there and says so; the reset of the samples
  (T2-3) is what puts it right;
- two starts at once: only the one whose row went in fills.

**The demo's Platform admin** takes the place of the fake backend's "demo Admin" (choice 12):
Pat in HubSpot, the project manager of two Ops jobs, with claims, a connected Outlook calendar
and Strategy projects of their own. The seeds find that person by one email, held in the fake
backend's module (`DEMO_EMAIL`), so the fill points it at the demo's admin while it runs. With no
Platform admin, those samples are left out, as the fake backend leaves them out without `--auth`.

**Before it starts** the fill checks the demo's mark again (`guard.require_mark`): some seeds
write their rows afresh, which deletes the rows they wrote before, and two of them delete and
remake a sample person. So it also refuses an admin who has a sample person's email or
username.
"""

import asyncio
from collections.abc import Coroutine, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Final, Literal

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import get_settings
from core.demo import DemoRefused
from core.prefs.models import Setting
from demo import guard

# Where the samples stand: one row of `core.settings`. Not one of the Settings page's keys.
SAMPLES_KEY: Final = "demo_samples"
type State = Literal["none", "filling", "filled"]

ALREADY_IN: Final = "The samples are in already: nothing was added."
NOT_FINISHED: Final = (
    "An earlier fill of the samples didn't finish, or another start is filling them now. "
    "Nothing was added, so some samples may be missing. A reset of the samples puts it right."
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


def sample_people(fake: Any) -> tuple[set[str], set[str]]:
    """The sample people's emails and usernames: the seeds delete and remake these accounts."""
    people = (fake.DASH_REP, fake.CLAIMS_APPROVER)
    return {email for email, _, _ in people}, {username for _, username, _ in people}


async def start_fill(session: AsyncSession, fake: Any, now: datetime) -> Start:
    """Checks the mark, then decides whether this start fills the samples, and for whom. When it
    does, "filling" is written and committed before it returns."""
    from core.auth import users

    await guard.require_mark(session, get_settings())
    state = await samples_state(session)
    if state != "none":
        return Start(state=state)
    person = await users.platform_admin(session)
    if person is not None:
        emails, usernames = sample_people(fake)
        if person.email in emails or person.username in usernames:
            raise DemoRefused(ADMIN_IS_A_SAMPLE)
    email = person.email if person is not None else None
    if not await begin_fill(session, now):
        await session.rollback()
        return Start(state="filling")  # another start's row went in a moment ago
    await session.commit()
    return Start(state="none", admin_email=email)


async def adopt_admin(session: AsyncSession, fake: Any) -> str:
    """The demo's Platform admin becomes the fake backend's "demo Admin": Pat in HubSpot, and
    the project manager of the two Ops jobs kept for that person (as `make_demo_admin` does)."""
    from core.auth import users

    person = await users.platform_admin(session)
    if person is None:
        return "No Platform admin, so nobody was given the admin's samples."
    if person.hubspot_owner_id is None:
        person.hubspot_owner_id = fake.DEMO_OWNER
        person.hubspot_owner_matched_by = "person"
    await fake.give_ops_jobs(session, person.id)
    await session.commit()
    return "The Platform admin is Pat in the made-up HubSpot, and manages two of the Ops jobs."


@contextmanager
def as_demo_admin(fake: Any, email: str | None) -> Iterator[None]:
    """While this is open, the seeds' "demo Admin" is the person with this email. None: as the
    fake backend without `--auth`, where nobody has that email."""
    if email is None:
        yield
        return
    before = fake.DEMO_EMAIL
    fake.DEMO_EMAIL = email
    try:
        yield
    finally:
        fake.DEMO_EMAIL = before


def fill_if_empty(today: date, now: datetime) -> list[str]:
    """Fills the samples on a database that has none, and says what it did, one line each.

    Each seed runs on an event loop of its own and closes the database pool behind it, as in the
    fake backend. So this is called before the app's own loop starts, never from inside one.
    """
    from core.db.engine import get_engine, get_sessionmaker
    from core.runtime import loop_factory
    from tests.e2e import serve as fake

    def run[T](work: Coroutine[Any, Any, T]) -> T:
        return asyncio.run(work, loop_factory=loop_factory())

    async def begin() -> Start:
        try:
            async with get_sessionmaker()() as db:
                return await start_fill(db, fake, now)
        finally:
            await get_engine().dispose()

    async def adopt() -> str:
        try:
            async with get_sessionmaker()() as db:
                return await adopt_admin(db, fake)
        finally:
            await get_engine().dispose()

    async def end(admin: bool) -> None:
        try:
            async with get_sessionmaker()() as db:
                await end_fill(db, now, admin=admin)
                await db.commit()
        finally:
            await get_engine().dispose()

    start = run(begin())
    if start.state == "filled":
        return [ALREADY_IN]
    if start.state == "filling":
        return [NOT_FINISHED]
    said = [
        run(fake.seed_signalhire_sample(today)),
        run(fake.seed_research_reports(now)),
        run(fake.seed_deals_sample(today)),
        run(fake.seed_growth_samples(today)),
        run(fake.seed_dashboards_sample(now)),
        run(fake.seed_ops_sample(now)),
    ]
    admin = start.admin_email is not None
    with as_demo_admin(fake, start.admin_email):
        if admin:
            said.append(run(adopt()))
            said.append(run(fake.seed_calendar_sample(today)))
        # After the admin, so it has claims of its own. Then the card lines, which Pat coded,
        # and the Strategy meeting, after the Dashboards' deals and Jo.
        said += [
            run(fake.seed_claims_sample(now)),
            run(fake.seed_card_sample(now)),
            run(fake.seed_ai_helpers(now)),
            run(fake.seed_report_helpers(now)),
            run(fake.seed_strategy_sample(now)),
        ]
    run(end(admin))
    return said
