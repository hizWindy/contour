"""One task, and Move it to, in core (PLAN-V33 T3-3, `core/hubspot/tasks.py`): the side panel's
read (`one_task`, its note as plain text with email addresses and phone numbers blanked, cut to
1,000 characters and never logged), and `move_task`, with Done's guards: the task is read again
and must be the rep's, writing must be on, each move is a row in `core.hubspot_writes`, a due
time HubSpot has already is never sent, a done task is never moved, a move that timed out is
checked by reading the task again, and Undo puts the old time back to the millisecond. The fake
HubSpot only, made-up tasks.
"""

import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.activities import FOUND_DETAIL, apply_activity
from core.hubspot.client import (
    HubSpotNotFound,
    HubSpotObject,
    HubSpotUnavailable,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    ObjectType,
)
from core.hubspot.models import HubSpotWrite
from core.hubspot.tasks import (
    ALREADY_DUE_DETAIL,
    GONE_DETAIL,
    MOVE_UNREAD_DETAIL,
    MOVED_DETAIL,
    NOT_THERE_DETAIL,
    NOTE_CHARS,
    NotYourTask,
    TaskIsDone,
    TaskItem,
    TaskNotFound,
    TaskNotOpen,
    exact_ms,
    moment_of,
    move_task,
    note_of,
    one_task,
)
from core.hubspot.writer import WriteNotFound, apply_write
from tests.core.hubspot_fake import FakeHubSpot

APP = "companies"
DUE = datetime(
    2026, 11, 5, 22, 0, 0, 123_000, tzinfo=UTC
)  # 9 am Fri 6 Nov in Melbourne, and 123 ms
MOVED = datetime(2026, 12, 8, 22, 0, tzinfo=UTC)  # 9 am Wed 9 Dec in Melbourne (summer time)
NOTE = (
    "<p>Ring Jo Sample on <b>0412 345 678</b> or write to jo.sample@sample.example</p>"
    "<p>Bring the floor plan &amp; the lease dates.</p>"
)
TIMED_OUT = HubSpotWriteUncertain("HubSpot didn't answer", "It may or may not be saved.")


def a_fake(owner: str = "11", **more: str | None) -> FakeHubSpot:
    fake = FakeHubSpot()
    fake.grant_writes()
    fake.add_company("201", name="Sample Logistics Pty Ltd")
    record = fake.add_task(
        "601",
        companies=("201",),
        hs_task_subject="Send the quote to jo.sample@sample.example",
        hs_task_status="NOT_STARTED",
        hs_task_type="CALL",
        hs_timestamp="2026-11-05T22:00:00.123Z",  # as HubSpot's reads give it: ISO, with ms
        hubspot_owner_id=owner,
        hs_task_body=NOTE,
        **more,
    )
    record.deals = ("701",)
    return fake


async def rows(session: AsyncSession) -> list[HubSpotWrite]:
    return list(await session.scalars(select(HubSpotWrite).order_by(HubSpotWrite.created_at)))


async def move(session: AsyncSession, fake: FakeHubSpot, due_at: datetime, **more: Any) -> Any:
    return await move_task(
        session, fake, app=APP, task_id="601", owner_id="11", due_at=due_at, **more
    )


# --- The side panel's read (fast) ----------------------------------------------------------------


def test_a_note_is_plain_text_with_no_email_address_or_phone_number_and_at_most_1000_long() -> None:
    assert note_of(NOTE) == (
        "Ring Jo Sample on [number left out] or write to [email left out]\n"
        "Bring the floor plan & the lease dates."
    )
    assert note_of(None) is None
    assert note_of("<p> </p>") is None
    long = note_of("word " * 400)
    assert long is not None and len(long) == NOTE_CHARS and long.endswith("...")


@dataclass
class Asked(FakeHubSpot):
    """The fake HubSpot, keeping the fields each read of a task asks for."""

    asked: list[tuple[str, ...]] = field(default_factory=list)

    async def get_object(
        self, object_type: ObjectType, object_id: str, *, properties: Any
    ) -> HubSpotObject | None:
        self.asked.append(tuple(properties))
        return await super().get_object(object_type, object_id, properties=properties)


async def test_one_task_reads_the_task_its_note_its_company_and_its_deals(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = a_fake()
    with caplog.at_level(logging.DEBUG):
        found = await one_task(fake, "601", may_open=lambda item: item.owner_id == "11")
    assert found is not None
    assert fake.calls == [
        "get_tasks",  # its fields: who owns it
        "get_tasks",  # its note, once it is open to the asker
        "linked_tasks_companies",
        "linked_tasks_deals",
    ]
    item = found.item
    assert (item.id, item.kind, item.owner_id, item.company_id) == ("601", "call", "11", "201")
    assert item.subject == "Send the quote to [email left out]"
    assert item.due_at == DUE
    assert found.deal_ids == ("701",)
    assert found.note is not None and found.note.startswith("Ring Jo Sample on [number left out]")
    logged = " ".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert caplog.records
    for secret in ("Ring Jo", "floor plan", "0412", "jo.sample", "quote"):
        assert secret not in logged


async def test_a_task_not_open_to_the_asker_is_read_no_further_than_its_owner() -> None:
    fake = Asked()
    fake.tasks = a_fake(owner="12").tasks
    seen: list[TaskItem] = []

    def mine_only(item: TaskItem) -> bool:
        seen.append(item)
        return item.owner_id == "11"

    with pytest.raises(TaskNotOpen):
        await one_task(fake, "601", may_open=mine_only)
    assert fake.calls == ["get_tasks"]  # one read: no note, no links
    assert [item.owner_id for item in seen] == ["12"]
    assert all("hs_task_body" not in asked for asked in fake.asked)
    fake.tasks["601"].properties["hubspot_owner_id"] = "11"
    found = await one_task(fake, "601", may_open=mine_only)
    assert found is not None and found.note is not None
    assert ["hs_task_body" in asked for asked in fake.asked] == [False, False, True]


async def test_one_task_still_opens_when_its_deals_cant_be_read() -> None:
    fake = a_fake()
    fake.fail["linked_tasks_deals"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")]
    found = await one_task(fake, "601")
    assert found is not None and found.deal_ids == () and found.item.company_id == "201"
    assert await one_task(fake, "999") is None
    with pytest.raises(TaskNotFound):
        await one_task(fake, "60a")


# --- Move it to ----------------------------------------------------------------------------------


@pytest.mark.integration
async def test_a_move_reads_the_task_first_and_logs_one_write(session: AsyncSession) -> None:
    fake = a_fake()
    change = await move(session, fake, MOVED, company=("201", "Sample Logistics Pty Ltd"))
    assert fake.tasks["601"].properties["hs_timestamp"] == exact_ms(MOVED)
    assert fake.calls == ["get_tasks", "update_tasks"]
    assert change.old_due_at == DUE
    assert (change.item.id, change.item.due_at, change.item.owner_id) == ("601", MOVED, "11")
    write = change.write
    assert (write.status, write.app) == ("done", APP)
    assert write.subject.startswith("task_due:601:")
    [step] = write.steps
    assert (step.step, step.status, step.detail, step.hubspot_id) == (
        "due",
        "done",
        MOVED_DETAIL,
        "601",
    )
    plan = write.plan
    assert (plan.kind, plan.company_id, plan.company_name, plan.owner_id) == (
        "task",
        "201",
        "Sample Logistics Pty Ltd",
        "11",
    )
    [field] = plan.fields
    assert (field.property, field.current, field.value, field.write) == (
        "hs_timestamp",
        exact_ms(DUE),
        exact_ms(MOVED),
        True,
    )
    assert plan.tasks == ["Send the quote to [email left out], due Wed 9 Dec 2026."]
    [row] = await rows(session)
    assert (row.status, row.plan["task_id"]) == ("done", "601")
    assert "Ring Jo" not in str(row.plan) and "Ring Jo" not in str(row.result)  # no note


@pytest.mark.integration
async def test_undo_puts_the_old_due_time_back_to_the_millisecond(session: AsyncSession) -> None:
    fake = a_fake()
    moved = await move(session, fake, MOVED)
    undone = await move(session, fake, moved.old_due_at)
    sent = fake.tasks["601"].properties["hs_timestamp"]
    assert sent == exact_ms(DUE) and sent is not None and sent.endswith("123")
    assert moment_of(sent) == DUE
    assert undone.old_due_at == MOVED and undone.item.due_at == DUE
    assert fake.calls == ["get_tasks", "update_tasks"] * 2
    assert [row.status for row in await rows(session)] == ["done", "done"]  # a row each


@pytest.mark.integration
async def test_another_reps_task_is_never_moved_or_logged(session: AsyncSession) -> None:
    fake = a_fake(owner="12")
    with pytest.raises(NotYourTask):
        await move(session, fake, MOVED)
    with pytest.raises(TaskNotFound):
        await move_task(session, fake, app=APP, task_id="999", owner_id="11", due_at=MOVED)
    with pytest.raises(TaskNotFound):  # not an id HubSpot could have
        await move_task(session, fake, app=APP, task_id="60a", owner_id="11", due_at=MOVED)
    assert fake.tasks["601"].properties["hs_timestamp"] == "2026-11-05T22:00:00.123Z"
    assert "update_tasks" not in fake.calls
    assert await rows(session) == []


@pytest.mark.integration
async def test_a_done_task_is_never_moved_or_logged_until_it_is_open_again(
    session: AsyncSession,
) -> None:
    fake = a_fake()
    moved = await move(session, fake, MOVED)
    fake.tasks["601"].properties["hs_task_status"] = "COMPLETED"  # then ticked done
    with pytest.raises(TaskIsDone):
        await move(session, fake, moved.old_due_at)  # its Undo waits too
    assert fake.calls == ["get_tasks", "update_tasks", "get_tasks"]  # read, and nothing sent
    assert fake.tasks["601"].properties["hs_timestamp"] == exact_ms(MOVED)
    assert len(await rows(session)) == 1  # the first move only
    fake.tasks["601"].properties["hs_task_status"] = "NOT_STARTED"  # opened again
    undone = await move(session, fake, moved.old_due_at)
    assert undone.write.status == "done"
    assert fake.tasks["601"].properties["hs_timestamp"] == exact_ms(DUE)


@pytest.mark.integration
async def test_writing_off_reads_and_sends_nothing(session: AsyncSession) -> None:
    fake = a_fake()
    fake.writes_allowed = False
    with pytest.raises(HubSpotWritesOff):
        await move(session, fake, MOVED)
    assert fake.calls == [] and await rows(session) == []


@pytest.mark.integration
async def test_a_task_due_then_already_sends_nothing(session: AsyncSession) -> None:
    fake = a_fake()
    change = await move(session, fake, DUE)
    assert fake.calls == ["get_tasks"]
    assert (change.write.status, change.write.steps[0].detail) == ("done", ALREADY_DUE_DETAIL)
    assert change.write.plan.fields[0].write is False
    assert change.item.due_at == DUE


@dataclass
class ReadOnce(FakeHubSpot):
    """A fake whose task can be read once: the read after a send gets no answer."""

    reads: int = 0

    async def get_object(
        self, object_type: ObjectType, object_id: str, *, properties: Any
    ) -> HubSpotObject | None:
        self.reads += 1
        if self.reads > 1:
            self.fail["get_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")]
        return await super().get_object(object_type, object_id, properties=properties)


@pytest.mark.integration
async def test_a_move_that_timed_out_is_checked_by_reading_the_task_again(
    session: AsyncSession,
) -> None:
    landed = a_fake()
    landed.fail_after["update_tasks"] = [TIMED_OUT]  # it landed, then the answer was lost
    change = await move(session, landed, MOVED)
    assert (change.write.status, change.write.steps[0].detail) == ("done", FOUND_DETAIL)
    assert landed.calls == ["get_tasks", "update_tasks", "get_tasks"]  # never sent twice
    assert change.item.due_at == MOVED

    lost = a_fake()
    lost.fail["update_tasks"] = [TIMED_OUT]  # it never reached HubSpot
    change = await move(session, lost, MOVED)
    assert (change.write.status, change.write.steps[0].detail) == ("failed", NOT_THERE_DETAIL)
    assert lost.tasks["601"].properties["hs_timestamp"] == "2026-11-05T22:00:00.123Z"
    assert change.item.due_at == DUE  # as HubSpot still has it

    unread = ReadOnce()
    unread.grant_writes()
    unread.tasks = a_fake().tasks
    unread.fail["update_tasks"] = [TIMED_OUT]
    change = await move(session, unread, MOVED)
    assert (change.write.status, change.write.steps[0].detail) == ("failed", MOVE_UNREAD_DETAIL)

    gone = a_fake()
    gone.fail["update_tasks"] = [HubSpotNotFound("Not in HubSpot", "It was deleted.")]
    change = await move(session, gone, MOVED)
    assert (change.write.status, change.write.steps[0].detail) == ("failed", GONE_DETAIL)


@pytest.mark.integration
async def test_the_other_writers_refuse_a_move_row(session: AsyncSession) -> None:
    fake = a_fake()
    change = await move(session, fake, MOVED)
    with pytest.raises(WriteNotFound):
        await apply_write(session, fake, change.write.id)
    with pytest.raises(WriteNotFound):
        await apply_activity(session, fake, change.write.id)
