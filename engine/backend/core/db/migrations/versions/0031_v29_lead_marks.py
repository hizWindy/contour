"""PLAN-V29 T1-4: Would call and Wouldn't call, with the reason.

- `lead_finder.leads.useful` stays the mark: Would call (true), Wouldn't call (false), or none yet.
  It was the card's "Useful" and "Not useful".
- `lead_finder.leads.useful_reason` is new: why a person wouldn't call the lead. One of the
  reject reasons, plus `past_stage` (Past the lead stage) and `competitor` (A competitor), with
  `other` last. Two checks: a reason is one of the list, and a reason goes only with `useful`
  false.

The column is new, empty and has no default, so Postgres adds it without rewriting the table. Each
check reads the table once to prove it holds, which is quick while the column is empty. Older "Not
useful" marks keep no reason. Going down drops the checks and the column, with every reason in it;
the marks stay.

Revision ID: 0031_v29_lead_marks
Revises: 0030_v28_live_voice
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0031_v29_lead_marks"
down_revision: str | Sequence[str] | None = "0030_v28_live_voice"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LF = "lead_finder"
TABLE = "leads"
# A frozen copy of `USEFUL_REASONS` in apps/lead_finder/tables.py, as this migration made it.
REASONS = (
    "too_small",
    "wrong_industry",
    "already_talking",
    "bad_timing",
    "not_a_real_sign",
    "past_stage",
    "competitor",
    "other",
)
REASON_LIST = ", ".join(f"'{reason}'" for reason in REASONS)


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("useful_reason", sa.Text(), nullable=True), schema=LF)
    op.create_check_constraint(
        op.f("ck_leads_useful_reason"),
        TABLE,
        f"useful_reason IS NULL OR useful_reason IN ({REASON_LIST})",
        schema=LF,
    )
    op.create_check_constraint(
        op.f("ck_leads_useful_reason_needs_no"),
        TABLE,
        "useful_reason IS NULL OR useful IS FALSE",
        schema=LF,
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_leads_useful_reason_needs_no"), TABLE, type_="check", schema=LF)
    op.drop_constraint(op.f("ck_leads_useful_reason"), TABLE, type_="check", schema=LF)
    op.drop_column(TABLE, "useful_reason", schema=LF)
