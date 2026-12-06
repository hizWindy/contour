"""PLAN-V34 T6-2: ABN Lookup's saved answers (choice 41).

- A new table, `core.abn_lookups`: each answer ABN Lookup gave, used again for a month, so a run
  asks the ABR once. Two kinds of row: `abn`, one ABN's record (the official name, active or
  cancelled, the day that status began, the entity type and the state; with `abn` empty, the ABR
  has no such ABN), and `name`, one search by name in one state (the ABN it matched, or empty for
  no sure match). The key is the kind and what was asked.

Public register data about a business only: never an email, a phone or a person's details. The
new table starts empty, and the older code ignores it. Going down drops it with its answers: the
next research asks ABN Lookup again.

Revision ID: 0045_v34_abn
Revises: 0044_v34_contact_clicks
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0045_v34_abn"
down_revision: str | Sequence[str] | None = "0044_v34_contact_clicks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
TABLE = "abn_lookups"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("asked", sa.String(length=220), nullable=False),
        sa.Column("abn", sa.String(length=11), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=True),
        sa.Column("status", sa.String(length=10), nullable=True),
        sa.Column("status_since", sa.Date(), nullable=True),
        sa.Column("entity_type", sa.String(length=200), nullable=True),
        sa.Column("state", sa.String(length=3), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('abn', 'name')", name=op.f("ck_abn_lookups_kind")),
        sa.CheckConstraint(
            "status IS NULL OR status IN ('active', 'cancelled')",
            name=op.f("ck_abn_lookups_status"),
        ),
        sa.PrimaryKeyConstraint("kind", "asked", name=op.f("pk_abn_lookups")),
        schema=CORE,
    )


def downgrade() -> None:
    op.drop_table(TABLE, schema=CORE)
