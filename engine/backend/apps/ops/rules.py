"""Ops' rules (PLAN-V35 choices 27 and 28): the stages, on time or late, over budget, and the
handover day. Pure code: no database, no clock of its own, so the same job always reads the same.

- **Open** (a live job): not Done.
- **Late** (`is_late`): an open job with an agreed handover date whose expected handover is after
  the agreed one, or whose agreed date has passed (today is after it, in Melbourne). **On time**
  is every other job: a Done job is on time (choice 28), and so is one with no agreed date, since
  there is nothing to be late against. With no expected date the job follows its agreed date
  against today. A job past its agreed date that isn't Done is late whatever its expected date
  says: an expected date nobody moved must not keep it "On time". TBC at Al-khair's look.
- **Over budget** (`is_over_budget`): spent is more than the budget with the approved variations
  added (a credit lowers it). TBC: the plan's choice 28 says "more than the budget"; an approved
  variation is money the client agreed to, so it counts.
- **No budget** (`has_budget`): a budget that is empty or A$0 is no budget, so the job is never
  over budget and has no budget to hold its spending against. The list, its filter, "This week",
  Reporting and the other tabs' lines all go by this one rule (and `job_store` says it in SQL).
- **The handover day** (`handover_day`): the day a Done job was handed over, else the expected
  handover, else the agreed one. Today, "This week" and Reporting's "Handovers this month" go by
  it.
- **Today** is the Melbourne day (`melbourne_day`), as everywhere else in the engine.
"""

from datetime import date, datetime
from typing import Final, Literal, cast, get_args

from core.bd_counts import melbourne_day as melbourne_day

Stage = Literal["design_approvals", "ordering", "on_site", "handover", "done"]
Source = Literal["deal", "hand", "csv"]
CSV_SOURCE: Final = "csv"  # a job loaded from the old tool's file
VariationStatus = Literal["waiting", "approved", "declined"]

STAGES: Final[tuple[Stage, ...]] = get_args(Stage)
FIRST_STAGE: Final[Stage] = "design_approvals"
DONE: Final[Stage] = "done"
# The words on screen (the plan's "Words on screen").
STAGE_LABELS: Final[dict[Stage, str]] = {
    "design_approvals": "Design and approvals",
    "ordering": "Ordering",
    "on_site": "On site",
    "handover": "Handover",
    "done": "Done",
}
ON_TIME: Final = "On time"
LATE: Final = "Late"
OVER_BUDGET: Final = "Over budget"


def stage_label(stage: str) -> str:
    """A stage in the words on screen. One off the list reads as it is saved."""
    return STAGE_LABELS.get(cast(Stage, stage), stage)


def is_open(stage: str) -> bool:
    return stage != DONE


def is_late(stage: str, agreed: date | None, expected: date | None, today: date) -> bool:
    """Late (see the module text). `today` is the Melbourne day."""
    if not is_open(stage) or agreed is None:
        return False
    if expected is not None and expected > agreed:
        return True
    return today > agreed


def days_late(stage: str, agreed: date | None, expected: date | None, today: date) -> int:
    """How many days late: the expected handover (or today, when that is later or there is none)
    after the agreed date. 0 for a job that is on time."""
    if not is_late(stage, agreed, expected, today) or agreed is None:
        return 0
    latest = max(expected, today) if expected is not None else today
    return (latest - agreed).days


def has_budget(budget_cents: int | None) -> bool:
    """The job has a budget to be held against: one above zero. Empty and A$0 are no budget."""
    return budget_cents is not None and budget_cents > 0


def budget_with_variations(budget_cents: int | None, approved_cents: int) -> int | None:
    """The budget with the approved variations added. None: no budget yet (empty, or A$0)."""
    if budget_cents is None or budget_cents <= 0:
        return None
    return budget_cents + approved_cents


def is_over_budget(budget_cents: int | None, approved_cents: int, spent_cents: int) -> bool:
    """Over budget (see the module text)."""
    limit = budget_with_variations(budget_cents, approved_cents)
    return limit is not None and spent_cents > limit


def handover_day(
    handed_over_on: date | None, expected: date | None, agreed: date | None
) -> date | None:
    """The handover day (see the module text). None: no date on the job at all."""
    return handed_over_on or expected or agreed


def today_of(now: datetime) -> date:
    """The Melbourne day of a moment."""
    return melbourne_day(now)
