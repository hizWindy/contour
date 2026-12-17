"""PLAN-V35 T2-5: the Claims dashboard on the real app and the test database, from Finance's
own tables through core's hook.

- the numbers are the hand-worked ones (`claims_samples.py`), and each number's and bar's link
  opens Finance's list with the same filter: the list gives the same total;
- without the `dashboards.claims` tick it is refused as any other module; it has the whole team
  only;
- the Overview shows the Claims card only with its tick, and an admin sees four modules;
- Do next goes only to someone who may approve that claim: never to its own person, a Viewer,
  or someone without the Approve claims tick;
- no words a person typed, and no receipt, reach Reporting.

Every name is made up.
"""

import uuid
from datetime import timedelta
from decimal import Decimal as D
from typing import Any
from urllib.parse import parse_qsl, urlsplit

import httpx
import pytest

from apps.dashboards import claims as claims_board
from apps.finance import category_store, links
from apps.finance.tables import Claim, Receipt
from core.auth.models import User
from core.dashboard_facts import ClaimFact
from tests.core.auth_world import World, make_platform_admin
from tests.dashboards import claims_samples as sample
from tests.dashboards.test_api import API, BOSS, as_person, person

pytestmark = pytest.mark.integration

FINANCE = "/api/v1/finance/approver/claims"
SECRET = "Lunch with a client, private words"
PHOTO = b"\xff\xd8\xff" + b"a made-up photo" * 4


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = sample.NOW
    async with world.factory() as db:
        await category_store.put_first(db)
        await db.commit()
    return await make_platform_admin(world, name=BOSS)


def row_of(fact: ClaimFact, person_id: uuid.UUID, by: uuid.UUID) -> list[Any]:
    """A sample claim as Finance's rows: the claim, and its receipt when it has one."""
    decided = fact.status in ("approved", "paid", "sent_back")
    claim = Claim(
        id=uuid.uuid4(),
        person_id=person_id,
        spent_on=fact.spent_on,
        what_for=SECRET,
        category=fact.category,
        amount_cents=fact.amount_cents,
        gst_cents=0,
        note=SECRET,
        status=fact.status,
        sent_at=fact.sent_at,
        decided_by=by if decided else None,
        decided_at=fact.sent_at + timedelta(hours=1) if decided else None,
        send_back_note=SECRET if fact.status == "sent_back" else None,
        paid_on=fact.paid_on,
        paid_by=by if fact.paid_on else None,
        paid_at=fact.sent_at + timedelta(hours=2) if fact.paid_on else None,
    )
    rows: list[Any] = [claim]
    if fact.has_receipt:
        rows.append(
            Receipt(
                claim_id=claim.id,
                content=PHOTO,
                content_type="image/jpeg",
                size_bytes=len(PHOTO),
                sha256="a" * 64,
            )
        )
    return rows


async def the_sample(world: World, boss: User) -> dict[str, uuid.UUID]:
    """The hand-worked claims in Finance's tables, for Jo, Pat and Sam. Gives each claim's id
    by its name in the sample ("W4"), and each person's by theirs ("sam")."""
    jo = await person(world, "josample", [])
    pat = await person(world, "patsample", ["dashboards.claims", "finance.approve"])
    sam = await person(
        world, "samsample", ["dashboards.overview", "dashboards.claims", "finance.approve"]
    )
    people = {sample.JO: jo.id, sample.PAT: pat.id, sample.SAM: sam.id}
    ids: dict[str, uuid.UUID] = {"jo": jo.id, "pat": pat.id, "sam": sam.id}
    async with world.factory() as db:
        for fact in sample.CLAIMS:
            rows = row_of(fact, people[fact.person_id], boss.id)
            ids[fact.id] = rows[0].id
            db.add(rows[0])
            await db.flush()
            db.add_all(rows[1:])
        await db.commit()
    return ids


def kpi(body: dict[str, Any], key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(card for card in body["kpis"] if card["key"] == key)
    return found


def chart(body: dict[str, Any], key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(item for item in body["charts"] if item["key"] == key)
    return found


async def listed(browser: httpx.AsyncClient, link: str) -> dict[str, Any]:
    """Finance's list, opened with a link's own filter, as the website's page does."""
    parts = urlsplit(link)
    assert parts.path == "/finance/approve", link
    answer = await browser.get(FINANCE, params=[*parse_qsl(parts.query), ("limit", "100")])
    assert answer.status_code == 200, f"{link}: {answer.text}"
    found: dict[str, Any] = answer.json()
    return found


async def test_the_numbers_are_the_hand_worked_ones_and_each_link_opens_the_same_list(
    world: World, boss: User
) -> None:
    await the_sample(world, boss)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get(f"{API}/claims")
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert body["answer"]["line"] == (
            "Mostly. Claims paid in the last 30 days took 3 days, against a goal of 7. A$745 is "
            "waiting in 5 claims. 4 claims need a check."
        )
        assert [(card["key"], card["value"], card["value_text"]) for card in body["kpis"]] == [
            ("days_to_repay", "3", "3 days"),
            ("money_waiting", "745.25", "A$745"),
            ("paid_this_month", "230.50", "A$231"),
            ("problems_to_check", "4", "4"),
        ]
        assert (body["status"], body["amber"], body["scopes"]) == ("on_track", 1, ["team"])

        # Each number's link opens Finance's list with the same filter: the list agrees.
        waiting = await listed(browser, kpi(body, "money_waiting")["link"])
        assert (waiting["total"], waiting["amount_total"]) == (5, "745.25")
        paid = await listed(browser, kpi(body, "paid_this_month")["link"])
        assert (paid["total"], paid["amount_total"]) == (2, "230.50")
        flagged = await listed(browser, kpi(body, "problems_to_check")["link"])
        assert flagged["total"] == 4
        assert all(item["flags"] for item in flagged["items"])
        repaid = await listed(browser, kpi(body, "days_to_repay")["link"])
        assert repaid["total"] == 4  # the four claims its median is of
        assert {item["status"] for item in repaid["items"]} == {"paid"}

        ages = chart(body, "waiting_by_age")["bars"]
        assert [(bar["key"], bar["value"]) for bar in ages] == [
            ("0-2", "60.00"),
            ("3-7", "600.00"),
            ("8+", "85.25"),
        ]
        for bar in ages:
            behind = await listed(browser, bar["link"])
            assert (behind["total"], behind["amount_total"]) == (bar["rows_total"], bar["value"])

        spend = chart(body, "spend_by_category")
        assert (spend["value_label"], spend["previous_label"]) == ("December", "November")
        assert [(bar["key"], bar["value"], bar["previous"]) for bar in spend["bars"]] == [
            ("travel", "240.00", "120.00"),
            ("materials", "0.00", "600.00"),
            ("meals", "0.00", "125.25"),
            ("office", "0.00", "40.50"),
        ]
        for bar in spend["bars"]:
            behind = await listed(browser, bar["link"])
            assert (behind["total"], behind["amount_total"]) == (bar["rows_total"], bar["value"])

        # No words a person typed, and no receipt, reach Reporting.
        assert SECRET not in answer.text and "private words" not in answer.text
        assert "sha256" not in answer.text and "receipt" not in answer.text.replace(
            "no receipt", ""
        ).replace("No receipt", "")


async def test_a_changed_goal_or_limit_shows_at_once(world: World, boss: User) -> None:
    from core.prefs.models import Setting

    await the_sample(world, boss)
    async with as_person(world, "alkhair") as browser:
        before = (await browser.get(f"{API}/claims")).json()
        assert kpi(before, "days_to_repay")["status"] == "on_track"
        async with world.factory() as db:
            db.add(Setting(key="claims_days_to_repay_target", value=2))
            db.add(Setting(key="claim_limit_aud", value="10000"))
            await db.commit()
        after = (await browser.get(f"{API}/claims")).json()
        assert kpi(after, "days_to_repay")["status"] == "behind"
        assert kpi(after, "days_to_repay")["target_line"] == "Goal: 2 days or fewer"
        assert kpi(after, "problems_to_check")["value"] == "3"  # W2 is no longer over the limit
        assert after["answer"]["verdict"] == "Not yet"


async def test_without_its_tick_claims_is_refused_like_any_other_module(
    world: World, boss: User
) -> None:
    await the_sample(world, boss)
    await person(world, "seller", ["dashboards.sales", "finance.approve"])
    await person(world, "approver", ["finance.approve"])  # no Reporting tick at all
    await person(world, "payer", ["dashboards.claims"])
    async with as_person(world, "seller") as browser:
        refused = await browser.get(f"{API}/claims")
        assert refused.status_code == 403
        assert refused.json()["code"] == "feature_not_allowed"
        assert refused.json()["detail"].startswith("You don't have access to ")
        assert BOSS in refused.json()["detail"]
        assert "745" not in refused.text
        modules = (await browser.get(API)).json()["modules"]
        assert [module["key"] for module in modules] == ["sales"]
        star = await browser.put(f"{API}/star", json={"module": "claims"})
        assert star.status_code == 403
    async with as_person(world, "approver") as browser:
        for path in (API, f"{API}/claims"):
            refused = await browser.get(path)
            assert refused.status_code == 403, path
            assert refused.json()["detail"] == (
                f"You don't have access to Reporting. Ask {BOSS} to turn it on."
            )
    async with as_person(world, "payer") as browser:
        modules = (await browser.get(API)).json()
        assert [module["key"] for module in modules["modules"]] == ["claims"]
        assert modules["opens"] == "claims"
        assert (modules["modules"][0]["headline_name"], modules["modules"][0]["status"]) == (
            "Days to repay",
            "on_track",
        )
        assert modules["modules"][0]["headline_value"] == "3 days"
        assert (await browser.get(f"{API}/claims")).status_code == 200
        # The whole team only: a claim has no HubSpot owner.
        just_me = await browser.get(f"{API}/claims", params={"scope": "me"})
        assert (just_me.status_code, just_me.json()["code"]) == (409, "scope_not_offered")
        assert (await browser.put(f"{API}/star", json={"module": "claims"})).status_code == 200


async def test_the_overview_shows_the_claims_card_only_with_its_tick(
    world: World, boss: User
) -> None:
    await the_sample(world, boss)
    await person(world, "both", ["dashboards.overview", "dashboards.claims"])
    await person(world, "other", ["dashboards.overview", "dashboards.sales"])
    async with as_person(world, "both") as browser:
        mine = (await browser.get(f"{API}/overview")).json()
    assert [(card["module"], card["key"]) for card in mine["kpis"]] == [("claims", "days_to_repay")]
    card = mine["kpis"][0]
    assert (card["value_text"], card["status"], card["headline"]) == ("3 days", "on_track", True)
    assert card["why"].startswith("Mostly. Claims paid in the last 30 days took 3 days")
    assert card["link"] is None  # no Approve claims tick: Finance's list would refuse them
    assert mine["answer"]["line"].startswith("Mostly. Look first at Claims: Claims paid")
    assert mine["do_next"] == []  # no Approve claims tick: no claim's row
    async with as_person(world, "other") as browser:
        theirs = (await browser.get(f"{API}/overview")).json()
        modules = (await browser.get(API)).json()["modules"]
    assert "claims" not in [card["module"] for card in theirs["kpis"]]
    assert "Claims" not in theirs["answer"]["line"]
    assert [module["key"] for module in modules] == ["overview", "sales"]
    async with as_person(world, "alkhair") as browser:  # an admin: four modules, with Claims
        listed_all = (await browser.get(API)).json()["modules"]
        everything = (await browser.get(f"{API}/overview")).json()
    assert [module["key"] for module in listed_all] == [
        "overview",
        "bd",
        "sales",
        "claims",
        "card_coding",
        "ops",
        "strategy",
    ]
    assert "claims" in [card["module"] for card in everything["kpis"]]
    links_of = {card["module"]: card["link"] for card in everything["kpis"]}
    assert links_of["claims"] == "/finance/approve?status=paid&paid_days=30"
    assert ("claims", "claim") in [(row["module"], row["kind"]) for row in everything["do_next"]]
    # Just me leaves Claims out of the Overview: it has the whole team only.
    async with as_person(world, "both") as browser:
        me = await browser.get(f"{API}/overview", params={"scope": "me"})
        assert me.status_code == 409  # this account has no HubSpot user


async def test_do_next_goes_only_to_someone_who_may_approve_that_claim(
    world: World, boss: User
) -> None:
    ids = await the_sample(world, boss)
    await person(world, "payer", ["dashboards.claims"])  # sees the report, approves nothing
    await person(world, "viewer", ["dashboards.claims", "finance.approve"], role="viewer")
    w4, w2, w1 = (str(ids[key]) for key in ("W4", "W2", "W1"))

    async def do_next(login: str, module: str = "claims") -> tuple[list[dict[str, Any]], str]:
        async with as_person(world, login) as browser:
            answer = await browser.get(f"{API}/{module}")
            assert answer.status_code == 200, answer.text
            rows: list[dict[str, Any]] = answer.json()["do_next"]
            return rows, answer.text

    rows, _ = await do_next("alkhair")  # an admin has every tick, and no claim here
    assert [row["key"] for row in rows] == [f"claim:{w4}", f"claim:{w2}", f"claim:{w1}"]
    assert [row["company"]["name"] for row in rows] == ["Samsample", "Patsample", "Josample"]
    assert rows[0]["company"]["link"] == f"/finance/approve?claim={w4}"
    assert rows[0]["company"]["link"] == links.approve_list({"claim": w4})
    assert rows[0]["line"] == (
        "A$10.00 for Office supplies, sent 12 days ago. No receipt, Waiting 8 days."
    )
    assert rows[0]["person_id"] == str(ids["sam"]) and rows[0]["actions"] == []

    # Pat may approve, but never Pat's own claim (W2).
    rows, _ = await do_next("patsample")
    assert [row["key"] for row in rows] == [f"claim:{w4}", f"claim:{w1}"]
    # Sam's own is W4.
    rows, _ = await do_next("samsample")
    assert [row["key"] for row in rows] == [f"claim:{w2}", f"claim:{w1}"]
    # On the Overview, Claims' most urgent row is W4: Sam's own, so Sam's Overview has none.
    rows, text = await do_next("samsample", "overview")
    assert [row for row in rows if row["kind"] == "claim"] == []
    assert f"claim:{w4}" not in text

    # The report without the Approve claims tick, or for a Viewer: every number, no claim's row,
    # and nobody's name.
    for login in ("payer", "viewer"):
        rows, text = await do_next(login)
        assert rows == [], login
        for name in ("Samsample", "Patsample", "Josample"):
            assert name not in text, login
        assert str(ids["sam"]) not in text
        assert "A$745" in text  # the numbers are there


async def test_only_an_approver_gets_the_links_into_finance(world: World, boss: User) -> None:
    await the_sample(world, boss)
    await person(world, "reader", ["dashboards.claims"])  # the report's tick, not Finance's
    await person(world, "viewer", ["dashboards.claims", "finance.approve"], role="viewer")

    async def report(login: str) -> tuple[dict[str, Any], str]:
        async with as_person(world, login) as browser:
            answer = await browser.get(f"{API}/claims")
            assert answer.status_code == 200, answer.text
            body: dict[str, Any] = answer.json()
            return body, answer.text

    # An approver, and a Viewer with the tick (who may look at the list): every link and hint.
    full, _ = await report("patsample")
    seen, _ = await report("viewer")
    for body in (full, seen):
        assert kpi(body, "money_waiting")["link"] == "/finance/approve?status=sent&status=approved"
        for key in ("waiting_by_age", "spend_by_category"):
            assert chart(body, key)["how_to_read"].endswith(
                "Click a bar to open its claims in Finance."
            )
            assert all(bar["link"] for bar in chart(body, key)["bars"])

    # The report's tick alone: the same numbers, and nothing that opens Finance's list.
    plain, text = await report("reader")
    assert "/finance/approve" not in text and "Click" not in text
    assert [card["link"] for card in plain["kpis"]] == [None, None, None, None]
    for key in ("waiting_by_age", "spend_by_category"):
        assert {bar["link"] for bar in chart(plain, key)["bars"]} == {None}
        assert [bar["value_text"] for bar in chart(plain, key)["bars"]] == [
            bar["value_text"] for bar in chart(full, key)["bars"]
        ]
    assert [card["value_text"] for card in plain["kpis"]] == [
        card["value_text"] for card in full["kpis"]
    ]
    # Finance's list does refuse them, so the link would have led nowhere.
    async with as_person(world, "reader") as browser:
        assert (await browser.get(FINANCE)).status_code == 403
    # An approver's next read still has its links: the shared copy wasn't changed.
    again, _ = await report("patsample")
    assert kpi(again, "days_to_repay")["link"] == "/finance/approve?status=paid&paid_days=30"


async def test_the_links_are_the_ones_finance_makes(world: World) -> None:
    filters = {"status": ["sent", "approved"], "age": "8+"}
    assert claims_board.approve_link(filters) == links.approve_list(filters)
    assert claims_board.claim_link("abc") == links.approve_list({"claim": "abc"})
    assert claims_board.APPROVE_PAGE == links.APPROVE
    assert D("1.00") == claims_board.dollars(100)
