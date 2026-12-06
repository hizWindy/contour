"""PLAN-V34 T3-2: the newsletters' items, and newsletter records (choices 21 and 22).

- A new table, `core.newsletter_items`: each item of a newsletter's RSS or Atom file, kept once by
  its link. The outlet's id (from `core/sources/newsletters/outlets.yaml`), the title (at most 300
  characters), the link (at most 2,000), the item's date when the file gives one, a plain-text
  summary (at most 500 characters, or empty), when the reader saved it, and when Claude read its
  headline (empty until T3-3 does). Emails and phone numbers are hidden before an item is saved.
- `core.property_records` may now hold a record from a newsletter: `newsletter` joins the sources
  (`property_daily`, `arealytics`) and `rss` joins the ways in (`feed`, `lease_endings`,
  `lookup`). T3-3 makes those records from the headlines. The tools' own tables (lookups, pages
  read, state) keep the two tools only.

The new table starts empty. The two checks are replaced by wider ones, which every row already
meets; `core.property_records` is small, so the lock lasts a moment. The older code ignores the
new table and never writes a newsletter record.

Going down drops the table with its items, deletes the newsletter records (the older checks
refuse them), and puts the older checks back.

Revision ID: 0043_v34_newsletters
Revises: 0042_v34_found_by
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0043_v34_newsletters"
down_revision: str | Sequence[str] | None = "0042_v34_found_by"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
RECORDS = "property_records"
ITEMS = "newsletter_items"
# The lists, frozen here as they are on 6 Dec (core.sources.models: RECORD_SOURCES and VIAS)
OLD_SOURCES = ("property_daily", "arealytics")
NEW_SOURCES = (*OLD_SOURCES, "newsletter")
OLD_VIAS = ("feed", "lease_endings", "lookup")
NEW_VIAS = (*OLD_VIAS, "rss")


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _record_checks(sources: Sequence[str], vias: Sequence[str]) -> None:
    for column, values in (("source", sources), ("via", vias)):
        name = op.f(f"ck_{RECORDS}_{column}")
        op.drop_constraint(name, RECORDS, schema=CORE, type_="check")
        op.create_check_constraint(name, RECORDS, _in_list(column, values), schema=CORE)


def upgrade() -> None:
    op.create_table(
        ITEMS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("outlet", sa.String(length=40), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("link", sa.Text(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("summary", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column(
            "read_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "char_length(title) BETWEEN 1 AND 300", name=op.f("ck_newsletter_items_title")
        ),
        sa.CheckConstraint("char_length(summary) <= 500", name=op.f("ck_newsletter_items_summary")),
        sa.CheckConstraint(
            "link ~ '^https?://' AND char_length(link) <= 2000",
            name=op.f("ck_newsletter_items_link"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_newsletter_items")),
        sa.UniqueConstraint("link", name="uq_newsletter_items_link"),
        schema=CORE,
    )
    op.create_index("ix_newsletter_items_outlet_read_at", ITEMS, ["outlet", "read_at"], schema=CORE)
    _record_checks(NEW_SOURCES, NEW_VIAS)


def downgrade() -> None:
    op.execute(f"DELETE FROM {CORE}.{RECORDS} WHERE source = 'newsletter' OR via = 'rss'")
    _record_checks(OLD_SOURCES, OLD_VIAS)
    op.drop_index("ix_newsletter_items_outlet_read_at", table_name=ITEMS, schema=CORE)
    op.drop_table(ITEMS, schema=CORE)
