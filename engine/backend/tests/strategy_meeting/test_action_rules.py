"""Actions' rules that are code (PLAN-V38 choice 29): where a row goes, its date mark, done on
time, the replaced rule (it works with AI off), and the words of the tiles and tabs.

Today is Wednesday 16 Dec 2026 in Melbourne: its week ends on Sunday 20 Dec. The meetings were
on Tuesday 8 Dec and Tuesday 15 Dec. Made-up actions only.
"""

import uuid
from datetime import UTC, date, datetime

import pytest

from apps.strategy_meeting import actions
from apps.strategy_meeting.action_rules import (
    ActionFacts,
    Judged,
    Tally,
    close_button,
    day_words,
    done_since,
    done_tab_words,
    from_words,
    group_of,
    last_meeting_on,
    late_words,
    later_tab_words,
    looks_count_words,
    looks_words,
    mark_button,
    mark_of,
    minutes_went,
    now_tab_words,
    on_time,
    on_time_words,
    replaced_words,
    replacements,
    some_names,
    tally,
    week_words,
)

TODAY = date(2026, 12, 16)  # a Wednesday
EIGHTH = date(2026, 12, 8)  # the meetings, both Tuesdays
FIFTEENTH = date(2026, 12, 15)


@pytest.mark.parametrize(
    ("status", "due", "group"),
    [
        ("open", date(2026, 12, 15), "late"),
        ("open", TODAY, "this_week"),
        ("open", date(2026, 12, 20), "this_week"),  # Sunday ends the week
        ("open", date(2026, 12, 21), "later"),
        ("done", date(2026, 12, 1), "done"),
        ("closed", date(2027, 1, 30), "done"),
    ],
)
def test_where_a_row_goes(status: str, due: date, group: str) -> None:
    assert group_of(status, due, TODAY) == group  # type: ignore[arg-type]


def test_the_date_marks() -> None:
    def words(status: str, due: date, *, in_hubspot: bool = True) -> tuple[str, str]:
        mark = mark_of(status, due, TODAY, in_hubspot=in_hubspot)  # type: ignore[arg-type]
        return mark.kind, mark.words

    assert words("open", date(2026, 12, 11)) == ("late", "Late · due Fri 11 Dec")
    assert words("open", date(2026, 12, 4)) == ("late", "Late · due Fri 4 Dec")
    assert words("open", TODAY) == ("today", "Today")
    assert words("open", date(2026, 12, 17)) == ("tomorrow", "Tomorrow")
    assert words("open", date(2026, 12, 18)) == ("this_week", "Fri 18 Dec")
    assert words("open", date(2027, 1, 12)) == ("later", "Tue 12 Jan")
    assert words("open", date(2028, 2, 1)) == ("later", "Tue 1 Feb 2028")  # far away: its year
    assert words("done", date(2026, 12, 11)) == ("done", "Done · in HubSpot")
    assert words("done", date(2026, 12, 11), in_hubspot=False) == ("done", "Done")
    assert words("closed", date(2026, 12, 11)) == ("closed", "Closed")


def test_done_on_time() -> None:
    due = date(2026, 12, 11)
    assert on_time("done", due, due) is True  # on the day itself
    assert on_time("done", due, date(2026, 12, 12)) is False
    assert on_time("open", due, None) is None
    assert on_time("closed", due, date(2026, 12, 11)) is None
    items = [
        Judged(EIGHTH, "done", due, date(2026, 12, 10)),  # on time
        Judged(EIGHTH, "done", due, date(2026, 12, 14)),  # late
        Judged(EIGHTH, "open", due, None),  # past its day: counted, not on time
        Judged(FIFTEENTH, "open", date(2026, 12, 18), None),  # not due yet: not counted
        Judged(EIGHTH, "closed", due, date(2026, 12, 15)),  # replaced: not judged
    ]
    assert tally(items, TODAY) == Tally(on_time=1, of=3)


def test_the_last_meeting_and_the_done_tab() -> None:
    assert last_meeting_on([EIGHTH, FIFTEENTH], TODAY) == FIFTEENTH
    assert last_meeting_on([EIGHTH, FIFTEENTH], FIFTEENTH) == EIGHTH  # held today: the one before
    assert last_meeting_on([FIFTEENTH], FIFTEENTH) == FIFTEENTH
    assert last_meeting_on([], TODAY) is None
    assert done_since([date(2026, 12, 1), EIGHTH, FIFTEENTH, EIGHTH]) == EIGHTH
    assert done_since([FIFTEENTH]) == FIFTEENTH
    assert done_since([]) is None


def _action(
    meeting_on: date,
    due: date,
    *,
    project: str | None = "9",
    owner: uuid.UUID | None = None,
    status: str = "open",
    replaced_by: uuid.UUID | None = None,
) -> ActionFacts:
    return ActionFacts(
        id=uuid.uuid4(),
        project=project,
        owner_id=owner,
        meeting_on=meeting_on,
        made_at=datetime(meeting_on.year, meeting_on.month, meeting_on.day, tzinfo=UTC),
        status=status,  # type: ignore[arg-type]
        due_on=due,
        replaced_by_id=replaced_by,
    )


def test_a_newer_action_on_the_same_project_for_the_same_person_replaces_a_late_one() -> None:
    jo, sam = uuid.uuid4(), uuid.uuid4()
    old = _action(EIGHTH, date(2026, 12, 11), owner=jo)
    newer = _action(FIFTEENTH, date(2026, 12, 18), owner=jo)
    assert replacements([old, newer], TODAY) == {old.id: newer.id}

    # Not for someone else, not on another project, and not from an older or the same meeting.
    assert replacements([old, _action(FIFTEENTH, TODAY, owner=sam)], TODAY) == {}
    assert replacements([old, _action(FIFTEENTH, TODAY, owner=jo, project="10")], TODAY) == {}
    assert replacements([old, _action(EIGHTH, TODAY, owner=jo)], TODAY) == {}
    # A closed newer one doesn't; a done one does.
    assert replacements([old, _action(FIFTEENTH, TODAY, owner=jo, status="closed")], TODAY) == {}
    done = _action(FIFTEENTH, TODAY, owner=jo, status="done")
    assert replacements([old, done], TODAY) == {old.id: done.id}
    # An action that isn't late yet keeps going; one with no project or owner can't be matched.
    not_late = _action(EIGHTH, TODAY, owner=jo)
    assert replacements([not_late, newer], TODAY) == {}
    alone = _action(EIGHTH, date(2026, 12, 11), owner=jo, project=None)
    assert replacements([alone, _action(FIFTEENTH, TODAY, owner=jo, project=None)], TODAY) == {}


def test_the_newest_replaces_and_a_named_one_comes_first() -> None:
    jo = uuid.uuid4()
    old = _action(date(2026, 12, 1), date(2026, 12, 4), owner=jo)
    middle = _action(EIGHTH, date(2026, 12, 11), owner=jo)
    newest = _action(FIFTEENTH, date(2026, 12, 18), owner=jo)
    found = replacements([old, middle, newest], TODAY)
    assert found == {old.id: newest.id, middle.id: newest.id}

    # The meeting named a replacement: it counts for any open action, late or not, and stays
    # on a closed one for its history. A done one has nothing to replace.
    other = _action(FIFTEENTH, date(2026, 12, 18), owner=uuid.uuid4(), project="11")
    named = _action(EIGHTH, date(2026, 12, 30), owner=jo, replaced_by=other.id)
    closed = _action(EIGHTH, date(2026, 12, 11), owner=jo, status="closed", replaced_by=other.id)
    done = _action(EIGHTH, date(2026, 12, 11), owner=jo, status="done", replaced_by=other.id)
    found = replacements([named, closed, done, other], TODAY)
    assert found == {named.id: other.id, closed.id: other.id}


def test_the_words() -> None:
    assert day_words(date(2026, 12, 11)) == "Fri 11 Dec"
    assert from_words("Northwind", EIGHTH, TODAY) == "Northwind · from the 8 Dec meeting"
    assert from_words(None, EIGHTH, TODAY) == "From the 8 Dec meeting"
    assert (
        replaced_words(FIFTEENTH, "Send the second layout option", TODAY)
        == "A newer action from 15 Dec replaces this: Send the second layout option."
    )
    assert late_words(2, [EIGHTH, EIGHTH], ["Jo Sample", "Jo Sample"], 2, mine=False) == (
        "Jo: 2 from 8 Dec. Newer actions replace both."
    )
    assert late_words(2, [EIGHTH, EIGHTH], ["Jo Sample"], 1, mine=True) == (
        "2 from 8 Dec. A newer action replaces one."
    )
    assert late_words(3, [date(2026, 12, 1), EIGHTH, FIFTEENTH], ["Jo", "Sam"], 3, mine=False) == (
        "Jo and Sam: 3 from 3 meetings. Newer actions replace them."
    )
    assert late_words(0, [], [], 0, mine=True) == "All your actions are on time."
    assert late_words(0, [], [], 0, mine=False) == "Every action is on time."
    assert [close_button(n) for n in (0, 1, 2, 3)] == [
        None,
        "Close it",
        "Close both",
        "Close all 3",
    ]
    assert [mark_button(n) for n in (0, 1, 2)] == [None, "Mark it done", "Mark 2 done"]
    assert week_words(3, date(2026, 12, 17)) == "3 due tomorrow, Thu 17 Dec."
    assert week_words(0, date(2026, 12, 17)) == "Nothing due tomorrow."
    assert [looks_count_words(n) for n in (0, 1, 2)] == ["None", "1 action", "2 actions"]
    assert looks_words(["Quillstone", "Coastline"]) == (
        "Quillstone and Coastline: AI found proof in a call note or HubSpot."
    )
    assert looks_words([]) == "Nothing to check right now."
    assert some_names(["A", "B", "C", "D", "E", "A"]) == "A, B, C and 2 more"
    assert on_time_words(date(2026, 11, 11), Tally(5, 7), FIFTEENTH) == (
        "Since 11 Nov. From the last meeting: 5 of 7."
    )
    assert on_time_words(None, Tally(0, 0), None) == "No actions from a meeting yet."
    # Nothing from the last meeting is due yet: no "From the last meeting: 0 of 0."
    assert on_time_words(date(2026, 11, 11), Tally(0, 0), FIFTEENTH) == "Since 11 Nov."
    assert now_tab_words(10, 2) == "10 open · 2 late"
    assert now_tab_words(4, 0) == "4 open · none late"
    assert later_tab_words(12) == "12 open · after this week"
    assert done_tab_words(5, EIGHTH) == "5 since 8 Dec"
    assert done_tab_words(0, None) == "None yet"


# --- Its HubSpot task's line (PLAN-V38 T5-3, after FB item 7) ----------------------------------

TASK_LINES = [
    # (task, status, minutes sent, its line)
    ("sent", "open", True, None),
    ("sent", "done", True, None),
    ("none", "open", False, "NO_TASK_OPEN"),
    ("none", "done", False, "NO_TASK_DONE"),  # the send makes it, then ticks it done
    ("none", "closed", False, None),  # a closed action never gets a task
    ("none", "open", True, "NOT_MADE_OPEN"),  # its minutes went without one
    ("none", "done", True, "NOT_MADE_DONE"),
    ("none", "closed", True, None),
    ("gone", "open", True, "GONE_OPEN"),
    ("gone", "done", True, "GONE_DONE"),
    ("gone", "closed", True, "GONE_CLOSED"),
]


@pytest.mark.parametrize(("task", "status", "minutes_sent", "line"), TASK_LINES)
def test_its_task_line_says_what_happens_to_its_task(
    task: str, status: str, minutes_sent: bool, line: str | None
) -> None:
    expected = None if line is None else getattr(actions, line)
    assert actions.task_words(task, status=status, minutes_sent=minutes_sent) == expected  # type: ignore[arg-type]


# --- Whether its minutes went with it in them (the final review) ------------------------------

SENT = datetime(2026, 12, 15, 0, 30, tzinfo=UTC)  # 11:30 am Melbourne
MINUTES_WENT = [
    # (added, the minutes counted as sent, it went with them)
    (datetime(2026, 12, 14, 23, 50, tzinfo=UTC), None, False),  # not sent yet
    (datetime(2026, 12, 14, 23, 50, tzinfo=UTC), SENT, True),  # agreed in the meeting
    (SENT, SENT, True),  # the same moment
    (datetime(2026, 12, 15, 3, 0, tzinfo=UTC), SENT, False),  # from a transcript read at 2 pm
]


@pytest.mark.parametrize(("added", "sent", "went"), MINUTES_WENT)
def test_an_action_added_after_its_minutes_went_waits_for_the_next_send(
    added: datetime, sent: datetime | None, went: bool
) -> None:
    assert minutes_went(added, sent) is went
