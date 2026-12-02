"""PLAN-V30 T1-2, T2-3 and T2-5: Core Signal's call log, growth snapshots and change alerts.

- `core.coresignal_calls`: every request to Core Signal, free or paid (T1-2): when, its purpose
  (research, trigger, tracking, check or alerts), its kind (search, enrich, collect, job_search,
  job_read or subscribe), Core Signal's HTTP status, the credits it was charged, the credits Core
  Signal said were left (`x-credits-remaining`), the error's title in our own words, the run that
  asked (a soft link) and how long it took. A paid call is written before it is sent, with its
  price counted and `ms` empty, so the month's budget can't be passed by two calls at once. An
  index on the time (a month's credits) and one on the run.
- `core.company_growth`: one snapshot of a company's numbers each Melbourne month, by its
  website's domain (the primary key is the domain and the month's first day). Core Signal's id and
  the HubSpot company's id (a soft link), each with a partial index. The headcount now, 12 months
  before and in Australia, and the job ads open, as columns. The whole kept record as JSON: the
  3-year lines, the key executives' job titles and days, the offices and the funding rounds.
- `core.coresignal_changes`: Core Signal's change alerts (T2-5), saved as they come: the company's
  Core Signal id and domain, which fields changed, what changed (company numbers only), and when
  it was handled, with a note in plain words. Its code comes with T2-5; the table is here so the
  plan has one Core Signal migration.

Company numbers only: never a person's name or profile, an email address or a phone number. The
tables are new and empty, so nothing that exists changes. Going down drops them, with every row:
the month's budget then starts again from 0, and the next read of a company pays again.

Revision ID: 0036_v30_growth
Revises: 0035_v29_deals
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0036_v30_growth"
down_revision: str | Sequence[str] | None = "0035_v29_deals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
CALLS = "coresignal_calls"
GROWTH = "company_growth"
CHANGES = "coresignal_changes"
PURPOSES = ("research", "trigger", "tracking", "check", "alerts")
KINDS = ("search", "enrich", "collect", "job_search", "job_read", "subscribe")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def upgrade() -> None:
    op.create_table(
        CALLS,
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column(
            "at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("purpose", sa.String(12), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("status", sa.SmallInteger(), nullable=True),
        sa.Column("credits", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("credits_left", sa.Integer(), nullable=True),
        sa.Column("error", sa.String(200), nullable=True),
        sa.Column("run_id", sa.Uuid(), nullable=True),
        sa.Column("ms", sa.Integer(), nullable=True),
        sa.CheckConstraint(_in_list("purpose", PURPOSES), name=op.f("ck_coresignal_calls_purpose")),
        sa.CheckConstraint(_in_list("kind", KINDS), name=op.f("ck_coresignal_calls_kind")),
        sa.CheckConstraint(
            "status IS NULL OR status BETWEEN 100 AND 599", name=op.f("ck_coresignal_calls_status")
        ),
        sa.CheckConstraint("credits >= 0", name=op.f("ck_coresignal_calls_credits")),
        sa.CheckConstraint(
            "credits_left IS NULL OR credits_left >= 0",
            name=op.f("ck_coresignal_calls_credits_left"),
        ),
        sa.CheckConstraint("ms IS NULL OR ms >= 0", name=op.f("ck_coresignal_calls_ms")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_coresignal_calls")),
        schema=CORE,
    )
    op.create_index("ix_coresignal_calls_at", CALLS, ["at"], unique=False, schema=CORE)
    op.create_index(
        "ix_coresignal_calls_run_id",
        CALLS,
        ["run_id"],
        unique=False,
        schema=CORE,
        postgresql_where=sa.text("run_id IS NOT NULL"),
    )

    op.create_table(
        GROWTH,
        sa.Column("domain", sa.String(100), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("coresignal_id", sa.BigInteger(), nullable=True),
        sa.Column("hubspot_company_id", sa.String(32), nullable=True),
        sa.Column("name", sa.String(200), nullable=True),
        sa.Column("headcount", sa.Integer(), nullable=True),
        sa.Column("headcount_12m_ago", sa.Integer(), nullable=True),
        sa.Column("headcount_au", sa.Integer(), nullable=True),
        sa.Column("open_jobs", sa.Integer(), nullable=True),
        sa.Column(
            "record",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("purpose", sa.String(12), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(_in_list("purpose", PURPOSES), name=op.f("ck_company_growth_purpose")),
        sa.CheckConstraint("extract(day from month) = 1", name=op.f("ck_company_growth_month")),
        sa.CheckConstraint(
            "(headcount IS NULL OR headcount >= 0) AND (headcount_12m_ago IS NULL OR "
            "headcount_12m_ago >= 0) AND (headcount_au IS NULL OR headcount_au >= 0) AND "
            "(open_jobs IS NULL OR open_jobs >= 0)",
            name=op.f("ck_company_growth_counts"),
        ),
        sa.PrimaryKeyConstraint("domain", "month", name=op.f("pk_company_growth")),
        schema=CORE,
    )
    op.create_index(
        "ix_company_growth_hubspot_company_id",
        GROWTH,
        ["hubspot_company_id"],
        unique=False,
        schema=CORE,
        postgresql_where=sa.text("hubspot_company_id IS NOT NULL"),
    )
    op.create_index(
        "ix_company_growth_coresignal_id",
        GROWTH,
        ["coresignal_id"],
        unique=False,
        schema=CORE,
        postgresql_where=sa.text("coresignal_id IS NOT NULL"),
    )

    op.create_table(
        CHANGES,
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("coresignal_id", sa.BigInteger(), nullable=True),
        sa.Column("domain", sa.String(100), nullable=True),
        sa.Column(
            "changed",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "numbers",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("handled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(300), nullable=True),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_coresignal_changes")),
        schema=CORE,
    )
    op.create_index(
        "ix_coresignal_changes_coresignal_id",
        CHANGES,
        ["coresignal_id"],
        unique=False,
        schema=CORE,
    )
    op.create_index(
        "ix_coresignal_changes_waiting",
        CHANGES,
        ["received_at"],
        unique=False,
        schema=CORE,
        postgresql_where=sa.text("handled_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_table(CHANGES, schema=CORE)
    op.drop_table(GROWTH, schema=CORE)
    op.drop_table(CALLS, schema=CORE)
