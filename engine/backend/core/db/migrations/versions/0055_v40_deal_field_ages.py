"""PLAN-V40 T1-1 (choice 5): when a deal's fields last changed, the plan's one migration.

`core.hubspot_deals` gains one column, `field_changed_at`: for each of four fields (the next
step, the overview, the amount and the close date), the last time HubSpot changed it, from
HubSpot's own field history. The sync fills it for each active deal it finds changed, and a full
copy fills every active deal. The deal check reads it to say "not updated for a while".

It holds times only, never a past value, under our own names:
`{"next_step": "2026-12-01T03:10:00+00:00", "deal_overview": ...}`. A field with no history is
left out, and a deal whose history hasn't been read yet has `{}`, so nothing is guessed.

Small and quick: the column has a constant default (`{}`), so adding it doesn't rewrite the
table. The older code ignores it, so it can run on this database. Going down drops the column:
the dates come back with the next full copy.

Revision ID: 0055_v40_deal_field_ages
Revises: 0054_v38_strategy_meeting
Create Date: 2026-12-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0055_v40_deal_field_ages"
down_revision: str | Sequence[str] | None = "0054_v38_strategy_meeting"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
DEALS = "hubspot_deals"
COLUMN = "field_changed_at"


def upgrade() -> None:
    op.add_column(
        DEALS,
        sa.Column(COLUMN, JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        schema=CORE,
    )


def downgrade() -> None:
    op.drop_column(DEALS, COLUMN, schema=CORE)
