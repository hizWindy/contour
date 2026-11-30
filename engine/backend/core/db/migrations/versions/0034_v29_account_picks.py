"""PLAN-V29 T4-1: My accounts' monthly scan, the news it checked, and its picks.

- `companies.account_scans`: one row a month (Melbourne months), the scan as a whole: running,
  done, stopped (the backend stopped under it) or failed, each of the last two with why in plain
  words; how far its news pass got (every company it meant to check, or why it didn't run or
  stopped: HubSpot names may not go to Claude, the month's cap, the daily limit, or no Claude);
  the HubSpot owners it covers (as JSON) and how many; how many companies and picks; and what the
  month's news checks cost (an exact decimal, to a millionth) under which cap.
- `companies.account_news`: one row a month for each HubSpot company the news pass checked, with
  what it found (each item's kind, words, day, link and strength, as JSON) and what it cost. One
  a month for each company (a unique index), so a second start reuses it. `answered` is false
  when Claude's answer didn't fit its form twice: the news is unknown, and the next start asks
  again (the scan counts them in `news_unknown`).
- `companies.account_picks`: each HubSpot owner's companies most worth a call that month, ranked
  from 1, each with its score, "Jump on this now" and its reasons (each with its source and link,
  as JSON). One rank and one row for each company, per owner and month (two unique indexes).

No email address and no phone number. No foreign key to our HubSpot copy, which a sync changes.
The tables are new and empty, so nothing that exists changes. Going down drops them, with what
they held: the next scan makes them again.

Revision ID: 0034_v29_account_picks
Revises: 0033_v29_research
Create Date: 2026-11-30
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0034_v29_account_picks"
down_revision: str | Sequence[str] | None = "0033_v29_research"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COMPANIES = "companies"
STATUSES = ("running", "done", "stopped", "failed")
NEWS_STATES = ("checked", "names_off", "cap", "daily_limit", "claude_off")
EMPTY_LIST = sa.text("'[]'::jsonb")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _cost() -> sa.Column[Any]:
    return sa.Column(
        "cost_usd", sa.Numeric(precision=12, scale=6), server_default="0", nullable=False
    )


def _when(name: str) -> sa.Column[Any]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "account_scans",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), server_default="running", nullable=False),
        sa.Column("news", sa.String(16), nullable=True),
        sa.Column("owners", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "owner_ids",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=EMPTY_LIST,
            nullable=False,
        ),
        sa.Column("companies", sa.Integer(), server_default="0", nullable=False),
        sa.Column("picks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("news_planned", sa.Integer(), server_default="0", nullable=False),
        sa.Column("news_checked", sa.Integer(), server_default="0", nullable=False),
        sa.Column("news_unknown", sa.Integer(), server_default="0", nullable=False),
        _cost(),
        sa.Column("cap_usd", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        _when("started_at"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in_list("status", STATUSES), name=op.f("ck_account_scans_status")),
        sa.CheckConstraint(
            f"news IS NULL OR {_in_list('news', NEWS_STATES)}", name=op.f("ck_account_scans_news")
        ),
        sa.CheckConstraint(
            "(status = 'running') = (finished_at IS NULL)",
            name=op.f("ck_account_scans_finished_at"),
        ),
        sa.CheckConstraint(
            "(status IN ('stopped', 'failed')) = (error IS NOT NULL)",
            name=op.f("ck_account_scans_error"),
        ),
        sa.CheckConstraint("cost_usd >= 0 AND cap_usd >= 0", name=op.f("ck_account_scans_money")),
        sa.CheckConstraint(
            "jsonb_typeof(owner_ids) = 'array'", name=op.f("ck_account_scans_owner_ids")
        ),
        sa.CheckConstraint(
            "owners >= 0 AND companies >= 0 AND picks >= 0 AND news_planned >= 0 "
            "AND news_checked >= 0 AND news_unknown >= 0",
            name=op.f("ck_account_scans_counts"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_scans")),
        sa.UniqueConstraint("month", name=op.f("uq_account_scans_month")),
        schema=COMPANIES,
    )
    op.create_table(
        "account_news",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("hubspot_id", sa.String(32), nullable=False),
        sa.Column(
            "items",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=EMPTY_LIST,
            nullable=False,
        ),
        sa.Column("answered", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        _cost(),
        _when("checked_at"),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_account_news_cost")),
        sa.CheckConstraint("jsonb_typeof(items) = 'array'", name=op.f("ck_account_news_items")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_news")),
        schema=COMPANIES,
    )
    # A company is checked once a month: a second start finds its row.
    op.create_index(
        "ux_account_news_month_company",
        "account_news",
        ["month", "hubspot_id"],
        unique=True,
        schema=COMPANIES,
    )
    op.create_table(
        "account_picks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("owner_id", sa.String(32), nullable=False),
        sa.Column("hubspot_id", sa.String(32), nullable=False),
        sa.Column("company_name", sa.String(300), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("jump", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "reasons",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=EMPTY_LIST,
            nullable=False,
        ),
        _when("created_at"),
        sa.CheckConstraint("rank >= 1", name=op.f("ck_account_picks_rank")),
        sa.CheckConstraint(
            "jsonb_typeof(reasons) = 'array'", name=op.f("ck_account_picks_reasons")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_picks")),
        schema=COMPANIES,
    )
    # An owner's list for a month, best first, and the newest month an owner has.
    op.create_index(
        "ux_account_picks_rank",
        "account_picks",
        ["owner_id", "month", "rank"],
        unique=True,
        schema=COMPANIES,
    )
    op.create_index(
        "ux_account_picks_company",
        "account_picks",
        ["owner_id", "month", "hubspot_id"],
        unique=True,
        schema=COMPANIES,
    )


def downgrade() -> None:
    op.drop_index("ux_account_picks_company", table_name="account_picks", schema=COMPANIES)
    op.drop_index("ux_account_picks_rank", table_name="account_picks", schema=COMPANIES)
    op.drop_table("account_picks", schema=COMPANIES)
    op.drop_index("ux_account_news_month_company", table_name="account_news", schema=COMPANIES)
    op.drop_table("account_news", schema=COMPANIES)
    op.drop_table("account_scans", schema=COMPANIES)
