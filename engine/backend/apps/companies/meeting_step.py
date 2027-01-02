"""Each client meeting's one step, as pure code (PLAN-V41 choice 14): no database, no clock.

Table, Board, the line at the top and the week's summary all show this step, so they always agree.
Nobody works it out again, in Python or in the website.

| Step | When |
|---|---|
| `to_prepare` | still to come or under way, and its pre-read isn't ready |
| `ready` | still to come or under way, with a pre-read that is ready or sent |
| `needs_follow_up` | ended in the last 7 days, with nothing in HubSpot about how it went |
| `done` | ended, with notes, an answer to "How did it go?" or a final outcome |
| `no_notes` | ended more than 7 days ago, with nothing written |
| `cancelled` | cancelled in Contour HQ or in HubSpot |

- **Ended** means its end has come: a meeting that ends at 11:00 has ended at 11:00. One with no end
  time, or an end that isn't after its start, counts as one hour long.
- **A final outcome** is COMPLETED or NO_SHOW in HubSpot's words. RESCHEDULED isn't one: a move made
  in Contour HQ writes it. CANCELED is the step `cancelled`.
- **A skipped "How did it go?"** counts as an answer.
- **Notes that wait in "To confirm"** aren't in HubSpot yet, so the meeting still needs its
  follow-up (T3-9): done means that nothing is left to do. After its 7 days it is done, because
  something is written.
- **A meeting nobody can write about** (`follow_up_here` false) has no follow-up, so it is done once
  it ends: a pre-read typed by hand, and a booking with no company. Neither is in HubSpot. A booking
  with no company can't have a pre-read either (`pre_read_here` false), so nothing is missing and it
  is ready until then.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from apps.companies.schemas import (
    FormStatus,
    MeetingButton,
    MeetingFollowUp,
    MeetingStep,
)

FOLLOW_UP_FOR: Final = timedelta(days=7)  # how long a meeting waits for its follow-up
NO_END: Final = timedelta(hours=1)  # how long a meeting with no end time counts as
HELD: Final = "COMPLETED"  # HubSpot's own words for an outcome
NO_SHOW: Final = "NO_SHOW"
CANCELLED: Final = frozenset({"CANCELED", "CANCELLED"})
READY: Final[frozenset[FormStatus]] = frozenset({"draft", "sent"})
ANSWERED: Final = frozenset({"done", "skipped"})


@dataclass(frozen=True)
class StepFacts:
    """What decides a meeting's step."""

    starts_at: datetime
    ends_at: datetime | None = None
    pre_read: FormStatus | None = None  # None: not started
    notes: bool = False  # a call note linked to it is in HubSpot
    notes_wait: bool = False  # one is linked to it, and none is in HubSpot yet
    answer: str = "none"  # "How did it go?", as a booking keeps it: none, asked, done or skipped
    outcome: str | None = None  # HubSpot's, as it comes
    cancelled: bool = False  # cancelled in Contour HQ
    pre_read_here: bool = True  # false: it can't have one
    follow_up_here: bool = True  # false: there is nothing to write about it, or nowhere


def end_of(starts_at: datetime, ends_at: datetime | None) -> datetime:
    """When a meeting ends, for its step."""
    return ends_at if ends_at is not None and ends_at > starts_at else starts_at + NO_END


def _outcome(value: str | None) -> str:
    return (value or "").strip().upper()


def is_cancelled(outcome: str | None) -> bool:
    """Whether HubSpot says this meeting is cancelled."""
    return _outcome(outcome) in CANCELLED


def is_final(outcome: str | None) -> bool:
    """Whether HubSpot says how this meeting went: held, or a no-show."""
    return _outcome(outcome) in (HELD, NO_SHOW)


def step_of(facts: StepFacts, now: datetime) -> MeetingStep:
    """The meeting's one step now."""
    if facts.cancelled or is_cancelled(facts.outcome):
        return "cancelled"
    end = end_of(facts.starts_at, facts.ends_at)
    if now < end:
        return "ready" if facts.pre_read in READY or not facts.pre_read_here else "to_prepare"
    if _written(facts) or not facts.follow_up_here:
        return "done"
    if now - end <= FOLLOW_UP_FOR:
        return "needs_follow_up"
    return "done" if facts.notes_wait else "no_notes"


def _written(facts: StepFacts) -> bool:
    """HubSpot, or a booking's own answer, says how it went."""
    return facts.notes or facts.answer in ANSWERED or is_final(facts.outcome)


def follow_up_of(facts: StepFacts, now: datetime) -> MeetingFollowUp:
    """The follow-up's own state, from the same step, so the two never disagree."""
    step = step_of(facts, now)
    if step == "cancelled" or not facts.follow_up_here:
        return "none"
    if step in ("to_prepare", "ready"):
        return "not_yet"
    if facts.notes_wait and not _written(facts):
        return "to_confirm"
    if step == "needs_follow_up":
        return "waiting"
    if step == "no_notes":
        return "missed"
    if _outcome(facts.outcome) == NO_SHOW:
        return "no_show"
    if facts.notes:
        return "notes"
    if facts.answer == "done":
        return "answered"
    return "held" if is_final(facts.outcome) else "skipped"


def button_of(
    step: MeetingStep,
    *,
    pre_read: bool,
    can_draft: bool,
    follow_up: MeetingButton | None,
) -> MeetingButton | None:
    """The one button (choice 15). `pre_read`: it has one, in any state. `can_draft`: one can be
    started for it. `follow_up`: how the asking person writes what happened, if they can."""
    if step in ("to_prepare", "ready"):
        if pre_read:
            return "open_pre_read"
        return "draft_it" if can_draft else None
    return follow_up if step in ("needs_follow_up", "no_notes") else None
