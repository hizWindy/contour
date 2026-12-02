"""PLAN-V30 T3-1: each person's own choices, for the Dashboards' star.

- `core.user_prefs`: one row for each person and key, like `dashboards.star` (the dashboard that
  opens first for them). The value is plain JSON. A person's rows go with the person (ON DELETE
  CASCADE). No secret, email or phone number is kept here.

The table is new and empty, so nothing is locked for long. Going down drops it, with the stars it
held: everyone's first dashboard is then the first in order again.

It was written beside `0036_v30_growth` (the other PLAN-V30 lane), after `0035_v29_deals` too. At
the join (2 Dec 2026) its `down_revision` moved to `0036_v30_growth`, so there is one chain (the
`db-migration` skill, "One chain at a merge").

Revision ID: 0037_v30_dashboards
Revises: 0036_v30_growth
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037_v30_dashboards"
down_revision: str | Sequence[str] | None = "0036_v30_growth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
PREFS = "user_prefs"


def upgrade() -> None:
    op.create_table(
        PREFS,
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("key", sa.String(64), nullable=False),
        sa.Column("value", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            [f"{CORE}.users.id"],
            name=op.f("fk_user_prefs_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "key", name=op.f("pk_user_prefs")),
        schema=CORE,
    )


def downgrade() -> None:
    op.drop_table(PREFS, schema=CORE)
