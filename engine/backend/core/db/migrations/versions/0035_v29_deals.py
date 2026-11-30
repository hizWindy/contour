"""PLAN-V29 T5-1 and T5-3: more deal data from HubSpot, and the deal reviews, for the Deals tab.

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
- `companies.deal_reviews` (T5-3): one row for each review of a deal, made `reviewing` when it
  starts and `ready` (with the checked review and the facts it cites) or `failed` (with why in
  plain words) when its one Claude request ends. What it cost (an exact decimal, to a millionth),
  whether it used the company's research report, who started it and when. One review runs for a
  deal at a time (a partial unique index). The deal is a soft link.
- `companies.deal_not_now` (T5-6): one person's "Not now" on a deal's line in Today, with the time
  it shows again (7 days on). One a person and deal (a unique index where nobody signed in counts
  as one person: NULLS NOT DISTINCT). It goes with its person; the deal is a soft link.

Ids, dates, counts and HubSpot's field values only: no email address and no phone number (a
text field has them left out before it is saved, and a review is written from scrubbed facts).
The columns are new and empty (the JSON one has a fixed default, so Postgres adds it without
rewriting the table), and the tables are new. The deals table holds about 9,000 rows, so the
index is made in one step. The next full sync fills the columns for every deal; a changes sync
fills only the deals it reads. Going down drops the tables and the columns, with what they held:
the deals stay as they were before.

Revision ID: 0035_v29_deals
Revises: 0034_v29_account_picks
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035_v29_deals"
# After 0034_v29_account_picks since Part 5 joined plan-v29 (30 Nov 2026).
down_revision: str | Sequence[str] | None = "0034_v29_account_picks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
COMPANIES = "companies"
DEALS = "hubspot_deals"
STAGES = "hubspot_deal_stages"
CONTACTS = "hubspot_deal_contacts"
REVIEWS = "deal_reviews"
NOT_NOW = "deal_not_now"
REVIEW_STATUSES = ("reviewing", "ready", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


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
    _create_reviews()
    _create_not_now()


def _create_reviews() -> None:
    """The deal reviews (T5-3)."""
    op.create_table(
        REVIEWS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("hubspot_deal_id", sa.String(32), nullable=False),
        sa.Column("status", sa.String(16), server_default="reviewing", nullable=False),
        sa.Column(
            "facts",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("review", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "sources",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("report_used", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "cost_usd",
            sa.Numeric(precision=12, scale=6),
            server_default=sa.text("0"),
            nullable=False,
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
        sa.CheckConstraint(
            _in_list("status", REVIEW_STATUSES), name=op.f("ck_deal_reviews_status")
        ),
        sa.CheckConstraint(
            "(status = 'ready') = (review IS NOT NULL)", name=op.f("ck_deal_reviews_review")
        ),
        sa.CheckConstraint(
            "(status = 'failed') = (error IS NOT NULL)", name=op.f("ck_deal_reviews_error")
        ),
        sa.CheckConstraint(
            "(status = 'reviewing') = (finished_at IS NULL)",
            name=op.f("ck_deal_reviews_finished_at"),
        ),
        sa.CheckConstraint("cost_usd >= 0", name=op.f("ck_deal_reviews_cost")),
        sa.CheckConstraint("btrim(hubspot_deal_id) <> ''", name=op.f("ck_deal_reviews_deal")),
        sa.ForeignKeyConstraint(
            ["made_by"],
            [f"{CORE}.users.id"],
            name=op.f("fk_deal_reviews_made_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_deal_reviews")),
        schema=COMPANIES,
    )
    # A deal's reviews, newest first: the reuse check and the deal page.
    op.create_index(
        "ix_deal_reviews_deal",
        REVIEWS,
        ["hubspot_deal_id", sa.text("created_at DESC")],
        schema=COMPANIES,
    )
    # One review running for each deal, so two clicks never pay twice.
    op.create_index(
        "ux_deal_reviews_reviewing",
        REVIEWS,
        ["hubspot_deal_id"],
        unique=True,
        schema=COMPANIES,
        postgresql_where=sa.text("status = 'reviewing'"),
    )


def _create_not_now() -> None:
    """Each person's "Not now" on a deal's line in Today (T5-6)."""
    op.create_table(
        NOT_NOW,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("hubspot_deal_id", sa.String(32), nullable=False),
        sa.Column("hidden_until", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("btrim(hubspot_deal_id) <> ''", name=op.f("ck_deal_not_now_deal")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            [f"{CORE}.users.id"],
            name=op.f("fk_deal_not_now_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_deal_not_now")),
        schema=COMPANIES,
    )
    # One a person and deal; nobody signed in (sign-in off) counts as one person.
    op.create_index(
        "ux_deal_not_now",
        NOT_NOW,
        ["user_id", "hubspot_deal_id"],
        unique=True,
        schema=COMPANIES,
        postgresql_nulls_not_distinct=True,
    )


def downgrade() -> None:
    op.drop_index("ux_deal_not_now", table_name=NOT_NOW, schema=COMPANIES)
    op.drop_table(NOT_NOW, schema=COMPANIES)
    op.drop_index("ux_deal_reviews_reviewing", table_name=REVIEWS, schema=COMPANIES)
    op.drop_index("ix_deal_reviews_deal", table_name=REVIEWS, schema=COMPANIES)
    op.drop_table(REVIEWS, schema=COMPANIES)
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
