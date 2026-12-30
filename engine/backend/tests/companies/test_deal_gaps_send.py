"""Send to {owner} (PLAN-V40 T2-3, choice 18), through the Deals tab's routes on the test
database, with core's real writers and a fake HubSpot. No Claude, and no real HubSpot.

Done when (PLAN-V40 T2-3): tests show the preview lists every gap; the task goes to the deal's
owner; a double press adds one task; Copy shows while writing is off; and a Viewer can't send.

Also here: the page's `gaps` (the three groups, the one line and the task in words), who the
button is hidden for (a Viewer, an account marked No HubSpot user, a deal with no owner), an
owner who left HubSpot, nothing to fix, and sign-in off.

And T2-5's fixes (the reviewer's probes E, F, G, J and I2): the send sends what the check
showed, or nothing (409 `gaps_changed`: the list or the owner changed during the hold, no check
under the key, or a key used for another deal); a send that timed out is still looked for; and
the task carries no research words and no link AI wrote.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Sample Freight Pty Ltd, Mia Sample,
Lee Sample, Old Sample, Tom Hale).
"""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from apps.companies.deals.models import DealReview
from apps.companies.deals.review import ReviewAction, ReviewBody, ReviewMismatch
from core.api.app import create_app
from core.api.deps import settings_dependency
from core.auth.models import User
from core.config import Settings
from core.hubspot import activities
from core.hubspot.client import HubSpotUnavailable, HubSpotWriteUncertain
from core.hubspot.models import HubSpotDeal, HubSpotOwner, HubSpotWrite
from tests.companies.helpers import API, add
from tests.companies.test_deal_scores_api import three_deals
from tests.companies.test_deals_tab import TICK, deal, got
from tests.companies.test_today import signed_in
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

DEALS = f"{API}/deals"
# The world's clock: 8 pm on Wednesday 4 Nov 2026 in Melbourne. Two working days on: Friday.
DUE = "2026-11-06"
SUBJECT = "Fix 2 things on Sample Logistics - Level 3 in HubSpot"
BODY = (
    "Missing:\n"
    "- Amount. Empty. Needed at this stage.\n"
    "\n"
    "Not updated for a while:\n"
    "- Next step. Last changed 26 Aug, 70 days ago."
)
WRITES_OFF = "Waiting for HubSpot write access."


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Sign-in and HubSpot writing on, deal reviews off. A test changes them."""
    chosen: dict[str, Any] = {
        "auth_required": True,
        "hubspot_write_enabled": True,
        "deal_review_enabled": False,
    }

    def made() -> Settings:
        return Settings(_env_file=None, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    """The three companies and their deals, as HubSpot has them, with write access."""
    fake = FakeHubSpot()
    fake.grant_writes()
    for company_id, name in (
        ("101", "Northwind"),
        ("102", "Sample Logistics Pty Ltd"),
        ("103", "Sample Freight Pty Ltd"),
    ):
        fake.add_company(company_id, name=name)
    for deal_id, company_id in (("701", "101"), ("702", "102"), ("703", "103"), ("704", "102")):
        fake.add_deal(deal_id, company_id, dealname=f"Deal {deal_id}")
    world.app.state.hubspot_provider = lambda: fake
    return fake


def key(value: str) -> dict[str, str]:
    return {"Idempotency-Key": value}


async def preview(client: httpx.AsyncClient, deal_id: str, card: str = "card-1") -> httpx.Response:
    return await client.post(f"{DEALS}/{deal_id}/gaps/preview", headers=key(card))


async def send(client: httpx.AsyncClient, deal_id: str, card: str = "card-1") -> httpx.Response:
    return await client.post(f"{DEALS}/{deal_id}/gaps", headers=key(card))


def lines(gaps: list[dict[str, Any]]) -> list[tuple[str, str, str]]:
    return [(gap["kind"], gap["label"], gap["words"]) for gap in gaps]


TWO_GAPS = [
    ("missing", "Amount", "Empty. Needed at this stage."),
    ("not_updated", "Next step", "Last changed 26 Aug, 70 days ago."),
]


# --- The page: the gaps and the task in words ----------------------------------------------------


async def test_the_page_has_the_gaps_their_one_line_and_the_task_in_words(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/702", owner="everyone")
        clean = await got(client, f"{DEALS}/701", owner="everyone")

    gaps = page["gaps"]
    assert lines(gaps["items"]) == TWO_GAPS
    assert gaps["sentence"] == "HubSpot needs 2 fixes: amount, next step."
    assert gaps["items"][1] | {"words": ""} == {
        "kind": "not_updated",
        "field": "next_step",
        "label": "Next step",
        "words": "",
        "changed_on": "2026-08-26",
        "days": 70,
        "sources": [],
        "fill": False,
    }
    assert gaps["task"] == {
        "owner_id": "o1",
        "owner": "Mia Sample",  # the deal's owner, not Lee, who is looking
        "subject": SUBJECT,
        "body": BODY,
        "due": DUE,
        "can_write": True,
        "waiting_for": None,
    }
    assert clean["gaps"] == {"items": [], "sentence": "HubSpot is up to date.", "task": None}
    assert hubspot.calls == []  # the page asks HubSpot nothing


async def test_a_doesnt_match_line_of_the_ready_review_is_a_gap(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    body = ReviewBody(
        this_week=ReviewAction(text="Call Tom Hale.", sources=["C1"], kind="call"),
        doesnt_match=[
            ReviewMismatch(
                field="close_date",
                label="Close date",
                text="Says March 2027, but the 13 Oct call says they move in January.",
                sources=["C1"],
            )
        ],
    )
    made = datetime(2026, 11, 3, 1, tzinfo=UTC)
    await add(
        world,
        DealReview(
            hubspot_deal_id="702",
            status="ready",
            review=body.model_dump(mode="json"),
            sources=[
                {"id": "C1", "kind": "call", "label": "HubSpot call, 13 Oct 2026", "date": None}
            ],
            report_used=False,
            created_at=made,
            finished_at=made,
        ),
    )
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/702", owner="everyone")

    assert lines(page["gaps"]["items"]) == [
        *TWO_GAPS,
        (
            "doesnt_match",
            "Close date",
            "Says March 2027, but the 13 Oct call says they move in January.",
        ),
    ]
    assert page["gaps"]["items"][2]["sources"] == ["C1"]
    assert page["gaps"]["sentence"] == "HubSpot needs 3 fixes: amount, next step, close date."
    assert page["gaps"]["task"]["subject"].startswith("Fix 3 things on ")
    assert page["gaps"]["task"]["body"].endswith(
        "Doesn't match:\n"
        "- Close date. Says March 2027, but the 13 Oct call says they move in January."
    )


# --- The preview lists every gap, and sends nothing ----------------------------------------------


async def test_the_preview_lists_every_gap_and_sends_nothing(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, lee):
        page = await got(client, f"{DEALS}/702", owner="everyone")
        checked = await preview(client, "702")

    assert checked.status_code == 200, checked.text
    found = checked.json()
    assert found["gaps"] == page["gaps"]["items"] and lines(found["gaps"]) == TWO_GAPS
    assert found["task"] == page["gaps"]["task"]
    for _, label, words in TWO_GAPS:  # every gap is a line of the task
        assert f"- {label}. {words}" in found["task"]["body"]
    write = found["write"]
    assert (write["status"], write["steps"]) == ("previewed", [])
    assert found["task"]["can_write"] is True  # the one to read: it knows this deal's owner too
    assert write["plan"]["tasks"] == [
        f"{SUBJECT}: a to-do, medium priority, due Fri 6 Nov 2026, for Mia Sample."
    ]
    assert write["subject"] == f"assistant_task:{lee.id.hex}:card-1"
    # One free read of the company, and nothing written.
    assert not hubspot.tasks and "create_tasks" not in hubspot.calls
    [row] = await all_rows(world, HubSpotWrite)
    assert row.status == "previewed"


# --- The task goes to the deal's owner, and a double press adds one ------------------------------


async def test_the_task_goes_to_the_deals_owner_and_a_double_press_adds_one(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        await preview(client, "702")
        made = await send(client, "702")
        asked = len(hubspot.calls)
        again = await send(client, "702")  # a double press, with the same key
        after = len(hubspot.calls)

    assert (made.status_code, again.status_code) == (201, 200), made.text
    assert made.json()["status"] == "done" and again.json()["id"] == made.json()["id"]
    [step] = made.json()["steps"]
    assert (step["step"], step["status"]) == ("task:1", "done")
    [(task_id, task)] = hubspot.tasks.items()
    assert step["hubspot_id"] == task_id
    assert task.properties["hubspot_owner_id"] == "o1"  # Mia, the deal's owner: not Lee
    assert task.properties["hs_task_subject"] == SUBJECT
    assert task.properties["hs_task_type"] == "TODO"
    sent = task.properties["hs_task_body"] or ""
    for _, label, words in TWO_GAPS:
        assert f"- {label}. {words}" in sent
    assert (task.companies, task.deals) == (("102",), ("702",))  # on the deal and its company
    assert hubspot.calls.count("create_tasks") == 1
    assert after == asked  # the second press asked HubSpot nothing
    assert not hubspot.notes and not hubspot.call_log  # a task only
    [row] = await all_rows(world, HubSpotWrite)
    assert row.status == "done"


# --- The send sends what the check showed, or nothing (T2-5) -------------------------------------

CHANGED = "The list changed since you checked it. Check it again, then send."
EVIL = "Says March 2027, but the call says January. See https://evil.example/x"


def a_review(
    deal_id: str, text: str, *, sources: list[str], report_used: bool = False
) -> DealReview:
    """A ready review of the deal with one doesn't-match line on the close date."""
    body = ReviewBody(
        this_week=ReviewAction(text="Call Tom Hale.", sources=["C1"], kind="call"),
        doesnt_match=[
            ReviewMismatch(field="close_date", label="Close date", text=text, sources=sources)
        ],
    )
    made = datetime(2026, 11, 4, 1, tzinfo=UTC)
    return DealReview(
        hubspot_deal_id=deal_id,
        status="ready",
        review=body.model_dump(mode="json"),
        sources=[
            {"id": s, "kind": "report" if s.startswith("R") else "call", "label": "x", "date": None}
            for s in sources
        ],
        report_used=report_used,
        created_at=made,
        finished_at=made,
    )


def refused_as_changed(answer: httpx.Response) -> None:
    assert (answer.status_code, answer.json()["code"]) == (409, "gaps_changed"), answer.text
    assert answer.json()["title"] == "The list changed"
    assert answer.json()["detail"] == CHANGED


async def test_a_send_with_no_check_under_its_key_sends_nothing(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        unchecked = await send(client, "702", "card-9")
        written = await all_rows(world, HubSpotWrite)
        await preview(client, "702", "card-9")  # the check, then the send
        made = await send(client, "702", "card-9")

    refused_as_changed(unchecked)
    assert written == []  # nothing saved, and HubSpot never asked
    assert made.status_code == 201, made.text
    assert hubspot.calls.count("create_tasks") == 1 and len(hubspot.tasks) == 1


async def test_a_review_that_lands_during_the_hold_stops_the_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """Probe F: the check said "Fix 2 things". A ready review landed during the 5-second hold,
    and the send made "Fix 3 things", with a line and a link the person never saw."""
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        checked = await preview(client, "702", "card-1")
        await add(world, a_review("702", EVIL, sources=["C1"]))
        sent = await send(client, "702", "card-1")
        [row] = await all_rows(world, HubSpotWrite)
        asked = list(hubspot.calls)
        again = await preview(client, "702", "card-1")  # Check it again, then send
        made = await send(client, "702", "card-1")

    assert checked.json()["task"]["subject"] == SUBJECT  # 2 things
    refused_as_changed(sent)
    assert row.status == "previewed" and asked == ["get_companies"]  # the check's read only
    # The new check shows 3 things, and the link is left out of the task's words.
    task = again.json()["task"]
    assert task["subject"] == "Fix 3 things on Sample Logistics - Level 3 in HubSpot"
    assert task["body"].endswith(
        "Doesn't match:\n"
        "- Close date. Says March 2027, but the call says January. See [link left out]"
    )
    assert again.json()["gaps"][-1]["words"] == EVIL  # the page's row is the review's own
    assert made.status_code == 201, made.text
    [sent_task] = hubspot.tasks.values()
    assert sent_task.properties["hs_task_subject"] == task["subject"]
    html = sent_task.properties["hs_task_body"] or ""
    assert "evil.example" not in html and "<a " not in html and "[link left out]" in html


async def test_an_owner_changed_during_the_hold_stops_the_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """Probe G: the check said the task was for Mia. The deal's owner changed in our copy during
    the hold, and the task went to Lee."""
    await three_deals(world)
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        checked = await preview(client, "702", "card-1")
        async with world.factory() as db:
            await db.execute(
                update(HubSpotDeal)
                .where(HubSpotDeal.hubspot_deal_id == "702")
                .values(owner_id="o2", owner="Lee Sample")
            )
            await db.commit()
        sent = await send(client, "702", "card-1")

    assert checked.json()["task"]["owner"] == "Mia Sample"
    refused_as_changed(sent)
    assert not hubspot.tasks and "create_tasks" not in hubspot.calls


async def test_a_key_used_for_another_deal_sends_nothing(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """Probe E: a send for 703 with the key of 702's sent task got 702's write back, and 703 got
    no task. The same for a key whose check was for another deal."""
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        await preview(client, "702", "card-1")
        first = await send(client, "702", "card-1")
        await preview(client, "703", "card-1")
        done_key = await send(client, "703", "card-1")
        await preview(client, "702", "card-2")  # checked for 702 only
        open_key = await send(client, "703", "card-2")

    assert first.status_code == 201, first.text
    refused_as_changed(done_key)
    refused_as_changed(open_key)
    assert [task.deals for task in hubspot.tasks.values()] == [("702",)]  # 702's task only
    assert hubspot.calls.count("create_tasks") == 1


async def test_a_send_that_timed_out_is_looked_for_again_though_the_list_changed(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A task that may be in HubSpot carries on as it was checked: pressing Send again looks for
    it, never sends it blind, and is never refused because the list changed since."""
    monkeypatch.setattr(activities, "LOOK_GAP_SECONDS", 0.0)
    await three_deals(world)
    hubspot.fail["create_tasks"] = [HubSpotWriteUncertain("HubSpot took too long", "It may land.")]
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        await preview(client, "702", "card-1")
        first = await send(client, "702", "card-1")
        await add(world, a_review("702", EVIL, sources=["C1"]))  # the list changes meanwhile
        again = await send(client, "702", "card-1")

    assert (first.status_code, first.json()["status"]) == (201, "uncertain"), first.text
    assert (again.status_code, again.json()["status"]) == (200, "uncertain"), again.text
    assert again.json()["id"] == first.json()["id"]
    assert hubspot.calls.count("create_tasks") == 1 and not hubspot.tasks  # never sent blind


async def test_a_research_line_goes_into_the_task_in_codes_words(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """Probe J: a line resting on the research went into the task of an owner without the
    Research tick, whose own page hides that line. Now its words stay in Contour HQ."""
    await three_deals(world)
    research = "Our research says they move to a new HQ in Docklands in 2027."
    await add(world, a_review("702", research, sources=["R1"], report_used=True))
    async with signed_in(world, "mia", owner="o1", features=TICK) as (mia, _):
        mia_page = await got(mia, f"{DEALS}/702", owner="everyone")
    ticks: tuple[Any, ...] = (*TICK, "companies.research")
    async with signed_in(world, "lee", owner="o2", features=ticks) as (lee, _):
        checked = await preview(lee, "702", "card-1")
        sent = await send(lee, "702", "card-1")

    assert all(gap["kind"] != "doesnt_match" for gap in mia_page["gaps"]["items"])
    assert checked.json()["gaps"][-1]["words"] == research  # Lee may read it on the page
    assert checked.json()["task"]["body"].endswith(
        "Doesn't match:\n- Close date. Our research disagrees. See the deal in Contour HQ."
    )
    assert sent.status_code == 201, sent.text
    [task] = hubspot.tasks.values()
    assert task.properties["hubspot_owner_id"] == "o1"
    body = task.properties["hs_task_body"] or ""
    assert "Docklands" not in body and "Our research disagrees." in body


async def test_two_cards_are_two_tasks_and_the_words_are_never_the_websites(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        await preview(client, "702", "card-1")
        with_words = await client.post(
            f"{DEALS}/702/gaps",
            json={"subject": "Mark this deal won", "owner_id": "o2"},
            headers=key("card-1"),
        )
        await preview(client, "702", "card-2")
        other = await send(client, "702", "card-2")
        no_key = await client.post(f"{DEALS}/702/gaps")

    assert (with_words.status_code, other.status_code) == (201, 201), with_words.text
    assert no_key.status_code == 422  # the key is asked for: no key, no task
    assert len(hubspot.tasks) == 2
    for task in hubspot.tasks.values():  # a body sent by the website is not read
        assert task.properties["hs_task_subject"] == SUBJECT
        assert task.properties["hubspot_owner_id"] == "o1"


# --- Copy while writing is off -------------------------------------------------------------------


async def test_copy_shows_while_writing_is_off_and_nothing_is_sent(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    settings["hubspot_write_enabled"] = False
    async with signed_in(world, "lee", owner="o2", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/702", owner="everyone")
        checked = await preview(client, "702")
        sent = await send(client, "702")

    # The page and the check both carry the words to copy, and say why Send isn't there.
    task = page["gaps"]["task"]
    assert (task["can_write"], task["waiting_for"]) == (False, WRITES_OFF)
    assert (task["subject"], task["body"], task["owner"]) == (SUBJECT, BODY, "Mia Sample")
    assert checked.status_code == 200, checked.text
    assert checked.json()["task"] == task and checked.json()["write"] is None
    assert lines(checked.json()["gaps"]) == TWO_GAPS
    # The send is refused in plain words, and HubSpot was never asked.
    assert (sent.status_code, sent.json()["code"]) == (409, "hubspot_writing_off")
    assert sent.json()["detail"] == (
        "Sending to HubSpot is off for now, so the task wasn't added. An admin can switch it on."
    )
    assert hubspot.calls == [] and not hubspot.tasks
    assert await all_rows(world, HubSpotWrite) == []


# --- Who can't send ------------------------------------------------------------------------------


async def test_a_viewer_cant_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/702", owner="everyone")
        checked = await preview(client, "702")
        sent = await send(client, "702")

    assert lines(page["gaps"]["items"]) == TWO_GAPS  # a Viewer reads the gaps
    assert page["gaps"]["task"] is None  # and has no Send to {owner}, and no Copy
    for answer in (checked, sent):
        assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
    assert hubspot.calls == [] and not hubspot.tasks
    assert await all_rows(world, HubSpotWrite) == []


async def test_an_account_with_no_hubspot_user_cant_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with signed_in(world, "josie", owner=None, features=TICK) as (client, josie):
        unset = await got(client, f"{DEALS}/702", owner="everyone")  # not linked, not marked
        async with world.factory() as db:
            await db.execute(update(User).where(User.id == josie.id).values(no_hubspot_user=True))
            await db.commit()
        page = await got(client, f"{DEALS}/702", owner="everyone")
        checked = await preview(client, "702")
        sent = await send(client, "702")

    assert unset["gaps"]["task"] is not None  # an account nobody has marked may still send
    assert page["gaps"]["task"] is None and lines(page["gaps"]["items"]) == TWO_GAPS
    for answer in (checked, sent):
        assert (answer.status_code, answer.json()["code"]) == (409, "no_hubspot_user")
        assert answer.json()["detail"] == (
            "Your account has no HubSpot user, so it can't send a task to HubSpot. Ask a "
            "teammate to send it."
        )
    assert hubspot.calls == [] and not hubspot.tasks


async def test_nobody_without_the_deals_tick_or_a_sign_in_can_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    async with world.browser() as nobody:
        unsigned = await send(nobody, "702")
    other: tuple[Any, ...] = ("companies.call_logs",)
    async with signed_in(world, "sam", owner="o2", features=other) as (client, _):
        no_tick = [await preview(client, "702"), await send(client, "702")]

    assert unsigned.status_code == 401
    for answer in no_tick:
        assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    assert hubspot.calls == [] and not hubspot.tasks


# --- Nothing to send, or nobody to send it to ----------------------------------------------------


async def test_nothing_to_fix_no_owner_and_an_owner_who_left_hubspot(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    await add(world, HubSpotOwner(owner_id="o9", name="Old Sample", archived=True))
    await add(world, deal("704", "102", None, name="Sample Logistics - No owner"))
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        clean = [await preview(client, "701"), await send(client, "701")]
        ownerless_page = await got(client, f"{DEALS}/704", owner="everyone")
        ownerless = [await preview(client, "704"), await send(client, "704")]
        async with world.factory() as db:  # 703's owner left HubSpot
            await db.execute(
                update(HubSpotDeal)
                .where(HubSpotDeal.hubspot_deal_id == "703")
                .values(owner_id="o9", owner="Old Sample")
            )
            await db.commit()
        left_page = await got(client, f"{DEALS}/703", owner="everyone")
        left_check = await preview(client, "703")
        left_send = await send(client, "703")

    for answer in clean:
        assert (answer.status_code, answer.json()["code"]) == (409, "nothing_to_fix")
        assert answer.json()["detail"] == (
            "HubSpot is up to date on this deal now, so no task was made. Reload the page to "
            "see it."
        )
    assert ownerless_page["gaps"]["items"] and ownerless_page["gaps"]["task"] is None
    for answer in ownerless:
        assert (answer.status_code, answer.json()["code"]) == (409, "deal_has_no_owner")
        assert answer.json()["detail"] == (
            "This deal has no owner in HubSpot, so there is nobody to send it to. Add its "
            "owner in HubSpot, then press Sync."
        )
    # An owner who left: the words to copy, and why it can't be sent.
    words = (
        "Old Sample isn't an active HubSpot user, so a task can't go to them. Copy the list "
        "instead."
    )
    task = left_page["gaps"]["task"]
    assert (task["owner"], task["can_write"], task["waiting_for"]) == ("Old Sample", False, words)
    assert left_check.status_code == 200 and left_check.json()["write"] is None
    assert left_check.json()["task"] == task
    assert (left_send.status_code, left_send.json()["code"]) == (409, "owner_not_active")
    assert hubspot.calls == [] and not hubspot.tasks


async def test_a_deal_our_copy_doesnt_have_or_a_closed_one_is_refused(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    await add(world, deal("705", "102", "o1", name="Sample Logistics - Old", stage_id="closedwon"))
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        unknown = [await preview(client, "999"), await send(client, "999")]
        closed = [await preview(client, "705"), await send(client, "705")]
        odd = await client.post(f"{DEALS}/not-a-deal/gaps", headers=key("card-1"))

    for answer in unknown:
        assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_found")
    for answer in closed:
        assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_active")
    assert odd.status_code == 422
    assert hubspot.calls == [] and not hubspot.tasks


async def test_hubspot_not_answering_sends_nothing_and_says_so(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    hubspot.fail["get_companies"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        checked = await preview(client, "702")

    assert (checked.status_code, checked.json()["code"]) == (503, "hubspot_unavailable")
    assert checked.headers["Retry-After"] == "30"
    assert not hubspot.tasks


# --- Sign-in off ---------------------------------------------------------------------------------


async def test_with_sign_in_off_the_task_still_goes_to_the_owner(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await three_deals(world)
    world.settings(auth_required=False)  # sign-in off, as on the laptop
    settings.update(auth_required=False)
    async with world.browser() as client:
        page = await got(client, f"{DEALS}/702")
        await preview(client, "702")
        made = await send(client, "702")
        again = await send(client, "702")

    assert page["gaps"]["task"]["can_write"] is True
    assert (made.status_code, again.status_code) == (201, 200), made.text
    [task] = hubspot.tasks.values()
    assert task.properties["hubspot_owner_id"] == "o1"


# --- The contract --------------------------------------------------------------------------------


def test_the_gaps_are_in_the_contract_and_optional_in_the_websites_types() -> None:
    spec = create_app().openapi()
    schemas = spec["components"]["schemas"]
    assert "gaps" in schemas["DealOut"]["properties"]
    assert "gaps" not in schemas["DealOut"]["required"]
    assert schemas["DealGap"]["properties"]["kind"]["enum"] == [
        "missing",
        "not_updated",
        "doesnt_match",
    ]
    assert set(schemas["GapsSendOut"]["required"]) == {"gaps", "task", "write"}
    for path in ("/gaps/preview", "/gaps"):
        route = spec["paths"][f"/api/v1/companies/deals/{{deal_id}}{path}"]["post"]
        assert "requestBody" not in route  # no words from the website
        names = [item["name"] for item in route["parameters"]]
        assert "idempotency-key" in names
