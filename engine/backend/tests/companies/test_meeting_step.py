"""A client meeting's one step (PLAN-V41 choice 14), as pure code: a table of cases for each line of
the plan's table, both edges of each time, and every state of the pre-read, the follow-up and
HubSpot's outcome.
"""

from datetime import UTC, datetime, timedelta
from typing import Any, get_args

import pytest

from apps.companies.meeting_step import (
    FOLLOW_UP_FOR,
    StepFacts,
    button_of,
    end_of,
    follow_up_of,
    step_of,
)
from apps.companies.schemas import FormStatus, MeetingFollowUp, MeetingStep

NOW = datetime(2027, 1, 5, 0, 0, tzinfo=UTC)  # Tuesday 5 Jan, 11:00 am in Melbourne
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
TICK = timedelta(microseconds=1)
WEEK = timedelta(days=7)


def a_meeting(ends: datetime, **more: Any) -> StepFacts:
    """A meeting of one hour that ends then."""
    return StepFacts(starts_at=ends - HOUR, ends_at=ends, **more)


AHEAD = NOW + DAY + HOUR  # the end of a meeting still to come
YESTERDAY = NOW - DAY
LONG_AGO = NOW - 30 * DAY

CASES: list[tuple[str, StepFacts, MeetingStep, MeetingFollowUp]] = [
    # Still to come, and each state of the pre-read.
    ("to come, no pre-read", a_meeting(AHEAD), "to_prepare", "not_yet"),
    (
        "to come, a pre-read being written",
        a_meeting(AHEAD, pre_read="drafting"),
        "to_prepare",
        "not_yet",
    ),
    (
        "to come, a pre-read that failed",
        a_meeting(AHEAD, pre_read="failed"),
        "to_prepare",
        "not_yet",
    ),
    ("to come, a pre-read ready to check", a_meeting(AHEAD, pre_read="draft"), "ready", "not_yet"),
    ("to come, a sent pre-read", a_meeting(AHEAD, pre_read="sent"), "ready", "not_yet"),
    # Under way: the same two steps, from its first moment to its last.
    ("starts now", StepFacts(NOW, NOW + HOUR), "to_prepare", "not_yet"),
    ("starts now, ready", StepFacts(NOW, NOW + HOUR, "draft"), "ready", "not_yet"),
    ("ends in a moment", a_meeting(NOW + TICK), "to_prepare", "not_yet"),
    ("ends in a moment, ready", a_meeting(NOW + TICK, pre_read="sent"), "ready", "not_yet"),
    # It has ended at its end, and waits 7 days.
    ("ends now", a_meeting(NOW), "needs_follow_up", "waiting"),
    ("ends now, its pre-read sent", a_meeting(NOW, pre_read="sent"), "needs_follow_up", "waiting"),
    ("ended yesterday", a_meeting(YESTERDAY), "needs_follow_up", "waiting"),
    ("ended yesterday, asked", a_meeting(YESTERDAY, answer="asked"), "needs_follow_up", "waiting"),
    ("ended 7 days ago to the moment", a_meeting(NOW - WEEK), "needs_follow_up", "waiting"),
    ("ended a moment more than 7 days ago", a_meeting(NOW - WEEK - TICK), "no_notes", "missed"),
    ("ended long ago, asked", a_meeting(LONG_AGO, answer="asked"), "no_notes", "missed"),
    # Written up: notes, an answer or a final outcome, however long ago.
    ("notes", a_meeting(YESTERDAY, notes=True), "done", "notes"),
    ("answered", a_meeting(YESTERDAY, answer="done"), "done", "answered"),
    ("skipped", a_meeting(YESTERDAY, answer="skipped"), "done", "skipped"),
    ("held", a_meeting(YESTERDAY, outcome="COMPLETED"), "done", "held"),
    ("a no-show", a_meeting(YESTERDAY, outcome="NO_SHOW"), "done", "no_show"),
    ("notes long ago", a_meeting(LONG_AGO, notes=True), "done", "notes"),
    # Notes that wait in Call logs aren't in HubSpot: the meeting isn't done until they are.
    ("notes wait", a_meeting(YESTERDAY, notes_wait=True), "needs_follow_up", "not_sent"),
    ("notes wait long after", a_meeting(LONG_AGO, notes_wait=True), "needs_follow_up", "not_sent"),
    (
        "notes wait, cancelled",
        a_meeting(LONG_AGO, notes_wait=True, cancelled=True),
        "cancelled",
        "none",
    ),
    (
        "notes wait, answered",
        a_meeting(YESTERDAY, notes_wait=True, answer="done"),
        "done",
        "answered",
    ),
    (
        "notes wait, held in HubSpot",
        a_meeting(YESTERDAY, notes_wait=True, outcome="COMPLETED"),
        "done",
        "held",
    ),
    ("held long ago", a_meeting(LONG_AGO, outcome="COMPLETED"), "done", "held"),
    # With more than one, the follow-up's state says the most useful.
    (
        "answered as a no-show",
        a_meeting(YESTERDAY, answer="done", outcome="NO_SHOW"),
        "done",
        "no_show",
    ),
    ("notes of a held one", a_meeting(YESTERDAY, notes=True, outcome="COMPLETED"), "done", "notes"),
    (
        "skipped, then held",
        a_meeting(YESTERDAY, answer="skipped", outcome="COMPLETED"),
        "done",
        "held",
    ),
    # HubSpot's other outcomes say nothing: Contour's own move writes RESCHEDULED.
    ("scheduled", a_meeting(YESTERDAY, outcome="SCHEDULED"), "needs_follow_up", "waiting"),
    ("rescheduled", a_meeting(YESTERDAY, outcome="RESCHEDULED"), "needs_follow_up", "waiting"),
    ("rescheduled long ago", a_meeting(LONG_AGO, outcome="RESCHEDULED"), "no_notes", "missed"),
    ("rescheduled, to come", a_meeting(AHEAD, outcome="RESCHEDULED"), "to_prepare", "not_yet"),
    ("an outcome of our own", a_meeting(YESTERDAY, outcome="HAPPY"), "needs_follow_up", "waiting"),
    ("an empty outcome", a_meeting(YESTERDAY, outcome=" "), "needs_follow_up", "waiting"),
    # A final outcome says nothing about a meeting still to come.
    ("held, but to come", a_meeting(AHEAD, outcome="COMPLETED"), "to_prepare", "not_yet"),
    ("notes, but to come", a_meeting(AHEAD, notes=True, pre_read="draft"), "ready", "not_yet"),
    # Cancelled, here or in HubSpot, whenever it was and whatever else it has.
    ("cancelled here", a_meeting(AHEAD, cancelled=True), "cancelled", "none"),
    (
        "cancelled here, ready",
        a_meeting(AHEAD, cancelled=True, pre_read="sent"),
        "cancelled",
        "none",
    ),
    ("cancelled here, ended", a_meeting(YESTERDAY, cancelled=True), "cancelled", "none"),
    (
        "cancelled here, held there",
        a_meeting(YESTERDAY, cancelled=True, outcome="COMPLETED"),
        "cancelled",
        "none",
    ),
    ("cancelled in HubSpot", a_meeting(AHEAD, outcome="CANCELED"), "cancelled", "none"),
    (
        "cancelled in HubSpot, notes",
        a_meeting(LONG_AGO, outcome="CANCELED", notes=True),
        "cancelled",
        "none",
    ),
    ("cancelled, the other spelling", a_meeting(AHEAD, outcome=" cancelled "), "cancelled", "none"),
    # No end time: one hour.
    ("no end, in its hour", StepFacts(NOW - HOUR + TICK), "to_prepare", "not_yet"),
    ("no end, its hour is up", StepFacts(NOW - HOUR), "needs_follow_up", "waiting"),
    ("no end, 7 days", StepFacts(NOW - HOUR - WEEK), "needs_follow_up", "waiting"),
    ("no end, more than 7 days", StepFacts(NOW - HOUR - WEEK - TICK), "no_notes", "missed"),
    ("an end at its start", StepFacts(NOW, NOW), "to_prepare", "not_yet"),
    ("an end before its start", StepFacts(NOW, NOW - DAY), "to_prepare", "not_yet"),
    # Typed by hand: it has no follow-up, so it is done once it ends.
    ("typed, to come", a_meeting(AHEAD, pre_read="draft", follow_up_here=False), "ready", "none"),
    (
        "typed, drafting",
        a_meeting(AHEAD, pre_read="drafting", follow_up_here=False),
        "to_prepare",
        "none",
    ),
    ("typed, ended", a_meeting(NOW, pre_read="draft", follow_up_here=False), "done", "none"),
    (
        "typed, ended long ago",
        a_meeting(LONG_AGO, pre_read="failed", follow_up_here=False),
        "done",
        "none",
    ),
    # A booking with no company: nothing to prepare, and nothing to follow up.
    (
        "no company, to come",
        a_meeting(AHEAD, pre_read_here=False, follow_up_here=False),
        "ready",
        "none",
    ),
    (
        "no company, ended",
        a_meeting(YESTERDAY, pre_read_here=False, follow_up_here=False),
        "done",
        "none",
    ),
]


@pytest.mark.parametrize(("name", "facts", "step", "follow_up"), CASES, ids=[c[0] for c in CASES])
def test_the_step_and_the_follow_up(
    name: str, facts: StepFacts, step: MeetingStep, follow_up: MeetingFollowUp
) -> None:
    assert step_of(facts, NOW) == step, name
    assert follow_up_of(facts, NOW) == follow_up, name


def test_the_cases_cover_every_step_and_every_follow_up() -> None:
    assert {step for _, _, step, _ in CASES} == set(get_args(MeetingStep))
    assert {state for _, _, _, state in CASES} == set(get_args(MeetingFollowUp))
    assert {facts.pre_read for _, facts, _, _ in CASES} == {None, *get_args(FormStatus)}
    assert {facts.answer for _, facts, _, _ in CASES} == {"none", "asked", "done", "skipped"}
    assert FOLLOW_UP_FOR == WEEK


def test_the_hour_of_a_meeting_with_no_end() -> None:
    assert end_of(NOW, None) == NOW + HOUR == end_of(NOW, NOW) == end_of(NOW, NOW - HOUR)
    assert end_of(NOW, NOW + TICK) == NOW + TICK


@pytest.mark.parametrize("step", get_args(MeetingStep))
def test_one_button_for_each_step(step: MeetingStep) -> None:
    def button(**more: Any) -> str | None:
        values = {"pre_read": False, "can_draft": True, "follow_up": "how_did_it_go"}
        return button_of(step, **{**values, **more})

    if step in ("to_prepare", "ready"):
        assert button() == "draft_it"
        assert button(pre_read=True) == "open_pre_read"
        assert button(pre_read=True, can_draft=False) == "open_pre_read"
        assert button(can_draft=False) is None
    elif step in ("needs_follow_up", "no_notes"):
        assert button(pre_read=True) == "how_did_it_go"
        assert button(follow_up="log_meeting") == "log_meeting"
        assert button(follow_up=None) is None  # a teammate's: only they know how it went
    else:
        assert button() is None and button(pre_read=True) is None
