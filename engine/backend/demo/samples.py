"""The demo's samples (PLAN-V39 T1-3, T2-1): the shared made-up data, and where it stands.

The samples themselves are in `tests/e2e/samples.py`, the one home the fake backend fills from
too. Its `fill` owns their order. The demo calls it without the HubSpot export (choice 9), and
never wipes a table here: the wipe is the reset's (`demo/reset.py`).

**Where they stand.** A second row of `core.settings` says so (`SAMPLES_KEY`), beside the
demo's mark. Like the mark, it is not one of the Settings page's keys. It is written before the
first sample ("filling") and again after the last ("filled", with when, how many groups, and
whether a Platform admin got their own), so:

- a database with no row is filled for the first time (`fill_once`);
- "filled" adds nothing: the samples can't be added twice to the same rows;
- "filling" means a fill stopped half way. Nothing is added on top. The reset wipes and fills
  again, at the next start or on "Reset now" (`demo/reset.py`).

**The samples' own settings** (PLAN-V39 T4-3). Three samples save a setting the Settings
page shows: the BD team's name and two Strategy meeting AI switches (`shared.SAMPLE_SETTINGS`).
The first fill saves them. A reset doesn't: it keeps what a person chose on the Settings page,
also a choice that went back to the default, which leaves no row behind. So the row says
whether a fill has saved them once (`settings`), and a fill after that saves none.

**The demo's Platform admin** is the samples' "demo Admin" (choice 12): Pat in the made-up
HubSpot, the project manager of two Ops jobs, with claims, a connected Outlook calendar and
Strategy projects of their own. `fill` is told that person's email (`demo_admin`: the first
Platform admin made, if there are several). With no Platform admin, those samples are left out,
as the fake backend leaves them out without `--auth`, and the next start with one resets.

**Before it starts** the fill checks the demo's mark again (`guard.require_mark`): some samples
are written afresh, which deletes the rows written before, and two of them delete and remake a
sample person. A sample person is known by their email, so the fill also refuses an admin who
has a sample person's email. A username decides nothing: where another person holds a sample
person's, the sample takes the next free one (`shared.free_username`, PLAN-V39 T4-3), and that
person's account is never touched.
"""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Final, Literal

from sqlalchemy import func, select, update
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
A_PERSON_IS_A_SAMPLE: Final = (
    "A person on this database has the email of one of the sample people, whose account the "
    "samples delete and make again. Remove that person, or make them again with another "
    "email, then start the demo again. Nothing was added."
)
NOT_FINISHED: Final = (
    "An earlier fill of the samples didn't finish. Nothing was added, so some samples may be "
    "missing. A reset of the samples puts it right."
)
ADMIN_IS_PAT: Final = (
    "The Platform admin is Pat in the made-up HubSpot, and manages two of the Ops jobs."
)
ADMIN_IS_A_SAMPLE: Final = (
    "The demo's Platform admin has the email of one of the sample people, whose account the "
    "samples delete and make again. Give the admin another email, then start the demo again. "
    "Nothing was added."
)


@dataclass(frozen=True)
class Start:
    """What the fill found before it began."""

    state: State  # where the samples stood. "none": this start fills them
    admin_email: str | None = None  # the demo's Platform admin, if there is one


@dataclass(frozen=True)
class Stand:
    """Where the samples stand, as their row says."""

    state: State
    filled_at: datetime | None = None  # when the fill that is in began (UTC)
    admin: bool = False  # a Platform admin got their own samples
    settings: bool = False  # a fill has saved the samples' own settings once


@dataclass(frozen=True)
class Filled:
    """What one fill did."""

    groups: int  # how many groups of samples went in
    lines: tuple[str, ...]  # what each one said
    admin: bool  # a Platform admin got their own


async def where_samples_stand(session: AsyncSession) -> Stand:
    """Where this database's samples stand: none yet, a fill that began, or all in (with when,
    and whether a Platform admin got their own)."""
    value = await session.scalar(select(Setting.value).where(Setting.key == SAMPLES_KEY))
    if value is None:
        return Stand("none")
    if not isinstance(value, dict):
        return Stand("filling")
    if value.get("state") != "filled":
        return Stand("filling", settings=value.get("settings") is True)
    try:
        filled_at: datetime | None = datetime.fromisoformat(str(value.get("filled_at")))
    except ValueError:
        filled_at = None  # an unreadable time counts as old: the next start resets
    if filled_at is not None and filled_at.tzinfo is None:
        filled_at = None
    # A whole fill is in, so its settings were saved: by it, or by a fill before it.
    return Stand("filled", filled_at=filled_at, admin=value.get("admin") is True, settings=True)


async def samples_state(session: AsyncSession) -> State:
    """Where this database's samples stand: none yet, a fill that began, or all in."""
    return (await where_samples_stand(session)).state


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


async def set_filling(session: AsyncSession, now: datetime) -> bool:
    """Writes "filling", whatever the row said: a reset is about to wipe and fill again. The
    caller commits. True when a fill has saved the samples' own settings before: the row keeps
    saying so, and the fill that follows saves none (`add_all`'s `keep_settings`)."""
    saved = (await where_samples_stand(session)).settings
    value = {"state": "filling", "started_at": now.isoformat(), "settings": saved}
    await session.execute(
        insert(Setting)
        .values(key=SAMPLES_KEY, value=value)
        .on_conflict_do_update(index_elements=[Setting.key], set_={"value": value})
    )
    return saved


async def end_fill(session: AsyncSession, now: datetime, *, admin: bool, groups: int) -> None:
    """Writes "filled", for the fill that began at `now`. The caller commits."""
    value = {"state": "filled", "filled_at": now.isoformat(), "admin": admin, "groups": groups}
    await session.execute(update(Setting).where(Setting.key == SAMPLES_KEY).values(value=value))


def sample_emails() -> set[str]:
    """The sample people's emails: the samples delete and remake the accounts that have them."""
    return {email for email, _, _ in (shared.DASH_REP, shared.CLAIMS_APPROVER)}


async def demo_admin(session: AsyncSession) -> str | None:
    """The email of the demo's Platform admin, who takes the samples' "demo Admin" part. None
    when there is no Platform admin. The site keeps one at a time. If a database ever held
    several, this is the first one made (`users.platform_admin`). Raises `DemoRefused` when
    that person has a sample person's email: the fill would delete their account. Their
    username is theirs whatever it is (a sample person takes another, `shared.free_username`),
    so a username never stops a start or a reset."""
    from core.auth import users

    person = await users.platform_admin(session)
    if person is None:
        return None
    if person.email in sample_emails():
        raise DemoRefused(ADMIN_IS_A_SAMPLE)
    return person.email


async def no_sample_email_is_taken(session: AsyncSession) -> None:
    """Before the first fill: raises `DemoRefused` when anyone has a sample person's email. The
    fill would delete their account, and no fill has run yet, so it can only be a person's own.
    After the first fill the account at that email is always the fill's: the website can't
    change an email, or give a deleted person's to someone else."""
    from core.auth.models import User

    taken = await session.scalar(
        select(func.count()).select_from(User).where(User.email.in_(sample_emails()))
    )
    if taken:
        raise DemoRefused(A_PERSON_IS_A_SAMPLE)


async def start_fill(session: AsyncSession, now: datetime) -> Start:
    """Checks the mark, then decides whether this start fills the samples, and for whom. When it
    does, "filling" is written and committed before it returns."""
    await guard.require_mark(session, get_settings())
    state = await samples_state(session)
    if state != "none":
        return Start(state=state)
    email = await demo_admin(session)
    await no_sample_email_is_taken(session)
    if not await begin_fill(session, now):
        await session.rollback()
        return Start(state="filling")  # another start's row went in a moment ago
    await session.commit()
    return Start(state="none", admin_email=email)


async def add_all(
    sessions: async_sessionmaker[AsyncSession],
    *,
    today: date,
    now: datetime,
    admin: str | None,
    keep_settings: bool = False,
) -> Filled:
    """Adds every sample through the one shared fill, for `today`. The row says "filling"
    already, and still does afterwards: the caller writes "filled" (`say_filled`) once all the
    rest is done. `admin` is the demo's Platform admin's email, or None. `keep_settings`: the
    samples save none of their own settings (a reset, once a fill has saved them). It runs in
    the caller's event loop, with the caller's sessions."""
    groups = len(shared.steps_to_run(admin=admin is not None))
    said = await shared.fill(
        sessions, today=today, now=now, admin_email=admin, keep_settings=keep_settings
    )
    if admin is not None:
        said.append(ADMIN_IS_PAT)
    return Filled(groups=groups, lines=tuple(said), admin=admin is not None)


async def say_filled(
    sessions: async_sessionmaker[AsyncSession], now: datetime, filled: Filled
) -> None:
    """Writes "filled" for the fill that began at `now`, and commits."""
    async with sessions() as db:
        await end_fill(db, now, admin=filled.admin, groups=filled.groups)
        await db.commit()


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
    filled = await add_all(sessions, today=today, now=now, admin=start.admin_email)
    await say_filled(sessions, now, filled)
    return list(filled.lines)
