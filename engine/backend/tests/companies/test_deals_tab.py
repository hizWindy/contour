"""The Deals tab's routes (PLAN-V29 T5-5, choice 36), through the app, with the fake Claude.

- the list: active deals only, newest first by HubSpot's created date (none last), or by rating
  (red, then amber, then green, newest first inside each; PLAN-V31 T5-1), with each row's facts,
  flags and next-step button; one owner's, everyone's, a rating, words or a flag (T4-2), and
  paged, with each rating group's count and open value for the whole list;
- Next deal: a deal's page says where it sits in the same list (J and K), in either order;
- the owner picker: Me first, then each owner with active deals, then everyone; an account not
  linked to a HubSpot owner is told why Me is empty;
- one deal: its facts, its checks, the stage's missing fields and next steps, and its review;
  and a company's record gives a deal's id only for a deal this page opens (PLAN-V40 T4-5);
- the review (choice 33): opening a deal starts it once, the page reads it until it is ready, a
  ready one is reused, "Review again" starts a new one, a Viewer never starts one, and the switch
  and the day cap stop it; the review runner is the app's (`deal_review_runner`);
- who may: the Deals tick, and whose deals is one check (`visibility.may_see_deal`, L10).

PLAN-V32 T2-3: each contact on a deal has their last call and how it went (one query for them
all); the company's news since the deal's last contact comes from a fresh research report, only
for a person with the Research tick, says whether the last contact was a call, is left out with
no fresh report or no news, and asks nothing of Claude. Its rules are in test_deal_since.py.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Mia Sample, Jo Sample, Dana Reid,
Tom Hale).
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Any, cast

import httpx
import pytest
from sqlalchemy import event

from apps.companies.deals import service, store, visibility
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import OFF_DETAIL, ReviewRunner, day_cap_words
from apps.companies.deals.visibility import DealAccess
from apps.companies.research.models import ResearchReport
from core.api.deps import settings_dependency
from core.api.errors import Problem
from core.auth.features import Feature
from core.company_leads import CompanyReport, ReportSign
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotOwner,
    HubSpotWrite,
)
from core.searches.models import SearchLog
from tests.companies.helpers import API, add, company
from tests.companies.test_today import signed_in
from tests.core.auth_world import World, all_rows
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration
DEALS = f"{API}/deals"
TICK: tuple[Feature, ...] = ("companies.deals",)
# The world's clock: 8 pm on Wednesday 4 Nov 2026 in Melbourne.
TODAY = date(2026, 11, 4)


def day(month: int, number: int, year: int = 2026) -> date:
    return date(year, month, number)


def at(value: date) -> datetime:
    return datetime.combine(value, time(1, 0), tzinfo=UTC)


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Deal reviews off, as they start. A test changes them."""
    chosen: dict[str, Any] = {"deal_review_enabled": False}

    def made() -> Settings:
        return Settings(_env_file=None, auth_required=True, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


@pytest.fixture
def claude(world: World) -> FakeClaude:
    fake = FakeClaude()
    world.app.state.deal_review_runner = ReviewRunner(sessions=world.factory, claude=lambda: fake)
    return fake


def deal(deal_id: str, company_id: str, owner_id: str | None, **more: Any) -> HubSpotDeal:
    values: dict[str, Any] = {
        "hubspot_deal_id": deal_id,
        "hubspot_company_id": company_id,
        "pipeline": "Sales Pipeline",
        "pipeline_id": "default",
        "stage": "Qualified Deal",
        "stage_id": "presentationscheduled",
        "owner_id": owner_id,
        "owner": {"o1": "Mia Sample", "o2": "Lee Sample"}.get(owner_id or ""),
        "source": "api",
    }
    return HubSpotDeal(**(values | more))


async def a_copy(world: World) -> None:
    """Four active deals (one red, two amber, one green), a closed one and an export row. Created
    in HubSpot: 502 on 2 Nov (the newest), 503 on 20 Oct, 501 on 1 Jun, 506 not known."""
    await add(
        world,
        company("101", "Northwind"),
        company("102", "Sample Logistics Pty Ltd"),
        company("103", "Sample Freight Pty Ltd"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        *(
            HubSpotDealStage(
                pipeline_id="default",
                stage_id=stage_id,
                pipeline="Sales Pipeline",
                label=label,
                closed=closed,
            )
            for stage_id, label, closed in (
                ("34700939", "Unqualified Information Deal", False),
                ("presentationscheduled", "Qualified Deal", False),
                ("closedwon", "Ordered - Contract Signed", True),
            )
        ),
    )
    clear = {
        "next_step": "Send the floor plan",
        "contacts_count": 3,
        "custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "No"},
    }
    await add(
        world,
        deal(  # red: six flags
            "501",
            "101",
            "o1",
            name="Northwind - Fitout",
            amount_aud=Decimal("450000"),
            close_date=day(10, 15),
            last_contacted=day(9, 20),
            stage_entered_at=at(day(9, 1)),
            contacts_count=1,
            hubspot_url="https://app.hubspot.com/deals/501",
            created_in_hubspot=day(6, 1),
        ),
        deal(  # amber: a strong incumbent
            "502",
            "102",
            "o1",
            name="Sample Logistics - Level 3",
            amount_aud=Decimal("180000"),
            close_date=day(1, 31, 2027),
            last_contacted=day(11, 1),
            stage_entered_at=at(day(10, 25)),
            created_in_hubspot=day(11, 2),
            **clear
            | {"custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "Yes"}},
        ),
        deal(  # green
            "503",
            "103",
            "o2",
            name="Sample Freight - New office",
            stage="Unqualified Information Deal",
            stage_id="34700939",
            close_date=day(2, 28, 2027),
            last_contacted=day(11, 2),
            stage_entered_at=at(day(10, 30)),
            created_in_hubspot=day(10, 20),
            **clear,
        ),
        deal(  # amber: no decision maker, a more important flag than the incumbent; no created date
            "506",
            "103",
            "o2",
            name="Sample Freight - Level 2",
            amount_aud=Decimal("90000"),
            close_date=day(3, 31, 2027),
            last_contacted=day(11, 3),
            stage_entered_at=at(day(10, 28)),
            **clear | {"custom_fields": {"strong_incumbent": "No"}},
        ),
        deal("504", "101", "o1", name="Northwind - Old", stage_id="closedwon"),  # closed
        deal("505", "102", "o1", name="Sample Logistics - Export", stage_id=None),  # export row
    )


def ids(page: dict[str, Any]) -> list[str]:
    return [row["deal_id"] for row in page["items"]]


async def got(client: httpx.AsyncClient, path: str, **params: Any) -> dict[str, Any]:
    answer = await client.get(path, params=params)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


# --- The list and Next deal ----------------------------------------------------------------------


async def test_the_list_is_newest_first_and_next_deal_follows_it(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")  # newest is the default
        newest = await got(client, DEALS, owner="everyone", sort="newest")
        mine = await got(client, DEALS)  # Me is the default
        lees = await got(client, DEALS, owner="o2")
        ambers = await got(client, DEALS, owner="everyone", rating="amber")
        words = await got(client, DEALS, owner="everyone", q="logistics")
        second = await got(client, DEALS, owner="everyone", limit=1, offset=1)
        middle = await got(client, f"{DEALS}/503", owner="everyone")
        first = await got(client, f"{DEALS}/502", owner="everyone")
        last = await got(client, f"{DEALS}/506", owner="everyone")
        elsewhere = await got(client, f"{DEALS}/503")  # not in Mia's own list
    # 502 (2 Nov), 503 (20 Oct), 501 (1 Jun), then 506 with no created date; the closed and
    # export deals are out.
    assert ids(everyone) == ids(newest) == ["502", "503", "501", "506"]
    assert everyone["counts"] == {"red": 1, "amber": 2, "green": 1}
    assert (everyone["total"], everyone["owner_name"], everyone["sentence"]) == (4, None, None)
    assert everyone["checked_on"] == "2026-11-04"
    red = everyone["items"][2]
    assert red == {
        "deal_id": "501",
        "name": "Northwind - Fitout",
        "company_key": "101",
        "company_name": "Northwind",
        "pipeline": "Sales Pipeline",
        "stage": "Qualified Deal",
        "days_in_stage": 64,
        "amount_aud": "450000.00",
        "close_date": "2026-10-15",
        "last_contact": "2026-09-20",
        "rating": "red",
        "flags": 6,
        "top_flag": {
            "id": "close_date_passed",
            "words": "The close date passed 20 days ago",
            "action": "Agree a new close date with the client, then change it in HubSpot",
            "counts": True,  # PLAN-V40: it counts toward the rating
        },
        "owner_id": "o1",
        "owner": "Mia Sample",
        "hubspot_url": "https://app.hubspot.com/deals/501",
        "created_in_hubspot": "2026-06-01",
        "next_step": "fix_close_date",
        "flag_ids": [
            "close_date_passed",
            "no_next_step",
            "no_contact",
            "stuck_in_stage",
            "no_decision_maker",
            "few_contacts",
        ],
        "stage_entered": "2026-09-01",
        # PLAN-V40 T1-4: 3 of its 8 checklist items are done (the owner, the amount and the
        # close date are filled). Our copy has no calls or meetings, so engagement isn't known.
        "scores": {
            "admin": {"value": 38, "band": "weak"},
            "engagement": {"value": None, "band": None},
        },
    }
    buttons = {row["deal_id"]: row["next_step"] for row in everyone["items"]}
    assert buttons == {"501": "fix_close_date", "502": "open", "503": "open", "506": "add_contact"}
    assert everyone["items"][3]["created_in_hubspot"] is None  # 506: none, so last
    assert (ids(mine), mine["owner_name"]) == (["502", "501"], "Mia Sample")
    assert (ids(lees), lees["owner_name"]) == (["503", "506"], "Lee Sample")
    assert ids(ambers) == ["502", "506"] and ambers["counts"] == everyone["counts"]
    assert ids(words) == ["502"] and words["total"] == 1
    assert (ids(second), second["total"], second["limit"]) == (["503"], 4, 1)
    assert (middle["position"], middle["total"]) == (2, 4)
    assert middle["previous"] == {"deal_id": "502", "name": "Sample Logistics - Level 3"}
    assert middle["next"] == {"deal_id": "501", "name": "Northwind - Fitout"}
    assert (first["previous"], first["next"]["deal_id"]) == (None, "503")
    assert (last["position"], last["previous"]["deal_id"], last["next"]) == (4, "501", None)
    assert (elsewhere["position"], elsewhere["previous"], elsewhere["next"]) == (None, None, None)
    assert elsewhere["deal"]["rating"] == "green" and elsewhere["total"] == 2


async def test_by_rating_is_red_then_amber_then_green_newest_first_inside_each(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone", sort="rating")
        page = await got(client, DEALS, owner="everyone", sort="rating", limit=2, offset=2)
        middle = await got(client, f"{DEALS}/502", owner="everyone", sort="rating")
        wrong = await client.get(DEALS, params={"owner": "everyone", "sort": "oldest"})
    # Red 501; amber 502 (2 Nov) before 506 (no created date); green 503.
    assert ids(everyone) == ["501", "502", "506", "503"]
    assert (ids(page), page["total"]) == (["506", "503"], 4)
    assert (middle["position"], middle["total"]) == (2, 4)
    assert (middle["previous"]["deal_id"], middle["next"]["deal_id"]) == ("501", "506")
    assert (wrong.status_code, wrong.json()["title"]) == (422, "Some fields need a fix")


async def test_each_rating_groups_count_and_value_are_the_whole_lists_on_every_page(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        pages = [
            await got(client, DEALS, owner="everyone", limit=1, offset=offset)
            for offset in range(4)
        ]
        ambers = await got(client, DEALS, owner="everyone", rating="amber", limit=1)
        words = await got(client, DEALS, owner="everyone", q="sample freight")
        mine = await got(client, DEALS)
    whole = {
        "all": {"count": 4, "value_aud": "720000.00"},  # 503 has no amount: it adds nothing
        "red": {"count": 1, "value_aud": "450000.00"},
        "amber": {"count": 2, "value_aud": "270000.00"},
        "green": {"count": 1, "value_aud": "0.00"},
    }
    assert [ids(page) for page in pages] == [["502"], ["503"], ["501"], ["506"]]
    assert all(page["groups"] == whole for page in pages)
    assert all(page["total"] == 4 for page in pages)
    # The rating switch picks a group, so its counts stay the whole list's.
    assert ids(ambers) == ["502"] and ambers["total"] == 2 and ambers["groups"] == whole
    assert words["groups"] == {  # words narrow the groups too
        "all": {"count": 2, "value_aud": "90000.00"},
        "red": {"count": 0, "value_aud": "0.00"},
        "amber": {"count": 1, "value_aud": "90000.00"},
        "green": {"count": 1, "value_aud": "0.00"},
    }
    assert mine["groups"]["all"] == {"count": 2, "value_aud": "630000.00"}


async def test_a_flag_keeps_only_the_deals_it_flags_and_an_unknown_one_is_refused(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        late = await got(client, DEALS, owner="everyone", flag="close_date_passed")
        no_maker = await got(client, DEALS, owner="everyone", flag="no_decision_maker")
        amber = await got(client, DEALS, owner="everyone", flag="no_decision_maker", rating="amber")
        blank = await got(client, DEALS, owner="everyone", flag="")
        page = await got(client, f"{DEALS}/506", owner="everyone", flag="no_decision_maker")
        unknown = await client.get(DEALS, params={"owner": "everyone", "flag": "too_quiet"})
        one = await client.get(f"{DEALS}/501", params={"flag": "Close date passed"})
        long = await client.get(DEALS, params={"flag": "x" * 41})
    assert (ids(late), late["total"]) == (["501"], 1)  # Reporting's Fix close dates
    assert ids(no_maker) == ["501", "506"]  # its top flag or not
    assert no_maker["counts"] == {"red": 1, "amber": 2, "green": 1}  # the owner's, before it
    assert no_maker["groups"]["all"] == {"count": 2, "value_aud": "540000.00"}
    assert no_maker["groups"]["green"] == {"count": 0, "value_aud": "0.00"}
    assert ids(amber) == ["506"] and amber["groups"]["red"]["count"] == 1
    assert ids(blank) == ["502", "503", "501", "506"]  # a blank flag filters nothing
    assert (page["position"], page["total"], page["previous"]["deal_id"]) == (2, 2, "501")
    for answer in (unknown, one):
        assert answer.status_code == 422, answer.text
        body = answer.json()
        assert (body["code"], body["detail"]) == ("unknown_flag", service.UNKNOWN_FLAG_DETAIL)
        assert body["errors"] == [{"field": "query.flag", "message": service.UNKNOWN_FLAG_DETAIL}]
        assert answer.headers["content-type"].startswith("application/problem+json")
    assert long.status_code == 422


async def test_the_owner_picker_puts_me_first_and_says_why_me_is_empty(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        mias = await got(client, f"{DEALS}/owners")
    async with signed_in(world, "sam", owner=None, features=TICK) as (client, sam):
        sams = await got(client, f"{DEALS}/owners")
        empty = await got(client, DEALS)
    assert mias["me"] == {"owner_id": "o1", "name": "Mia Sample", "deals": 2, "is_me": True}
    assert [(item["name"], item["deals"], item["is_me"]) for item in mias["owners"]] == [
        ("Mia Sample", 2, True),
        ("Lee Sample", 2, False),
    ]
    assert (mias["everyone"], mias["me_sentence"]) == (4, None)
    assert sams["me"] is None and sams["everyone"] == 4
    assert [item["name"] for item in sams["owners"]] == ["Lee Sample", "Mia Sample"]
    assert sams["me_sentence"] == service.NOT_LINKED == empty["sentence"]
    assert empty["items"] == [] and empty["total"] == 0
    assert sam.hubspot_owner_id is None


# --- One deal ----------------------------------------------------------------------------------


async def test_one_deal_has_its_facts_checks_playbook_and_review_state(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
    assert page["deal"]["rating"] == "amber"
    assert (page["next_step"], page["contacts_count"], page["stage_entered"]) == (
        "Send the floor plan",
        3,
        "2026-10-25",
    )
    assert page["fields"] == [
        {"id": "decision_maker_tagged", "label": "decision maker tagged", "value": "Yes"},
        {"id": "strong_incumbent", "label": "strong incumbent", "value": "Yes"},
    ]
    assert page["contacts"] is None  # our copy has no HubSpot contacts yet
    states = {check["id"]: check["state"] for check in page["checks"]}
    # Eight checks, and the three engagement checks of PLAN-V40 after them.
    assert len(page["checks"]) == 11 and states["incumbent_or_competitor"] == "flag"
    assert [check["id"] for check in page["checks"]][8:] == [
        "no_meeting",
        "one_person",
        "close_after_lease",
    ]
    assert states["senior_not_contacted"] == "needs_contacts"
    assert page["missing"] == [{"id": "deal_overview", "label": "deal overview"}]
    assert page["missing_words"] == "Missing: deal overview"
    assert len(page["next_steps"]) == 3 and page["stage_listed"] is True
    assert (page["review"], page["review_can_start"], page["review_note"]) == (
        None,
        False,
        OFF_DETAIL,
    )
    assert page["fills"] is None


async def test_the_contacts_show_once_they_are_copied_without_an_email_or_phone(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    await add(
        world,
        HubSpotContact(
            hubspot_id="201",
            hubspot_company_id="102",
            name="Jo Sample",
            job_title="CFO",
            email="jo@samplelogistics.example",
            phone="0412 345 678",
            last_activity=at(day(7, 1)),
        ),
    )
    await add(world, HubSpotDealContact(hubspot_deal_id="502", hubspot_contact_id="201"))
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        answer = await client.get(f"{DEALS}/502")
    page = answer.json()
    assert page["contacts"] == [
        {
            "name": "Jo Sample",
            "job_title": "CFO",
            "last_contact": "2026-07-01",
            "last_call": None,  # no call with Jo is logged
            "last_call_outcome": None,
        }
    ]
    assert "samplelogistics.example" not in answer.text and "0412" not in answer.text
    senior = next(check for check in page["checks"] if check["id"] == "senior_not_contacted")
    assert (senior["state"], senior["words"]) == ("flag", "Not contacted for 4 months: the CFO")


# --- Since your last contact, and each person's last call (PLAN-V32 T2-3) -----------------------

WITH_RESEARCH: tuple[Feature, ...] = (*TICK, "companies.research")


def a_sign(kind: str, when: str | None, label: str, *, url: str | None = None) -> ReportSign:
    return ReportSign(
        kind=kind,
        label=label,
        what_happened=f"{label}, as of {when}.",
        date=when,
        points=5,
        source="web",
        source_url=url,
        checked=True,
    )


def a_report(hubspot_id: str, name: str, *signs: ReportSign, finished: date) -> ResearchReport:
    """A finished research report of a HubSpot company, with these signs."""
    body = CompanyReport(
        lead_id=uuid.uuid4(),
        company=name,
        hubspot_id=hubspot_id,
        result="pass",
        result_label="Pass",
        tier="A",
        score=81,
        summary=f"{name} is growing.",
        signs=list(signs),
        researched_at=at(finished),
    )
    return ResearchReport(
        id=uuid.uuid4(),
        company_key=f"hubspot:{hubspot_id}",
        company_name=name,
        hubspot_id=hubspot_id,
        name_key=name.casefold(),
        status="done",
        style="standard",
        report=body.model_dump(mode="json"),
        finished_at=at(finished),
    )


def a_call(
    call_id: str,
    company_id: str,
    when: datetime | None,
    *,
    contact_id: str | None = None,
    outcome: str | None = "Connected",
) -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=call_id,
        hubspot_company_id=company_id,
        hubspot_contact_id=contact_id,
        called_at=when,
        outcome=outcome,
    )


def a_contact(contact_id: str, name: str, title: str) -> HubSpotContact:
    return HubSpotContact(
        hubspot_id=contact_id, hubspot_company_id="102", name=name, job_title=title
    )


async def test_each_contact_has_their_last_call_and_how_it_went(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    await add(
        world,
        a_contact("201", "Jo Sample", "CFO"),
        a_contact("202", "Dana Reid", "COO"),
        a_contact("203", "Tom Hale", "Office Manager"),
    )
    await add(
        world,
        *(HubSpotDealContact(hubspot_deal_id="502", hubspot_contact_id=c) for c in ("201", "202")),
        HubSpotDealContact(hubspot_deal_id="502", hubspot_contact_id="203"),
        a_call("301", "102", at(day(10, 20)), contact_id="201", outcome="Connected"),
        # Jo's newest: 2 pm on 2 Nov in UTC is 1 am on 3 Nov in Melbourne
        a_call("302", "102", datetime(2026, 11, 2, 14, tzinfo=UTC), contact_id="201", outcome=None),
        a_call("303", "102", None, contact_id="201", outcome="Busy"),  # no time: not a last call
        a_call("304", "102", at(day(10, 30)), contact_id="202", outcome="No answer"),
        a_call("305", "102", at(day(11, 3)), outcome="Connected"),  # with no contact
    )
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
    calls = {
        person["name"]: (person["last_call"], person["last_call_outcome"])
        for person in page["contacts"]
    }
    assert calls == {
        "Jo Sample": ("2026-11-03", None),  # the newest, by its Melbourne day
        "Dana Reid": ("2026-10-30", "No answer"),
        "Tom Hale": (None, None),
    }

    # One query for all of a deal's contacts, and none for a deal with no contacts
    for contact_ids, queries, with_a_call in (
        (["201", "202", "203", "201"], 1, ["201", "202"]),
        ([], 0, []),
    ):
        async with world.factory() as session:
            seen: list[object] = []
            event.listen(session.sync_session, "do_orm_execute", seen.append)
            found = await store.last_calls(session, contact_ids)
        assert (len(seen), sorted(found)) == (queries, with_a_call)


async def test_since_your_last_contact_shows_the_news_after_it_with_the_research_tick(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    """Deal 502's last contact was a call on 1 Nov; deal 506's was on 3 Nov, with no call that
    day. Today is 4 Nov."""
    await a_copy(world)
    report = a_report(
        "102",
        "Sample Logistics Pty Ltd",
        a_sign("before", "2026-10-30", "Before the last contact"),
        a_sign("lease_ending", "2026-11-02", "Lease ends"),  # its date is the lease's end
        a_sign("hiring", "2026-11-03", "Hiring 40 roles in Sydney", url="https://jobs.example/1"),
        a_sign("whole_month", "2026-11", "In November"),  # 1 Nov: not after it
        a_sign("funding", "2026-11-04", "Raised new funding"),  # today counts
        a_sign("tomorrow", "2026-11-05", "Tomorrow"),
        a_sign("office", "2026-11-02", "Opened a Brisbane office"),
        a_sign("office_two", "2026-11-02", "A fourth piece of news"),  # 3 at most
        a_sign("undated", None, "No date"),
        finished=day(11, 2),
    )
    await add(
        world,
        report,
        a_report(
            "103",
            "Sample Freight Pty Ltd",
            a_sign("hiring", "2026-11-04", "Hiring"),
            finished=day(10, 20),
        ),
        a_call("301", "102", at(day(11, 1))),  # 502's last contact was a call
        a_call("302", "103", at(day(11, 2))),  # the day before 506's last contact
    )
    settings["deal_review_enabled"] = True  # still, the page asks nothing of Claude
    async with signed_in(world, "mia", owner="o1", features=WITH_RESEARCH) as (client, _):
        page = await got(client, f"{DEALS}/502")
        other = await got(client, f"{DEALS}/506", owner="everyone")
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        no_tick = await got(client, f"{DEALS}/502", owner="everyone")

    assert page["deal"]["last_contact"] == "2026-11-01"
    assert page["since_last_contact"] == {
        "last_contact": "2026-11-01",
        "by_call": True,
        "report_id": str(report.id),
        "items": [
            {
                "date": "2026-11-04",
                "label": "Raised new funding",
                "what_happened": "Raised new funding, as of 2026-11-04.",
                "source": "web",
                "source_url": None,
            },
            {
                "date": "2026-11-03",
                "label": "Hiring 40 roles in Sydney",
                "what_happened": "Hiring 40 roles in Sydney, as of 2026-11-03.",
                "source": "web",
                "source_url": "https://jobs.example/1",
            },
            {
                "date": "2026-11-02",
                "label": "Opened a Brisbane office",
                "what_happened": "Opened a Brisbane office, as of 2026-11-02.",
                "source": "web",
                "source_url": None,
            },
        ],
    }
    since = other["since_last_contact"]
    assert (since["last_contact"], since["by_call"]) == ("2026-11-03", False)
    assert [item["label"] for item in since["items"]] == ["Hiring"]
    assert no_tick["since_last_contact"] is None  # the Research tick
    assert claude.requests == []


async def test_since_your_last_contact_is_left_out_with_no_fresh_report_or_no_news(
    world: World, settings: dict[str, Any]
) -> None:
    """Today is 4 Nov: a report finished more than 30 days ago isn't fresh."""
    await a_copy(world)
    await add(
        world,
        a_report(
            "102",
            "Sample Logistics Pty Ltd",
            a_sign("hiring", "2026-11-03", "Hiring"),
            finished=day(10, 4),
        ),  # 31 days old
        a_report(
            "103",
            "Sample Freight Pty Ltd",
            a_sign("old", "2026-10-01", "Old news"),
            finished=day(11, 2),
        ),  # fresh, but nothing since 2 Nov
    )
    async with signed_in(world, "mia", owner="o1", features=WITH_RESEARCH) as (client, _):
        stale = await got(client, f"{DEALS}/502")
        no_news = await got(client, f"{DEALS}/503", owner="everyone")
        no_report = await got(client, f"{DEALS}/501")
    assert stale["since_last_contact"] is None
    assert no_news["since_last_contact"] is None
    assert no_report["since_last_contact"] is None


async def test_a_closed_or_unknown_deal_is_not_on_the_tab(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        closed = await client.get(f"{DEALS}/504")
        export = await client.get(f"{DEALS}/505")
        unknown = await client.get(f"{DEALS}/999")
        start = await client.post(f"{DEALS}/504/review", json={})
    for answer, code in (
        (closed, "deal_not_active"),
        (export, "deal_not_active"),
        (unknown, "deal_not_found"),
        (start, "deal_not_active"),
    ):
        assert (answer.status_code, answer.json()["code"]) == (404, code), answer.text


async def test_a_companys_record_gives_the_id_of_each_deal_this_page_opens(
    world: World, settings: dict[str, Any]
) -> None:
    """PLAN-V40 T4-5: a company's page links a deal's name to its page here. The record gives the
    deal's id only when that page opens it, so the link never leads to a 404. The record's `state`
    reads the stage's label, which can say open while HubSpot marks the stage closed (504)."""
    await a_copy(world)
    features: tuple[Feature, ...] = (*TICK, "companies.companies")
    async with signed_in(world, "mia", owner="o1", features=features) as (client, _):
        records = [await got(client, f"{API}/{key}") for key in ("101", "102", "103")]
        found = {
            deal["name"]: (deal["state"], deal["deal_id"])
            for record in records
            for deal in record["deals"]
        }
        assert found == {
            "Northwind - Fitout": ("open", "501"),
            "Northwind - Old": ("open", None),  # its label reads open; its stage is closed
            "Sample Logistics - Level 3": ("open", "502"),
            "Sample Logistics - Export": ("open", None),  # an export row has no stage
            "Sample Freight - New office": ("open", "503"),
            "Sample Freight - Level 2": ("open", "506"),
        }
        # The same rule as the deal's page: each id given opens, and each left out answers 404.
        for deal_id in ("501", "502", "503", "506"):
            assert (await client.get(f"{DEALS}/{deal_id}")).status_code == 200, deal_id
        for deal_id in ("504", "505"):
            answer = await client.get(f"{DEALS}/{deal_id}")
            assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_active")


# --- The review --------------------------------------------------------------------------------


async def wait_ready(client: httpx.AsyncClient, deal_id: str, review_id: str) -> dict[str, Any]:
    """As the page does: read the review again until it is ready or failed."""
    for _ in range(100):
        found = await got(client, f"{DEALS}/{deal_id}/reviews/{review_id}")
        if found["status"] != "reviewing":
            return found
        await asyncio.sleep(0.05)
    raise AssertionError("the review never finished")


async def test_opening_a_deal_starts_its_review_and_the_page_reads_it_until_ready(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    await add(
        world,
        HubSpotCall(
            hubspot_id="301",
            hubspot_company_id="102",
            called_at=at(day(11, 1)),
            outcome="Connected",
            note="Another fitout firm is pitching. We spoke to their COO as well.",
        ),
    )
    settings["deal_review_enabled"] = True
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, mia):
        before = await got(client, f"{DEALS}/502")
        started = await client.post(f"{DEALS}/502/review", json={})
        assert started.status_code == 202, started.text
        review_id = started.json()["id"]
        assert started.json()["status"] == "reviewing" and started.json()["review"] is None
        ready = await wait_ready(client, "502", review_id)
        again = await client.post(f"{DEALS}/502/review", json={})  # opened again: free
        page = await got(client, f"{DEALS}/502")
        # Review anyway (PLAN-V40 choice 29): Review again alone gives back the unchanged one.
        anew = await client.post(f"{DEALS}/502/review", json={"again": True, "anyway": True})
        newer = await wait_ready(client, "502", anew.json()["id"])
    assert (before["review"], before["review_can_start"], before["review_note"]) == (
        None,
        True,
        None,
    )
    assert ready["status"] == "ready" and ready["review"]["this_week"] is not None
    assert (again.status_code, again.json()["id"], again.json()["reused"]) == (200, review_id, True)
    assert page["review"]["id"] == review_id and page["review"]["status"] == "ready"
    assert page["fills"] is None  # its fills weren't previewed yet
    assert anew.status_code == 202 and anew.json()["id"] != review_id
    assert newer["status"] == "ready"
    assert len([call for call in claude.requests if call.step == "deal_review"]) == 2
    rows = await all_rows(world, DealReview)
    assert {row.made_by for row in rows} == {mia.id}
    assert isinstance(world.app.state.deal_review_runner, ReviewRunner)


async def test_a_viewer_reads_a_ready_review_but_never_starts_a_paid_one(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    settings["deal_review_enabled"] = True
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
        start = await client.post(f"{DEALS}/502/review", json={})
        await add(
            world,
            DealReview(
                hubspot_deal_id="502",
                status="ready",
                review={"this_week": {"text": "Call the COO.", "sources": ["C1"]}},
                finished_at=datetime.now(UTC),
            ),
        )
        later = await got(client, f"{DEALS}/502")
    assert (page["review"], page["review_can_start"]) == (None, False)
    assert page["review_note"] == service.VIEWER_NOTE
    assert (start.status_code, start.json()["code"]) == (403, "viewer_read_only")
    assert later["review"]["status"] == "ready"  # a ready one shows
    assert not claude.requests


async def test_the_switch_and_the_day_cap_stop_a_review_from_starting(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        off = await client.post(f"{DEALS}/502/review", json={})
        settings["deal_review_enabled"] = True
        await add(
            world,
            SearchLog(
                app="companies",
                step="deal_review",
                model="claude-sonnet-5-5",
                cost_usd=Decimal("5.00"),
                answer_ok=True,
                created_at=datetime.now(UTC),
            ),
        )
        capped = await client.post(f"{DEALS}/502/review", json={})
        page = await got(client, f"{DEALS}/502")
    assert (off.status_code, off.json()["code"], off.json()["detail"]) == (
        409,
        "deal_review_off",
        OFF_DETAIL,
    )
    assert (capped.status_code, capped.json()["code"]) == (409, "deal_review_day_cap")
    assert page["review_can_start"] is False
    assert page["review_note"] == day_cap_words(Decimal("5"))
    assert not claude.requests and await all_rows(world, DealReview) == []


async def test_a_review_made_with_research_is_only_for_the_research_tick(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    secret = DealReview(
        hubspot_deal_id="502",
        status="ready",
        review={"this_week": {"text": "Use the new office news.", "sources": ["R1"]}},
        report_used=True,
        finished_at=datetime.now(UTC),
    )
    await add(world, secret)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
        hidden = await client.get(f"{DEALS}/502/reviews/{secret.id}")
        other = await client.get(f"{DEALS}/501/reviews/{secret.id}")
    async with signed_in(
        world, "rae", owner="o2", features=("companies.deals", "companies.research")
    ) as (client, _):
        shown = await got(client, f"{DEALS}/502")
    assert page["review"] is None
    assert (hidden.status_code, hidden.json()["code"]) == (404, "review_not_found")
    assert (other.status_code, other.json()["code"]) == (404, "review_not_found")
    assert shown["review"]["id"] == str(secret.id)


# --- Who may -------------------------------------------------------------------------------------


async def test_the_tab_is_behind_the_deals_tick(world: World, settings: dict[str, Any]) -> None:
    await a_copy(world)
    paths = [DEALS, f"{DEALS}/owners", f"{DEALS}/502", f"{DEALS}/502/reviews/{uuid.uuid4()}"]
    async with world.browser() as nobody:
        for path in paths:
            assert (await nobody.get(path)).status_code == 401, path
    async with signed_in(
        world, "noah", owner="o2", features=("companies.companies", "companies.call_logs")
    ) as (client, _):
        for answer in [
            *[await client.get(path) for path in paths],
            await client.post(f"{DEALS}/502/review", json={}),
        ]:
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")


async def test_whose_deals_a_person_sees_is_one_check(
    world: World, settings: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """L10 changes one function: here, only my own deals. The list, the picker, a deal's page,
    its review and its fills all follow it."""
    await a_copy(world)
    monkeypatch.setattr(visibility, "may_see_deal", lambda access, owner_id: owner_id == access.me)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")
        lees = await got(client, DEALS, owner="o2")
        owners = await got(client, f"{DEALS}/owners")
        page = await client.get(f"{DEALS}/503")
        start = await client.post(f"{DEALS}/503/review", json={})
        fills = await client.get(f"{DEALS}/503/fills", params={"review_id": str(uuid.uuid4())})
    assert ids(everyone) == ["502", "501"] and ids(lees) == []  # newest first
    assert [item["owner_id"] for item in owners["owners"]] == ["o1"] and owners["everyone"] == 2
    for answer in (page, start, fills):
        assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_found")
    assert await all_rows(world, HubSpotWrite) == []


class Still:
    """A runner that starts nothing, so only what `open_review` itself reads is seen."""

    def __init__(self) -> None:
        self.started: list[uuid.UUID] = []

    def running(self, review_id: uuid.UUID) -> bool:
        return False

    def start(self, review_id: uuid.UUID, context: object) -> None:
        self.started.append(review_id)


async def test_starting_a_review_reads_the_deal_and_its_stage_only(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PLAN-V40 T1-5, finding 9. Starting a review needs to know who may see the deal and
    whether it is active. It used to read the whole deal page first: the contacts, the company's
    calls and meetings and its offices, on every start, and then used none of them."""
    await a_copy(world)

    def never(*args: object, **more: object) -> None:
        raise AssertionError("starting a review read more than the deal and its stage")

    for name in ("one_deal", "company_touches", "lease_ends", "deal_contacts", "last_calls"):
        monkeypatch.setattr(store, name, never)
    runner = Still()
    made = Settings(_env_file=None, anthropic_api_key=None, deal_review_enabled=True)

    async def start(deal_id: str) -> tuple[Any, bool]:
        async with world.factory() as session:
            return await service.open_review(
                session,
                DealAccess.of(None),
                deal_id,
                again=False,
                settings=made,
                runner=cast("ReviewRunner", runner),
                now=datetime.now(UTC),
            )

    out, ready = await start("502")
    assert (out.status, ready) == ("reviewing", False) and runner.started == [out.id]
    for deal_id, code in (("504", "deal_not_active"), ("999", "deal_not_found")):
        with pytest.raises(Problem) as refused:
            await start(deal_id)
        assert refused.value.code == code
    assert len(runner.started) == 1  # a refused start runs nothing


async def test_sign_in_off_shows_everyones_deals_for_me() -> None:
    """With sign-in off nobody is signed in, so Me is everyone (the service, with no account)."""
    access = DealAccess.of(None)
    assert (access.me, access.reports, access.reads_only) == (None, True, False)
