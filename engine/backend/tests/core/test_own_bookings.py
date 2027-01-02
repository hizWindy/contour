"""A person's own booked meetings, as a hook (PLAN-V35 T6-4), as pure code: made-up projects,
no database, no Outlook.

- With no project that books meetings loaded, both asks answer None.
- The first loaded project with the hook answers, with the settings, the person and the company
  it was asked about, inside a savepoint.
- A reader that raises is left out with one log line (the project's name and the error's type
  only): `can_book` says it couldn't be read, in plain words, and `upcoming` gives None.
- `upcoming` never gives more than the limit.
- The hook lives in core and names no project, and no project imports Calendar or is imported
  by it: the hooks are the only join.
- Free times and a booking (PLAN-V38 T6-5) are optional parts: a hook without them answers None,
  and one that raises is rolled back and logged by its kind only, with plain words back.
- The asker says how many free times it wants (PLAN-V41 T2-10), and it is passed on as it is.

Made-up names only (Northwind, Jo Sample).
"""

import logging
import re
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import APIRouter
from sqlalchemy.ext.asyncio import AsyncSession

from core import own_bookings
from core.apps import AppSpec
from core.config import Settings
from core.own_bookings import (
    BOOK_FAILED_WORDS,
    FAILED_WORDS,
    BookAsk,
    Booked,
    CanBook,
    FreeTimes,
    OwnBooking,
    OwnBookings,
    book,
    can_book,
    desk_of,
    free_times,
    upcoming,
)
from tests.core.test_safe_deploys import FORBIDDEN, SETTING_NAMES
from tests.core.test_today_items import Savepoints, session

NOW = datetime(2026, 12, 7, 1, 0, tzinfo=UTC)  # noon on Monday 7 Dec 2026 in Melbourne
JO = uuid.UUID("00000000-0000-0000-0000-0000000000a1")
SETTINGS = Settings(_env_file=None)
BACKEND = Path(__file__).resolve().parents[2]


def booking(number: int, company_id: str | None = "201") -> OwnBooking:
    starts = NOW + timedelta(days=number)
    return OwnBooking(
        id=uuid.UUID(int=number),
        title="Northwind and Contour",
        starts_at=starts,
        ends_at=starts + timedelta(hours=1),
        time_zone="Australia/Melbourne",
        when_label=f"Day {number}",
        place_kind="their_office",
        place=None,
        company_id=company_id,
        company_name="Northwind",
        contact_id="301",
        contact_name="Jo Sample",
    )


def project(name: str, hook: OwnBookings | None = None) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        own_bookings=hook,
    )


class Desk:
    """A made-up Calendar: it keeps what it was asked, and answers from a list."""

    def __init__(self, state: CanBook, rows: Sequence[OwnBooking] = ()) -> None:
        self.state, self.rows = state, list(rows)
        self.asked: list[tuple[Any, ...]] = []

    async def can_book(self, db: Any, settings: Settings, user_id: uuid.UUID) -> CanBook:
        self.asked.append(("can_book", settings, user_id))
        return self.state

    async def upcoming(
        self, db: Any, user_id: uuid.UUID, now: datetime, company_id: str | None, limit: int
    ) -> list[OwnBooking]:
        self.asked.append(("upcoming", user_id, now, company_id, limit))
        return [row for row in self.rows if company_id is None or row.company_id == company_id]

    def hook(self) -> OwnBookings:
        return OwnBookings(can_book=self.can_book, upcoming=self.upcoming)


async def broken(*_: Any) -> Any:
    raise RuntimeError("Northwind and jo@example.test must never reach a log")


async def test_with_no_project_that_books_meetings_there_is_nothing_to_ask() -> None:
    points = Savepoints()
    specs = [project("plain"), project("other")]
    assert desk_of(specs) is None
    assert await can_book(session(points), specs, SETTINGS, JO) is None
    assert await upcoming(session(points), specs, JO, NOW, limit=5) is None
    assert points.began == 0
    # A stand-in that isn't a whole AppSpec, or a hook of the wrong kind, adds nothing.
    odd = cast(Sequence[AppSpec], [SimpleNamespace(jobs=()), SimpleNamespace(own_bookings="x")])
    assert desk_of(odd) is None


async def test_the_first_project_with_the_hook_answers_inside_a_savepoint() -> None:
    first = Desk(CanBook("not_connected", "Connect your Outlook calendar first."), [booking(1)])
    second = Desk(CanBook("connected"), [booking(2)])
    specs = [project("plain"), project("calendar", first.hook()), project("late", second.hook())]
    points = Savepoints()
    able = await can_book(session(points), specs, SETTINGS, JO)
    assert able == CanBook("not_connected", "Connect your Outlook calendar first.")
    found = await upcoming(session(points), specs, JO, NOW, company_id="201", limit=5)
    assert found == [booking(1)]
    assert first.asked == [("can_book", SETTINGS, JO), ("upcoming", JO, NOW, "201", 5)]
    assert second.asked == []
    assert (points.began, points.undone) == (2, 0)


async def test_upcoming_asks_for_one_company_or_all_and_never_gives_more_than_the_limit() -> None:
    desk = Desk(CanBook("connected"), [booking(1), booking(2, "202"), booking(3), booking(4)])
    specs = [project("calendar", desk.hook())]
    assert await upcoming(session(), specs, JO, NOW, limit=2) == [booking(1), booking(2, "202")]
    theirs = await upcoming(session(), specs, JO, NOW, company_id="202", limit=5)
    assert theirs == [booking(2, "202")]
    assert await upcoming(session(), specs, JO, NOW, company_id="999", limit=5) == []
    assert [asked[3] for asked in desk.asked] == [None, "202", "999"]


async def test_a_reader_that_fails_is_logged_by_its_kind_only_and_nothing_raises(
    caplog: pytest.LogCaptureFixture,
) -> None:
    specs = [project("calendar", OwnBookings(can_book=broken, upcoming=broken))]
    points = Savepoints()
    with caplog.at_level(logging.WARNING, logger="core.own_bookings"):
        able = await can_book(session(points), specs, SETTINGS, JO)
        found = await upcoming(session(points), specs, JO, NOW, limit=5)
    assert able == CanBook("failed", FAILED_WORDS)
    assert found is None
    assert (points.began, points.undone) == (2, 2)  # each read was undone on its own
    records = [record for record in caplog.records if record.message == "own_bookings_failed"]
    assert len(records) == 2
    for record in records:
        assert (record.__dict__["app"], record.__dict__["error"]) == ("calendar", "RuntimeError")
    assert "Northwind" not in caplog.text and "jo@example.test" not in caplog.text


class Rollbacks:
    """A session that only counts its rollbacks."""

    def __init__(self) -> None:
        self.rolled_back = 0

    async def rollback(self) -> None:
        self.rolled_back += 1


ASK = BookAsk(
    send_key="strategy-action:a1",
    source_ref="strategy-action:a1",
    title="Northwind and Contour: Site walk",
    starts_at=NOW + timedelta(days=1),
    ends_at=NOW + timedelta(days=1, hours=1),
    place_kind="their_office",
    place=None,
    company_id="201",
    contact_id="301",
    deal_id=None,
)


async def test_free_times_and_a_booking_are_optional_and_a_failure_says_so_in_plain_words(
    caplog: pytest.LogCaptureFixture,
) -> None:
    rows = Rollbacks()
    db = cast(AsyncSession, rows)
    without = [project("calendar", Desk(CanBook("connected")).hook())]
    for specs in ([project("plain")], without):  # nothing books, or no free times and no booking
        assert (
            await free_times(db, specs, None, SETTINGS, JO, NOW, minutes=60, place_kind="online")
            is None
        )
        assert await book(db, specs, None, SETTINGS, JO, NOW, ASK) is None
    failing = OwnBookings(can_book=broken, upcoming=broken, free_times=broken, book=broken)
    with caplog.at_level(logging.WARNING, logger="core.own_bookings"):
        found = await free_times(
            db,
            [project("calendar", failing)],
            None,
            SETTINGS,
            JO,
            NOW,
            minutes=45,
            place_kind="online",
        )
        made = await book(db, [project("calendar", failing)], None, SETTINGS, JO, NOW, ASK)
    assert found == FreeTimes("failed", FAILED_WORDS, "Australia/Melbourne", 45)
    assert made == Booked(
        False,
        status=503,
        code="calendar_failed",
        title="Calendar didn't answer",
        words=BOOK_FAILED_WORDS,
    )
    assert rows.rolled_back == 2  # nothing half done is kept
    records = [record for record in caplog.records if record.message == "own_bookings_failed"]
    assert [(record.__dict__["app"], record.__dict__["error"]) for record in records] == [
        ("calendar", "RuntimeError"),
        ("calendar", "RuntimeError"),
    ]
    assert "Northwind" not in caplog.text and "jo@example.test" not in caplog.text


async def test_how_many_free_times_is_the_askers_to_say() -> None:
    """PLAN-V41 T2-10: one for each of several meetings. Left out, Calendar gives its best 3."""
    asked: list[tuple[Any, ...]] = []

    async def reader(*args: Any) -> FreeTimes:
        asked.append(args[3:])  # after the session, the app and the settings
        return FreeTimes("connected", None, "Australia/Melbourne", 60)

    desk = Desk(CanBook("connected"))
    hook = OwnBookings(can_book=desk.can_book, upcoming=desk.upcoming, free_times=reader)
    specs, db = [project("calendar", hook)], cast(AsyncSession, Rollbacks())
    place = "their_office"
    await free_times(db, specs, None, SETTINGS, JO, NOW, minutes=60, place_kind=place)
    await free_times(db, specs, None, SETTINGS, JO, NOW, minutes=60, place_kind=place, most=5)
    assert asked == [(JO, NOW, 60, place, None), (JO, NOW, 60, place, 5)]


def test_the_words_are_plain() -> None:
    assert FAILED_WORDS == "Calendar couldn't be read just now. Try again in a moment."
    assert BOOK_FAILED_WORDS == "Calendar couldn't book it just now. Try again in a moment."
    for words in (FAILED_WORDS, BOOK_FAILED_WORDS):
        assert not FORBIDDEN.search(words) and not SETTING_NAMES.search(words)


IMPORTS = re.compile(r"^\s*(?:from|import)\s+apps\.(\w+)", re.MULTILINE)


def imported_projects(folder: Path) -> set[str]:
    """The projects the code in this folder imports."""
    found: set[str] = set()
    for path in folder.rglob("*.py"):
        found.update(IMPORTS.findall(path.read_text(encoding="utf-8")))
    return found


def test_the_hook_is_in_core_and_calendar_and_companies_never_import_each_other() -> None:
    """Core never imports from apps, and the Assistant (Companies) reaches Calendar only through
    this hook: neither project's code names the other."""
    source = own_bookings.__file__
    assert source is not None
    text = Path(source).read_text(encoding="utf-8")
    assert "from apps" not in text and "import apps" not in text
    assert "calendar" not in imported_projects(BACKEND / "apps" / "companies")
    assert imported_projects(BACKEND / "apps" / "calendar") == {"calendar"}
    assert imported_projects(BACKEND / "core") == set()
