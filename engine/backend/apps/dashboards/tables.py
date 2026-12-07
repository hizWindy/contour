"""Reporting's one table, `dashboards.notes` (PLAN-V35 T5-1, choices 31, 35 and 37): the AI text
that is written ahead for a report and saved, so a report only reads it and never asks Claude
when it opens.

One row for each module, kind and period:

- **`kind`:** `what_changed` (T5-4: 2 or 3 lines under a report's answer line, each Monday, for
  the week that starts on `period_start`) or `leads_worked` (T5-6: 3 lines on which leads turned
  into first meetings, on the 1st of each month, with `period_start` that day, under BD
  pipeline).
- **`module`** is the report's key, like `overview`, `bd` or `sales`.
- **Status:** `drafting` while Claude writes, then `ready` or `failed`. A failed note has `error`
  in plain words, and the report shows code's own lines (`code_lines`) instead.
- **`lines`** are Claude's lines after the number check (`core/ai_notes.py`); `ai_written` says
  they are Claude's. **`code_lines`** are code's own, made before Claude is asked, and shown when
  Claude's aren't there.
- **`facts`** is what Claude was given: ids and numbers only, never a company's or a person's
  name unless names may go to Claude.
- **`extra`** is the kind's own data, as plain JSON: what changed keeps its one thing to do (a
  button the report already has), leads that worked its counts and suggestions.
- **A unique index** on the module, kind and period makes a second job, or a second click, a
  no-op: it never pays twice.

Money is an exact decimal, to a millionth of a dollar. Times are UTC. No email address and no
phone number is kept.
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
    Index,
    Numeric,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import TextClause

from core.db.base import Base

SCHEMA: Final = "dashboards"
NOTE_KINDS: Final = ("what_changed", "leads_worked")
NOTE_STATUSES: Final = ("drafting", "ready", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now() -> TextClause:
    return text("now()")


class DashboardNote(Base):
    """One saved AI note of a report (see the module text)."""

    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint(_in_list("kind", NOTE_KINDS), name="kind"),
        CheckConstraint(_in_list("status", NOTE_STATUSES), name="status"),
        CheckConstraint("btrim(module) <> ''", name="module"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("(status = 'drafting') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One note a module, kind and period: a second job or click is a no-op.
        Index("ux_notes_module_kind_period", "module", "kind", "period_start", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    module: Mapped[str] = mapped_column(String(32))  # the report's key, like "bd"
    kind: Mapped[str] = mapped_column(String(32))
    period_start: Mapped[date] = mapped_column(Date)  # the week's Monday, or the month's 1st
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    facts: Mapped[dict[str, Any]] = mapped_column(  # what Claude was given: ids and numbers
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    lines: Mapped[list[Any] | None] = mapped_column(JSONB)  # Claude's lines, after the check
    code_lines: Mapped[list[Any]] = mapped_column(  # code's own lines: the fallback
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    extra: Mapped[dict[str, Any]] = mapped_column(  # the kind's own data
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # plain words, for the failed state
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
