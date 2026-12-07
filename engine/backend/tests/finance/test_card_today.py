"""PLAN-V35 T3-5 (backend): the card statement on Today, and what Finance tells Reporting.

- "Card statement: 37 lines to code, due Tue" shows for someone who codes the card statement,
  from the 1st working day of the month after until every line is exported: never before, never
  for a Viewer, and never without the tick;
- once every line is coded it says how many to export; past its due day it says "was due";
- "load November's" shows when last month has no statement, only where a statement was loaded
  before;
- Finance's facts for the report: counts, cents and accounts, never a line's words.

Every shop, account and person is made up.
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest

from apps.finance import dashboard_facts, today
from apps.finance.app import APP
from apps.finance.statement_store import Stats
from core import today_items
from core.auth.features import effective_features
from core.auth.models import User
from core.dashboard_facts import CardMonthFact, CardSpendFact
from core.today_items import TodayAsk, TodayItemOut
from tests.core.auth_world import World, make_platform_admin
from tests.finance.card_helpers import (
    CARD,
    LINES,
    STATEMENT,
    TICK,
    code,
    lines,
    load_accounts,
    loaded,
)
from tests.finance.helpers import NOW, as_person, person

pytestmark = pytest.mark.integration

NOVEMBER = date(2026, 11, 1)
OCTOBER_FILE = "Date,Narrative,Amount\n05/10/2026,SAMPLE TAXI MELBOURNE,20.00\n"


def at(day: int, month: int = 12, year: int = 2026) -> datetime:
    """Midday in Melbourne on that day."""
    return datetime(year, month, day, 1, 0, tzinfo=UTC)


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


async def items_of(world: World, user: User | None, now: datetime = NOW) -> list[TodayItemOut]:
    ticks = effective_features(user.role, user.features) if user is not None else []
    ask = TodayAsk(user=user, now=now, may=lambda tick: user is None or tick in ticks)
    async with world.factory() as db:
        return await today_items.gather(db, [APP], ask)


def stats(to_code: int = 37, coded: int = 83, exported: int = 0, missing: int = 5) -> Stats:
    return Stats(
        lines=to_code + coded + exported,
        to_code=to_code,
        coded=coded,
        exported=exported,
        missing_receipts=missing,
        statements=1,
    )


# --- The item's words and dates (no database) -----------------------------------------------------


@pytest.mark.parametrize(
    ("day", "words"),
    [
        (date(2026, 12, 1), "due Mon"),  # 6 days off: the weekday says it
        (date(2026, 12, 4), "due Mon"),
        (date(2026, 12, 7), "due today"),
        (date(2026, 12, 8), "was due 7 Dec"),
        (date(2026, 11, 30), "due 7 Dec"),  # a week off: the date
    ],
)
def test_the_due_day_is_said_by_its_weekday_when_it_is_near(day: date, words: str) -> None:
    assert today.due_words(date(2026, 12, 7), day) == words


def test_the_item_shows_from_the_first_working_day_until_every_line_is_exported() -> None:
    # November's statement opens on Tuesday 1 December and is due on Monday 7 December.
    assert today.card_item(NOVEMBER, stats(), date(2026, 11, 30), 5) is None  # not yet
    first = today.card_item(NOVEMBER, stats(), date(2026, 12, 1), 5)
    assert first is not None
    assert first.title == "Card statement: 37 lines to code, due Mon"
    assert first.line == "November 2026. 83 coded and ready to export. 5 receipts missing."
    assert (first.key, first.kind, first.place) == (
        "card_statement:2026-11",
        "card_statement",
        "waiting",
    )
    assert first.link == "/finance/card?month=2026-11&status=to_code"
    # One statement is one thing: the title says the number, so there is no count beside it
    # (the website would say a count first: "37 Card statement: 37 lines to code").
    assert (first.count, first.button, first.needs, first.weight) == (
        None,
        "Code",
        ("finance.card_coding",),
        50,
    )
    assert first.due_at is not None and first.due_at.isoformat() == "2026-12-07T17:00:00+11:00"
    late = today.card_item(NOVEMBER, stats(), date(2026, 12, 9), 5)
    assert late is not None and late.title == "Card statement: 37 lines to code, was due 7 Dec"
    assert late.weight == 75
    # A weekend start: August 2026 begins on a Saturday, so July's opens on Monday 3 August.
    july = date(2026, 7, 1)
    assert today.card_item(july, stats(), date(2026, 8, 2), 5) is None
    assert today.card_item(july, stats(), date(2026, 8, 3), 5) is not None
    # Every line exported: closed, whatever the day.
    assert today.card_item(NOVEMBER, stats(0, 0, 120, 3), date(2026, 12, 9), 5) is None


def test_once_every_line_is_coded_it_asks_for_the_export() -> None:
    found = today.card_item(NOVEMBER, stats(0, 120, 0, 0), date(2026, 12, 4), 5)
    assert found is not None
    assert found.title == "Card statement: 120 lines to export, due Mon"
    assert found.line == "November 2026. Every line is coded."
    assert (found.link, found.button, found.count) == (
        "/finance/card?month=2026-11&status=coded",
        "Export",
        None,
    )
    one = today.card_item(NOVEMBER, stats(1, 0, 0, 1), date(2026, 12, 4), 3)
    assert one is not None and one.title == "Card statement: 1 line to code, was due 3 Dec"
    assert one.line == "November 2026. 1 receipt missing."


def test_a_month_with_no_statement_asks_for_the_load() -> None:
    found = today.card_item(NOVEMBER, None, date(2026, 12, 4), 5)
    assert found is not None
    assert found.title == "Card statement: load November's, due Mon"
    assert (found.line, found.link, found.button, found.count) == (
        "November 2026 has no card statement yet.",
        "/finance/card?month=2026-11",
        "Load",
        None,
    )


# --- Through Today's hook -------------------------------------------------------------------------


async def test_someone_who_codes_the_card_sees_the_statement_on_today(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo", TICK)
    lee = await person(world, "lee", ["finance.approve"])
    vee = await person(world, "vee", TICK, role="viewer")
    assert await items_of(world, jo) == []  # nobody codes the card here yet: never asked
    async with as_person(world, "jo") as browser:
        await load_accounts(browser)
        await loaded(browser)
        (item,) = await items_of(world, jo)
        assert (item.id, item.app, item.kind, item.place) == (
            "finance:card_statement:2026-11",
            "finance",
            "card_statement",
            "waiting",
        )
        assert item.title == "Card statement: 5 lines to code, due Mon"
        assert item.line == "November 2026. 4 receipts missing."
        assert (item.link, item.count, item.button) == (
            "/finance/card?month=2026-11&status=to_code",
            None,
            "Code",
        )
        # The link opens the same lines in Finance.
        assert (await lines(browser, month="2026-11", status="to_code"))["total"] == 5
        # Nobody without the tick, and not a Viewer, who couldn't code them.
        assert await items_of(world, lee) == []
        assert await items_of(world, vee) == []
        assert await items_of(world, None) == []  # sign-in is off: nobody is "me"
        # Through the route Home uses, too.
        mine = (await browser.get("/api/v1/today/items")).json()
        assert [found["id"] for found in mine["items"]] == ["finance:card_statement:2026-11"]
        # Coded: it asks for the export. Exported: it goes.
        for found in (await lines(browser, month="2026-11"))["items"]:
            assert (await code(browser, found, "6-1200")).status_code == 200
        (item,) = await items_of(world, jo)
        assert item.title == "Card statement: 5 lines to export, due Mon"
        assert item.link == "/finance/card?month=2026-11&status=coded"
        assert (await browser.post(f"{CARD}/exports", json={"month": "2026-11"})).status_code == 201
        assert await items_of(world, jo) == []
    assert "SAMPLE TAXI" not in str(item)  # never a card line's words


async def test_the_oldest_open_month_comes_first_and_the_due_day_follows_the_setting(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await loaded(browser, OCTOBER_FILE)
        await loaded(browser)
    (item,) = await items_of(world, jo)  # one item, for October: the 5th working day of November
    assert item.title == "Card statement: 1 line to code, was due 6 Nov"
    assert item.id == "finance:card_statement:2026-10" and item.weight == 75
    async with as_person(world, "alkhair") as browser:
        saved = await browser.patch(
            "/api/v1/settings", json={"values": {"card_export_working_day": 10}}
        )
        assert saved.status_code == 200, saved.text
    (item,) = await items_of(world, jo)
    assert item.title == "Card statement: 1 line to code, was due 13 Nov"


async def test_last_months_statement_is_asked_for_only_where_one_was_loaded_before(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await load_accounts(browser)
        await loaded(browser, OCTOBER_FILE)
        (line,) = (await lines(browser, month="2026-10"))["items"]
        assert (await code(browser, line, "6-1200")).status_code == 200
        assert (await browser.post(f"{CARD}/exports", json={"month": "2026-10"})).status_code == 201
        # October is closed; it is December, and November has no statement.
        (item,) = await items_of(world, jo)
        assert item.title == "Card statement: load November's, due Mon"
        assert (item.link, item.button) == ("/finance/card?month=2026-11", "Load")
        assert await items_of(world, jo, at(30, 11)) == []  # 30 November: October is closed
        # Friday 1 January 2027 is January's 1st working day (holidays aren't known): December's
        # is asked for from then, due on the 5th working day, Thursday 7 January.
        (january,) = await items_of(world, jo, at(1, 1, 2027))
        assert january.title == "Card statement: load December's, due Thu"
        (still,) = await items_of(world, jo, at(31, 12))  # the day before: still November's
        assert still.title == "Card statement: load November's, was due 7 Dec"
        await loaded(browser)  # November's is loaded: now it is lines to code
        (item,) = await items_of(world, jo)
        assert item.title == "Card statement: 5 lines to code, due Mon"


# --- What Finance tells Reporting -----------------------------------------------------------------


async def test_finance_tells_reporting_counts_cents_and_accounts_only(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with world.factory() as db:
        assert (await dashboard_facts.card(db, NOW)).months == ()
    async with as_person(world, "jo") as browser:
        await load_accounts(browser)
        await loaded(browser, OCTOBER_FILE)
        (line,) = (await lines(browser, month="2026-10"))["items"]
        assert (await code(browser, line, "6-1200")).status_code == 200
        await loaded(browser)
        found = (await lines(browser, month="2026-11"))["items"]
        assert (await code(browser, found[0], "6-1200")).status_code == 200  # the taxi
        assert (await code(browser, found[3], "6-1400")).status_code == 200  # the refund
    async with world.factory() as db:
        facts = await dashboard_facts.card(db, NOW)
    assert facts.today == date(2026, 12, 4)
    assert facts.months == (
        CardMonthFact(NOVEMBER, lines=LINES, to_code=3, coded=2, exported=0, missing_receipts=4),
        CardMonthFact(
            date(2026, 10, 1), lines=1, to_code=0, coded=1, exported=0, missing_receipts=1
        ),
    )
    assert facts.spend == (
        CardSpendFact(date(2026, 10, 1), "6-1200", "Travel", 2000, 1),
        CardSpendFact(NOVEMBER, "6-1200", "Travel", 2740, 1),
        CardSpendFact(NOVEMBER, "6-1400", "Tools and materials", -4015, 1),
    )
    said: Any = repr(facts)
    for secret in ("SAMPLE", "NORTHWIND", "1234", "4111"):
        assert secret not in said, secret
    assert APP.dashboard_facts is not None and APP.dashboard_facts.card is dashboard_facts.card
    assert STATEMENT.count("\n") == LINES + 1
