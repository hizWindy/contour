"""PLAN-V29 T5-1: more deal data from HubSpot, for the Deals tab.

- `core.hubspot_deals` gains what the Deals tab's checks read: the pipeline's id (with the
  stage's id it finds the stage's closed flag), when the deal entered its stage (its time in
  stage), HubSpot's last and next activity dates, HubSpot's count of its contacts, and Contour's
  own deal fields as JSON text by our name for each (`custom_fields`, `{}` when none). An index on
  `owner_id`, for one owner's deals.
- `core.hubspot_deal_stages`: every stage of every deal pipeline, with its labels, its place and
  HubSpot's own closed flag. The sync replaces the whole table each time. A deal finds its stage
  by the two ids, with no foreign key: a stage HubSpot removes must not stop a sync.
- `core.hubspot_deal_contacts`: which contacts are on each deal, two ids and nothing else, saved
  once the HubSpot key may read contacts. A link goes with its deal. The contact is a soft link:
  our copy of contacts is replaced at each sync.

Ids, dates, counts and HubSpot's field values only: no email address and no phone number (a
text field has them left out before it is saved). The columns are new and empty (the JSON one
has a fixed default, so Postgres adds it without rewriting the table), and the tables are new.
The deals table holds about 9,000 rows, so the index is made in one step. The next full sync
fills the columns for every deal; a changes sync fills only the deals it reads. Going down drops
the tables and the columns, with what they held: the deals stay as they were before.

Revision ID: 0035_v29_deals
Revises: 0033_v29_research
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035_v29_deals"
# Moves after 0034_v29_account_picks when this branch joins plan-v29.
down_revision: str | Sequence[str] | None = "0033_v29_research"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
DEALS = "hubspot_deals"
STAGES = "hubspot_deal_stages"
CONTACTS = "hubspot_deal_contacts"


def upgrade() -> None:
    op.create_table(
        STAGES,
        sa.Column("pipeline_id", sa.String(64), nullable=False),
        sa.Column("stage_id", sa.String(64), nullable=False),
        sa.Column("pipeline", sa.String(120), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("display_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("closed", sa.Boolean(), nullable=False),
        sa.Column(
            "synced_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.PrimaryKeyConstraint("pipeline_id", "stage_id", name=op.f("pk_hubspot_deal_stages")),
        schema=CORE,
    )
    op.create_table(
        CONTACTS,
        sa.Column("hubspot_deal_id", sa.String(32), nullable=False),
        sa.Column("hubspot_contact_id", sa.String(32), nullable=False),
        sa.Column(
            "synced_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["hubspot_deal_id"],
            [f"{CORE}.{DEALS}.hubspot_deal_id"],
            name=op.f("fk_hubspot_deal_contacts_hubspot_deal_id_hubspot_deals"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "hubspot_deal_id", "hubspot_contact_id", name=op.f("pk_hubspot_deal_contacts")
        ),
        schema=CORE,
    )
    op.add_column(DEALS, sa.Column("pipeline_id", sa.String(64), nullable=True), schema=CORE)
    for moment in ("stage_entered_at", "last_activity", "next_activity_at"):
        op.add_column(
            DEALS, sa.Column(moment, sa.DateTime(timezone=True), nullable=True), schema=CORE
        )
    op.add_column(DEALS, sa.Column("contacts_count", sa.Integer(), nullable=True), schema=CORE)
    op.add_column(
        DEALS,
        sa.Column(
            "custom_fields",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        schema=CORE,
    )
    op.create_index(op.f("ix_hubspot_deals_owner_id"), DEALS, ["owner_id"], schema=CORE)


def downgrade() -> None:
    op.drop_index(op.f("ix_hubspot_deals_owner_id"), table_name=DEALS, schema=CORE)
    for column in (
        "custom_fields",
        "contacts_count",
        "next_activity_at",
        "last_activity",
        "stage_entered_at",
        "pipeline_id",
    ):
        op.drop_column(DEALS, column, schema=CORE)
    op.drop_table(CONTACTS, schema=CORE)
    op.drop_table(STAGES, schema=CORE)
