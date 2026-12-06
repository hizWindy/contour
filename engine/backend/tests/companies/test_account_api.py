"""My accounts' routes (PLAN-V29 T4-1, for T4-2), on the test database. The lists come from a scan
with a fake Claude: nothing is paid and nothing reaches HubSpot. Made-up names only.

- `GET /companies/accounts/picks` needs the Research tick, and a Viewer may read it. It gives my
  list, best first, each pick with its reasons and links; the property tools' lease ends only
  with a Lead Finder tick. With no list it says why.
- Each pick has its context for Today's Next up (PLAN-V33 T4-1), contact details blanked, from
  one query however many picks there are.
- The monthly job's schedule is made off.
- `GET /companies?worth_a_call=true` keeps only my companies worth a call, with the Research tick.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from apps.companies.accounts import words
from apps.companies.accounts.job import ACCOUNT_SCAN, JOB
from apps.companies.accounts.models import AccountPick, AccountScan
from apps.companies.accounts.scan import first_monday, month_of, next_month
from apps.companies.notes import MELBOURNE
from core.hubspot.models import HubSpotCall, HubSpotDeal, HubSpotDealStage
from core.schedules import service as schedules
from core.schedules.models import Schedule
from tests.companies.accounts_world import (
    WITH_BOTH,
    WITH_RESEARCH,
    NewsClaude,
    a_news_item,
    lease,
    linked,
    owned,
    scan,
    scan_settings,
)
from tests.companies.helpers import API, add
from tests.companies.test_today_tiles import counted
from tests.core.auth_world import GOOD, World, sign_in

pytestmark = pytest.mark.integration
PICKS = f"{API}/accounts/picks"
NOW = datetime.now(UTC)
TODAY = NOW.astimezone(MELBOURNE).date()
SOON = TODAY + timedelta(days=500)


@pytest.fixture(autouse=True)
def real_today(world: World) -> None:
    """The routes' clock reads today, as the scans and the search log do."""
    world.clock.now = NOW


@asynccontextmanager
async def signed_in(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login, password=GOOD)).status_code == 200
        yield browser


async def a_scanned_owner(world: World) -> None:
    """o1's list: Sample Quiet jumps (a new leader 5 days ago), Northwind's lease ends in about
    16 months, and Sample Freight has neither. o2 is someone else's."""
    await add(
        world,
        owned("101", "Northwind Pty Ltd", "o1", city="Perth", domain="northwind.example"),
        owned("103", "Sample Quiet Pty Ltd", "o1"),
        owned("104", "Sample Freight Pty Ltd", "o1"),
        owned("201", "Sample Logistics Pty Ltd", "o2"),
        lease("Northwind Pty Ltd", SOON),
        lease("Sample Logistics Pty Ltd", SOON),
    )
    leader = a_news_item("leader", 5, today=TODAY)
    claude = NewsClaude({"Sample Quiet Pty Ltd": ([leader], "0.05", [leader.url])})
    await scan(world, claude, scan_settings(hubspot_names_to_claude_ok=True), now=NOW)


async def scan_on(world: World) -> None:
    """The monthly scan's schedule, switched on for next Monday."""
    async with world.factory() as db:
        await schedules.ensure_defaults(db, [JOB], NOW)
        await db.execute(
            update(Schedule)
            .where(Schedule.job == ACCOUNT_SCAN)
            .values(enabled=True, next_run_at=NOW + timedelta(days=3))
        )
        await db.commit()


# --- The job's schedule --------------------------------------------------------------------------


async def test_the_monthly_scan_is_made_off_every_monday_at_seven(world: World) -> None:
    async with world.factory() as db:
        assert await schedules.ensure_defaults(db, [JOB], NOW) == [ACCOUNT_SCAN]
        made = await db.scalar(select(Schedule).where(Schedule.job == ACCOUNT_SCAN))
    assert made is not None
    assert (made.enabled, made.next_run_at) == (False, None)
    assert (made.every, made.unit, made.weekday, made.at_time) == (1, "weeks", 0, time(7, 0))


# --- My list -------------------------------------------------------------------------------------


async def test_my_list_needs_the_research_tick_and_a_viewer_may_read_it(world: World) -> None:
    await linked(world, "josample", "o1", ["companies.companies"])
    await linked(world, "viasample", "o1", WITH_RESEARCH, role="viewer")
    await a_scanned_owner(world)

    async with signed_in(world, "josample") as jo:
        refused = await jo.get(PICKS)
    async with signed_in(world, "viasample") as viewer:
        read = await viewer.get(PICKS)

    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
    assert read.status_code == 200, read.text
    # Nobody linked to o1 may see the Lead Finder's companies: Northwind's lease end didn't count
    assert [item["company"] for item in read.json()["items"]] == ["Sample Quiet Pty Ltd"]


async def test_my_list_comes_best_first_with_its_reasons_and_links(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await linked(world, "jo2sample", "o1", WITH_RESEARCH)  # the same HubSpot user, no Lead Finder
    await a_scanned_owner(world)

    async with signed_in(world, "josample") as jo:
        page = (await jo.get(PICKS)).json()
        today_part = (await jo.get(PICKS, params={"limit": 1})).json()
    async with signed_in(world, "jo2sample") as jo2:
        without = (await jo2.get(PICKS)).json()

    assert page["month"] == month_of(NOW).first.isoformat()
    assert (page["total"], page["empty_reason"], page["scan_on"]) == (2, None, False)
    assert page["scan"]["status"] == "done" and page["scan"]["news"] == "checked"
    assert page["scan"]["words"] is None
    first, second = page["items"]
    assert (first["rank"], first["company"], first["jump"]) == (1, "Sample Quiet Pty Ltd", True)
    assert first["reasons"] == [
        {
            "kind": "leader",
            "text": "News of the leader kind.",
            "day": (TODAY - timedelta(days=5)).isoformat(),
            "source": "news.example.com",
            "url": "https://news.example.com/leader-5",
            "jump": True,
        }
    ]
    assert (second["company"], second["city"], second["domain"]) == (
        "Northwind Pty Ltd",
        "Perth",
        "northwind.example",
    )
    assert second["reasons"][0]["url"] == "https://propertydaily.example/report/northwind"
    assert [item["rank"] for item in today_part["items"]] == [1]  # Today reads the first 5
    # Without a Lead Finder tick, the lease end is left out, and the pick stays
    assert [item["reasons"] for item in without["items"]][1] == []


async def test_a_list_from_a_scan_without_news_says_so(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await add(world, owned("101", "Northwind Pty Ltd", "o1"), lease("Northwind Pty Ltd", SOON))
    await scan(world, NewsClaude(), scan_settings(), now=NOW)

    async with signed_in(world, "josample") as jo:
        page = (await jo.get(PICKS)).json()

    assert page["scan"]["news"] == "names_off"
    assert page["scan"]["words"] == words.NEWS_WORDS["names_off"]
    assert no_setting_names(page)


@pytest.mark.parametrize(
    ("owner", "marked", "reason"),
    [
        (None, True, words.NO_HUBSPOT_USER),
        (None, False, words.NOT_LINKED),
        ("o1", False, words.SCAN_OFF),
    ],
)
async def test_a_list_says_why_it_is_empty(
    world: World, owner: str | None, marked: bool, reason: str
) -> None:
    await linked(world, "josample", owner, WITH_RESEARCH, no_hubspot_user=marked)

    async with signed_in(world, "josample") as jo:
        page = (await jo.get(PICKS)).json()

    assert (page["total"], page["items"], page["empty_reason"]) == (0, [], reason)
    assert (page["month"], page["scan"], page["scan_on"]) == (None, None, False)


async def test_while_the_scan_is_on_an_empty_list_says_when_it_comes(world: World) -> None:
    await linked(world, "josample", "o1", WITH_RESEARCH)
    await scan_on(world)

    async with signed_in(world, "josample") as jo:
        waiting = (await jo.get(PICKS)).json()
    next_day = (NOW + timedelta(days=3)).astimezone(MELBOURNE).date()
    assert (waiting["scan_on"], waiting["next_scan_on"]) == (True, next_day.isoformat())
    assert waiting["empty_reason"] == words.waiting(next_day, TODAY)

    await add(world, owned("104", "Sample Freight Pty Ltd", "o1"))  # no change at all
    await scan(world, NewsClaude(), scan_settings(), now=NOW)
    async with signed_in(world, "josample") as jo:
        done = (await jo.get(PICKS)).json()
    assert (done["total"], done["empty_reason"]) == (0, words.NO_CHANGE)
    assert done["next_scan_on"] == first_monday(next_month(month_of(NOW).first)).isoformat()


async def test_a_month_cut_short_scans_again_next_monday_and_says_why(world: World) -> None:
    """PLAN-V29 T4-4: the words promise next month only once this month is done for good."""
    await linked(world, "josample", "o1", WITH_RESEARCH)
    await scan_on(world)
    async with world.factory() as db:
        db.add(
            AccountScan(
                month=month_of(NOW).first,
                status="done",
                news="daily_limit",
                news_unknown=2,
                owner_ids=["o1"],
                owners=1,
                cap_usd=40,
                finished_at=NOW,
            )
        )
        await db.commit()

    async with signed_in(world, "josample") as jo:
        page = (await jo.get(PICKS)).json()

    next_day = (NOW + timedelta(days=3)).astimezone(MELBOURNE).date()
    assert page["next_scan_on"] == next_day.isoformat()  # next Monday, not next month
    assert page["scan"]["words"] == (f"{words.NEWS_WORDS['daily_limit']} {words.unknown_news(2)}")
    assert page["scan"]["words"].endswith(
        "The news of 2 companies couldn't be read, so the next start asks again."
    )


async def test_a_running_scan_and_another_month_say_so(world: World) -> None:
    await linked(world, "josample", "o1", WITH_RESEARCH)
    month = month_of(NOW).first
    async with world.factory() as db:
        db.add(AccountScan(month=month, owner_ids=["o1"], owners=1, cap_usd=40))
        await db.commit()

    async with signed_in(world, "josample") as jo:
        running = (await jo.get(PICKS)).json()
        other = (await jo.get(PICKS, params={"month": "2026-01"})).json()
        bad = await jo.get(PICKS, params={"month": "2026-13"})

    assert (running["empty_reason"], running["scan"]["status"]) == (words.PICKING, "running")
    assert (other["month"], other["empty_reason"], other["scan"]) == (
        "2026-01-01",
        words.NOT_IN_SCAN,
        None,
    )
    assert bad.status_code == 422


# --- Each pick's context, for Today's Next up (PLAN-V33 T4-1) ------------------------------------


def a_pick(hubspot_id: str, name: str, rank: int) -> AccountPick:
    """One more company on o1's list this month, with no reasons (only a test makes one so)."""
    return AccountPick(
        month=month_of(NOW).first,
        owner_id="o1",
        hubspot_id=hubspot_id,
        company_name=name,
        rank=rank,
        score=10,
        reasons=[],
    )


async def test_each_pick_has_its_context_with_contact_details_left_out(world: World) -> None:
    """What was said on the newest call (one line, an address and a number blanked) and the
    active deal, as Today's items have them. A company that left our copy has none."""
    await linked(world, "josample", "o1", WITH_BOTH)
    await a_scanned_owner(world)
    called_at = datetime(2026, 11, 2, 23, 0, tzinfo=UTC)
    await add(
        world,
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="proposal",
            pipeline="Sales Pipeline",
            label="Proposal",
            closed=False,
        ),
        HubSpotCall(
            hubspot_id="k1",
            hubspot_company_id="103",
            called_at=called_at,
            note="Ring Jo on 0412 345 678\nor write to jo@sample.example about the move.",
        ),
        a_pick("199", "Sample Gone Pty Ltd", 3),  # it has left our copy since the scan
    )
    await add(
        world,
        HubSpotDeal(
            hubspot_deal_id="701",
            hubspot_company_id="103",
            name="Sample Quiet - Fitout",
            stage="Proposal",
            pipeline_id="default",
            stage_id="proposal",
            owner_id="o1",
            amount_aud=Decimal("250000"),
        ),
    )
    async with signed_in(world, "josample") as jo:
        page = (await jo.get(PICKS)).json()
    quiet, northwind, gone = page["items"]
    assert quiet["context"] == {
        "last_contact": "2026-06-01",
        "last_call": {
            "called_at": "2026-11-02T23:00:00Z",
            "note": "Ring Jo on [number left out] or write to [email left out] about the move.",
        },
        "deal": {
            "id": "701",
            "name": "Sample Quiet - Fitout",
            "stage": "Proposal",
            "amount_aud": "250000.00",
        },
    }
    assert northwind["context"] == {"last_contact": "2026-06-01", "last_call": None, "deal": None}
    assert (gone["company"], gone["context"]) == ("Sample Gone Pty Ltd", None)


async def test_the_number_of_queries_doesnt_grow_with_the_number_of_picks(
    world: World, engine: AsyncEngine
) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await a_scanned_owner(world)
    async with signed_in(world, "josample") as jo:

        async def picks_of() -> dict[str, Any]:
            found: dict[str, Any] = (await jo.get(PICKS)).json()
            return found

        await picks_of()  # the first read after signing in
        few, two = await counted(engine, picks_of)
        await add(
            world,
            *(owned(f"3{n:02}", f"Sample Company {n} Pty Ltd", "o1") for n in range(10)),
            *(a_pick(f"3{n:02}", f"Sample Company {n} Pty Ltd", 3 + n) for n in range(10)),
        )
        many, twelve = await counted(engine, picks_of)
    assert (len(two["items"]), len(twelve["items"])) == (2, 12)
    assert all(item["context"] is not None for item in twelve["items"])
    assert many == few


# --- The Companies list's "Worth a call" ---------------------------------------------------------


async def test_the_companies_list_keeps_only_my_companies_worth_a_call(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await linked(world, "leesample", "o2", ["companies.companies"])  # no Research tick
    await linked(world, "kimsample", None, WITH_RESEARCH, no_hubspot_user=True)
    await a_scanned_owner(world)

    async with signed_in(world, "josample") as jo:
        mine = (await jo.get(API, params={"worth_a_call": "true"})).json()
        everyone = (await jo.get(API)).json()
    async with signed_in(world, "leesample") as lee:
        refused = await lee.get(API, params={"worth_a_call": "true"})
    async with signed_in(world, "kimsample") as kim:
        nothing = (await kim.get(API, params={"worth_a_call": "true"})).json()

    assert sorted(item["name"] for item in mine["items"]) == [
        "Northwind Pty Ltd",
        "Sample Quiet Pty Ltd",
    ]
    assert mine["total"] == 2 and everyone["total"] > 2
    assert all(item["source"] == "hubspot" for item in mine["items"])
    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
    assert (nothing["total"], nothing["items"]) == (0, [])


def no_setting_names(page: dict[str, Any]) -> bool:
    """The words on screen name no setting (PLAN-V15's words for errors)."""
    text = str(page).lower()
    return not any(name in text for name in ("account_", "hubspot_names", "_usd", "_ok"))
