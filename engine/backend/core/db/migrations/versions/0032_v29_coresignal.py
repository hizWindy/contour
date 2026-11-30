"""PLAN-V29 T2-3: a saved copy of Core Signal's growth numbers for each company.

- `lead_finder.coresignal_details`: one row for each website Core Signal was asked about, with what
  it answered (the company's name, its headcount now and 12 months before, and its open jobs, as
  JSON) and when. Reading a company costs 14 credits, so a copy younger than a month is used again
  and the company isn't paid for twice. Counts and a company name only: never a person, an email
  address or a phone number.

The table is new and empty, so nothing that exists changes. Going down drops it, with every saved
copy: the next read of a company pays again.

Revision ID: 0032_v29_coresignal
Revises: 0031_v29_lead_marks
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0032_v29_coresignal"
down_revision: str | Sequence[str] | None = "0031_v29_lead_marks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LF = "lead_finder"
TABLE = "coresignal_details"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("domain", sa.String(100), nullable=False),
        sa.Column("details", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("domain", name=op.f("pk_coresignal_details")),
        schema=LF,
    )


def downgrade() -> None:
    op.drop_table(TABLE, schema=LF)
