"""Outlook events kept in memory for 30 seconds (PLAN-V41 T1-3, choice 7): whose they are, for
how long, and how two questions at once share one read. No database and no network.

Every name and event here is made up.
"""

import asyncio
import uuid
from collections.abc import Hashable
from datetime import UTC, datetime, timedelta

import pytest

from apps.calendar.kept_events import MOST_LISTS, KeptEvents
from apps.calendar.microsoft import Event, MicrosoftError

NOW = datetime(2026, 11, 4, 9, 0, tzinfo=UTC)
JO, PRIYA = uuid.uuid4(), uuid.uuid4()
THIS_WEEK, NEXT_WEEK = "the week of 2 November", "the week of 9 November"


class Calendar:
    """One person's pretend Outlook: it counts its reads, and a test can hold an answer back or
    make it fail."""

    def __init__(self, *titles: str) -> None:
        self.titles = titles
        self.reads = 0
        self.error: Exception | None = None
        self.asked = asyncio.Event()
        self.answers = asyncio.Event()
        self.answers.set()

    async def read(self) -> list[Event]:
        self.reads += 1
        titles = self.titles  # as it is when the question arrives
        self.asked.set()
        await self.answers.wait()
        if self.error is not None:
            raise self.error
        return [
            Event(id=title, title=title, start=NOW, end=NOW + timedelta(hours=1))
            for title in titles
        ]


async def ask(
    kept: KeptEvents,
    calendar: Calendar,
    *,
    who: uuid.UUID = JO,
    what: Hashable = THIS_WEEK,
    now: datetime = NOW,
) -> list[str]:
    return [event.title for event in await kept.get(who, what, now, calendar.read)]


async def until_asked(calendar: Calendar) -> None:
    """Waits until the calendar is asked (again), and lets the other tasks get as far as they
    can."""
    await asyncio.wait_for(calendar.asked.wait(), timeout=5)
    calendar.asked.clear()
    await asyncio.sleep(0)


def test_the_plans_own_limits() -> None:
    kept = KeptEvents()
    assert (kept.keep_for, kept.most, len(kept)) == (timedelta(seconds=30), 200, 0)


@pytest.mark.parametrize(
    ("seconds", "reads"),
    [
        (0, 1),
        (29, 1),
        (30, 2),  # kept for 30 seconds, and no longer
        (3600, 2),
        (-1, 1),  # two requests at once can carry times a moment apart, in either order
        (-60, 2),  # a clock that was set back never keeps a list alive
    ],
)
async def test_a_second_look_asks_outlook_only_after_30_seconds(seconds: int, reads: int) -> None:
    kept, outlook = KeptEvents(), Calendar("Site visit")
    assert await ask(kept, outlook) == ["Site visit"]
    outlook.titles = ("Site visit", "Team catch-up")
    later = await ask(kept, outlook, now=NOW + timedelta(seconds=seconds))
    assert outlook.reads == reads
    assert later == (["Site visit"] if reads == 1 else ["Site visit", "Team catch-up"])
    assert len(kept) == 1  # the newer list took the older one's place


async def test_one_persons_events_never_answer_another_person() -> None:
    kept, jos, priyas = KeptEvents(), Calendar("Jo's site visit"), Calendar("Priya's lunch")
    assert await ask(kept, jos, who=JO) == ["Jo's site visit"]
    assert await ask(kept, priyas, who=PRIYA) == ["Priya's lunch"]  # the same week
    assert await ask(kept, jos, who=JO) == ["Jo's site visit"]
    assert (jos.reads, priyas.reads) == (1, 1)


async def test_another_week_or_another_sign_in_is_another_list() -> None:
    kept, outlook = KeptEvents(), Calendar("Site visit")
    await ask(kept, outlook, what=("the old account", THIS_WEEK))
    await ask(kept, outlook, what=("the old account", NEXT_WEEK))
    await ask(kept, outlook, what=("the new account", THIS_WEEK))
    assert (outlook.reads, len(kept)) == (3, 3)


async def test_two_questions_at_once_share_one_read() -> None:
    kept, outlook = KeptEvents(), Calendar("Site visit")
    outlook.answers.clear()
    first = asyncio.create_task(ask(kept, outlook))
    await until_asked(outlook)
    others = [asyncio.create_task(ask(kept, outlook)) for _ in range(3)]
    await asyncio.sleep(0)
    outlook.answers.set()
    assert await asyncio.gather(first, *others) == [["Site visit"]] * 4
    assert outlook.reads == 1


async def test_a_read_that_fails_fails_for_all_who_waited_and_is_never_kept() -> None:
    kept, outlook = KeptEvents(), Calendar("Site visit")
    outlook.error = MicrosoftError("Outlook can't be reached", "Try again in a few minutes.")
    outlook.answers.clear()
    asked = [asyncio.create_task(ask(kept, outlook)) for _ in range(2)]
    await until_asked(outlook)
    outlook.answers.set()
    answers = await asyncio.gather(*asked, return_exceptions=True)
    assert [type(answer) for answer in answers] == [MicrosoftError, MicrosoftError]
    assert (outlook.reads, len(kept)) == (1, 0)
    # Outlook is back: the very next question reads it.
    outlook.error = None
    assert await ask(kept, outlook) == ["Site visit"]
    assert outlook.reads == 2


async def test_the_others_go_on_when_the_one_that_was_reading_goes_away() -> None:
    """A browser that closes stops its own request. Whoever waited for the same read asks Outlook
    themselves, once between them."""
    kept, outlook = KeptEvents(), Calendar("Site visit")
    outlook.answers.clear()
    first = asyncio.create_task(ask(kept, outlook))
    await until_asked(outlook)
    others = [asyncio.create_task(ask(kept, outlook)) for _ in range(2)]
    await asyncio.sleep(0)
    first.cancel()
    await until_asked(outlook)
    outlook.answers.set()
    assert await asyncio.gather(*others) == [["Site visit"]] * 2
    assert first.cancelled() and outlook.reads == 2
    assert await ask(kept, outlook) == ["Site visit"]  # and theirs is kept
    assert outlook.reads == 2


async def test_drop_empties_all_the_lists_of_that_person_and_of_nobody_else() -> None:
    kept, jos, priyas = KeptEvents(), Calendar("Jo's site visit"), Calendar("Priya's lunch")
    for week in (THIS_WEEK, NEXT_WEEK):
        await ask(kept, jos, who=JO, what=week)
        await ask(kept, priyas, who=PRIYA, what=week)
    kept.drop(JO)
    assert len(kept) == 2
    for week in (THIS_WEEK, NEXT_WEEK):
        await ask(kept, jos, who=JO, what=week)
        await ask(kept, priyas, who=PRIYA, what=week)
    assert (jos.reads, priyas.reads) == (4, 2)
    kept.drop(uuid.uuid4())  # someone with nothing kept
    assert len(kept) == 4


async def test_a_read_on_its_way_at_a_drop_never_puts_old_events_back() -> None:
    """The week was being read when a meeting was booked. Whoever asked still gets their answer,
    but the next question reads Outlook again."""
    kept, outlook = KeptEvents(), Calendar("Before")
    outlook.answers.clear()
    early = asyncio.create_task(ask(kept, outlook))
    await until_asked(outlook)
    outlook.titles = ("Before", "Booked just now")
    kept.drop(JO)
    late = asyncio.create_task(ask(kept, outlook))  # it must not join the read from before
    await until_asked(outlook)
    outlook.answers.set()
    assert await early == ["Before"]
    assert await late == ["Before", "Booked just now"]
    assert await ask(kept, outlook) == ["Before", "Booked just now"]
    assert (outlook.reads, len(kept)) == (2, 1)


async def test_at_most_200_lists_and_the_oldest_goes_first() -> None:
    kept, outlook = KeptEvents(), Calendar("Site visit")
    people = [uuid.uuid4() for _ in range(MOST_LISTS)]
    for who in people:
        await ask(kept, outlook, who=who)
    assert (outlook.reads, len(kept)) == (MOST_LISTS, MOST_LISTS)
    await ask(kept, outlook, who=JO)  # one more: the first person's list goes
    assert len(kept) == MOST_LISTS
    await ask(kept, outlook, who=people[1])  # the second person's is still there
    assert outlook.reads == MOST_LISTS + 1
    await ask(kept, outlook, who=people[0])
    assert (outlook.reads, len(kept)) == (MOST_LISTS + 2, MOST_LISTS)


async def test_a_list_goes_by_itself_when_its_time_is_up() -> None:
    """Nobody has to ask again for a person's events to leave the memory."""
    kept, outlook = KeptEvents(keep_for=timedelta(milliseconds=20)), Calendar("Site visit")
    await ask(kept, outlook)
    assert len(kept) == 1
    await asyncio.sleep(0.03)
    assert len(kept) == 0


async def test_a_list_written_out_by_mistake_shows_no_event() -> None:
    """A log line or an error that prints one never shows a title."""
    kept, outlook = KeptEvents(), Calendar("Redundancy talk")
    await ask(kept, outlook)
    written = f"{kept!r} {vars(kept)!r}"
    assert "asked_at" in written  # the list itself is in there
    assert "Redundancy talk" not in written
