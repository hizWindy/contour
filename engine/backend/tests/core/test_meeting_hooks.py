"""The hooks that join Calendar to the other projects (PLAN-V35 T6-6 to T6-8), so nobody imports
it: `booked_here` (Meetings' "Booked here" mark), `meetings_refreshed` (after each read of
HubSpot's meetings) and `person_zone` (a person's own time zone). A hook that fails is left
out, and nothing else changes.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.apps import AppSpec
from core.booked_meetings import after_refresh, booked_here
from core.hubspot.meetings import MeetingsRefresher
from core.person_zone import zone_for

NOW = datetime(2026, 11, 19, 1, 0, tzinfo=UTC)
JO = uuid.UUID("00000000-0000-0000-0000-0000000000a1")


def project(name: str, **hooks: Any) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        **hooks,
    )


async def broken(*_: Any) -> Any:
    raise RuntimeError("a project broke")


@pytest.mark.integration
async def test_booked_here_joins_every_projects_answer_and_leaves_a_broken_one_out(
    session: AsyncSession,
) -> None:
    asked: list[Sequence[str]] = []

    async def calendar(db: AsyncSession, meeting_ids: Sequence[str]) -> set[str]:
        asked.append(meeting_ids)
        await db.execute(text("select 1"))
        return {"9101"}

    async def bad_sql(db: AsyncSession, meeting_ids: Sequence[str]) -> set[str]:
        await db.execute(text("select * from no_such_table"))
        return {"9999"}

    specs = [
        project("plain"),
        project("failing", booked_here=broken),
        project("bad", booked_here=bad_sql),
        project("calendar", booked_here=calendar),
    ]
    assert await booked_here(session, specs, ["9101", "9102"]) == {"9101"}
    assert asked == [["9101", "9102"]]
    # The session still works after a reader's SQL failed (each reads inside a savepoint).
    assert (await session.execute(text("select 1"))).scalar() == 1
    # No ids: nobody is asked.
    assert await booked_here(session, specs, []) == set() and len(asked) == 1


@pytest.mark.integration
async def test_each_project_is_told_after_a_meetings_refresh_in_its_own_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    told: list[tuple[str, datetime]] = []

    def hook(name: str) -> Any:
        async def run(db: AsyncSession, now: datetime) -> None:
            await db.execute(text("select 1"))
            told.append((name, now))

        return run

    specs = [
        project("plain"),
        project("first", meetings_refreshed=hook("first")),
        project("failing", meetings_refreshed=broken),
        project("last", meetings_refreshed=hook("last")),
    ]
    await after_refresh(session_factory, specs, NOW)
    assert told == [("first", NOW), ("last", NOW)]


@pytest.mark.integration
async def test_a_persons_time_zone_comes_from_the_first_project_that_knows(
    session: AsyncSession,
) -> None:
    async def unknown(db: AsyncSession, user_id: uuid.UUID) -> str | None:
        return None

    async def perth(db: AsyncSession, user_id: uuid.UUID) -> str | None:
        return "Australia/Perth" if user_id == JO else None

    async def nonsense(db: AsyncSession, user_id: uuid.UUID) -> str | None:
        return "Not/A_Zone"

    specs = [project("a", person_zone=unknown), project("b", person_zone=broken)]
    assert (await zone_for(session, specs, JO)).key == "Australia/Melbourne"
    specs.append(project("calendar", person_zone=perth))
    assert (await zone_for(session, specs, JO)).key == "Australia/Perth"
    assert (await zone_for(session, specs, uuid.uuid4())).key == "Australia/Melbourne"
    # Nobody signed in, no project, or a name that is no time zone: Contour's own.
    assert (await zone_for(session, specs, None)).key == "Australia/Melbourne"
    assert (await zone_for(session, [], JO)).key == "Australia/Melbourne"
    assert (await zone_for(session, [project("c", person_zone=nonsense)], JO)).key == (
        "Australia/Melbourne"
    )


async def test_the_refresher_tells_after_each_read_and_a_failure_changes_nothing() -> None:
    told: list[datetime] = []

    async def after(now: datetime) -> None:
        told.append(now)
        raise RuntimeError("a project broke")

    refresher = MeetingsRefresher(
        sessions=None,  # type: ignore[arg-type]  # no key, so nothing is read
        hubspot=lambda: None,
        clock=lambda: NOW,
        after=after,
    )
    assert refresher.soon() is True
    await refresher.wait()
    assert told == [NOW]
    # With no hook it is as before.
    plain = MeetingsRefresher(
        sessions=None,  # type: ignore[arg-type]
        hubspot=lambda: None,
        clock=lambda: NOW,
    )
    assert plain.soon() is True
    await plain.wait()
