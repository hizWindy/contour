"""PLAN-V31 T2-2 and T2-4: each AI task says which step it is on, and a person's own tasks are
quick to find.

Two new columns, each counting the steps done, as call prep's `companies.preps.stage` does:
- `companies.deal_reviews.stage`: 0 reading the deal, 1 checking HubSpot, 2 writing the review,
  3 ready. Not null, default 0. The reviews already ready get 3. A failed one keeps 0: nobody
  knows where it stopped.
- `companies.call_notes.stage`: 0 reading the note, 1 sorting it, 2 sorted. Null: Claude never
  sorted the note (the AI was off, or the call has no company yet). The notes Claude already
  sorted get 2, and a note being sorted now gets 0.

Two new indexes, for `GET /api/v1/ai/work`, which the website asks every 5 seconds while
something runs: a person's own deal reviews (`ix_deal_reviews_made_by`) and runs
(`ix_runs_started_by`), newest first.

The pre-read needs no column: its stage comes from its status and facts, as the website read it
before.

A constant default doesn't rewrite the table (Postgres 11 and later), and the old code still runs
with the new columns. The backfills and the indexes touch small tables, so the locks last a moment.
Going down drops both columns and both indexes, with what they held.

Revision ID: 0040_v31_stages
Revises: 0039_v31_ai_tasks
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040_v31_stages"
down_revision: str | Sequence[str] | None = "0039_v31_ai_tasks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COMPANIES = "companies"
CORE = "core"


def upgrade() -> None:
    op.add_column(
        "deal_reviews",
        sa.Column("stage", sa.Integer(), server_default=sa.text("0"), nullable=False),
        schema=COMPANIES,
    )
    op.execute(f"UPDATE {COMPANIES}.deal_reviews SET stage = 3 WHERE status = 'ready'")
    op.add_column("call_notes", sa.Column("stage", sa.Integer(), nullable=True), schema=COMPANIES)
    op.execute(
        f"""
        UPDATE {COMPANIES}.call_notes
        SET stage = CASE WHEN sorted_by = 'ai' THEN 2 ELSE 0 END
        WHERE sorted_by = 'ai' OR status = 'sorting'
        """
    )
    op.create_index(
        "ix_deal_reviews_made_by",
        "deal_reviews",
        ["made_by", sa.text("created_at DESC")],
        schema=COMPANIES,
    )
    op.create_index(
        "ix_runs_started_by", "runs", ["started_by", sa.text("created_at DESC")], schema=CORE
    )


def downgrade() -> None:
    op.drop_index("ix_runs_started_by", table_name="runs", schema=CORE)
    op.drop_index("ix_deal_reviews_made_by", table_name="deal_reviews", schema=COMPANIES)
    op.drop_column("call_notes", "stage", schema=COMPANIES)
    op.drop_column("deal_reviews", "stage", schema=COMPANIES)
