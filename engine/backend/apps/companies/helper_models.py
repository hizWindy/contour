"""The saved text of two AI helpers (PLAN-V35 T5-1, choices 31, 33 and 34), made after
`companies.deal_reviews`: a status, the facts Claude was given, the checked text, code's own text,
the cost, plain words for what went wrong, and a unique index, so a second job or a second click
never pays twice.

`companies.weekly_reports`: one row a person and week (the Monday, Melbourne time).

- **The numbers are code's** (`numbers`: calls, first meetings, pre-reads sent, deals moved), with
  when they were counted (`counted_at`). Claude never writes them.
- **The three answers** (`answers`: wins, help, focus) are what the rep sees, edits and sends.
  They start as Claude's checked draft (`ai_written`), or empty for the rep to type. `draft`
  keeps Claude's checked lines as they came, so they can be measured against what was sent.
- **Status:** `drafting` while a draft is being made, `ready` to check, `failed` when Claude
  couldn't write (the numbers still show, and the rep can type), `sent` once the rep sent it. A
  sent report is never changed again, but its numbers are counted once more when its week ends.
- **`error`** is one plain line on why there is no AI text: the helper is off, its limit is
  reached, or Claude failed. Always there when `failed`.
- **`facts`** holds counts and codes only (how many notes and meetings went in, whether names
  went, the prompt's version, how many lines the number check dropped): never a name or a note.
- **`nudged_at`:** Monday's reminder went, once.

`companies.call_picks`: one row a person and day (Melbourne time), the morning's first calls.

- **`candidates`** are code's (up to 10): each company with code's reason. **`picks`** are the 3
  that show: Claude's pick with why now and a first line (`ai_written`), or code's top 3 with
  code's reasons. Company names are our own HubSpot copy's.
- **Status:** `drafting`, then `ready` (Claude's, or code's when the helper is off), or `failed`
  when Claude couldn't answer: code's top 3 still show, with `error` in plain words.

Money is an exact decimal, to a millionth of a dollar. Times are UTC. No email address and no
phone number is kept: notes are scrubbed before Claude reads them, and every line Claude writes is
checked again.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import TextClause

import core.auth.models  # noqa: F401  (both tables point at core.users)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "companies"
REPORT_STATUSES: Final = ("drafting", "ready", "failed", "sent")
REPORT_TRIGGERS: Final = ("job", "person")  # Friday's job, or the rep's own "Draft it now"
PICK_STATUSES: Final = ("drafting", "ready", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now() -> TextClause:
    return text("now()")


class WeeklyReport(Base):
    """One person's weekly report for one week (see the module text)."""

    __tablename__ = "weekly_reports"
    __table_args__ = (
        CheckConstraint(_in_list("status", REPORT_STATUSES), name="status"),
        CheckConstraint(_in_list("trigger", REPORT_TRIGGERS), name="trigger"),
        # A week starts on a Monday.
        CheckConstraint("extract(isodow FROM week_start) = 1", name="week_start"),
        CheckConstraint("(status = 'sent') = (sent_at IS NOT NULL)", name="sent_at"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One report a person and week: a second job or a second click is a no-op.
        Index("ux_weekly_reports_person_week", "user_id", "week_start", unique=True),
        # Everyone's reports for a week, for Monday's email and Reporting's past weeks.
        Index("ix_weekly_reports_week", "week_start", "status"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    week_start: Mapped[date] = mapped_column(Date)  # the Monday, Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    trigger: Mapped[str] = mapped_column(String(8), server_default="job")
    # How many steps are done: 0 counting the week, 1 writing the draft, 2 ready to check.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    numbers: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    counted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    questions: Mapped[list[Any]] = mapped_column(  # the three questions it was drafted with
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    draft: Mapped[list[Any] | None] = mapped_column(JSONB)  # Claude's checked lines, as they came
    answers: Mapped[list[Any]] = mapped_column(  # the three answers, as the rep sees them
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why there is no AI text
    made_by: Mapped[uuid.UUID | None] = mapped_column(  # who pressed "Draft it now"; none: the job
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    nudged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    # Moves on every change through SQLAlchemy: a draft left running by a restart is found by it.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )
    # When the draft now being written (or the last one) started, and when it ended.
    draft_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    drafted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CallPicks(Base):
    """One person's first calls for one day (see the module text)."""

    __tablename__ = "call_picks"
    __table_args__ = (
        CheckConstraint(_in_list("status", PICK_STATUSES), name="status"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("(status = 'drafting') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One list a person and day: a second job or a second click is a no-op.
        Index("ux_call_picks_person_day", "user_id", "day", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    day: Mapped[date] = mapped_column(Date)  # Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    candidates: Mapped[list[Any]] = mapped_column(  # code's, up to 10, best first
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    picks: Mapped[list[Any]] = mapped_column(  # the 3 that show
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why these are code's picks
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
