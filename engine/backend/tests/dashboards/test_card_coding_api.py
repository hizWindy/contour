"""PLAN-V35 T3-5: the Card coding report on the real app and the test database, from Finance's
own tables through core's hook.

- the numbers are Finance's own: each number's and bar's link opens Finance's line list with the
  same filter, and the list gives the same total;
- without the `dashboards.card_coding` tick the report isn't there (404), and it has the whole
  team only;
- the Overview shows the Card coding card only with its tick;
- Do next's row goes only to someone who may open Finance's Card coding page;
- no card line's words, and no card holder, reach Reporting.

Every shop, account and person is made up.
"""

import json
from typing import Any
from urllib.parse import urlsplit

import httpx
import pytest

from core.auth.models import User
from tests.core.auth_world import World, make_platform_admin
from tests.dashboards.test_api import API, BOSS, as_person, person
from tests.finance.card_helpers import CARD, STATEMENT, by_words, code, load_accounts, loaded
from tests.finance.helpers import JPEG, NOW

pytestmark = pytest.mark.integration

REPORT = f"{API}/card_coding"
OCTOBER = (
    "Date,Card Number,Narrative,Amount\n"
    "05/10/2026,4111 1111 1111 1234,SAMPLE TAXI MELBOURNE,20.00\n"
    "06/10/2026,4111 1111 1111 1234,NORTHWIND CAFE CARLTON,30.00\n"
)


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW  # 8 pm on Friday 4 December 2026 in Melbourne
    return await make_platform_admin(world, name=BOSS)


async def the_sample(world: World) -> None:
    """October: 2 lines, the taxi coded to Travel and exported, the cafe coded and left.
    November: 5 lines, the taxi (Travel) and the refund (Tools) coded, a receipt on the cafe."""
    await person(world, "coder", ["finance.card_coding"])
    async with as_person(world, "coder") as browser:
        await load_accounts(browser)
        await loaded(browser, OCTOBER)
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        assert (await browser.post(f"{CARD}/exports", json={"month": "2026-10"})).status_code == 201
        assert (await code(browser, await by_words(browser, "cafe"), "6-1300")).status_code == 200
        await loaded(browser, STATEMENT)
        for words, account in (("taxi melbourne", "6-1200"), ("refund", "6-1400")):
            found = await browser.get(f"{CARD}/lines", params={"q": words, "month": "2026-11"})
            (line,) = found.json()["items"]
            assert (await code(browser, line, account)).status_code == 200
        cafe = await browser.get(f"{CARD}/lines", params={"q": "cafe", "month": "2026-11"})
        url = f"{CARD}/lines/{cafe.json()['items'][0]['id']}/receipt"
        kept = await browser.put(url, files={"file": ("r.jpg", JPEG, "image/jpeg")})
        assert kept.status_code == 200, kept.text


def kpi(body: dict[str, Any], key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(card for card in body["kpis"] if card["key"] == key)
    return found


async def listed(browser: httpx.AsyncClient, link: str) -> dict[str, Any]:
    """Finance's line list as a link from Reporting opens it."""
    parts = urlsplit(link)
    assert parts.path == "/finance/card"
    answer = await browser.get(f"{CARD}/lines", params=httpx.QueryParams(parts.query))
    assert answer.status_code == 200, (link, answer.text)
    found: dict[str, Any] = answer.json()
    return found


async def test_the_reports_numbers_are_finances_own_and_each_link_opens_the_same_lines(
    world: World, boss: User
) -> None:
    await the_sample(world)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get(REPORT)
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["key"], body["title"], body["scopes"]) == (
            "card_coding",
            "Card coding",
            ["team"],
        )
        left, ready, missing, due = (
            kpi(body, key)
            for key in ("lines_to_code", "lines_to_export", "missing_receipts", "export_due")
        )
        assert (left["value_text"], left["status"], left["period"]) == (
            "3 of 5",
            "on_track",
            "November 2026",
        )
        assert (ready["value"], missing["value"], missing["status"]) == ("2", "3", "needs_you")
        assert (due["value_text"], due["note"]) == ("Mon 7 Dec", "Due in 3 days.")
        assert body["answer"]["line"] == (
            "Mostly. November 2026: 3 of 5 lines are left to code. 2 are ready to export. "
            "3 receipts are missing. It is due Mon 7 Dec."
        )
        # Each card's link opens Finance's list with the same filter, and the same total.
        assert (await listed(browser, left["link"]))["total"] == 3
        assert (await listed(browser, ready["link"]))["total"] == 2
        assert (await listed(browser, missing["link"]))["total"] == 3
        assert (await listed(browser, due["link"]))["total"] == 5
        steps, spend = body["charts"]
        assert [(bar["key"], bar["value"]) for bar in steps["bars"]] == [
            ("to_code", "3"),
            ("coded", "2"),
            ("exported", "0"),
        ]
        for bar in steps["bars"]:
            assert (await listed(browser, bar["link"]))["total"] == int(bar["value"])
        # Spend by account: November beside October, coded lines only. The refund is below zero.
        assert (spend["value_label"], spend["previous_label"]) == ("November", "October")
        assert [(bar["key"], bar["value"], bar["previous"]) for bar in spend["bars"]] == [
            ("6-1200", "27.4", "20"),
            ("6-1300", "0", "30"),
            ("6-1400", "-40.15", "0"),
        ]
        travel = await listed(browser, spend["bars"][0]["link"])
        assert (travel["total"], travel["amount_total"]) == (1, "27.40")
        # Do next: October's line that wasn't exported first, then November.
        assert [(row["key"], row["kind"], row["line"]) for row in body["do_next"]] == [
            (
                "card_month:2026-10",
                "card_month",
                "1 ready to export, 2 receipts missing. Was due Fri 6 Nov.",
            ),
            (
                "card_month:2026-11",
                "card_month",
                "3 lines to code, 2 ready to export, 3 receipts missing. Due Mon 7 Dec.",
            ),
        ]
        assert (await listed(browser, body["do_next"][0]["company"]["link"]))["total"] == 2
        assert body["notices"] == [
            "1 earlier month still has lines that aren't exported: October 2026."
        ]
        # No card line's words, and no card holder, reach Reporting.
        for secret in ("SAMPLE TAXI", "NORTHWIND", "1234", "5678", "4111"):
            assert secret not in answer.text, secret


async def test_without_its_tick_the_report_isnt_there(world: World, boss: User) -> None:
    await the_sample(world)
    await person(world, "seller", ["dashboards.sales"])
    await person(world, "reader", ["dashboards.card_coding"])
    async with as_person(world, "coder") as browser:  # Finance's tick isn't Reporting's
        refused = await browser.get(REPORT)
        assert refused.status_code == 403
        assert refused.json()["detail"] == (
            f"You don't have access to Reporting. Ask {BOSS} to turn it on."
        )
    async with as_person(world, "seller") as browser:
        gone = await browser.get(REPORT)
        assert (gone.status_code, gone.json()["code"]) == (404, "dashboard_not_found")
        assert "3 of 5" not in gone.text
        modules = (await browser.get(API)).json()["modules"]
        assert [module["key"] for module in modules] == ["sales"]
        star = await browser.put(f"{API}/star", json={"module": "card_coding"})
        assert star.status_code in (403, 404)
    async with as_person(world, "reader") as browser:
        modules = (await browser.get(API)).json()
        assert [module["key"] for module in modules["modules"]] == ["card_coding"]
        assert modules["opens"] == "card_coding"
        first = modules["modules"][0]
        assert (first["headline_name"], first["headline_value"], first["status"]) == (
            "Lines left to code",
            "3 of 5",
            "on_track",
        )
        body = (await browser.get(REPORT)).json()
        assert kpi(body, "lines_to_code")["value"] == "3"
        # No Finance tick: the numbers, and nothing into a page this person can't open.
        assert body["do_next"] == []
        assert [card["link"] for card in body["kpis"]] == [None, None, None, None]
        assert [chart["key"] for chart in body["charts"]] == [
            "lines_by_status",
            "spend_by_account",
        ]
        for chart in body["charts"]:
            assert chart["bars"] and {bar["link"] for bar in chart["bars"]} == {None}
            assert "Click" not in chart["how_to_read"]
        assert "/finance/card" not in json.dumps(body)
        just_me = await browser.get(REPORT, params={"scope": "me"})
        assert (just_me.status_code, just_me.json()["code"]) == (409, "scope_not_offered")
        assert (await browser.put(f"{API}/star", json={"module": "card_coding"})).status_code == 200
        # And Reporting's tick doesn't open Finance's lines.
        assert (await browser.get(f"{CARD}/lines")).status_code == 403


async def test_the_overview_shows_the_card_coding_card_only_with_its_tick(
    world: World, boss: User
) -> None:
    await the_sample(world)
    await person(world, "both", ["dashboards.overview", "dashboards.card_coding"])
    await person(
        world, "does", ["dashboards.overview", "dashboards.card_coding", "finance.card_coding"]
    )
    await person(world, "other", ["dashboards.overview", "dashboards.sales"])
    async with as_person(world, "both") as browser:
        mine = (await browser.get(f"{API}/overview")).json()
    assert [(card["module"], card["key"]) for card in mine["kpis"]] == [
        ("card_coding", "lines_to_code")
    ]
    card = mine["kpis"][0]
    assert (card["value_text"], card["status"], card["headline"]) == ("3 of 5", "on_track", True)
    assert card["why"].startswith("Mostly. November 2026: 3 of 5 lines are left to code.")
    # No Finance tick: the card opens nothing, and there is no month's row.
    assert card["link"] is None and "/finance/card" not in json.dumps(mine)
    assert mine["do_next"] == []
    async with as_person(world, "does") as browser:
        theirs = (await browser.get(f"{API}/overview")).json()
    assert [(row["module"], row["kind"]) for row in theirs["do_next"]] == [
        ("card_coding", "card_month")
    ]
    assert theirs["do_next"][0]["company"]["link"] == "/finance/card?month=2026-10"
    assert theirs["kpis"][0]["link"] == "/finance/card?month=2026-11&status=to_code"
    async with as_person(world, "other") as browser:
        without = (await browser.get(f"{API}/overview")).json()
        modules = (await browser.get(API)).json()["modules"]
    assert "card_coding" not in [card["module"] for card in without["kpis"]]
    assert "Card coding" not in without["answer"]["line"]
    assert [module["key"] for module in modules] == ["overview", "sales"]


async def test_with_no_statement_the_report_says_so(world: World, boss: User) -> None:
    async with as_person(world, "alkhair") as browser:
        body = (await browser.get(REPORT)).json()
    assert body["answer"] == {
        "verdict": None,
        "line": "No card statement is loaded yet. Load one in Finance, under Card coding.",
    }
    assert body["status"] is None and body["do_next"] == [] and body["notices"] == []
