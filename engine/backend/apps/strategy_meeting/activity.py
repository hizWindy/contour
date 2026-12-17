"""The Strategy meeting's part of a person's Activity page in Admin (PLAN-V38 T7-2, choice 42): the
meetings they started, the minutes they sent and the status updates they saved.

They show on the "Sent" tab, the tab for what a person did that others see, like Ops' jobs.

- **A meeting started:** the meeting's chair, when Start was pressed, with the meeting's day.
- **Minutes sent:** the chair too, when the minutes were first sent. The meetings' table keeps
  who chairs a meeting, not who pressed Send, and the Run tick does both (TBC: a column for who
  sent them would need a new migration).
- **A status update saved:** whoever saved it last, when, with its project's name and the
  meeting it was for. One changed since still shows its last save; a draft never saved, or one
  HubSpot never took, isn't on it.

Words only: never a status update's text, a summary or an email address.
"""

import uuid
from typing import Any, Final

from sqlalchemy import ColumnElement, Text, cast, func, literal, select

from apps.strategy_meeting.tables import Meeting, Project, Update
from core.activity import ActivityPart, Rows

STATES: Final = {
    "strategy_meeting_started": "Meeting started",
    "strategy_minutes_sent": "Minutes sent",
    "strategy_update_saved": "Status update saved",
}
MEETING: Final = "Strategy meeting"
DAY: Final = "FMDD Mon YYYY"  # PostgreSQL's words for a day: "15 Dec 2026"


def _meeting_rows(
    key: str, at: ColumnElement[Any], state: str, *where: ColumnElement[bool]
) -> Rows:
    """A meeting's row: the meeting's day as its detail."""
    return select(
        (literal(f"{key}:") + cast(Meeting.id, Text)).label("id"),
        at,
        literal(MEETING).label("what"),
        func.to_char(Meeting.meeting_on, DAY).label("detail"),
        literal(state).label("state"),
    ).where(*where)


def started(user_id: uuid.UUID) -> Rows:
    """The meetings the person chaired, when each was started."""
    return _meeting_rows(
        "started",
        Meeting.started_at.label("at"),
        "strategy_meeting_started",
        Meeting.chair_id == user_id,
    )


def minutes_sent(user_id: uuid.UUID) -> Rows:
    """Their meetings' minutes, when first sent (see the module text)."""
    return _meeting_rows(
        "minutes",
        Meeting.minutes_sent_at.label("at"),
        "strategy_minutes_sent",
        Meeting.chair_id == user_id,
        Meeting.minutes_sent_at.is_not(None),
    )


def updates_saved(user_id: uuid.UUID) -> Rows:
    """The status updates the person saved, each at its last save (see the module text)."""
    return (
        select(
            (literal("update:") + cast(Update.id, Text)).label("id"),
            Update.saved_at.label("at"),
            Project.deal_name.label("what"),
            (literal("For the meeting on ") + func.to_char(Update.meeting_on, DAY)).label("detail"),
            literal("strategy_update_saved").label("state"),
        )
        .join(Project, Project.id == Update.project_id)
        .where(Update.saved_by == user_id, Update.saved_at.is_not(None))
    )


ACTIVITY: Final = (
    ActivityPart(tab="sent", rows=started, states=STATES),
    ActivityPart(tab="sent", rows=minutes_sent, states=STATES),
    ActivityPart(tab="sent", rows=updates_saved, states=STATES),
)
