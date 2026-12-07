"""PLAN-V35 T4-1: Ops' tables (choices 27 to 30).

A new schema, `ops`, with four tables. All start empty.

- `ops.jobs`: one fit-out after its deal is won. The client (the HubSpot company's id as our copy
  keeps it, with its name saved on the job), the deal (HubSpot's deal id, unique when set, so a
  deal makes one job, deleted or not), the site, the project manager (an account), the stage
  (design_approvals, ordering, on_site, handover, done), the start, agreed handover and expected
  handover dates, the day it was handed over (only a Done job has one), the budget and what is
  spent in whole cents, how much is done (0 to 100), a note, where it came from (deal, hand or
  csv), a version that goes up at every change, and a soft delete.
- `ops.variations`: a job's changes the client must approve: what, the amount in cents (a credit
  is below zero), the day sent, waiting, approved or declined, and the day decided.
- `ops.job_changes`: the history: who changed what and when, the value before and after. The
  stage's moves, and the handover dates, the budget and the project manager.
- `ops.csv_layouts`: which column of the old tool's file is which, kept by the header's hash.

The checks keep impossible rows out: a stage or status off its list, money below zero or past
A$1 billion, a share done outside 0 to 100, a handover before the start, a handover day on a job
that isn't Done, a decided variation with no day (or a waiting one with a day), and a stage move
that names no stage.

No table points at another project's tables. A job, a variation and a change point at
`core.users`, and keep an empty person when the account is deleted. The older code ignores the
schema.

Going down drops the four tables and the schema, with every job, variation and change in them.

Revision ID: 0049_v35_ops
Revises: 0046_people_days_password
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0049_v35_ops"
# In this lane the chain starts at 0046. The join points it at 0048_v35_card_coding.
down_revision: str | Sequence[str] | None = "0046_people_days_password"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OPS = "ops"
USERS = "core.users.id"
# The lists and limits, frozen here as they are on 7 Dec (apps.ops.tables).
STAGES = ("design_approvals", "ordering", "on_site", "handover", "done")
SOURCES = ("deal", "hand", "csv")
STATUSES = ("waiting", "approved", "declined")
FIELDS = (
    "created",
    "stage",
    "agreed_handover",
    "expected_handover",
    "budget_cents",
    "manager",
    "deleted",
    "restored",
)
CENTS_MAX = 100_000_000_000


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now(name: str) -> sa.Column[object]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _person(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [USERS], name=op.f(f"fk_{table}_{column}_users"), ondelete="SET NULL"
    )


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {OPS}")
    op.create_table(
        "jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("client_name", sa.String(length=300), nullable=False),
        sa.Column("hubspot_company_id", sa.String(length=32), nullable=True),
        sa.Column("hubspot_deal_id", sa.String(length=32), nullable=True),
        sa.Column("deal_name", sa.String(length=300), nullable=True),
        sa.Column("site_address", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column("manager_id", sa.Uuid(), nullable=True),
        sa.Column("stage", sa.String(length=24), nullable=False),
        sa.Column("start_on", sa.Date(), nullable=True),
        sa.Column("agreed_handover", sa.Date(), nullable=True),
        sa.Column("expected_handover", sa.Date(), nullable=True),
        sa.Column("handed_over_on", sa.Date(), nullable=True),
        sa.Column("budget_cents", sa.BigInteger(), nullable=True),
        sa.Column("spent_cents", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("percent_done", sa.SmallInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("note", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        _now("created_at"),
        _now("updated_at"),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.Uuid(), nullable=True),
        sa.CheckConstraint(_in_list("stage", STAGES), name=op.f("ck_jobs_stage")),
        sa.CheckConstraint(_in_list("source", SOURCES), name=op.f("ck_jobs_source")),
        sa.CheckConstraint(
            "client_name = btrim(client_name) AND char_length(client_name) BETWEEN 1 AND 300",
            name=op.f("ck_jobs_client_name"),
        ),
        sa.CheckConstraint("char_length(site_address) <= 500", name=op.f("ck_jobs_site_address")),
        sa.CheckConstraint("char_length(note) <= 4000", name=op.f("ck_jobs_note")),
        sa.CheckConstraint(
            f"budget_cents IS NULL OR budget_cents BETWEEN 0 AND {CENTS_MAX}",
            name=op.f("ck_jobs_budget_cents"),
        ),
        sa.CheckConstraint(
            f"spent_cents BETWEEN 0 AND {CENTS_MAX}", name=op.f("ck_jobs_spent_cents")
        ),
        sa.CheckConstraint("percent_done BETWEEN 0 AND 100", name=op.f("ck_jobs_percent_done")),
        sa.CheckConstraint("version >= 1", name=op.f("ck_jobs_version")),
        sa.CheckConstraint(
            "source <> 'deal' OR hubspot_deal_id IS NOT NULL", name=op.f("ck_jobs_deal_source")
        ),
        sa.CheckConstraint(
            "handed_over_on IS NULL OR stage = 'done'", name=op.f("ck_jobs_handed_over")
        ),
        sa.CheckConstraint(
            "start_on IS NULL OR agreed_handover IS NULL OR agreed_handover >= start_on",
            name=op.f("ck_jobs_agreed_after_start"),
        ),
        sa.CheckConstraint(
            "start_on IS NULL OR expected_handover IS NULL OR expected_handover >= start_on",
            name=op.f("ck_jobs_expected_after_start"),
        ),
        sa.CheckConstraint(
            "deleted_by IS NULL OR deleted_at IS NOT NULL", name=op.f("ck_jobs_deleted")
        ),
        _person("jobs", "manager_id"),
        _person("jobs", "created_by"),
        _person("jobs", "deleted_by"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_jobs")),
        schema=OPS,
    )
    op.create_index(
        "uq_jobs_hubspot_deal_id",
        "jobs",
        ["hubspot_deal_id"],
        unique=True,
        schema=OPS,
        postgresql_where=sa.text("hubspot_deal_id IS NOT NULL"),
    )
    op.create_index(
        "uq_jobs_csv_client_site",
        "jobs",
        [sa.text("lower(client_name)"), sa.text("lower(btrim(site_address))")],
        unique=True,
        schema=OPS,
        postgresql_where=sa.text("source = 'csv'"),
    )
    op.create_index("ix_jobs_stage", "jobs", ["stage"], schema=OPS)
    op.create_index("ix_jobs_manager_id", "jobs", ["manager_id"], schema=OPS)
    op.create_index("ix_jobs_hubspot_company_id", "jobs", ["hubspot_company_id"], schema=OPS)
    op.create_index("ix_jobs_created_at", "jobs", ["created_at"], schema=OPS)

    op.create_table(
        "variations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("sent_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("decided_on", sa.Date(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        _now("created_at"),
        _now("updated_at"),
        sa.CheckConstraint(_in_list("status", STATUSES), name=op.f("ck_variations_status")),
        sa.CheckConstraint(
            "description = btrim(description) AND char_length(description) BETWEEN 1 AND 1000",
            name=op.f("ck_variations_description"),
        ),
        sa.CheckConstraint(
            f"amount_cents BETWEEN -{CENTS_MAX} AND {CENTS_MAX}",
            name=op.f("ck_variations_amount_cents"),
        ),
        sa.CheckConstraint(
            "(status = 'waiting') = (decided_on IS NULL)", name=op.f("ck_variations_decided")
        ),
        sa.CheckConstraint(
            "decided_on IS NULL OR decided_on >= sent_on",
            name=op.f("ck_variations_decided_after_sent"),
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            [f"{OPS}.jobs.id"],
            name=op.f("fk_variations_job_id_jobs"),
            ondelete="CASCADE",
        ),
        _person("variations", "created_by"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_variations")),
        schema=OPS,
    )
    op.create_index("ix_variations_job_id", "variations", ["job_id"], schema=OPS)
    op.create_index("ix_variations_status_sent_on", "variations", ["status", "sent_on"], schema=OPS)

    op.create_table(
        "job_changes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("changed_by", sa.Uuid(), nullable=True),
        _now("changed_at"),
        sa.Column("field", sa.String(length=32), nullable=False),
        sa.Column("from_value", sa.Text(), nullable=True),
        sa.Column("to_value", sa.Text(), nullable=True),
        sa.CheckConstraint(_in_list("field", FIELDS), name=op.f("ck_job_changes_field")),
        sa.CheckConstraint(
            "field <> 'stage' OR (from_value IS NOT NULL AND to_value IS NOT NULL AND "
            + _in_list("from_value", STAGES)
            + " AND "
            + _in_list("to_value", STAGES)
            + " AND from_value <> to_value)",
            name=op.f("ck_job_changes_stage_values"),
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            [f"{OPS}.jobs.id"],
            name=op.f("fk_job_changes_job_id_jobs"),
            ondelete="CASCADE",
        ),
        _person("job_changes", "changed_by"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_job_changes")),
        schema=OPS,
    )
    op.create_index(
        "ix_job_changes_job_id_changed_at", "job_changes", ["job_id", "changed_at"], schema=OPS
    )
    op.create_index("ix_job_changes_changed_by", "job_changes", ["changed_by"], schema=OPS)

    op.create_table(
        "csv_layouts",
        sa.Column("header_hash", sa.String(length=64), nullable=False),
        sa.Column("columns", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("saved_by", sa.Uuid(), nullable=True),
        _now("saved_at"),
        sa.CheckConstraint(
            "header_hash ~ '^[0-9a-f]{64}$'", name=op.f("ck_csv_layouts_header_hash")
        ),
        _person("csv_layouts", "saved_by"),
        sa.PrimaryKeyConstraint("header_hash", name=op.f("pk_csv_layouts")),
        schema=OPS,
    )


def downgrade() -> None:
    op.drop_table("csv_layouts", schema=OPS)
    op.drop_index("ix_job_changes_changed_by", table_name="job_changes", schema=OPS)
    op.drop_index("ix_job_changes_job_id_changed_at", table_name="job_changes", schema=OPS)
    op.drop_table("job_changes", schema=OPS)
    op.drop_index("ix_variations_status_sent_on", table_name="variations", schema=OPS)
    op.drop_index("ix_variations_job_id", table_name="variations", schema=OPS)
    op.drop_table("variations", schema=OPS)
    op.drop_index("ix_jobs_created_at", table_name="jobs", schema=OPS)
    op.drop_index("ix_jobs_hubspot_company_id", table_name="jobs", schema=OPS)
    op.drop_index("ix_jobs_manager_id", table_name="jobs", schema=OPS)
    op.drop_index("ix_jobs_stage", table_name="jobs", schema=OPS)
    op.drop_index("uq_jobs_csv_client_site", table_name="jobs", schema=OPS)
    op.drop_index("uq_jobs_hubspot_deal_id", table_name="jobs", schema=OPS)
    op.drop_table("jobs", schema=OPS)
    op.execute(f"DROP SCHEMA IF EXISTS {OPS}")
