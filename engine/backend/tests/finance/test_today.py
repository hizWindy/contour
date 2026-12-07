"""PLAN-V35 T2-4 (backend): Finance's items on Today, through Today's hook.

- an approver sees "N claims to approve" in Waiting on you: the Sent claims without their own,
  with how long the oldest has waited, and a link to the approver's list;
- the number is said once, for one claim and for many, as the website draws an item; and it is
  the number Home's Finance card reads from the approver's list (`to_approve`);
- the claim's own person sees "Claim sent back: fix it" in Next up, with a link to that claim;
- nobody else sees either, a Viewer doesn't get "to approve", and with nothing to do there is
  no item.

Every name is made up.
"""

from datetime import UTC, datetime
from typing import Any

import pytest

from apps.finance import links, today
from apps.finance.app import APP
from core import today_items
from core.auth.features import effective_features
from core.auth.models import User
from core.today_items import TodayAsk, TodayItemOut
from tests.core.auth_world import World, make_platform_admin
from tests.finance import helpers
from tests.finance.helpers import API, APPROVE, NOW, as_person, person, sent, set_claim

pytestmark = pytest.mark.integration

LIST = f"{API}/approver/claims"


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


async def items_of(world: World, user: User | None, now: datetime = NOW) -> list[TodayItemOut]:
    """The person's Finance items, as Today gathers them from the project's hook."""
    ticks = effective_features(user.role, user.features) if user is not None else []
    ask = TodayAsk(user=user, now=now, may=lambda tick: user is None or tick in ticks)
    async with world.factory() as db:
        return await today_items.gather(db, [APP], ask)


def shown(item: TodayItemOut) -> str:
    """An item's title as Today and Home's "Needs you today" say it: a count above 1 goes first
    (the website's `itemTitleWords`)."""
    many = item.count is not None and item.count > 1
    return f"{item.count:,} {item.title}" if many else item.title


async def to_approve_on_home(world: World, login: str) -> int:
    """The number Home's Finance card shows this approver: the approver's list's own count."""
    async with as_person(world, login) as browser:
        answer = await browser.get(LIST, params={"status": "sent", "limit": 1})
        assert answer.status_code == 200, answer.text
        count: int = answer.json()["to_approve"]
        return count


async def send_back(world: World, login: str, claim_id: str, note: str) -> None:
    async with as_person(world, login) as browser:
        answer = await helpers.send_back(browser, claim_id, note)
        assert answer.status_code == 200, answer.text


async def test_an_approver_sees_how_many_claims_wait_without_their_own(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    jo = await person(world, "jo")
    assert await items_of(world, pat) == []  # nothing to approve: no item, never a 0
    async with as_person(world, "jo") as browser:
        first = await sent(browser)
        second = await sent(browser)
        third = await sent(browser)
        gone = await sent(browser)
        await browser.post(f"{API}/claims/{gone['id']}/withdraw")
    async with as_person(world, "pat") as browser:
        await sent(browser, what_for="Pat's own")  # never counted for Pat
        approved = await helpers.decide(browser, "approve", third["id"])
        assert approved.status_code == 200
    # The oldest was sent at 11:30 pm on 26 November in Melbourne: 8 days on 4 December.
    await set_claim(world, first["id"], sent_at=datetime(2026, 11, 26, 12, 30, tzinfo=UTC))

    (item,) = await items_of(world, pat)
    assert item.id == "finance:claims_to_approve" and item.app == "finance"
    assert (item.kind, item.place) == ("claims_to_approve", "waiting")
    # Sent, and not Pat's own. The number is said once: the count goes before the title.
    assert (item.title, item.count) == ("claims to approve", 2)
    assert shown(item) == "2 claims to approve"
    assert await to_approve_on_home(world, "pat") == 2  # Home's card says the same number
    assert item.line == "The oldest has waited 8 days"
    assert item.link == "/finance/approve?status=sent" == links.approve_list({"status": "sent"})
    assert item.button == "Approve" and item.weight == 70

    # The admin has every tick, and no claim of their own here: Pat's own counts for them.
    (for_boss,) = await items_of(world, boss)
    assert shown(for_boss) == "3 claims to approve" and for_boss.count == 3
    assert await to_approve_on_home(world, "alkhair") == 3
    # Jo sent them, and has no tick: nothing about approving.
    assert await items_of(world, jo) == []
    assert second["status"] == "sent"


async def test_the_line_counts_melbourne_days_and_one_claim_reads_right(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        await sent(browser)
    (item,) = await items_of(world, pat)
    assert (item.title, item.line, item.weight) == (
        "1 claim to approve",
        "The oldest was sent today",
        50,
    )
    assert item.count is None and shown(item) == "1 claim to approve"  # one thing: no count
    # 5 hours later it is the 5th in Melbourne: one day.
    (later,) = await items_of(world, pat, datetime(2026, 12, 4, 14, 0, tzinfo=UTC))
    assert later.line == "The oldest has waited 1 day"
    assert today.waited(3) == "The oldest has waited 3 days"
    assert today.to_approve_words(1234) == ("claims to approve", 1234)
    assert today.to_approve_words(2) == ("claims to approve", 2)
    assert today.to_approve_words(1) == ("1 claim to approve", None)
    assert today.to_approve_words(20_000) == ("claims to approve", 9_999)  # the hook's cap


async def test_a_viewer_with_the_tick_and_someone_without_it_see_no_claims_to_approve(
    world: World, boss: User
) -> None:
    vic = await person(world, "vic", APPROVE, role="viewer")
    kim = await person(world, "kim", ["finance.card_coding", "dashboards.claims"])
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        await sent(browser)
    assert await items_of(world, vic) == []  # a Viewer can't approve: the item is no use
    assert await items_of(world, kim) == []
    assert await items_of(world, None) == []  # sign-in off: nobody is "me"


async def test_the_claimant_sees_their_claim_sent_back_with_a_link_to_it(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    jo = await person(world, "jo")
    sam = await person(world, "sam")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, what_for="Taxi to site", amount="1234.50", file=None)
        other = await sent(browser, what_for="Parking")
    await send_back(world, "pat", made["id"], "Please add the receipt.")

    (item,) = await items_of(world, jo)
    assert item.id == f"finance:claim_sent_back:{made['id']}"
    assert (item.kind, item.place) == ("claim_sent_back", "next_up")
    assert item.title == "Claim sent back: fix it"
    assert item.line == "Taxi to site (A$1,234.50): Please add the receipt."
    assert item.link == f"/finance/claims?claim={made['id']}" == links.my_claim(made["id"])
    assert item.count is None and item.button == "Fix it"
    # Nobody else is told: not the approver who sent it back, not another person.
    assert [found.kind for found in await items_of(world, pat)] == ["claims_to_approve"]
    assert await items_of(world, sam) == []

    # Fixed, it is sent again: the item goes, and the approver's count goes up.
    async with as_person(world, "jo") as browser:
        fixed = await browser.patch(f"{API}/claims/{made['id']}", json={"note": "Lost it"})
        assert fixed.json()["status"] == "sent"
    assert await items_of(world, jo) == []
    (for_pat,) = await items_of(world, pat)
    assert for_pat.count == 2 and shown(for_pat) == "2 claims to approve"
    assert other["status"] == "sent"


async def test_an_approver_with_a_claim_sent_back_sees_both_and_at_most_five_items(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "lee", APPROVE)
    await person(world, "jo")
    async with as_person(world, "pat") as browser:
        mine = [await sent(browser, what_for=f"Pat's {number}") for number in range(6)]
    for claim in mine:
        await send_back(world, "lee", claim["id"], "Fix it " + "long words " * 30)
    async with as_person(world, "jo") as browser:
        await sent(browser)
    found = await items_of(world, pat)
    assert len(found) == 5  # a project adds 5 at most: 4 sent back, and the claims to approve
    assert [item.place for item in found] == ["next_up"] * 4 + ["waiting"]
    assert found[-1].title == "1 claim to approve"
    assert await to_approve_on_home(world, "pat") == 1  # Pat's own six never count
    for item in found[:4]:
        assert item.count is None and shown(item) == "Claim sent back: fix it"
        assert item.line is not None and len(item.line) <= 140 and item.line.endswith("…")


async def test_today_itself_shows_finances_items(world: World, boss: User) -> None:
    """Through Today's own route, as the website reads it."""
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        await sent(browser)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get("/api/v1/companies/assistant/today")
        assert answer.status_code == 200, answer.text
        items: list[dict[str, Any]] = answer.json()["items"]
    assert [(item["id"], item["title"], item["link"]) for item in items] == [
        ("finance:claims_to_approve", "1 claim to approve", "/finance/approve?status=sent")
    ]
