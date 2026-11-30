"""PLAN-V29 T3-1: the research reports, one row for each research of a company.

- `companies.research_reports`: made when a research starts (`running`, with its run), and filled
  when the run ends: `done` with the report (facts with their sources, the signs, the result, tier
  and score, Why now and the findings, as JSON), or `failed` with why in plain words. It keeps the
  company as asked for (name, city, domain and HubSpot id when known), its key (the HubSpot id,
  else the domain, else the name and city), the style (standard or deep), what the run cost (an
  exact decimal, to a millionth), who started it and when. No email address and no phone number:
  the report's texts have them blanked (PLAN-V29 T3-5). A text may name a person, as a page did.
- One row for each run (a partial unique index), so a repeated start finds the same report.
- `lead_id` is the Lead Finder's card, with no foreign key: Companies never depends on another
  project's tables. `run_id` and `made_by` are set to empty if the run or the person goes.

The table is new and empty, so nothing that exists changes. Going down drops it, with what it
held: the lead cards the reports came from stay in the Lead Finder.

Revision ID: 0033_v29_research
Revises: 0032_v29_coresignal
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0033_v29_research"
# After 0032 since T2-3 landed (30 Nov 2026). It followed 0030 on its lane, then 0031 at the join.
down_revision: str | Sequence[str] | None = "0032_v29_coresignal"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
COMPANIES = "companies"
TABLE = "research_reports"
STATUSES = ("running", "done", "failed")
STYLES = ("standard", "deep")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("company_key", sa.String(300), nullable=False),
        sa.Column("company_name", sa.String(300), nullable=False),
        sa.Column("city", sa.String(120), nullable=True),
        sa.Column("domain", sa.String(255), nullable=True),
        sa.Column("hubspot_id", sa.String(32), nullable=True),
        sa.Column("name_key", sa.String(200), nullable=False),
        sa.Column("city_key", sa.String(80), server_default="", nullable=False),
        sa.Column("status", sa.String(16), server_default="running", nullable=False),
        sa.Column("style", sa.String(16), nullable=False),
        sa.Column("run_id", sa.Uuid(), nullable=True),
        sa.Column("lead_id", sa.Uuid(), nullable=True),
        sa.Column("result", sa.String(32), nullable=True),
        sa.Column("tier", sa.String(16), nullable=True),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.Column("report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "cost_usd", sa.Numeric(precision=12, scale=6), server_default="0", nullable=False
        ),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("made_by", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in_list("status", STATUSES), name=op.f("ck_research_reports_status")),
        sa.CheckConstraint(_in_list("style", STYLES), name=op.f("ck_research_reports_style")),
        sa.CheckConstraint(
            "btrim(company_key) <> ''", name=op.f("ck_research_reports_company_key")
        ),
        sa.CheckConstraint(
            "(status = 'done') = (report IS NOT NULL)", name=op.f("ck_research_reports_report")
        ),
        sa.CheckConstraint(
            "(status = 'failed') = (error IS NOT NULL)", name=op.f("ck_research_reports_error")
        ),
        sa.CheckConstraint(
            "(status = 'running') = (finished_at IS NULL)",
            name=op.f("ck_research_reports_finished_at"),
        ),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_research_reports_cost")),
        sa.ForeignKeyConstraint(
            ["run_id"],
            [f"{CORE}.runs.id"],
            name=op.f("fk_research_reports_run_id_runs"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["made_by"],
            [f"{CORE}.users.id"],
            name=op.f("fk_research_reports_made_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_research_reports")),
        schema=COMPANIES,
    )
    # One report for each run: a repeated start, and the run's end, find the same row.
    op.create_index(
        "ux_research_reports_run",
        TABLE,
        ["run_id"],
        unique=True,
        schema=COMPANIES,
        postgresql_where=sa.text("run_id IS NOT NULL"),
    )
    # A company's reports by each kind of key, newest first.
    op.create_index(
        "ix_research_reports_hubspot",
        TABLE,
        ["hubspot_id", sa.text("finished_at DESC")],
        schema=COMPANIES,
        postgresql_where=sa.text("hubspot_id IS NOT NULL"),
    )
    op.create_index(
        "ix_research_reports_domain",
        TABLE,
        ["domain", sa.text("finished_at DESC")],
        schema=COMPANIES,
        postgresql_where=sa.text("domain IS NOT NULL"),
    )
    op.create_index(
        "ix_research_reports_name",
        TABLE,
        ["name_key", "city_key", sa.text("finished_at DESC")],
        schema=COMPANIES,
    )
    # Every report, newest first, and a person's own.
    op.create_index(
        "ix_research_reports_created_at", TABLE, [sa.text("created_at DESC")], schema=COMPANIES
    )
    op.create_index(
        "ix_research_reports_made_by",
        TABLE,
        ["made_by", sa.text("created_at DESC")],
        schema=COMPANIES,
    )


def downgrade() -> None:
    for index in (
        "ix_research_reports_made_by",
        "ix_research_reports_created_at",
        "ix_research_reports_name",
        "ix_research_reports_domain",
        "ix_research_reports_hubspot",
        "ux_research_reports_run",
    ):
        op.drop_index(index, table_name=TABLE, schema=COMPANIES)
    op.drop_table(TABLE, schema=COMPANIES)
