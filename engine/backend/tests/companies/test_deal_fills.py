""" "Update HubSpot" and "Make it a task" on the Deals tab (PLAN-V29 T5-4, choices 34 and 35),
through their routes, with core's real writers and a fake HubSpot.

Done when (PLAN-V29 T5-4), with `FakeHubSpot`:
- only empty fields are written, and only once;
- a field HubSpot changed since the preview is held;
- without the scope or the switch, nothing is sent, and the card says why;
- "Make it a task" makes one task.

Also: who may (the Deals tick, never a Viewer, and a review made with a research report only with
the Research tick), the checks before a preview, and a shutdown stopping a running review. Made-up
names only (Northwind, Mia Sample).
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import select

from apps.companies.app import stop_background
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    STOPPED,
    ReviewAction,
    ReviewBody,
    ReviewContext,
    ReviewEmail,
    ReviewFill,
    ReviewLine,
    ReviewRunner,
    start_review,
)
from apps.companies.deals.update import UPDATES_OFF
from core.api.deps import settings_dependency
from core.auth.features import Feature
from core.config import Settings
from core.hubspot.check import DEALS_WRITE_SCOPE
from core.hubspot.client import HubSpotWriteUncertain
from core.hubspot.models import HubSpotCall, HubSpotDeal, HubSpotWrite
from tests.companies.helpers import API, add, company, deal
from tests.companies.test_races import GatedClaude
from tests.companies.test_today import signed_in
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions, deal_field
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration
MELBOURNE = ZoneInfo("Australia/Melbourne")
DEAL, COMPANY = "501", "101"
FILLS = f"{API}/deals/{DEAL}/fills"
TASKS = f"{API}/assistant/tasks"
SECOND = "have_you_talked_to_a_second_client_contact_"
INCUMBENT = "is_there_a_strong_incumbent_"
CLOSE = "closedate"
DEALS: tuple[Feature, ...] = ("companies.deals",)
CARD_WORDS = "Updating deals isn't on yet. Ask your Platform admin."


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """HubSpot writing on. A test changes it."""
    chosen: dict[str, Any] = {"hubspot_write_enabled": True}

    def made() -> Settings:
        return Settings(_env_file=None, auth_required=True, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    """Northwind's deal in HubSpot: a strong incumbent already said, the rest empty."""
    fake = FakeHubSpot(
        deal_fields=[
            *deal_definitions(leave_out=(CLOSE,)),
            deal_field(CLOSE, "date", "date"),
        ]
    )
    fake.grant_deal_writes()
    fake.add_company(COMPANY, name="Northwind")
    fake.add_deal(DEAL, COMPANY, dealname="Northwind - Fitout", **{INCUMBENT: "yes"})
    world.app.state.hubspot_provider = lambda: fake
    return fake


def fill(field: str, value: str) -> ReviewFill:
    return ReviewFill(
        field=field,
        label=field.replace("_", " "),
        value=value,
        source="C1",
        call_id="301",
        call_url="https://app.hubspot.com/calls/301",
        called_on=date(2026, 11, 3),
    )


EMAIL = ReviewEmail(
    subject="Next steps on your fitout",
    subject_sources=["F1"],
    lines=[
        ReviewLine(text="Hi, thanks for your time on our last call.", sources=["C1"]),
        ReviewLine(text="You mentioned the second floor fills up by March.", sources=["C1"]),
        ReviewLine(text="Could we visit the site next week to look at options?", sources=["F1"]),
    ],
)
THREE = (
    fill("second_contact_talked_to", "Yes"),
    fill("close_date", "2027-03-31"),
    fill("strong_incumbent", "No"),  # HubSpot says yes already: kept
)


def a_review(*fills: ReviewFill, report_used: bool = False, deal_id: str = DEAL) -> DealReview:
    body = ReviewBody(
        this_week=ReviewAction(
            text="Call the CFO to agree the next step.", sources=["F1"], kind="call"
        ),
        fills=list(fills),
        email=EMAIL,
    )
    return DealReview(
        hubspot_deal_id=deal_id,
        status="ready",
        review=body.model_dump(mode="json"),
        sources=[],
        report_used=report_used,
        finished_at=datetime.now(UTC),
    )


async def a_copy(world: World, *reviews: DealReview) -> None:
    await add(world, company(COMPANY, "Northwind"), company("102", "Sample Freight Pty Ltd"))
    await add(
        world,
        deal(DEAL, COMPANY, "Qualified Deal", hubspot_url="https://app.hubspot.com/deals/501"),
        deal("502", "102", "Qualified Deal"),
    )
    await add(world, *reviews)


async def preview(client: httpx.AsyncClient, review: DealReview, **more: Any) -> httpx.Response:
    return await client.post(f"{FILLS}/preview", json={"review_id": str(review.id), **more})


def states(answer: httpx.Response) -> list[tuple[str, str]]:
    return [(line["field"], line["state"]) for line in answer.json()["fills"]]


def updates(fake: FakeHubSpot) -> list[str]:
    return [call for call in fake.calls if call.startswith(("update_", "create_"))]


# --- Only empty fields, and only once ------------------------------------------------------------


async def test_only_empty_fields_are_written_and_only_once(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        first = await preview(client, review)
        assert first.status_code == 200, first.text
        found = first.json()
        assert (found["status"], found["can_write"], found["waiting_for"]) == (
            "previewed",
            True,
            None,
        )
        assert states(first) == [
            ("second_contact_talked_to", "new"),
            ("close_date", "new"),
            ("strong_incumbent", "kept"),
        ]
        line = found["fills"][0]
        assert (line["label"], line["value"], line["source"], line["call_id"]) == (
            "Second contact talked to",
            "Yes",
            "C1",
            "301",
        )
        assert line["called_on"] == "2026-11-03" and line["call_url"].endswith("/calls/301")
        assert found["fills"][2]["reason"] == "HubSpot already has a value here, so it is kept."
        assert updates(hubspot) == []  # a preview writes nothing

        sent = await client.post(FILLS, json={"write_id": found["write_id"]})
        assert sent.status_code == 200, sent.text
        assert sent.json()["status"] == "done" and sent.json()["detail"] == "Filled 2 fields."
        assert states(sent) == [
            ("second_contact_talked_to", "written"),
            ("close_date", "written"),
            ("strong_incumbent", "kept"),
        ]
        record = hubspot.deals[DEAL].properties
        assert (record[SECOND], record[CLOSE], record[INCUMBENT]) == ("true", "2027-03-31", "yes")

        calls = len(hubspot.calls)
        again = await client.post(FILLS, json={"write_id": found["write_id"]})
        repeat = await preview(client, review)
        assert (again.status_code, repeat.status_code) == (200, 200)
        assert again.json()["status"] == repeat.json()["status"] == "done"
        assert repeat.json()["write_id"] == found["write_id"]  # the sent write, as it was
        assert len(hubspot.calls) == calls  # HubSpot isn't asked again
        read = await client.get(FILLS, params={"review_id": str(review.id)})
        assert read.status_code == 200 and states(read) == states(sent)
    assert updates(hubspot) == ["update_deals"]  # one change, once
    [write] = await all_rows(world, HubSpotWrite)
    assert (write.app, write.status, write.plan["kind"]) == ("companies", "done", "deal")
    async with world.factory() as db:
        copied = await db.get(HubSpotDeal, DEAL)
    assert copied is not None and copied.close_date == date(2027, 3, 31)
    assert copied.custom_fields["second_contact_talked_to"] == "Yes"  # our copy at once


async def test_a_field_hubspot_changed_since_the_preview_is_held(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        first = await preview(client, review)
        hubspot.deals[DEAL].properties[CLOSE] = "2027-06-30"  # someone filled it meanwhile
        sent = await client.post(FILLS, json={"write_id": first.json()["write_id"]})
    assert sent.status_code == 200, sent.text
    assert states(sent) == [
        ("second_contact_talked_to", "written"),
        ("close_date", "held"),
        ("strong_incumbent", "kept"),
    ]
    held = sent.json()["fills"][1]
    assert held["reason"] == (
        "Someone filled it in HubSpot since the preview, so it wasn't written. Check it in HubSpot."
    )
    assert sent.json()["detail"] == (
        "Filled 1 field. Filled in HubSpot since the preview, so not written: Close date."
    )
    assert hubspot.deals[DEAL].properties[CLOSE] == "2027-06-30"  # theirs stays


async def test_a_send_hubspot_didnt_take_may_be_sent_again(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        first = await preview(client, review)
        hubspot.fail["update_deals"] = [
            HubSpotWriteUncertain("HubSpot didn't answer", "It timed out.")
        ]  # and the change never landed
        lost = await client.post(FILLS, json={"write_id": first.json()["write_id"]})
        assert lost.status_code == 200, lost.text
        assert (lost.json()["status"], lost.json()["can_write"]) == ("failed", True)
        line = lost.json()["fills"][0]
        assert (line["state"], line["reason"]) == (
            "failed",
            "HubSpot didn't answer, and the change isn't there. Send it again.",
        )
        again = await client.post(FILLS, json={"write_id": first.json()["write_id"]})
    assert again.json()["status"] == "done"
    assert states(again)[:2] == [
        ("second_contact_talked_to", "written"),
        ("close_date", "written"),
    ]
    assert hubspot.deals[DEAL].properties[SECOND] == "true"


# --- Without the scope or the switch --------------------------------------------------------------


async def test_without_the_scope_or_the_switch_nothing_is_sent_and_the_card_says_why(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    assert CARD_WORDS == UPDATES_OFF
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        made = await preview(client, review)  # while it was on
        assert made.json()["status"] == "previewed"
        hubspot.calls.clear()

        settings["hubspot_write_enabled"] = False  # the switch off
        off = await preview(client, review)
        assert off.status_code == 200, off.text
        assert (off.json()["can_write"], off.json()["waiting_for"]) == (False, CARD_WORDS)
        assert (off.json()["write_id"], off.json()["status"]) == (None, None)
        assert {state for _, state in states(off)} == {"unchecked"}
        refused = await client.post(FILLS, json={"write_id": made.json()["write_id"]})
        assert refused.status_code == 409
        assert (refused.json()["code"], refused.json()["detail"]) == (
            "deal_updates_off",
            CARD_WORDS,
        )
        assert hubspot.calls == []  # HubSpot isn't even asked

        settings["hubspot_write_enabled"] = True
        hubspot.scopes.discard(DEALS_WRITE_SCOPE)  # the key without the deals scope (A4)
        world.app.state.hubspot_write_scopes = {}  # a backend that hasn't asked yet
        no_scope = await preview(client, review)
        assert (no_scope.json()["can_write"], no_scope.json()["waiting_for"]) == (
            False,
            CARD_WORDS,
        )
        refused = await client.post(FILLS, json={"write_id": made.json()["write_id"]})
        assert refused.status_code == 409 and refused.json()["detail"] == CARD_WORDS
    assert hubspot.calls == ["probe_deals"]  # one free probe, kept: nothing read or written
    assert hubspot.deals[DEAL].properties.get(SECOND) is None


async def test_a_scope_taken_away_after_the_preview_writes_nothing_and_says_why(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        first = await preview(client, review)  # the probe said yes, and the backend keeps it
        hubspot.scopes.discard(DEALS_WRITE_SCOPE)  # then the HubSpot admin took it away
        sent = await client.post(FILLS, json={"write_id": first.json()["write_id"]})
        assert sent.status_code == 200, sent.text
        assert (sent.json()["status"], sent.json()["can_write"]) == ("failed", False)
        assert sent.json()["waiting_for"] == CARD_WORDS
        assert states(sent)[0] == ("second_contact_talked_to", "failed")
        hubspot.calls.clear()
        later = await preview(client, review)  # the backend learned: HubSpot isn't asked
        assert later.json()["waiting_for"] == CARD_WORDS and hubspot.calls == []
    assert hubspot.deals[DEAL].properties.get(SECOND) is None


# --- Make it a task -------------------------------------------------------------------------------


async def test_make_it_a_task_makes_one_task(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """The review's email becomes one HubSpot task through Today's task route, linked to the deal
    too, for someone with only the Deals tick. Contour sends no email itself."""
    review = a_review(*THREE)
    await a_copy(world, review)
    today = world.clock.now.astimezone(MELBOURNE).date()
    task = {
        "company_key": COMPANY,
        "subject": EMAIL.subject,
        "body": "\n".join(line.text for line in EMAIL.lines),
        "due": today.isoformat(),
        "kind": "email",
        "deal_id": DEAL,
    }
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        headers = {"Idempotency-Key": "deal-card-1"}
        made = await client.post(TASKS, json=task, headers=headers)
        again = await client.post(TASKS, json=task, headers=headers)  # a double press
        other = await client.post(
            TASKS, json={**task, "deal_id": "502"}, headers={"Idempotency-Key": "deal-card-2"}
        )
    assert (made.status_code, again.status_code) == (201, 200), made.text
    assert made.json()["status"] == "done" and again.json()["id"] == made.json()["id"]
    [(task_id, record)] = hubspot.tasks.items()
    assert made.json()["steps"][0]["hubspot_id"] == task_id
    assert record.properties["hs_task_subject"] == "Next steps on your fitout"
    assert record.properties["hs_task_type"] == "EMAIL"
    assert "second floor fills up by March" in (record.properties["hs_task_body"] or "")
    assert (record.companies, record.deals) == ((COMPANY,), (DEAL,))
    assert hubspot.calls.count("create_tasks") == 1
    assert not hubspot.notes and not hubspot.call_log  # a task only: no email, call or note
    assert (other.status_code, other.json()["code"]) == (422, "deal_not_on_company")


def a_task(world: World, **more: Any) -> dict[str, Any]:
    """A task due today, Melbourne time, on Northwind."""
    today = world.clock.now.astimezone(MELBOURNE).date()
    return {
        "company_key": COMPANY,
        "subject": "Send the floor plan",
        "due": today.isoformat(),
        **more,
    }


async def test_a_deals_only_person_adds_a_task_only_on_a_deal(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """With the Deals tick and neither the Call logs nor the Meetings tick, both task routes
    need the deal: without it, 403 in plain words, and HubSpot isn't asked."""
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        for path in (f"{TASKS}/preview", TASKS):
            refused = await client.post(path, json=a_task(world), headers={"Idempotency-Key": "k1"})
            assert refused.status_code == 403, refused.text
            assert (refused.json()["code"], refused.json()["detail"]) == (
                "feature_not_allowed",
                "Your account can add a task only to a deal. Open the deal in Deals and press "
                "Make it a task, or ask your Platform admin for the Call logs tick.",
            )
        assert hubspot.calls == []  # nothing checked or sent
        on_deal = a_task(world, deal_id=DEAL)
        previewed = await client.post(
            f"{TASKS}/preview", json=on_deal, headers={"Idempotency-Key": "k2"}
        )
        made = await client.post(TASKS, json=on_deal, headers={"Idempotency-Key": "k2"})
    assert (previewed.status_code, made.status_code) == (200, 201), made.text
    [record] = hubspot.tasks.values()
    assert (record.companies, record.deals) == ((COMPANY,), (DEAL,))


@pytest.mark.parametrize("tick", ["companies.call_logs", "companies.meetings"])
async def test_a_call_logs_or_meetings_person_still_adds_a_task_without_a_deal(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, tick: Feature
) -> None:
    await a_copy(world)
    async with signed_in(world, "lee", owner="o2", features=("companies.companies", tick)) as (
        client,
        _,
    ):
        plain = await client.post(TASKS, json=a_task(world), headers={"Idempotency-Key": "k1"})
        on_deal = await client.post(
            TASKS,
            json=a_task(world, subject="Call the CFO", deal_id=DEAL),
            headers={"Idempotency-Key": "k2"},
        )
    assert (plain.status_code, on_deal.status_code) == (201, 201), plain.text
    assert [record.deals for record in hubspot.tasks.values()] == [(), (DEAL,)]


async def test_a_viewer_is_still_refused_a_task_with_or_without_a_deal(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    ticks: tuple[Feature, ...] = ("companies.deals", "companies.call_logs")
    async with signed_in(world, "vic", owner="o3", role="viewer", features=ticks) as (client, _):
        for body in (a_task(world), a_task(world, deal_id=DEAL)):
            answer = await client.post(TASKS, json=body, headers={"Idempotency-Key": "k1"})
            assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
    assert hubspot.calls == [] and not hubspot.tasks


# --- Who may, and the checks before a preview -----------------------------------------------------


async def test_the_deals_tick_may_update_hubspot_and_a_viewer_may_only_read(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE)
    await a_copy(world, review)
    async with world.browser() as nobody:
        assert (await preview(nobody, review)).status_code == 401
    async with signed_in(world, "lee", owner="o2", features=("companies.companies",)) as (
        client,
        _,
    ):
        for answer in (
            await preview(client, review),
            await client.get(FILLS, params={"review_id": str(review.id)}),
        ):
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    async with signed_in(world, "vic", owner="o3", role="viewer", features=DEALS) as (
        client,
        _,
    ):
        read = await client.get(FILLS, params={"review_id": str(review.id)})
        assert read.status_code == 200 and read.json() is None  # never previewed yet
        for answer in (
            await preview(client, review),
            await client.post(FILLS, json={"write_id": str(uuid.uuid4())}),
            await client.post(
                TASKS,
                json={"company_key": COMPANY, "subject": "Call", "due": "2099-01-05"},
                headers={"Idempotency-Key": "v-1"},
            ),
        ):
            assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
    assert updates(hubspot) == []


async def test_a_review_made_with_research_needs_the_research_tick(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    review = a_review(*THREE, report_used=True)
    await a_copy(world, review)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        hidden = await preview(client, review)
        assert (hidden.status_code, hidden.json()["code"]) == (404, "review_not_found")
    async with signed_in(
        world, "rae", owner="o2", features=("companies.deals", "companies.research")
    ) as (client, _):
        assert (await preview(client, review)).status_code == 200


async def test_the_checks_before_a_preview_and_a_send(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    ready = a_review(*THREE)
    empty = a_review()
    elsewhere = a_review(fill("close_date", "2027-03-31"), deal_id="502")
    running = DealReview(hubspot_deal_id=DEAL, status="reviewing")
    await a_copy(world, ready, empty, elsewhere, running)
    async with signed_in(world, "mia", owner="o1", features=DEALS) as (client, _):
        cases = [
            (await preview(client, empty), 422, "nothing_to_fill"),
            (await preview(client, ready, fields=["amount"]), 422, "fill_not_in_review"),
            (await preview(client, running), 409, "review_not_ready"),
            (await preview(client, elsewhere), 404, "review_not_found"),
            (
                await client.post(
                    f"{API}/deals/999/fills/preview", json={"review_id": str(ready.id)}
                ),
                404,
                "deal_not_found",
            ),
            (
                await client.post(FILLS, json={"write_id": str(uuid.uuid4())}),
                404,
                "fill_preview_not_found",
            ),
        ]
        for answer, status, code in cases:
            assert (answer.status_code, answer.json().get("code")) == (status, code), answer.text
        picked = await preview(client, ready, fields=["close_date"])
        assert states(picked) == [("close_date", "new")]
        other_deal = await client.post(
            f"{API}/deals/502/fills", json={"write_id": picked.json()["write_id"]}
        )
        assert (other_deal.status_code, other_deal.json()["code"]) == (
            404,
            "fill_preview_not_found",
        )
    assert updates(hubspot) == []


async def test_the_review_offers_claude_only_the_listed_empty_fields_with_their_hints(
    world: World,
) -> None:
    await a_copy(world)
    call = HubSpotCall(
        hubspot_id="301",
        hubspot_company_id=COMPANY,
        called_at=datetime(2026, 11, 3, 1, 0, tzinfo=UTC),
        outcome="Connected",
        note="We spoke to their COO as well.",
    )
    await add(world, call)
    async with world.factory() as db:
        row = await db.get(HubSpotDeal, DEAL)
        assert row is not None
        row.close_date = date(2027, 3, 31)  # filled: not offered
        row.custom_fields = {"decision_maker_tagged": "No"}
        await db.commit()
    fake = FakeClaude()
    on = Settings(_env_file=None, deal_review_enabled=True)
    async with world.factory() as db:
        started = await start_review(db, DEAL, settings=on, reports=False, made_by=None)
    await ReviewRunner(sessions=world.factory, claude=lambda: fake).run(
        started.review.id, ReviewContext.of(on, reports=False)
    )
    (sent,) = [call.prompt for call in fake.requests if call.step == "deal_review"]
    offered = sent.split("how to write its value):\n", 1)[1].splitlines()
    assert offered == [
        "- next_step: Next step (one short sentence)",
        "- amount: Amount (Australian dollars, digits only, like 450000)",
        "- strong_incumbent: Strong incumbent (Yes, No or Not sure)",
        "- second_contact_talked_to: Second contact talked to (Yes or No)",
        "- last_connected_call: Last connected call (the call's date, as YYYY-MM-DD)",
        "- deal_overview: Deal overview (one or two short sentences)",
        "- risks_and_challenges: Risks and challenges (one or two short sentences)",
    ]
    async with world.factory() as db:
        done = await db.get(DealReview, started.review.id)
    assert done is not None and done.review is not None
    [made] = done.review["fills"]  # the fake's fill: a listed field, with the list's label
    assert (made["field"], made["label"]) == (
        "second_contact_talked_to",
        "Second contact talked to",
    )


# --- The review runner stops with the backend -----------------------------------------------------


async def test_a_shutdown_stops_running_deal_reviews_in_plain_words(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await a_copy(world)
    claude = GatedClaude()
    runner = ReviewRunner(sessions=world.factory, claude=lambda: claude)
    world.app.state.deal_review_runner = runner
    on = Settings(_env_file=None, deal_review_enabled=True)
    async with world.factory() as db:
        started = await start_review(db, DEAL, settings=on, reports=False, made_by=None)
    runner.start(started.review.id, ReviewContext.of(on, reports=False))
    await asyncio.wait_for(claude.waiting.wait(), 10)  # the review is waiting on Claude
    with caplog.at_level("INFO", logger="apps.companies.deals.review"):
        await stop_background(world.app)
    async with world.factory() as db:
        stopped = await db.scalar(select(DealReview).where(DealReview.id == started.review.id))
    assert stopped is not None and (stopped.status, stopped.error) == ("failed", STOPPED)
    assert any(record.message == "deal_review_stopped" for record in caplog.records)
    assert not runner.running(stopped.id)
    await stop_background(world.app)  # nothing left: safe to call again
