"""The hooks that join Calendar to the other projects (PLAN-V35 T6-6 to T6-8), so nobody imports
it: `booked_here` (Meetings' "Booked here" mark), `bookings` (the bookings by person and days,
PLAN-V41 T2-1), `meetings_refreshed` (after each read of HubSpot's meetings), `meeting_went` (how a
booked meeting went, PLAN-V41 T3-3) and `person_zone` (a person's own time zone). A hook that fails
is left out, and nothing else changes.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.apps import AppSpec
from core.booked_meetings import (
    BookingRow,
    BookingsAsk,
    MeetingWent,
    after_refresh,
    booked_here,
    follow_up_subject,
    held_words,
    read_bookings,
    tell_went,
)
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


def a_row(number: int, starts_at: datetime) -> BookingRow:
    return BookingRow(
        id=uuid.UUID(int=number),
        user_id=JO,
        what="booked",
        title="Northwind and Contour",
        starts_at=starts_at,
        ends_at=starts_at + timedelta(hours=1),
        place_kind="online",
        place=None,
        online_with="teams",
        company_id="101",
        company_name="Northwind",
        contact_id=None,
        contact_name=None,
        deal_id=None,
        hubspot_meeting_id=None,
        hubspot_done=False,
        form_id=None,
        follow_up="none",
        about="Made-up words for our own people",
        join_url="https://teams.microsoft.com/l/sample",
    )


@pytest.mark.integration
async def test_bookings_come_from_every_project_the_soonest_first_without_a_broken_one(
    session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    asked: list[BookingsAsk] = []
    later, sooner = a_row(1, NOW + timedelta(days=1)), a_row(2, NOW)

    async def calendar(db: AsyncSession, ask: BookingsAsk) -> list[BookingRow]:
        asked.append(ask)
        await db.execute(text("select 1"))
        return [later, sooner]

    async def bad_sql(db: AsyncSession, ask: BookingsAsk) -> list[BookingRow]:
        await db.execute(text("select * from no_such_table"))
        return []

    specs = [
        project("plain"),
        project("failing", bookings=broken),
        project("bad", bookings=bad_sql),
        project("calendar", bookings=calendar),
    ]
    ask = BookingsAsk(windows=[(NOW, NOW + timedelta(days=7))], user_ids=[JO])
    assert await read_bookings(session, specs, ask) == [sooner, later]
    assert asked == [ask]
    # The session still works after a reader's SQL failed, and the log has its kind only.
    assert (await session.execute(text("select 1"))).scalar() == 1
    failed = [line for line in caplog.records if line.message == "read_bookings_failed"]
    assert [getattr(line, "app", None) for line in failed] == ["failing", "bad"]
    # Nothing asked for: nobody is asked.
    assert await read_bookings(session, specs, BookingsAsk(user_ids=[JO])) == []
    assert asked == [ask]
    # What is for one person, or for our own people, never lands in a log by itself.
    assert "teams.microsoft.com" not in repr(sooner) and "our own people" not in repr(sooner)


@pytest.mark.integration
async def test_each_project_is_told_after_a_meetings_refresh_in_its_own_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    the_app = FastAPI()
    told: list[tuple[str, datetime]] = []

    def hook(name: str) -> Any:
        async def run(app: FastAPI, db: AsyncSession, now: datetime) -> None:
            assert app is the_app
            await db.execute(text("select 1"))
            told.append((name, now))

        return run

    specs = [
        project("plain"),
        project("first", meetings_refreshed=hook("first")),
        project("failing", meetings_refreshed=broken),
        project("last", meetings_refreshed=hook("last")),
    ]
    await after_refresh(the_app, session_factory, specs, NOW)
    assert told == [("first", NOW), ("last", NOW)]


def a_meeting_that_was_held() -> MeetingWent:
    return MeetingWent(
        booking_id=uuid.UUID(int=7),
        user_id=JO,
        went="held",
        title="Northwind and Contour",
        starts_at=NOW,
        ends_at=NOW + timedelta(hours=1),
        company_id="101",
        company_name="Northwind",
        contact_id=None,
        contact_name=None,
        hubspot_meeting_id="9101",
        notes="I'll send the plan",
        next_step="A site walk",
    )


def test_each_project_is_told_how_a_meeting_went_and_a_broken_one_stops_nobody(
    caplog: pytest.LogCaptureFixture,
) -> None:
    app, went = FastAPI(), a_meeting_that_was_held()
    told: list[tuple[str, FastAPI, MeetingWent]] = []

    def hook(name: str) -> Any:
        return lambda app, went: told.append((name, app, went))

    def bad(app: FastAPI, went: MeetingWent) -> None:
        raise RuntimeError(went.notes)

    tell_went(
        app,
        [
            project("plain"),
            project("first", meeting_went=hook("first")),
            project("failing", meeting_went=bad),
            project("last", meeting_went=hook("last")),
        ],
        went,
    )
    assert told == [("first", app, went), ("last", app, went)]
    (failed,) = [line for line in caplog.records if line.message == "meeting_went_hook_failed"]
    assert (getattr(failed, "app", None), getattr(failed, "error", None)) == (
        "failing",
        "RuntimeError",
    )
    # What a person wrote never lands in a log by itself.
    for words in ("I'll send the plan", "A site walk"):
        assert words not in repr(went) and words not in str(vars(failed))


@pytest.mark.parametrize(
    ("note", "words"),
    [
        ("Meeting held: Northwind and Contour (Tue 5 Jan).\n\nI'll ring.", "I'll ring."),
        ("Meeting held: x\n\nOne.\nTwo.\nNext step: y", "One.\nTwo.\nNext step: y"),
        ("Meeting held: x", ""),  # nothing was written
        ("No-show: Northwind and Contour (Tue 5 Jan).\n\nI'll ring.", None),
        ("I'll ring.", None),  # not a note "How did it go?" left
        ("", None),
    ],
)
def test_a_persons_own_words_come_back_from_the_note_of_a_held_meeting_only(
    note: str, words: str | None
) -> None:
    assert held_words(note) == words


def test_a_bookings_answer_has_one_write() -> None:
    assert follow_up_subject(uuid.UUID(int=7)) == (
        "booking:00000000-0000-0000-0000-000000000007:follow_up"
    )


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
