"""The Tasks page's reads (PLAN-V33 T3-1, `core/hubspot/tasks.py`): an owner's open tasks of any
date, My team's, the tasks done lately and tasks by their ids. Each reads 100 a page up to the
cap, keeps a task with no due date, and says how many more HubSpot has. No real request is made:
the client talks to a mock, and the rest uses the fake HubSpot. Made-up tasks only."""

import json
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx2
import pytest

from core.hubspot.client import Filter, HttpHubSpot, HubSpotObject, Page
from core.hubspot.tasks import (
    LIST_CAP,
    done_count,
    done_tasks,
    exact_ms,
    item_of,
    open_tasks_of,
    tasks_by_ids,
)
from tests.core.hubspot_fake import FakeHubSpot

NOW = datetime(2026, 11, 4, 9, 0, tzinfo=UTC)  # 8 pm Wednesday 4 Nov in Melbourne
WEEK_ENDS = datetime(2026, 11, 8, 13, 0, tzinfo=UTC)  # midnight as Monday 9 Nov starts there
SECRET_WORDS = "Ring jo.sample@sample.example on 0412 345 678"


def ms(moment: datetime) -> str:
    return exact_ms(moment)


class Asked(FakeHubSpot):
    """The fake HubSpot, keeping each search's filters."""

    def __init__(self) -> None:
        super().__init__()
        self.filters: list[list[Filter]] = []

    async def search_objects(self, object_type: Any, **asked: Any) -> Page:
        self.filters.append(list(asked["filters"]))
        return await super().search_objects(object_type, **asked)


def a_task(fake: FakeHubSpot, task_id: str, due: datetime | None, **more: Any) -> None:
    companies = more.pop("companies", ("201",))
    values: dict[str, str | None] = {
        "hs_task_subject": f"Task {task_id}",
        "hs_task_status": "NOT_STARTED",
        "hs_task_type": "TODO",
        "hs_timestamp": ms(due) if due is not None else None,
        "hubspot_owner_id": "11",
        **more,
    }
    fake.add_task(task_id, companies=companies, **values)


# --- An owner's open tasks, of any date ---------------------------------------------------------


async def test_open_tasks_of_any_date_and_with_no_due_date_are_kept() -> None:
    fake = FakeHubSpot()
    a_task(fake, "501", NOW - timedelta(days=60))  # long overdue
    a_task(fake, "502", NOW + timedelta(hours=1), companies=("202", "201"))
    a_task(fake, "503", NOW + timedelta(days=90))  # far ahead: Today never shows it
    a_task(fake, "504", None, hs_task_type="CALL")  # no due date
    a_task(fake, "505", NOW, hubspot_owner_id="12")  # another rep's
    a_task(fake, "506", NOW, hs_task_status="COMPLETED")  # done
    a_task(fake, "507", None, companies=())  # no due date, no company
    a_task(fake, "508", NOW + timedelta(days=30))
    read = await open_tasks_of(fake, ["11"], week_ends=WEEK_ENDS)
    # Due by Sunday, latest first; then the later ones, soonest first; then no due date.
    assert [task.id for task in read.tasks[:4]] == ["502", "501", "508", "503"]
    assert {task.id for task in read.tasks[4:]} == {"504", "507"}
    assert read.more == 0
    no_date = next(task for task in read.tasks if task.id == "504")
    assert (no_date.due_at, no_date.kind, no_date.owner_id, no_date.done) == (
        None,
        "call",
        "11",
        False,
    )
    assert {task.id: task.company_id for task in read.tasks} == {
        "504": "201",
        "507": None,
        "503": "201",
        "502": "202",  # the first one linked
        "501": "201",
        "508": "201",
    }
    # Three searches (due by Sunday, due later, no due date), then one read of their companies.
    assert fake.calls == ["search_tasks"] * 3 + ["linked_tasks_companies"]


async def test_past_the_cap_the_overdue_and_this_weeks_stay_and_the_furthest_ahead_go() -> None:
    fake = FakeHubSpot()  # 100 tasks a page, as HubSpot gives them
    for number in range(3):
        a_task(fake, str(800 + number), None)
    for number in range(30):  # overdue, the oldest 30 days ago
        a_task(fake, str(1000 + number), NOW - timedelta(days=1 + number))
    for number in range(10):  # today, before 8 pm
        a_task(fake, str(1100 + number), NOW - timedelta(minutes=10 + number))
    for number in range(5):  # Thursday to Sunday
        a_task(fake, str(1200 + number), NOW + timedelta(days=1, hours=number))
    for number in range(560):  # next week and on
        a_task(fake, str(2000 + number), WEEK_ENDS + timedelta(hours=number))
    read = await open_tasks_of(fake, ["11"], week_ends=WEEK_ENDS)
    kept = {task.id for task in read.tasks}
    assert len(read.tasks) == LIST_CAP == 500
    assert read.more == 108  # 608 open, 500 kept: 105 far ahead and the 3 with no due date
    assert read.total == 608
    assert {str(1000 + number) for number in range(30)} <= kept  # every overdue one, ...
    assert {str(1100 + number) for number in range(10)} <= kept  # ... today's ...
    assert {str(1200 + number) for number in range(5)} <= kept  # ... and the week's
    assert {"2000", "2454"} <= kept  # then the soonest later ones
    assert "2455" not in kept and "2559" not in kept  # the furthest ahead go
    assert {"800", "801", "802"}.isdisjoint(kept)  # and those with no due date
    # One page due by Sunday, five pages of later ones, one to count those with no due date.
    assert fake.calls == ["search_tasks"] * 7 + ["linked_tasks_companies"]


async def test_the_oldest_overdue_go_only_when_those_due_by_sunday_fill_the_cap() -> None:
    fake = FakeHubSpot()
    for number in range(3):
        a_task(fake, str(800 + number), None)
    for number in range(600):
        a_task(fake, str(1000 + number), NOW - timedelta(days=number))
    for number in range(2):
        a_task(fake, str(2000 + number), WEEK_ENDS + timedelta(days=number))
    read = await open_tasks_of(fake, ["11"], week_ends=WEEK_ENDS)
    kept = {task.id for task in read.tasks}
    assert len(read.tasks) == 500
    assert read.more == 105  # 605 open, 500 kept
    assert "1000" in kept and "1499" in kept  # the latest due ...
    assert "1500" not in kept and "1599" not in kept  # ... so the oldest overdue go
    assert {"800", "2000"}.isdisjoint(kept)  # the room was full: counted, not read
    # Five pages of 100, then one search each to count the later ones and those with no date.
    assert fake.calls == ["search_tasks"] * 7 + ["linked_tasks_companies"]


async def test_a_smaller_cap_still_counts_what_is_left_out() -> None:
    fake = FakeHubSpot()
    for number in range(4):
        a_task(fake, str(800 + number), None)
    for number in range(10):  # 5 due by Sunday, then 5 later
        a_task(fake, str(1000 + number), NOW + timedelta(days=number))
    read = await open_tasks_of(fake, ["11"], week_ends=WEEK_ENDS, cap=3, companies=False)
    assert [task.id for task in read.tasks] == ["1004", "1003", "1002"]  # due by Sunday fill it
    assert read.more == 11
    assert "linked_tasks_companies" not in fake.calls


async def test_my_teams_open_tasks_are_one_search_of_several_owners() -> None:
    fake = Asked()
    a_task(fake, "501", NOW, hubspot_owner_id="11")
    a_task(fake, "502", NOW + timedelta(days=1), hubspot_owner_id="12")
    a_task(fake, "503", None, hubspot_owner_id="12")
    a_task(fake, "504", NOW, hubspot_owner_id="13")  # not in the team
    a_task(fake, "505", NOW, hubspot_owner_id=None)  # nobody's
    read = await open_tasks_of(fake, ["11", "12", "11", ""], week_ends=WEEK_ENDS)
    assert [(task.id, task.owner_id) for task in read.tasks] == [
        ("502", "12"),
        ("501", "11"),
        ("503", "12"),
    ]
    owners = [found[0] for found in fake.filters]
    assert owners == [Filter("hubspot_owner_id", "IN", values=("11", "12"))] * 3


async def test_no_owner_reads_nothing() -> None:
    fake = FakeHubSpot()
    read = await open_tasks_of(fake, ["", "  "], week_ends=WEEK_ENDS)
    assert (read.tasks, read.more) == ((), 0)
    assert fake.calls == []


# --- What the real client sends ------------------------------------------------------------------


async def test_the_open_read_asks_hubspot_100_a_page_and_follows_the_next_page() -> None:
    sent: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        if not request.url.path.endswith("/tasks/search"):
            return httpx2.Response(200, json={"status": "COMPLETE", "results": []})
        sent.append(body)
        operator = body["filterGroups"][0]["filters"][2]["operator"]
        if operator == "NOT_HAS_PROPERTY":
            record = {"id": "509", "properties": {"hubspot_owner_id": "11"}}
            return httpx2.Response(200, json={"total": 1, "results": [record]})
        if operator == "GTE":  # nothing due after this week
            return httpx2.Response(200, json={"total": 0, "results": []})
        page = int(body.get("after") or 0)
        results = [
            {
                "id": str(600 + page + number),
                "properties": {
                    "hubspot_owner_id": "11",
                    "hs_timestamp": ms(NOW - timedelta(days=page + number)),
                },
            }
            for number in range(100 if page == 0 else 20)
        ]
        found: dict[str, Any] = {"total": 120, "results": results}
        if page == 0:
            found["paging"] = {"next": {"after": "100"}}
        return httpx2.Response(200, json=found)

    client = HttpHubSpot(
        "pat-na1-test-0000-1111-2222-333344445555",
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
        requests_per_second=1000,
        searches_per_second=1000,
    )
    read = await open_tasks_of(client, ["11"], week_ends=WEEK_ENDS)
    assert len(read.tasks) == 121 and read.more == 0
    first, second, later, no_date = sent
    open_ones = [
        {"propertyName": "hubspot_owner_id", "operator": "EQ", "value": "11"},
        {"propertyName": "hs_task_status", "operator": "NEQ", "value": "COMPLETED"},
    ]
    week_ends = ms(WEEK_ENDS)
    assert first["filterGroups"] == [
        {
            "filters": [
                *open_ones,
                {"propertyName": "hs_timestamp", "operator": "LT", "value": week_ends},
            ]
        }
    ]
    assert first["sorts"] == [{"propertyName": "hs_timestamp", "direction": "DESCENDING"}]
    assert (first["limit"], second["limit"]) == (100, 100)
    assert "after" not in first and second["after"] == "100"
    assert later["filterGroups"] == [
        {
            "filters": [
                *open_ones,
                {"propertyName": "hs_timestamp", "operator": "GTE", "value": week_ends},
            ]
        }
    ]
    assert later["sorts"] == [{"propertyName": "hs_timestamp", "direction": "ASCENDING"}]
    assert no_date["filterGroups"] == [
        {"filters": [*open_ones, {"propertyName": "hs_timestamp", "operator": "NOT_HAS_PROPERTY"}]}
    ]
    assert no_date["sorts"] == [{"propertyName": "hs_createdate", "direction": "DESCENDING"}]
    assert "hs_task_body" not in first["properties"]  # a list never reads a task's note


# --- Done lately ----------------------------------------------------------------------------------


async def test_done_lately_is_the_owners_tasks_done_since_newest_first() -> None:
    fake = FakeHubSpot()
    since = NOW - timedelta(days=14)
    done = {"hs_task_status": "COMPLETED"}
    a_task(fake, "501", NOW, **done, hs_task_completion_date=ms(NOW - timedelta(days=2)))
    a_task(fake, "502", None, **done, hs_task_completion_date=ms(NOW - timedelta(hours=1)))
    a_task(fake, "503", NOW, **done, hs_task_completion_date=ms(NOW - timedelta(days=20)))
    a_task(fake, "504", NOW, hs_task_completion_date=ms(NOW))  # open again
    a_task(
        fake, "505", NOW, **done, hubspot_owner_id="12", hs_task_completion_date=ms(NOW)
    )  # another rep's
    read = await done_tasks(fake, "11", since=since)
    assert [(task.id, task.done) for task in read.tasks] == [("502", True), ("501", True)]
    assert read.tasks[0].done_at == NOW - timedelta(hours=1)
    assert read.tasks[0].due_at is None  # a done task with no due date is kept too
    assert read.more == 0
    assert await done_count(fake, "11", since=since) == 2
    today = datetime(2026, 11, 3, 13, 0, tzinfo=UTC)  # midnight in Melbourne, Wednesday
    assert await done_count(fake, "11", since=today) == 1
    assert await done_count(fake, "", since=today) == 0


async def test_done_lately_stops_at_its_cap_and_counts_the_rest() -> None:
    fake = FakeHubSpot()
    for number in range(30):
        a_task(
            fake,
            str(700 + number),
            NOW,
            hs_task_status="COMPLETED",
            hs_task_completion_date=ms(NOW - timedelta(hours=number)),
        )
    read = await done_tasks(fake, "11", since=NOW - timedelta(days=14), cap=10, companies=False)
    assert [task.id for task in read.tasks] == [str(700 + number) for number in range(10)]
    assert read.more == 20


# --- Tasks by their ids ---------------------------------------------------------------------------


async def test_tasks_by_ids_read_100_ids_a_search_in_the_order_given() -> None:
    fake = FakeHubSpot()
    for number in range(150):
        a_task(fake, str(1000 + number), NOW + timedelta(days=number), hubspot_owner_id="12")
    a_task(fake, "999", NOW, hubspot_owner_id="12", hs_task_status="COMPLETED")
    wanted = ["1149", "999", "404", "60a", *(str(1000 + number) for number in range(149))]
    read = await tasks_by_ids(fake, wanted, open_only=True)
    assert read.tasks[0].id == "1149"  # the order given (newest first), not HubSpot's
    assert {"999", "404", "60a"}.isdisjoint(task.id for task in read.tasks)  # done, gone, no id
    assert len(read.tasks) == 150 and read.more == 0
    assert fake.calls.count("search_tasks") == 2  # 152 ids that could be HubSpot's: 2 searches
    every = await tasks_by_ids(fake, ["999", "1000"], companies=False)
    assert [(task.id, task.done) for task in every.tasks] == [("999", True), ("1000", False)]


async def test_tasks_by_ids_stop_at_the_cap_and_count_the_ones_left() -> None:
    fake = FakeHubSpot()
    for number in range(5):
        a_task(fake, str(1000 + number), NOW)
    read = await tasks_by_ids(fake, [str(1000 + n) for n in range(5)], cap=2, companies=False)
    assert [task.id for task in read.tasks] == ["1000", "1001"]
    assert read.more == 3
    assert (await tasks_by_ids(fake, [])).tasks == ()


async def test_tasks_by_ids_read_every_id_so_done_and_skipped_ones_take_no_room() -> None:
    fake = FakeHubSpot()
    newest = [str(1000 + number) for number in range(4)]
    for task_id in newest:  # given last, done since
        a_task(fake, task_id, NOW, hubspot_owner_id="12", hs_task_status="COMPLETED")
    a_task(fake, "1100", NOW, hubspot_owner_id="11")  # mine now: not given anyone
    a_task(fake, "1101", NOW, hubspot_owner_id=None)  # nobody's
    older = [str(1200 + number) for number in range(5)]
    for task_id in older:
        a_task(fake, task_id, NOW, hubspot_owner_id="12")
    read = await tasks_by_ids(
        fake,
        [*newest, "1100", "1101", *older],
        open_only=True,
        skip_owners=(None, "11"),
        cap=3,
        companies=False,
    )
    assert [task.id for task in read.tasks] == older[:3]  # the open ones, in the order given
    assert read.more == 2  # the open ones past the cap: not the done or skipped ones


async def test_tasks_by_ids_read_at_most_1000_ids_in_10_searches() -> None:
    fake = FakeHubSpot()
    wanted = [str(10_000 + number) for number in range(1_050)]
    for task_id in wanted:
        a_task(fake, task_id, NOW, hubspot_owner_id="12")
    read = await tasks_by_ids(fake, wanted, open_only=True, companies=False)
    assert fake.calls.count("search_tasks") == 10
    assert (len(read.tasks), read.more) == (LIST_CAP, 500)  # 1,000 read, 500 kept
    assert read.tasks[0].id == "10000"


# --- Each keeps today's rules ---------------------------------------------------------------------


async def test_subjects_are_one_line_blanked_and_logs_hold_counts_only(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = FakeHubSpot()
    a_task(fake, "501", None, hs_task_subject=f"{SECRET_WORDS}\n about the lease")
    a_task(
        fake,
        "502",
        NOW,
        hs_task_subject=SECRET_WORDS,
        hs_task_status="COMPLETED",
        hs_task_completion_date=ms(NOW),
    )
    with caplog.at_level(logging.DEBUG, logger="core.hubspot.tasks"):
        [listed] = (await open_tasks_of(fake, ["11"], week_ends=WEEK_ENDS)).tasks
        [done] = (await done_tasks(fake, "11", since=NOW - timedelta(days=1))).tasks
        [by_id] = (await tasks_by_ids(fake, ["501"])).tasks
    blanked = "Ring [email left out] on [number left out] about the lease"
    assert listed.subject == by_id.subject == blanked
    assert done.subject == "Ring [email left out] on [number left out]"
    logged = " ".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert caplog.records
    for word in ("Ring", "jo.sample", "0412", "lease"):
        assert word not in logged


def test_an_item_keeps_a_task_of_anyone_open_or_done() -> None:
    nobody = item_of(HubSpotObject(id="501", properties={"hs_task_status": None}))
    assert (nobody.owner_id, nobody.status, nobody.subject, nobody.due_at) == (
        None,
        "NOT_STARTED",
        "Untitled task",
        None,
    )
    done = item_of(
        HubSpotObject(
            id="502",
            properties={
                "hs_task_status": "completed",
                "hs_task_completion_date": "2026-11-04T08:00:00.123Z",
                "hs_timestamp": "not a time",
            },
        )
    )
    assert done.done and done.due_at is None
    assert done.done_at == datetime(2026, 11, 4, 8, 0, 0, 123000, tzinfo=UTC)


def test_a_time_is_sent_as_its_exact_milliseconds() -> None:
    moment = datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=1001)
    assert int(moment.timestamp() * 1000) == 1000  # a float is one millisecond out here
    assert exact_ms(moment) == "1001"
    assert exact_ms(datetime(2026, 11, 5, 22, 0, 0, 123000, tzinfo=UTC)) == "1793916000123"
