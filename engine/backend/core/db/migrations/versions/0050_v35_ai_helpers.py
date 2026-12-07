"""PLAN-V35 T5-1: the AI helpers' saved text, and who gets a weekly report.

Three new tables, made after `companies.deal_reviews` (a status, the facts Claude was given, the
checked text, code's own text, the cost, plain words for what went wrong, and a unique index so a
second job or a second click never pays twice):

- `companies.weekly_reports` (T5-2): one row a person and week (its Monday, Melbourne time). The
  week's numbers, counted by code; the three questions and the rep's answers; Claude's checked
  draft; whether it is drafting, ready, failed or sent; when Monday's reminder went. It goes with
  its person.
- `companies.call_picks` (T5-3): one row a person and day. Code's candidates (up to 10) and the 3
  first calls that show: Claude's, or code's own. It goes with its person.
- `dashboards.notes` (T5-4 and T5-6): one row a module, kind and period. What changed and why
  under a report's answer line, and leads that worked. It is Reporting's first table, so the
  `dashboards` schema is made here.

One new column:

- `core.users.weekly_report` (boolean, true): "Gets a weekly report" in Edit person. On for
  everyone; the report also needs a HubSpot user and the Call logs tick.

Counts, ids, dates and plain text only: no email address and no phone number. The tables are new
and empty, and the column has a fixed default, so Postgres adds it without rewriting the table:
nothing is locked for long. Going down drops the three tables, the schema (it holds nothing
else) and the column, with what they held: the saved reports, picks and notes are lost, and
everyone gets a weekly report again.

In lane A this follows `0046_people_days_password`; the join puts it after `0049_v35_ops`, so
there is one chain (the `db-migration` skill, "One chain at a merge"). It points at `core.users`
only, never at another lane's tables.

Revision ID: 0050_v35_ai_helpers
Revises: 0046_people_days_password
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0050_v35_ai_helpers"
down_revision: str | Sequence[str] | None = "0046_people_days_password"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
COMPANIES = "companies"
DASHBOARDS = "dashboards"
USERS = "users"
REPORTS = "weekly_reports"
PICKS = "call_picks"
NOTES = "notes"
REPORT_STATUSES = ("drafting", "ready", "failed", "sent")
REPORT_TRIGGERS = ("job", "person")
PICK_STATUSES = ("drafting", "ready", "failed")
NOTE_KINDS = ("what_changed", "leads_worked")
NOTE_STATUSES = ("drafting", "ready", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _json(name: str, default: str | None) -> sa.Column[object]:
    """A JSON column: with a fixed default, or one that may be empty."""
    if default is None:
        return sa.Column(name, postgresql.JSONB(astext_type=sa.Text()), nullable=True)
    return sa.Column(
        name,
        postgresql.JSONB(astext_type=sa.Text()),
        server_default=sa.text(f"'{default}'::jsonb"),
        nullable=False,
    )


def _moment(name: str, *, now: bool = False) -> sa.Column[object]:
    if now:
        return sa.Column(
            name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        )
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def _cost() -> sa.Column[object]:
    return sa.Column(
        "cost_usd", sa.Numeric(precision=12, scale=6), server_default=sa.text("0"), nullable=False
    )


def _ai_written() -> sa.Column[object]:
    return sa.Column("ai_written", sa.Boolean(), server_default=sa.text("false"), nullable=False)


def upgrade() -> None:
    op.add_column(
        USERS,
        sa.Column("weekly_report", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        schema=CORE,
    )
    _create_reports()
    _create_picks()
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {DASHBOARDS}")
    _create_notes()


def _create_reports() -> None:
    """Each person's weekly report (T5-2)."""
    op.create_table(
        REPORTS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), server_default="drafting", nullable=False),
        sa.Column("trigger", sa.String(8), server_default="job", nullable=False),
        sa.Column("stage", sa.Integer(), server_default=sa.text("0"), nullable=False),
        _json("numbers", "{}"),
        _moment("counted_at"),
        _json("questions", "[]"),
        _json("facts", "{}"),
        _json("draft", None),
        _json("answers", "[]"),
        _ai_written(),
        _cost(),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("made_by", sa.Uuid(), nullable=True),
        _moment("nudged_at"),
        _moment("edited_at"),
        _moment("sent_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _moment("draft_started_at"),
        _moment("drafted_at"),
        sa.CheckConstraint(
            _in_list("status", REPORT_STATUSES), name=op.f("ck_weekly_reports_status")
        ),
        sa.CheckConstraint(
            _in_list("trigger", REPORT_TRIGGERS), name=op.f("ck_weekly_reports_trigger")
        ),
        sa.CheckConstraint(
            "extract(isodow FROM week_start) = 1", name=op.f("ck_weekly_reports_week_start")
        ),
        sa.CheckConstraint(
            "(status = 'sent') = (sent_at IS NOT NULL)", name=op.f("ck_weekly_reports_sent_at")
        ),
        sa.CheckConstraint(
            "status <> 'failed' OR error IS NOT NULL", name=op.f("ck_weekly_reports_error")
        ),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_weekly_reports_cost")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            [f"{CORE}.{USERS}.id"],
            name=op.f("fk_weekly_reports_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["made_by"],
            [f"{CORE}.{USERS}.id"],
            name=op.f("fk_weekly_reports_made_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_weekly_reports")),
        schema=COMPANIES,
    )
    # One report a person and week: a second job or a second click is a no-op.
    op.create_index(
        "ux_weekly_reports_person_week",
        REPORTS,
        ["user_id", "week_start"],
        unique=True,
        schema=COMPANIES,
    )
    # Everyone's reports for a week: Monday's email and Reporting's past weeks.
    op.create_index("ix_weekly_reports_week", REPORTS, ["week_start", "status"], schema=COMPANIES)


def _create_picks() -> None:
    """Each person's first calls for a day (T5-3)."""
    op.create_table(
        PICKS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), server_default="drafting", nullable=False),
        _json("candidates", "[]"),
        _json("picks", "[]"),
        _json("facts", "{}"),
        _ai_written(),
        _cost(),
        sa.Column("error", sa.Text(), nullable=True),
        _moment("created_at", now=True),
        _moment("finished_at"),
        sa.CheckConstraint(_in_list("status", PICK_STATUSES), name=op.f("ck_call_picks_status")),
        sa.CheckConstraint(
            "status <> 'failed' OR error IS NOT NULL", name=op.f("ck_call_picks_error")
        ),
        sa.CheckConstraint(
            "(status = 'drafting') = (finished_at IS NULL)",
            name=op.f("ck_call_picks_finished_at"),
        ),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_call_picks_cost")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            [f"{CORE}.{USERS}.id"],
            name=op.f("fk_call_picks_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_call_picks")),
        schema=COMPANIES,
    )
    # One list a person and day: a second job or a second click is a no-op.
    op.create_index(
        "ux_call_picks_person_day", PICKS, ["user_id", "day"], unique=True, schema=COMPANIES
    )


def _create_notes() -> None:
    """A report's saved AI notes (T5-4 and T5-6)."""
    op.create_table(
        NOTES,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("module", sa.String(32), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), server_default="drafting", nullable=False),
        _json("facts", "{}"),
        _json("lines", None),
        _json("code_lines", "[]"),
        _json("extra", "{}"),
        _ai_written(),
        _cost(),
        sa.Column("error", sa.Text(), nullable=True),
        _moment("created_at", now=True),
        _moment("finished_at"),
        sa.CheckConstraint(_in_list("kind", NOTE_KINDS), name=op.f("ck_notes_kind")),
        sa.CheckConstraint(_in_list("status", NOTE_STATUSES), name=op.f("ck_notes_status")),
        sa.CheckConstraint("btrim(module) <> ''", name=op.f("ck_notes_module")),
        sa.CheckConstraint("status <> 'failed' OR error IS NOT NULL", name=op.f("ck_notes_error")),
        sa.CheckConstraint(
            "(status = 'drafting') = (finished_at IS NULL)", name=op.f("ck_notes_finished_at")
        ),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_notes_cost")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notes")),
        schema=DASHBOARDS,
    )
    # One note a module, kind and period: a second job or click is a no-op.
    op.create_index(
        "ux_notes_module_kind_period",
        NOTES,
        ["module", "kind", "period_start"],
        unique=True,
        schema=DASHBOARDS,
    )


def downgrade() -> None:
    op.drop_index("ux_notes_module_kind_period", table_name=NOTES, schema=DASHBOARDS)
    op.drop_table(NOTES, schema=DASHBOARDS)
    # The schema held this one table. RESTRICT: a table someone added since stops the drop.
    op.execute(f"DROP SCHEMA IF EXISTS {DASHBOARDS} RESTRICT")
    op.drop_index("ux_call_picks_person_day", table_name=PICKS, schema=COMPANIES)
    op.drop_table(PICKS, schema=COMPANIES)
    op.drop_index("ix_weekly_reports_week", table_name=REPORTS, schema=COMPANIES)
    op.drop_index("ux_weekly_reports_person_week", table_name=REPORTS, schema=COMPANIES)
    op.drop_table(REPORTS, schema=COMPANIES)
    op.drop_column(USERS, "weekly_report", schema=CORE)
