"""The team's work in the big made-up database (PLAN-V41 T1-5, `perf_seed.fill_work`), made small
on the test database: the same numbers each time, working hours only, nobody's real details, and
weekly reports whose numbers are the ones the app counts itself."""

import re
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from typing import Any

import psycopg
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.helper_models import WeeklyReport
from apps.companies.weekly_week import Week, count_week
from core.auth.models import User
from core.bd_counts import MELBOURNE
from core.config import get_settings
from core.hubspot.sync import last_good
from tests.e2e import perf_seed

pytestmark = pytest.mark.integration

PEOPLE, COMPANIES, WEEKS = 3, 30, 4
# Every text column a person's own email or phone number could be in.
WORDS = (
    "SELECT name || coalesce(phone, '') || coalesce(mobile, '') || coalesce(email, '') "
    "FROM core.hubspot_contacts",
    "SELECT name || coalesce(phone, '') FROM core.hubspot_companies",
    "SELECT coalesce(title, '') || ' ' || coalesce(note, '') FROM core.hubspot_calls",
    "SELECT title || ' ' || coalesce(notes, '') FROM core.hubspot_meetings",
    "SELECT text || ' ' || coalesce(person_name, '') FROM companies.call_notes",
    "SELECT name || ' ' || coalesce(next_step, '') FROM core.hubspot_deals",
)
PHONE = re.compile(r"\+?\d[\d ()-]{7,}\d")


@pytest.fixture
def fill_work() -> Callable[[], str]:
    """Fills the test database, over a connection of its own as the seed does."""

    def fill() -> str:
        settings = get_settings()
        with psycopg.connect(
            perf_seed._conninfo(settings.postgres_db), autocommit=True
        ) as connection:
            return perf_seed.fill_work(connection, people=PEOPLE, companies=COMPANIES, weeks=WEEKS)

    return fill


async def rows(session: AsyncSession, query: str) -> list[Any]:
    return list((await session.execute(text(query))).all())


async def test_it_makes_the_same_work_each_time(
    session: AsyncSession, fill_work: Callable[[], str]
) -> None:
    made = "SELECT hubspot_id, outcome, note FROM core.hubspot_calls"
    first = fill_work()
    before = set(await rows(session, made))
    await session.rollback()

    again = fill_work()
    after = set(await rows(session, made))
    # The first fill's rows went, and the same ones came. A call of today may have happened since.
    assert before <= after and len(after) - len(before) <= 2
    said = [
        re.fullmatch(
            r"3 people with 4 weeks of work: (\d+) calls, (\d+) meetings, 6 deals and 12 weekly "
            r"reports\.",
            line,
        )
        for line in (first, again)
    ]
    assert said[0] is not None and said[1] is not None, (first, again)
    assert int(said[0][1]) == len(before) and said[0][2] == said[1][2]
    # 26 calls a person for each of 20 working days, and today's so far.
    assert 3 * 26 * 20 <= len(before) <= 3 * 26 * 21
    assert int(said[0][2]) > 3 * 2 * 20  # the meetings to come as well
    found = await rows(
        session,
        "SELECT count(*) FILTER (WHERE starts_at > now()), count(*) FILTER (WHERE notes IS NULL), "
        "count(DISTINCT owner_id) FROM core.hubspot_meetings",
    )
    to_come, without_notes, owners = found[0]
    assert to_come > 0 and without_notes >= to_come and owners == PEOPLE


async def test_our_last_copy_of_hubspot_is_this_morning_s(
    session: AsyncSession, fill_work: Callable[[], str]
) -> None:
    fill_work()
    copied = await last_good(session)
    assert copied is not None and copied.finished_at is not None
    # Yesterday's until 6:08 am. 25 hours: the day the clocks go back.
    assert timedelta(0) <= datetime.now(UTC) - copied.finished_at <= timedelta(hours=25)


async def test_calls_are_in_working_hours_and_go_to_a_person_s_own_companies(
    session: AsyncSession, fill_work: Callable[[], str]
) -> None:
    fill_work()
    made = await rows(
        session,
        "SELECT call.called_at, call.owner_id, company.owner_id, contact.hubspot_company_id, "
        "call.hubspot_company_id FROM core.hubspot_calls AS call "
        "JOIN core.hubspot_companies AS company ON company.hubspot_id = call.hubspot_company_id "
        "JOIN core.hubspot_contacts AS contact ON contact.hubspot_id = call.hubspot_contact_id",
    )
    assert len(made) >= 3 * 26 * 20  # every call has its company and its person
    now = datetime.now(UTC)
    for called_at, caller, company_owner, contact_company, company in made:
        when = called_at.astimezone(MELBOURNE)
        assert called_at <= now and when.weekday() < 5 and time(9) <= when.time() < time(17)
        assert caller == company_owner and contact_company == company


async def test_nobody_s_real_details_are_in_it(
    session: AsyncSession, fill_work: Callable[[], str]
) -> None:
    fill_work()
    for query in WORDS:
        found = [str(row[0]) for row in await rows(session, query)]
        assert found, query
        for words in found:
            assert "@" not in words and not PHONE.search(words), (query, words)
    people = (await session.scalars(select(User))).all()
    assert len(people) == PEOPLE
    assert all(user.email.endswith("@example.test") for user in people)
    assert all(user.name.startswith("Sample Rep ") and user.hubspot_owner_id for user in people)
    names = [row[0] for row in await rows(session, "SELECT name FROM core.hubspot_companies")]
    assert len(names) == COMPANIES and all(name.startswith("Sample Client ") for name in names)


async def test_a_weekly_report_s_numbers_are_the_ones_the_app_counts(
    session: AsyncSession, fill_work: Callable[[], str]
) -> None:
    fill_work()
    now = datetime.now(UTC)
    this_week = Week.of(now)
    people = {user.id: user for user in (await session.scalars(select(User))).all()}
    reports = (await session.scalars(select(WeeklyReport))).all()
    assert len(reports) == PEOPLE * WEEKS
    counted = {"calls": 0, "first_meetings": 0, "pre_reads_sent": 0, "deals_moved": 0}
    for report in reports:
        week = Week(report.week_start)
        assert week.start < this_week.start and report.status == "sent"
        assert report.sent_at is not None and week.starts_at < report.sent_at < week.ends_at
        numbers = (await count_week(session, people[report.user_id], week, now)).as_json()
        assert report.numbers == numbers, (people[report.user_id].name, week)
        for key, number in numbers.items():
            counted[key] += number
    assert all(counted.values()), counted  # each number has something to count
