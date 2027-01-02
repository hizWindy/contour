"""PLAN-V41 T3-1: the Try again list through its routes, on a small made-up copy of HubSpot. Each
rule on its own is in `test_try_again_rules.py`.

- The list and its order, for a morning in Melbourne and the same moment in Perth.
- What takes someone off: somebody got through, a wrong number, a meeting, "Stop trying", a
  weekend, and a call in the last 24 hours, by me or a teammate.
- My own calls only, each once, and a call logged in Contour counts before it is sent.
- A note shows with no email address and no phone number.
- No HubSpot user, no tick, a Viewer, and a page at a time.

Made-up companies and people only. Nothing here asks HubSpot or Claude.
"""

import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

from apps.companies import try_again_store as store
from apps.companies.accounts.models import AccountPick, AccountScan
from apps.companies.helper_models import CallRest
from core import own_bookings
from core.api.deps import settings_dependency
from core.auth.models import User
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotSync,
)
from core.own_bookings import OwnBooking
from tests.companies.helpers import add, company
from tests.companies.test_call_notes_history import a_note
from tests.companies.test_weekly_report import browser, rep
from tests.core.auth_world import World

pytestmark = pytest.mark.integration

API = "/api/v1/companies/try-again"
STOPS = f"{API}/stops"
MELBOURNE = ZoneInfo("Australia/Melbourne")
PERTH = ZoneInfo("Australia/Perth")
JO, SAM, PRIYA, LEE, ASH = "501", "502", "503", "504", "505"


def at(day: int, hour: int, minute: int = 0, zone: ZoneInfo = MELBOURNE) -> datetime:
    """A time in November 2026, on that city's clock. The 19th is a Thursday."""
    return datetime(2026, 11, day, hour, minute, tzinfo=zone)


MORNING = at(19, 10)


@pytest.fixture(autouse=True)
def a_thursday_morning(world: World) -> None:
    world.clock.now = MORNING.astimezone(UTC)


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """The settings the routes see. A test changes them with `settings.update(...)`."""
    chosen: dict[str, Any] = {}
    world.app.dependency_overrides[settings_dependency] = lambda: Settings(_env_file=None, **chosen)
    yield chosen


def contact(hubspot_id: str, name: str, company_id: str, title: str | None = None) -> Any:
    return HubSpotContact(
        hubspot_id=hubspot_id,
        name=name,
        hubspot_company_id=company_id,
        job_title=title,
        email=f"{name.split()[0].lower()}@sample.example",
        phone="03 9000 0000",
    )


CALLS = iter(range(9_000, 10_000))


def call(
    who: str | None,
    called_at: datetime,
    outcome: str | None = "No answer",
    *,
    company_id: str | None = None,
    owner: str | None = "o1",
    note: str | None = None,
) -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=str(next(CALLS)),
        hubspot_contact_id=who,
        hubspot_company_id=company_id or COMPANY_OF.get(who or ""),
        called_at=called_at,
        outcome=outcome,
        owner_id=owner,
        note=note,
    )


COMPANY_OF = {JO: "201", SAM: "202", PRIYA: "203", LEE: "204", ASH: "205"}


async def the_companies(world: World) -> None:
    await add(
        world,
        company("201", "Sample Logistics", city="Melbourne", state="VIC"),
        company("202", "Northwind", city="Perth", state="WA"),
        company("203", "Sample Labs", city="Geelong", state="VIC"),
        company("204", "Sample Health"),
        company("205", "Sample Foods", city="Sydney", state="NSW"),
        contact(JO, "Jo Sample", "201", "Office manager"),
        contact(SAM, "Sam Sample", "202"),
        contact(PRIYA, "Priya Sample", "203"),
        contact(LEE, "Lee Sample", "204"),
        contact(ASH, "Ash Sample", "205"),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="brief",
            pipeline="Sales",
            label="Brief",
            closed=False,
        ),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="lost",
            pipeline="Sales",
            label="Closed lost",
            closed=True,
        ),
        HubSpotDeal(
            hubspot_deal_id="d5",
            hubspot_company_id="205",
            name="Sample Foods, new office",
            stage="Brief",
            pipeline_id="default",
            stage_id="brief",
        ),
        HubSpotDeal(
            hubspot_deal_id="d3",
            hubspot_company_id="203",
            name="Sample Labs, level 4",
            stage="Closed lost",
            pipeline_id="default",
            stage_id="lost",
        ),
        HubSpotSync(
            mode="changes",
            trigger="schedule",
            status="done",
            started_at=at(19, 6),
            finished_at=at(19, 6, 5),
        ),
    )


async def jos_calls(world: World) -> User:
    """Jo Sample's fortnight: five people nobody got through to."""
    user = await rep(world, "jo")
    await the_companies(world)
    await add(
        world,
        call(JO, at(17, 15)),
        call(JO, at(13, 14, 30), "Left voicemail"),
        call(SAM, at(16, 15, zone=PERTH), "Busy"),
        call(PRIYA, at(16, 10), "Left live message"),
        call(LEE, at(12, 9, 30)),
        call(ASH, at(11, 10, 30)),
    )
    return user


async def listed(client: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    response = await client.get(API, params=params)
    assert response.status_code == 200, response.text
    found: dict[str, Any] = response.json()
    return found


def names(page: dict[str, Any]) -> list[str]:
    return [item["person_name"] or item["company_name"] for item in page["items"]]


def by_name(page: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return dict(zip(names(page), page["items"], strict=True))


# --- The list, and its order ---------------------------------------------------------------------


async def test_a_morning_in_melbourne_and_the_same_moment_in_perth(world: World) -> None:
    await jos_calls(world)
    async with browser(world, "jo") as client:
        page = await listed(client)
        # A good time now, then the open deal, then the newest call.
        assert names(page) == [
            "Jo Sample",
            "Ash Sample",
            "Sam Sample",
            "Priya Sample",
            "Lee Sample",
        ]
        assert (page["state"], page["sentence"], page["weekend"]) == ("ready", None, False)
        assert (page["total"], page["good_now"]) == (5, 1)
        assert datetime.fromisoformat(page["copied_until"]) == at(19, 6)
        rows = by_name(page)
        assert rows["Jo Sample"] == {
            "key": "contact:501",
            "contact_id": JO,
            "person_name": "Jo Sample",
            "person_title": "Office manager",
            "company_key": "201",
            "company_name": "Sample Logistics",
            "last_at": "2026-11-17T04:00:00Z",
            "last_outcome": "No answer",
            "last_note": None,
            "tries": 2,
            "suggestion": "call",
            "part": "morning",
            "words": "You tried twice in the afternoon. Try a morning.",
            "good_now": True,
            "city": "Melbourne",
            "time_zone": "Australia/Melbourne",
            "open_deal": False,
            "my_account": False,
        }
        # It is 7:00 am in Perth, so Sam waits for the morning there.
        sam = rows["Sam Sample"]
        assert (sam["city"], sam["part"], sam["good_now"]) == ("Perth", "morning", False)
        assert sam["words"] == "You tried once in the afternoon. Try a morning."
        # Geelong goes by its state's capital. HubSpot doesn't know where Lee's company is.
        assert rows["Priya Sample"]["city"] == "Melbourne"
        assert (rows["Lee Sample"]["city"], rows["Lee Sample"]["time_zone"]) == (
            None,
            "Australia/Melbourne",
        )
        assert [name for name, row in rows.items() if row["open_deal"]] == ["Ash Sample"]

    # 12:30 in Melbourne is 9:30 in Perth: midday here, and the morning there.
    world.clock.now = at(19, 12, 30).astimezone(UTC)
    async with browser(world, "jo") as client:
        later = await listed(client)
    assert later["good_now"] == 5
    rows = by_name(later)
    assert (rows["Sam Sample"]["part"], rows["Sam Sample"]["good_now"]) == ("morning", True)
    assert (rows["Jo Sample"]["part"], rows["Jo Sample"]["good_now"]) == ("midday", True)
    assert names(later)[:2] == ["Ash Sample", "Jo Sample"]


async def test_this_months_accounts_come_before_the_rest(world: World) -> None:
    user = await jos_calls(world)
    month = date(2026, 11, 1)
    await add(
        world,
        AccountScan(
            month=month,
            status="done",
            owner_ids=[user.hubspot_owner_id],
            cap_usd=1,
            started_at=at(3, 6),
            finished_at=at(3, 7),
        ),
        AccountPick(
            month=month,
            owner_id="o1",
            hubspot_id="204",
            company_name="Sample Health",
            rank=1,
            score=80,
            reasons=[],
        ),
    )
    async with browser(world, "jo") as client:
        page = await listed(client)
    # Both are first after the good time now: the newest of the two calls leads.
    assert names(page)[:3] == ["Jo Sample", "Lee Sample", "Ash Sample"]
    assert by_name(page)["Lee Sample"]["my_account"] is True


async def test_a_page_at_a_time(world: World) -> None:
    await jos_calls(world)
    async with browser(world, "jo") as client:
        whole = await listed(client)
        first = await listed(client, limit=2)
        second = await listed(client, limit=2, offset=2)
        past = await listed(client, limit=2, offset=10)
        too_many = await client.get(API, params={"limit": 101})
    assert names(first) + names(second) == names(whole)[:4]
    assert {page["total"] for page in (first, second, past)} == {5}
    assert {page["good_now"] for page in (first, second, past)} == {1}
    assert past["items"] == []
    assert too_many.status_code == 422


# --- What takes someone off ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("what", "row", "off"),
    [
        ("I got through", call(JO, at(18, 9), "Connected"), True),
        ("a wrong number", call(JO, at(18, 9), "Wrong number"), True),
        ("a teammate got through", call(JO, at(18, 9), "Connected", owner="o2"), True),
        (
            "a teammate reached their company, and the call names nobody",
            call(None, at(18, 9), "Connected", company_id="201", owner="o2"),
            True,
        ),
        (
            "a teammate reached someone else there",
            call("599", at(18, 9), "Connected", company_id="201", owner="o2"),
            False,
        ),
        (
            "a teammate got through before my try",
            call(JO, at(16, 9), "Connected", owner="o2"),
            False,
        ),
        ("I rang this morning", call(JO, at(19, 9), "No answer"), True),
        ("a teammate rang this morning", call(JO, at(19, 9), "No answer", owner="o2"), True),
        ("somebody with no name in HubSpot rang", call(JO, at(19, 9), owner=None), True),
    ],
)
async def test_a_later_call_takes_them_off(
    world: World, what: str, row: HubSpotCall, off: bool
) -> None:
    await jos_calls(world)
    await add(world, HubSpotCall(**_values(row)))
    async with browser(world, "jo") as client:
        assert ("Jo Sample" not in names(await listed(client))) is off, what


def _values(row: HubSpotCall) -> dict[str, Any]:
    """A fresh copy of a made-up call: one row object can't be saved by two tests."""
    return {
        key: getattr(row, key)
        for key in (
            "hubspot_id",
            "hubspot_contact_id",
            "hubspot_company_id",
            "called_at",
            "outcome",
            "owner_id",
        )
    }


def meeting(starts_at: datetime, **more: Any) -> HubSpotMeeting:
    return HubSpotMeeting(hubspot_id=str(next(CALLS)), title="Intro", starts_at=starts_at, **more)


@pytest.mark.parametrize(
    ("what", "more", "off"),
    [
        ("a meeting ahead", {"starts_at": at(24, 10), "contact_ids": [JO]}, True),
        ("a meeting since my try", {"starts_at": at(18, 10), "contact_ids": [JO]}, True),
        ("a meeting before my try", {"starts_at": at(10, 10), "contact_ids": [JO]}, False),
        (
            "it was called off",
            {"starts_at": at(24, 10), "contact_ids": [JO], "outcome": "CANCELED"},
            False,
        ),
        (
            "with their company, naming nobody",
            {"starts_at": at(24, 10), "hubspot_company_id": "201"},
            True,
        ),
        (
            "with someone else there",
            {"starts_at": at(24, 10), "hubspot_company_id": "201", "contact_ids": ["599"]},
            False,
        ),
    ],
)
async def test_a_meeting_takes_them_off(
    world: World, what: str, more: dict[str, Any], off: bool
) -> None:
    await jos_calls(world)
    await add(world, meeting(**more))
    async with browser(world, "jo") as client:
        assert ("Jo Sample" not in names(await listed(client))) is off, what


async def test_my_own_booking_counts_before_hubspots_copy_has_it(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    user = await jos_calls(world)

    async def upcoming(session: Any, specs: Any, user_id: uuid.UUID, now: Any, **_: Any) -> Any:
        assert user_id == user.id
        return [
            OwnBooking(
                id=uuid.uuid4(),
                title="Intro",
                starts_at=at(24, 10),
                ends_at=at(24, 11),
                time_zone="Australia/Melbourne",
                when_label="Tue 24 Nov, 10:00 am",
                place_kind="online",
                place=None,
                company_id="201",
                company_name="Sample Logistics",
                contact_id=JO,
                contact_name="Jo Sample",
            )
        ]

    monkeypatch.setattr(own_bookings, "upcoming", upcoming)
    async with browser(world, "jo") as client:
        assert "Jo Sample" not in names(await listed(client))


async def test_nobody_at_a_weekend(world: World) -> None:
    await jos_calls(world)
    world.clock.now = at(21, 10).astimezone(UTC)  # Saturday
    async with browser(world, "jo") as client:
        page = await listed(client)
    assert (page["state"], page["weekend"], page["total"], page["items"]) == ("ready", True, 0, [])


async def test_the_three_numbers_are_settings(world: World, settings: dict[str, Any]) -> None:
    await jos_calls(world)
    async with browser(world, "jo") as client:
        settings.update(try_again_days=2)
        assert names(await listed(client)) == ["Jo Sample"]
        settings.update(try_again_days=14, try_again_gap_hours=48)
        assert "Jo Sample" not in names(await listed(client))
        settings.update(try_again_gap_hours=24, try_again_most=2)
        jo = by_name(await listed(client))["Jo Sample"]
    assert (jo["suggestion"], jo["part"], jo["good_now"]) == ("email", None, False)
    assert jo["words"] == "2 tries, no answer. Try an email."


# --- Whose calls, and which ones -----------------------------------------------------------------


async def test_it_is_always_my_own_list(world: World) -> None:
    await jos_calls(world)
    await rep(world, "sam", owner="o2")
    await rep(world, "boss", owner="o3", role="platform_admin", features=())
    async with browser(world, "sam") as client:
        assert (await listed(client))["total"] == 0
    async with browser(world, "boss") as client:
        assert (await listed(client))["total"] == 0


async def test_a_call_logged_in_contour_counts_at_once_and_once(world: World) -> None:
    user = await jos_calls(world)
    await add(
        world,
        # Still in To confirm, so HubSpot doesn't have it: Priya answered this morning.
        a_call_note(
            user, at(19, 9), "203", PRIYA, "Priya Sample", "Connected", status="to_confirm"
        ),
        # Someone new, rung yesterday, whom our copy of HubSpot doesn't have.
        a_call_note(user, at(18, 9), "206", "506", "Kim Sample", "No answer"),
        # Nobody was named: a try for the company.
        a_call_note(user, at(18, 9, 15), "207", None, None, "Left voicemail"),
        # The notes of a meeting aren't a call.
        a_call_note(user, at(18, 11), "208", "508", "Max Sample", "No answer", source="transcript"),
    )
    async with browser(world, "jo") as client:
        page = await listed(client)
    rows = by_name(page)
    assert "Priya Sample" not in rows
    assert "Max Sample" not in rows
    assert (rows["Kim Sample"]["key"], rows["Kim Sample"]["company_name"]) == (
        "contact:506",
        "Made-up company 206",
    )
    alone = rows["Made-up company 207"]
    assert (alone["key"], alone["contact_id"], alone["last_outcome"]) == (
        "company:207",
        None,
        "Left voicemail",
    )


def a_call_note(
    user: User,
    called_at: datetime,
    company_key: str,
    contact_id: str | None,
    person_name: str | None,
    outcome: str,
    *,
    status: str = "logged",
    source: str = "typed",
    said: str = "Rang them.",
) -> Any:
    note = a_note(
        user.id,
        called_at,
        said,
        status=status,
        company=(company_key, f"Made-up company {company_key}"),
        person_name=person_name,
        outcome=outcome,
    )
    note.contact_id = contact_id
    note.source = source
    return note


async def test_a_call_to_the_company_goes_once_i_rang_a_person_there(world: World) -> None:
    await jos_calls(world)
    await add(
        world,
        call(None, at(16, 11), company_id="201"),  # before I rang Jo there
        call(None, at(17, 11), company_id="202"),  # after I rang Sam there
    )
    async with browser(world, "jo") as client:
        keys = [item["key"] for item in (await listed(client))["items"]]
    assert "company:201" not in keys
    assert "company:202" in keys


async def test_a_note_shows_with_no_email_and_no_phone_number(world: World) -> None:
    user = await jos_calls(world)
    said = "Left a message.\nJo is on 0412 345 678 or jo.sample@northwind.example after lunch."
    await add(
        world,
        call(JO, at(18, 9, 30), "Left live message", note=said),
        a_call_note(user, at(18, 9, 40), "206", "506", "Kim Sample", "No answer", said=said),
    )
    world.clock.now = at(19, 10).astimezone(UTC)
    async with browser(world, "jo") as client:
        response = await client.get(API)
    rows = by_name(response.json())
    for who in ("Jo Sample", "Kim Sample"):
        assert rows[who]["last_note"].startswith("Left a message. Jo is on")
        assert "after lunch" in rows[who]["last_note"]
    for hidden in ("0412", "@northwind.example", "9000 0000", "@sample.example"):
        assert hidden not in response.text


async def test_when_they_picked_up_before(world: World) -> None:
    """Tried in every part of the day: then it says when that company picked up, whoever rang."""
    await jos_calls(world)
    await add(
        world,
        call(JO, at(16, 9)),
        call(JO, at(12, 12, 30)),
        call("599", datetime(2026, 7, 7, 12, 30, tzinfo=MELBOURNE), "Connected", company_id="201"),
    )
    async with browser(world, "jo") as client:
        row = by_name(await listed(client))["Jo Sample"]
    assert row["tries"] == 4
    assert row["words"] == (
        "You tried every part of the day. Try midday: that's when they picked up before."
    )


# --- Stop trying, and Undo -----------------------------------------------------------------------


async def test_stop_trying_then_undo(world: World) -> None:
    await jos_calls(world)
    async with browser(world, "jo") as client:
        first = await client.post(STOPS, json={"contact_id": JO, "company_key": "201"})
        again = await client.post(STOPS, json={"contact_id": JO, "company_key": "201"})
        assert (first.status_code, again.status_code) == (201, 201)
        assert first.json() == again.json()  # one row
        assert "Jo Sample" not in names(await listed(client))
        async with world.factory() as db:
            row = await db.get(CallRest, uuid.UUID(first.json()["id"]))
            assert row is not None
            assert (row.person_name, row.company_name) == ("Jo Sample", "Sample Logistics")
        undo = f"{STOPS}/{first.json()['id']}"
        assert (await client.delete(undo)).status_code == 204
        assert (await client.delete(undo)).status_code == 204
        assert names(await listed(client))[0] == "Jo Sample"


async def test_stop_trying_a_company_with_no_person(world: World) -> None:
    await jos_calls(world)
    await add(world, call(None, at(17, 11), company_id="206"))
    async with browser(world, "jo") as client:
        assert "company:206" in [item["key"] for item in (await listed(client))["items"]]
        assert (await client.post(STOPS, json={"company_key": "206"})).status_code == 201
        assert "company:206" not in [item["key"] for item in (await listed(client))["items"]]


async def test_they_come_back_when_i_ring_them_again(world: World) -> None:
    await jos_calls(world)
    async with browser(world, "jo") as client:
        await client.post(STOPS, json={"contact_id": JO, "company_key": "201"})
    await add(world, call(JO, at(19, 15)))
    world.clock.now = at(20, 16).astimezone(UTC)
    async with browser(world, "jo") as client:
        row = by_name(await listed(client))["Jo Sample"]
        assert row["tries"] == 3
        # Pressed again, it counts from now.
        await client.post(STOPS, json={"contact_id": JO, "company_key": "201"})
        assert "Jo Sample" not in names(await listed(client))


async def test_only_my_own_list_changes(world: World) -> None:
    await jos_calls(world)
    await rep(world, "sam", owner="o2")
    await add(world, call(JO, at(17, 16), owner="o2"))
    async with browser(world, "jo") as jo, browser(world, "sam") as sam:
        stopped = (await jo.post(STOPS, json={"contact_id": JO})).json()["id"]
        assert names(await listed(sam)) == ["Jo Sample"]
        # Sam can't undo Jo's: nothing says whose it is, and it stays.
        assert (await sam.delete(f"{STOPS}/{stopped}")).status_code == 204
        assert "Jo Sample" not in names(await listed(jo))


# --- Who may see it ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("no_user", "state", "words"),
    [(False, "not_linked", store.NOT_LINKED), (True, "no_hubspot_user", store.NO_HUBSPOT_USER)],
)
async def test_an_account_with_no_hubspot_user(
    world: World, no_user: bool, state: str, words: str
) -> None:
    user = await rep(world, "kim", owner=None)
    async with world.factory() as db:
        row = await db.get(User, user.id)
        assert row is not None
        row.no_hubspot_user = no_user
        await db.commit()
    async with browser(world, "kim") as client:
        page = await listed(client)
    assert (page["state"], page["sentence"], page["total"]) == (state, words, 0)


async def test_who_may_read_and_who_may_press(world: World) -> None:
    await jos_calls(world)
    await rep(world, "ash", owner="o4", features=("companies.list",))
    await rep(world, "max", owner="o5", role="viewer")
    async with world.browser() as nobody:
        assert (await nobody.get(API)).status_code == 401
    async with browser(world, "ash") as client:
        assert (await client.get(API)).json()["code"] == "feature_not_allowed"
    async with browser(world, "max") as client:
        assert (await client.get(API)).status_code == 200
        for refused in (
            await client.post(STOPS, json={"contact_id": JO}),
            await client.delete(f"{STOPS}/{uuid.uuid4()}"),
        ):
            assert (refused.status_code, refused.json()["code"]) == (403, "viewer_read_only")
    async with browser(world, "jo") as client:
        nobody_named = await client.post(STOPS, json={})
        assert (nobody_named.status_code, nobody_named.json()["code"]) == (422, "try_again_who")
        odd = await client.post(STOPS, json={"contact_id": "501 or 1=1"})
        assert odd.status_code == 422


async def test_with_sign_in_off_there_is_no_list(world: World) -> None:
    world.settings(auth_required=False)
    async with world.browser() as client:
        page = await listed(client)
        assert (page["state"], page["sentence"]) == ("signed_out", store.SIGNED_OUT)
        refused = await client.post(STOPS, json={"contact_id": JO})
    assert (refused.status_code, refused.json()["code"]) == (409, "try_again_signed_out")
