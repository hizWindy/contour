"""PLAN-V30 T2-3 and T2-5: the company and the big moves on `core.coresignal_changes`.

The table keeps what changed at a company from two places: Core Signal's change alerts (T2-5,
`source` alerts, the default, as before) and the monthly tracking's comparisons that found a big
move (T2-3, `source` tracking). The new columns:
- `source`: alerts or tracking (a check keeps it to the two);
- `hubspot_company_id`: the HubSpot company it is, a soft link (partial index);
- `app`: the project whose tick opens the company when it isn't a HubSpot company, like
  lead_finder;
- `name` and `link`: the company's name and its page, for Today's line;
- `moves`: its big moves as JSON (core/coresignal/moves.py), an array (a check), empty for none.
Two more partial indexes: the newest rows with a big move (the Overview, Today and My accounts),
and the rows by website.

Every new column is empty or has a default, and the table has no rows yet (its code comes with
this step), so nothing that exists changes and no lock is held for long. Going down drops the
columns and their indexes, with what they held.

It was written beside `0037_v30_dashboards` (PLAN-V30's lane B). At the join (2 Dec 2026) its
`down_revision` moved to it, so there is one chain.

Revision ID: 0038_v30_tracking
Revises: 0037_v30_dashboards
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038_v30_tracking"
down_revision: str | Sequence[str] | None = "0037_v30_dashboards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
CHANGES = "coresignal_changes"


def upgrade() -> None:
    op.add_column(
        CHANGES,
        sa.Column("source", sa.String(12), server_default=sa.text("'alerts'"), nullable=False),
        schema=CORE,
    )
    op.add_column(CHANGES, sa.Column("hubspot_company_id", sa.String(32)), schema=CORE)
    op.add_column(CHANGES, sa.Column("app", sa.String(32)), schema=CORE)
    op.add_column(CHANGES, sa.Column("name", sa.String(200)), schema=CORE)
    op.add_column(CHANGES, sa.Column("link", sa.String(200)), schema=CORE)
    op.add_column(
        CHANGES,
        sa.Column(
            "moves",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        schema=CORE,
    )
    op.create_check_constraint(
        op.f("ck_coresignal_changes_source"),
        CHANGES,
        "source IN ('alerts', 'tracking')",
        schema=CORE,
    )
    op.create_check_constraint(
        op.f("ck_coresignal_changes_moves"),
        CHANGES,
        "jsonb_typeof(moves) = 'array'",
        schema=CORE,
    )
    op.create_index(
        "ix_coresignal_changes_moves",
        CHANGES,
        ["received_at"],
        schema=CORE,
        postgresql_where=sa.text("moves <> '[]'::jsonb"),
    )
    op.create_index(
        "ix_coresignal_changes_domain",
        CHANGES,
        ["domain"],
        schema=CORE,
        postgresql_where=sa.text("domain IS NOT NULL"),
    )
    op.create_index(
        "ix_coresignal_changes_hubspot_company_id",
        CHANGES,
        ["hubspot_company_id"],
        schema=CORE,
        postgresql_where=sa.text("hubspot_company_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_coresignal_changes_hubspot_company_id", table_name=CHANGES, schema=CORE)
    op.drop_index("ix_coresignal_changes_domain", table_name=CHANGES, schema=CORE)
    op.drop_index("ix_coresignal_changes_moves", table_name=CHANGES, schema=CORE)
    op.drop_constraint(op.f("ck_coresignal_changes_moves"), CHANGES, schema=CORE, type_="check")
    op.drop_constraint(op.f("ck_coresignal_changes_source"), CHANGES, schema=CORE, type_="check")
    for column in ("moves", "link", "name", "app", "hubspot_company_id", "source"):
        op.drop_column(CHANGES, column, schema=CORE)
