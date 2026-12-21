"""When a deal's fields last changed (PLAN-V40 T1-1, choice 5): the client's batch read with field
history, the sync that uses it, and migration 0055.

Done when (PLAN-V40 T1-1):
- the migration goes up, down and up, and there is one head;
- with a fake HubSpot, a changed deal gets its dates, an unchanged one isn't read again, and a
  failed history read keeps the old dates and doesn't stop the sync.

And T2-5, finding 7: a field filled through Contour while a sync runs keeps its new age.

Also here: the request the client sends (the one place its shape lives), that only times are kept
and never a past value, and that a full copy fills every active deal. No real request is made.
Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample).
"""

import asyncio
import json
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx2
import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import get_settings
from core.hubspot.client import (
    HISTORY_BATCH_SIZE,
    HubSpotMissingScope,
    HubSpotNoHistory,
    HubSpotUnavailable,
    ObjectType,
    history_request,
)
from core.hubspot.importer import DealRow
from core.hubspot.mapping import (
    AGES_OWED,
    DEAL_AGES,
    DealAge,
    field_ages,
    load_field_map,
    owes_field_ages,
    read_field_ages,
    stamp_field_ages,
)
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.hubspot.service import save_deal_field_ages
from core.hubspot.sync import (
    DEAL_AGES_FAILED,
    DEAL_AGES_WAITING,
    active_deal_ids,
    read_deal_field_ages,
)
from tests.conftest import alembic_config, server_conninfo
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions
from tests.core.test_hubspot_client import answer, make
from tests.core.test_hubspot_deal_sync import deal, northwind, nothing_changed, sync

MIGRATION = "0055_v40_deal_field_ages"
BEFORE = "0054_v38_strategy_meeting"

# HubSpot's own names for the four fields, as `fields.yaml` maps them.
NEXT_STEP, OVERVIEW, AMOUNT, CLOSE = "hs_next_step", "deal_overview", "amount", "closedate"
NAMES: dict[DealAge, str] = {
    "next_step": NEXT_STEP,
    "deal_overview": OVERVIEW,
    "amount": AMOUNT,
    "close_date": CLOSE,
}

OCT = datetime(2026, 10, 12, 3, 15, tzinfo=UTC)
NOV = datetime(2026, 11, 20, 1, 0, tzinfo=UTC)
DEC = datetime(2026, 12, 1, 22, 30, tzinfo=UTC)


def iso(moment: datetime) -> str:
    return moment.isoformat()


# --- The request, and what is read from the answer --------------------------------------------


def test_the_request_names_each_record_and_the_fields_with_history() -> None:
    assert history_request(["501", "502"], [NEXT_STEP, AMOUNT]) == {
        "inputs": [{"id": "501"}, {"id": "502"}],
        "properties": [NEXT_STEP, AMOUNT],
        "propertiesWithHistory": [NEXT_STEP, AMOUNT],
    }


async def test_field_history_posts_one_batch_read_and_keeps_each_fields_newest_time() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return answer(
            200,
            {
                "status": "COMPLETE",
                "results": [
                    {
                        "id": "501",
                        "properties": {NEXT_STEP: "Call Jo Sample", AMOUNT: "250000"},
                        "propertiesWithHistory": {
                            # Newest first, as HubSpot lists them, but no order is relied on.
                            NEXT_STEP: [
                                {"value": "Call Jo Sample", "timestamp": "2026-12-01T22:30:00Z"},
                                {"value": "Send the brief", "timestamp": "2026-10-12T03:15:00Z"},
                            ],
                            # Oldest first, and a time in milliseconds.
                            AMOUNT: [
                                {"value": "100000", "timestamp": "2026-10-12T03:15:00.000Z"},
                                {"value": "250000", "timestamp": int(NOV.timestamp() * 1000)},
                            ],
                            OVERVIEW: [],  # never set
                            "dealname": [{"value": "x", "timestamp": "2026-01-01T00:00:00Z"}],
                        },
                    },
                    # A record whose fields were never set: an empty history is still an answer.
                    {"id": 502, "properties": {}, "propertiesWithHistory": {}},
                ],
            },
        )

    found = await make(handler).field_history(
        "deals", ["501", " 502 ", "501"], [NEXT_STEP, AMOUNT, OVERVIEW]
    )

    (request,) = seen
    assert (request.method, request.url.path) == ("POST", "/crm/objects/2026-09/deals/batch/read")
    assert json.loads(request.content) == history_request(
        ["501", "502"], [NEXT_STEP, AMOUNT, OVERVIEW]
    )
    # Only the fields asked for, each with its newest time; "dealname" wasn't asked for.
    assert found == {"501": {NEXT_STEP: DEC, AMOUNT: NOV}, "502": {}}


async def test_field_history_keeps_times_only_and_passes_over_an_odd_entry() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        return answer(
            200,
            {
                "results": [
                    {
                        "id": "501",
                        "propertiesWithHistory": {
                            NEXT_STEP: [
                                {"value": "Email jo@northwind.example", "timestamp": iso(OCT)},
                                {"value": "no time here"},
                                {"value": "an odd time", "timestamp": "last Tuesday"},
                                {"value": "an odd kind", "timestamp": True},
                                "not an entry",
                            ],
                            AMOUNT: "not a list",
                            CLOSE: [{"value": "2027-03-31", "timestamp": None}],
                        },
                    },
                    {"id": "502", "propertiesWithHistory": {}},
                ]
            },
        )

    found = await make(handler).field_history("deals", ["501", "502"], [NEXT_STEP, AMOUNT, CLOSE])

    assert found == {"501": {NEXT_STEP: OCT}, "502": {}}
    assert "northwind" not in repr(found)  # a past value is never kept


@pytest.mark.parametrize(
    "second",
    [
        {"id": "502", "properties": {}},  # no history part at all
        {"id": "502", "propertiesWithHistory": None},
        {"id": "502", "propertiesWithHistory": "not a map"},
    ],
)
async def test_an_answer_with_no_history_part_is_refused_never_read_as_never_set(
    second: dict[str, Any],
) -> None:
    """PLAN-V40 T1-5, finding 4. The request's shape is written from memory. If HubSpot ignores
    `propertiesWithHistory`, every record comes back without it: read as "never set", a full
    copy would replace every deal's dates with nothing and show no warning. The whole answer is
    refused instead, the first record's good history with it."""

    def handler(request: httpx2.Request) -> httpx2.Response:
        first = {
            "id": "501",
            "propertiesWithHistory": {NEXT_STEP: [{"value": "x", "timestamp": iso(OCT)}]},
        }
        return answer(200, {"results": [first, second]})

    with pytest.raises(HubSpotNoHistory) as refused:
        await make(handler).field_history("deals", ["501", "502"], [NEXT_STEP])
    assert refused.value.title == "HubSpot sent no field history"


async def test_field_history_asks_50_ids_a_request_and_reads_a_partly_found_answer() -> None:
    batches: list[list[str]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        ids = [item["id"] for item in json.loads(request.content)["inputs"]]
        batches.append(ids)
        results = [
            {
                "id": i,
                "propertiesWithHistory": {NEXT_STEP: [{"value": "x", "timestamp": iso(OCT)}]},
            }
            for i in ids
            if int(i) % 10  # every tenth id isn't in HubSpot: it answers 207 and leaves it out
        ]
        errors = [{"status": "error", "category": "OBJECT_NOT_FOUND"}]
        return answer(207, {"status": "COMPLETE", "results": results, "errors": errors})

    ids = [str(n) for n in range(1, 121)]
    found = await make(handler).field_history("deals", ids, [NEXT_STEP])

    assert HISTORY_BATCH_SIZE == 50
    assert [len(batch) for batch in batches] == [50, 50, 20]
    assert len(found) == 108 and "10" not in found
    assert found["7"] == {NEXT_STEP: OCT}


async def test_field_history_uses_the_older_path_when_asked_and_is_tried_again_like_a_read() -> (
    None
):
    paths: list[str] = []
    replies = [answer(503), answer(200, {"results": []})]

    def handler(request: httpx2.Request) -> httpx2.Response:
        paths.append(request.url.path)
        return replies.pop(0)

    found = await make(handler, version="v3", pauses=[]).field_history("deals", ["5"], [AMOUNT])

    assert found == {}
    assert paths == ["/crm/v3/objects/deals/batch/read"] * 2  # a read: safe to send again


async def test_field_history_with_no_ids_or_no_fields_asks_nothing() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise AssertionError("nothing should be sent")

    client = make(handler)
    assert await client.field_history("deals", [], [AMOUNT]) == {}
    assert await client.field_history("deals", ["5"], []) == {}
    with pytest.raises(ValueError):  # a name goes into the body only in HubSpot's own shape
        await client.field_history("deals", ["5"], ["Amount; DROP"])


# --- Our names for the four fields -------------------------------------------------------------


def test_the_four_fields_are_read_by_hubspots_own_names() -> None:
    assert load_field_map().deal_age_properties() == NAMES
    assert set(NAMES) == set(DEAL_AGES)


def test_field_ages_are_saved_by_our_names_in_utc_and_read_back_as_times() -> None:
    melbourne = datetime.fromisoformat("2026-12-02T09:30:00+11:00")  # the same moment as DEC
    saved = field_ages({NEXT_STEP: melbourne, AMOUNT: NOV, "dealname": OCT}, NAMES)

    assert saved == {"next_step": iso(DEC), "amount": iso(NOV)}  # no overview, no close date
    assert read_field_ages(saved) == {"next_step": DEC, "amount": NOV}


def test_a_saved_value_that_isnt_a_time_is_left_out_never_guessed() -> None:
    saved: dict[str, Any] = {
        "next_step": "yesterday",
        "deal_overview": 20261201,
        "amount": "2026-11-20T01:00:00",  # no zone: read as UTC
        "close_date": None,
        "something_else": iso(OCT),
    }
    assert read_field_ages(saved) == {"amount": NOV}
    assert read_field_ages(None) == {} and read_field_ages({}) == {}


# --- The read the sync makes, without a database -----------------------------------------------


class FailsOn(FakeHubSpot):
    """A fake HubSpot whose field history fails on one request, counted from 1."""

    def __init__(self, request: int, error: Exception) -> None:
        super().__init__()
        self.failing, self.error, self.asked = request, error, 0

    async def field_history(
        self, object_type: ObjectType, ids: Sequence[str], fields: Sequence[str]
    ) -> dict[str, dict[str, datetime]]:
        self.asked += 1
        if self.asked == self.failing:
            raise self.error
        return await super().field_history(object_type, ids, fields)


def many(fake: FakeHubSpot, count: int) -> list[str]:
    ids = [str(600 + n) for n in range(count)]
    for deal_id in ids:
        fake.add_deal(deal_id, "101", dealname="Northwind").changed_on(NEXT_STEP, OCT)
    return ids


async def test_the_read_asks_50_deals_a_request_and_a_deal_with_no_history_is_still_read() -> None:
    fake = FakeHubSpot()
    ids = many(fake, 120)
    fake.deals["600"].history.clear()  # none of the four was ever set

    found, warnings, owed = await read_deal_field_ages(fake, NAMES, [*ids, "600", "9999"])

    assert warnings == []
    assert owed == []  # every request answered: 9999 isn't owed, HubSpot just doesn't have it
    assert [len(batch) for batch in fake.history_asked] == [50, 50, 21]  # each id once
    assert len(found) == 120 and "9999" not in found  # HubSpot has no deal 9999
    assert found["600"] == {} and found["601"] == {"next_step": iso(OCT)}


async def test_the_first_failed_request_ends_the_read_and_keeps_what_was_read() -> None:
    fake = FailsOn(2, HubSpotUnavailable("HubSpot is busy", "Try again."))
    ids = many(fake, 120)

    found, warnings, owed = await read_deal_field_ages(fake, NAMES, ids)

    assert warnings == [DEAL_AGES_FAILED]
    assert sorted(found) == sorted(ids[:50])  # the first request's deals; the rest keep theirs
    assert fake.asked == 2  # it stopped there: no third request
    assert owed == ids[50:]  # the failed request's deals and the ones never asked for (T1-5)


@pytest.mark.parametrize(
    ("error", "warning"),
    [
        (HubSpotMissingScope(["crm.objects.deals.read"]), DEAL_AGES_WAITING),
        (HubSpotUnavailable("HubSpot is busy", "Try again."), DEAL_AGES_FAILED),
        (HubSpotNoHistory(), DEAL_AGES_FAILED),  # HubSpot ignored the question (T1-5)
        (RuntimeError("an answer nobody expected"), DEAL_AGES_FAILED),
    ],
)
async def test_any_failure_is_one_warning_in_plain_words_and_never_raises(
    error: Exception, warning: str, caplog: pytest.LogCaptureFixture
) -> None:
    fake = FailsOn(1, error)
    ids = many(fake, 3)

    with caplog.at_level("WARNING"):
        found, warnings, owed = await read_deal_field_ages(fake, NAMES, ids)

    assert (found, warnings, owed) == ({}, [warning], ids)
    for words in ("hs_next_step", ".py", "core/", "HUBSPOT", "scope"):
        assert words not in warning  # no field name, file or setting on screen
    assert "Northwind" not in caplog.text  # and no name in the log


async def test_nothing_is_asked_without_deals_or_without_fields() -> None:
    fake = FakeHubSpot()
    assert await read_deal_field_ages(fake, NAMES, []) == ({}, [], [])
    assert await read_deal_field_ages(fake, {}, ["501"]) == ({}, [], [])
    assert fake.history_asked == []


async def test_only_deals_in_an_open_stage_are_active() -> None:
    fake = northwind()
    snapshot_deals = [
        DealRow(
            hubspot_deal_id=deal_id,
            hubspot_company_id="101",
            name="Northwind",
            pipeline_id=pipeline,
            stage_id=stage,
        )
        for deal_id, pipeline, stage in (
            ("501", "default", "presentationscheduled"),
            ("503", "default", "closedwon"),
            ("504", "68405822", "132920979"),
            ("505", "default", "a stage HubSpot doesn't list"),
            ("506", None, None),
        )
    ]
    pipelines = await fake.pipelines("deals")
    assert active_deal_ids(snapshot_deals, pipelines) == ["501", "504"]
    assert active_deal_ids(snapshot_deals, []) == []  # no pipelines read: nothing is guessed


# --- The sync, on the test database ------------------------------------------------------------


def with_history(fake: FakeHubSpot | None = None) -> FakeHubSpot:
    """Northwind's four deals, with a history for the three active ones and the won one."""
    fake = northwind(fake)
    fake.deals["501"].changed_on(NEXT_STEP, OCT, NOV)
    fake.deals["501"].changed_on(OVERVIEW, OCT)
    fake.deals["501"].changed_on(AMOUNT, NOV)
    fake.deals["501"].changed_on(CLOSE, OCT)
    fake.deals["501"].changed_on("dealname", DEC)  # not one of the four: never read
    fake.deals["502"].changed_on(NEXT_STEP, OCT)
    fake.deals["503"].changed_on(NEXT_STEP, OCT)  # won: closed, so never read
    return fake


async def ages(session: AsyncSession, deal_id: str) -> dict[str, str]:
    """The deal's saved dates, without the "owed" mark (`owed` reads that)."""
    saved = (await deal(session, deal_id)).field_changed_at
    return {name: value for name, value in saved.items() if name != AGES_OWED}


async def owed(session: AsyncSession, deal_id: str) -> bool:
    return owes_field_ages((await deal(session, deal_id)).field_changed_at)


@pytest.mark.integration
async def test_a_full_copy_fills_every_active_deal(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = with_history()
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.error) == ("done", "full", None)
    assert DEAL_AGES_FAILED not in out.warnings and DEAL_AGES_WAITING not in out.warnings
    assert [sorted(batch) for batch in fake.history_asked] == [["501", "502", "504"]]
    assert await ages(session, "501") == {
        "next_step": iso(NOV),  # the newest of its two changes
        "deal_overview": iso(OCT),
        "amount": iso(NOV),
        "close_date": iso(OCT),
    }
    assert await ages(session, "502") == {"next_step": iso(OCT)}
    assert await ages(session, "504") == {}  # read, and none of the four was ever set
    assert await ages(session, "503") == {}  # won: not read
    assert read_field_ages(await ages(session, "501"))["next_step"] == NOV


@pytest.mark.integration
async def test_a_changed_deal_gets_its_dates_and_an_unchanged_one_isnt_read_again(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = with_history()
    await sync(session_factory, fake)
    before = await ages(session, "501")
    imported = (await deal(session, "501")).imported_at

    # In HubSpot, someone rewrites the next step on 502. 501 gains a change too, but HubSpot
    # doesn't list 501 as changed (three days ago), so this sync must not read it.
    nothing_changed(fake)
    fake.deals["502"].properties[NEXT_STEP] = "Book the site visit"
    fake.deals["502"].changed_on(NEXT_STEP, DEC)
    fake.deals["502"].updated_at = datetime.now(UTC)
    fake.deals["501"].changed_on(NEXT_STEP, DEC)
    fake.history_asked.clear()
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.deals_read) == ("done", "changes", 1)
    assert fake.history_asked == [("502",)]  # the changed deal only
    assert await ages(session, "502") == {"next_step": iso(DEC)}
    assert await ages(session, "501") == before  # not read again: kept as it was
    assert (await deal(session, "501")).imported_at == imported

    # Nothing changed at all: no history is asked for.
    nothing_changed(fake)
    fake.history_asked.clear()
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.deals_read) == ("done", "changes", 0)
    assert fake.history_asked == []
    assert await ages(session, "502") == {"next_step": iso(DEC)}


@pytest.mark.integration
async def test_a_failed_history_read_keeps_the_old_dates_and_doesnt_stop_the_sync(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = with_history()
    await sync(session_factory, fake)
    before = {deal_id: await ages(session, deal_id) for deal_id in ("501", "502", "504")}
    assert before["501"]

    # HubSpot fails on the history read. The deal's other changes are still saved.
    fake.fail["field_history_deals"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    fake.deals["501"].properties["dealname"] = "Northwind - Fitout, stage 2"
    fake.deals["501"].changed_on(NEXT_STEP, DEC)
    out = await sync(session_factory, fake, mode="full")

    assert (out.status, out.error, out.deals_saved) == ("done", None, 4)
    assert DEAL_AGES_FAILED in out.warnings
    assert (await deal(session, "501")).name == "Northwind - Fitout, stage 2"
    assert {i: await ages(session, i) for i in before} == before  # the old dates stay

    # A key without the permission: the same, with its own words.
    fake.fail["field_history_deals"] = [HubSpotMissingScope(["crm.objects.deals.read"])]
    out = await sync(session_factory, fake, mode="full")

    assert (out.status, out.error) == ("done", None)
    assert DEAL_AGES_WAITING in out.warnings
    assert {i: await ages(session, i) for i in before} == before

    # The next sync that can read it brings the new date.
    out = await sync(session_factory, fake, mode="full")
    assert DEAL_AGES_FAILED not in out.warnings and DEAL_AGES_WAITING not in out.warnings
    assert (await ages(session, "501"))["next_step"] == iso(DEC)


@pytest.mark.integration
async def test_a_failed_history_read_in_a_changes_sync_is_asked_again_by_the_next_one(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """PLAN-V40 T1-5, finding 1. A rep rewrites a next step, and the history read fails that
    morning. The sync ends "done", so the next changes sync starts after it and HubSpot no
    longer lists the deal as changed. Without the mark, its old date stayed until the next full
    copy, and the page said "not updated for a while" about a step rewritten that day."""
    fake = with_history()
    await sync(session_factory, fake)
    assert not await owed(session, "502")

    # Changes sync 1: 502's next step is rewritten, and HubSpot fails on the history read.
    nothing_changed(fake)
    fake.deals["502"].properties[NEXT_STEP] = "Book the site visit"
    fake.deals["502"].changed_on(NEXT_STEP, DEC)
    fake.deals["502"].updated_at = datetime.now(UTC)
    fake.fail["field_history_deals"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.deals_read) == ("done", "changes", 1)
    assert DEAL_AGES_FAILED in out.warnings
    assert (await deal(session, "502")).next_step == "Book the site visit"  # the new text came
    assert await ages(session, "502") == {"next_step": iso(OCT)}  # its old date stays for now
    assert await owed(session, "502") and not await owed(session, "501")
    # The mark is never read as a date.
    assert read_field_ages((await deal(session, "502")).field_changed_at) == {"next_step": OCT}

    # Changes sync 2: nothing changed in HubSpot since, and 502 is asked for again all the same.
    nothing_changed(fake)
    fake.history_asked.clear()
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.deals_read) == ("done", "changes", 0)
    assert fake.history_asked == [("502",)]
    assert DEAL_AGES_FAILED not in out.warnings
    assert await ages(session, "502") == {"next_step": iso(DEC)}  # the real date, one sync later
    assert not await owed(session, "502")

    # Changes sync 3: nothing is owed any more, so nothing is asked.
    fake.history_asked.clear()
    out = await sync(session_factory, fake)
    assert (out.mode, fake.history_asked) == ("changes", [])


@pytest.mark.integration
async def test_an_owed_deal_stays_owed_until_a_read_answers_and_a_closed_one_isnt_asked(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = with_history()
    await sync(session_factory, fake)

    # A full copy whose history read fails: every active deal is owed, with its dates kept.
    fake.fail["field_history_deals"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    await sync(session_factory, fake, mode="full")
    assert [await owed(session, i) for i in ("501", "502", "504", "503")] == [
        True,
        True,
        True,
        False,  # won: never asked for, so never owed
    ]
    first = (await deal(session, "501")).field_changed_at[AGES_OWED]

    # It fails again in a changes sync: the deals stay owed, since the first time it failed.
    nothing_changed(fake)
    fake.calls.clear()
    fake.fail["field_history_deals"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    out = await sync(session_factory, fake)
    assert (out.mode, out.deals_read) == ("changes", 0)
    assert fake.calls.count("field_history_deals") == 1  # asked again, though nothing changed
    assert DEAL_AGES_FAILED in out.warnings
    assert (await deal(session, "501")).field_changed_at[AGES_OWED] == first

    # 502 is won meanwhile. The next changes sync asks for the two still active, and no more.
    nothing_changed(fake)
    fake.deals["502"].properties["dealstage"] = "closedwon"
    fake.deals["502"].updated_at = datetime.now(UTC)
    fake.history_asked.clear()
    out = await sync(session_factory, fake)
    assert (out.mode, out.deals_read) == ("changes", 1)
    assert [sorted(batch) for batch in fake.history_asked] == [["501", "504"]]
    assert not await owed(session, "501") and not await owed(session, "504")
    assert (await ages(session, "501"))["next_step"] == iso(NOV)


@pytest.mark.integration
async def test_an_answer_with_no_history_never_wipes_the_dates_of_a_full_copy(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """PLAN-V40 T1-5, finding 4: if HubSpot answers the history read without any history, a full
    copy must not replace every active deal's dates with nothing. The sync warns, and the dates
    stay until a read that does answer."""
    fake = with_history()
    await sync(session_factory, fake)
    before = {deal_id: await ages(session, deal_id) for deal_id in ("501", "502", "504")}
    assert before["501"] and before["502"]

    fake.fail["field_history_deals"] = [HubSpotNoHistory()]
    out = await sync(session_factory, fake, mode="full")

    assert (out.status, out.error, out.deals_saved) == ("done", None, 4)
    assert DEAL_AGES_FAILED in out.warnings
    assert {i: await ages(session, i) for i in before} == before  # nothing was wiped


@pytest.mark.integration
async def test_a_field_hubspot_lacks_isnt_asked_for_and_a_deal_saved_again_keeps_its_dates(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = with_history()
    fake.deal_fields = deal_definitions(leave_out=[OVERVIEW])  # this HubSpot has no overview
    asked: list[tuple[str, ...]] = []
    plain = fake.field_history

    async def watching(
        object_type: ObjectType, ids: Sequence[str], fields: Sequence[str]
    ) -> dict[str, dict[str, datetime]]:
        asked.append(tuple(fields))
        return await plain(object_type, ids, fields)

    fake.field_history = watching  # type: ignore[method-assign]
    out = await sync(session_factory, fake)

    assert (out.status, out.error) == ("done", None)
    assert asked and all(OVERVIEW not in fields for fields in asked)
    assert await ages(session, "501") == {
        "next_step": iso(NOV),
        "amount": iso(NOV),
        "close_date": iso(OCT),
    }

    # A deal that moves to a closed stage is saved again, without a history read: its dates stay.
    nothing_changed(fake)
    fake.deals["501"].properties["dealstage"] = "closedwon"
    fake.deals["501"].updated_at = datetime.now(UTC)
    asked.clear()
    out = await sync(session_factory, fake)

    assert (out.mode, out.deals_read) == ("changes", 1)
    assert asked == []  # closed now: not read
    assert (await deal(session, "501")).stage_id == "closedwon"
    assert (await ages(session, "501"))["next_step"] == iso(NOV)


@pytest.mark.integration
async def test_a_field_filled_while_a_sync_runs_keeps_its_new_age(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """PLAN-V40 T2-5, finding 7. The sync reads the history at 6:00. At 6:05 a rep fills the
    next step through Contour, which stamps it "now". At 6:10 the sync saved the 6:00 dates
    over the stamp, so the step read "not updated for a while" until the next sync. A deal
    saved since the sync began now keeps its own dates, as it keeps its fields."""
    fake = with_history()
    await sync(session_factory, fake)
    assert await ages(session, "502") == {"next_step": iso(OCT)}

    read, go_on = asyncio.Event(), asyncio.Event()
    plain = fake.field_history

    async def held(
        object_type: ObjectType, ids: Sequence[str], fields: Sequence[str]
    ) -> dict[str, dict[str, datetime]]:
        found = await plain(object_type, ids, fields)  # what HubSpot said at the read
        read.set()
        await go_on.wait()
        return found

    fake.field_history = held  # type: ignore[method-assign]
    running = asyncio.create_task(sync(session_factory, fake, mode="full"))
    await asyncio.wait_for(read.wait(), 10)
    filled = datetime.now(UTC)
    async with session_factory() as other:  # the fill's own save into our copy
        row = await other.get(HubSpotDeal, "502")
        assert row is not None
        row.next_step = "Book the site visit"
        row.field_changed_at = stamp_field_ages(row.field_changed_at, [NEXT_STEP], NAMES, filled)
        row.imported_at = filled
        await other.commit()
    go_on.set()
    out = await asyncio.wait_for(running, 10)

    assert (out.status, out.mode) == ("done", "full")
    assert await ages(session, "502") == {"next_step": iso(filled)}  # the fill's, not 6:00's
    assert (await deal(session, "502")).next_step == "Book the site visit"  # kept too
    assert await ages(session, "501") == {  # every other deal's dates are saved as read
        "next_step": iso(NOV),
        "deal_overview": iso(OCT),
        "amount": iso(NOV),
        "close_date": iso(OCT),
    }


@pytest.mark.integration
async def test_saving_the_ages_passes_over_a_deal_saved_since_the_sync_began(
    session: AsyncSession,
) -> None:
    await session.execute(
        insert(HubSpotCompany).values(hubspot_id="101", name="Northwind", source="api")
    )
    long_ago = datetime(2026, 12, 1, tzinfo=UTC)
    began = datetime(2026, 12, 20, 6, tzinfo=UTC)
    for deal_id, imported in (("501", long_ago), ("502", began + timedelta(minutes=5))):
        await session.execute(
            insert(HubSpotDeal).values(
                hubspot_deal_id=deal_id,
                hubspot_company_id="101",
                name=f"Northwind - {deal_id}",
                imported_at=imported,
                field_changed_at={"next_step": iso(DEC)},
            )
        )
    await session.commit()

    read = {deal_id: {"next_step": iso(OCT)} for deal_id in ("501", "502", "599")}
    listed = await save_deal_field_ages(session, read, saved_before=began)
    await session.commit()

    assert listed == 3  # how many were listed, as before
    assert await ages(session, "501") == {"next_step": iso(OCT)}
    assert await ages(session, "502") == {"next_step": iso(DEC)}  # saved since: kept
    assert (await deal(session, "502")).imported_at == began + timedelta(minutes=5)
    # Without a start (the export), every listed deal is saved.
    await save_deal_field_ages(session, read)
    await session.commit()
    assert await ages(session, "502") == {"next_step": iso(OCT)}


# --- Migration 0055 ----------------------------------------------------------------------------


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo)."""
    settings = get_settings()
    name = f"{settings.postgres_db}_fieldages"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


def deal_columns(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo) as connection:
        rows = connection.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'core' AND table_name = 'hubspot_deals'"
        ).fetchall()
    return {row[0] for row in rows}


def saved_ages(conninfo: str) -> Any:
    with psycopg.connect(conninfo) as connection:
        row = connection.execute(
            "SELECT field_changed_at FROM core.hubspot_deals WHERE hubspot_deal_id = '501'"
        ).fetchone()
    assert row is not None
    return row[0]


@pytest.mark.integration
def test_0055_goes_up_down_and_up_with_one_head_and_keeps_the_deals(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert len(script.get_heads()) == 1  # one chain: 0056 came after it at the join
    assert script.get_revision(MIGRATION).down_revision == BEFORE

    command.upgrade(config, BEFORE)
    assert "field_changed_at" not in deal_columns(conninfo)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.hubspot_companies (hubspot_id, name, source) "
            "VALUES ('101', 'Northwind', 'api')"
        )
        connection.execute(
            "INSERT INTO core.hubspot_deals (hubspot_deal_id, hubspot_company_id, name) "
            "VALUES ('501', '101', 'Northwind - Fitout')"
        )

    command.upgrade(config, MIGRATION)  # up, with a deal there
    assert "field_changed_at" in deal_columns(conninfo)
    assert saved_ages(conninfo) == {}  # the deal is kept, with nothing guessed
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "UPDATE core.hubspot_deals SET field_changed_at = %s::jsonb",
            (json.dumps({"next_step": iso(OCT)}),),
        )
        with pytest.raises(psycopg.errors.NotNullViolation):
            connection.execute("UPDATE core.hubspot_deals SET field_changed_at = NULL")
    assert saved_ages(conninfo) == {"next_step": iso(OCT)}

    command.downgrade(config, BEFORE)  # down: the column goes, the deal stays
    assert "field_changed_at" not in deal_columns(conninfo)
    with psycopg.connect(conninfo) as connection:
        kept = connection.execute("SELECT name FROM core.hubspot_deals").fetchall()
    assert kept == [("Northwind - Fitout",)]

    command.upgrade(config, "head")  # and up again
    assert saved_ages(conninfo) == {}
    command.check(config)  # the models declare the same column
