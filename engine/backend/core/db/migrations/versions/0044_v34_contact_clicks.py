"""PLAN-V34 T5-3: the click log of Get email and Get phone (choice 37).

- A new table, `core.contact_clicks`: one row a click on Get email or Get phone. Who asked (empty
  where sign-in is off, or once the person is removed), when, the project and its own reference
  (the Lead Finder: the lead's id), the company's name, the kind (email or phone), how it went
  (asked, found, none or failed) and the credits it cost. **Never the email or the phone**, and
  never the person's name: the table has no column for them. An index on the kind and the time
  sums a month's credits for its cap.
- Core Signal's call log (`core.coresignal_calls`) may hold Get email's call: the purpose
  `contacts` and the kind `contact` join its lists. `core.company_growth` shares the purposes'
  list, so its check is widened the same way (no snapshot is ever saved for `contacts`).

The new table starts empty. The checks are replaced by wider ones, which every row already meets;
the two tables are small, so the lock lasts a moment. The older code ignores the new table and
never books a contact call.

Going down drops the table with its clicks, deletes the `contacts` rows of the call log and the
snapshots (the older checks refuse them), and puts the older checks back.

Revision ID: 0044_v34_contact_clicks
Revises: 0043_v34_newsletters
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0044_v34_contact_clicks"
down_revision: str | Sequence[str] | None = "0043_v34_newsletters"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
CLICKS = "contact_clicks"
CALLS = "coresignal_calls"
GROWTH = "company_growth"
# The lists, frozen here as they are on 6 Dec (core.coresignal.ledger: PURPOSES and CALL_KINDS)
OLD_PURPOSES = ("research", "trigger", "tracking", "check", "alerts")
NEW_PURPOSES = (*OLD_PURPOSES, "contacts")
OLD_KINDS = ("search", "enrich", "collect", "job_search", "job_read", "subscribe")
NEW_KINDS = (*OLD_KINDS, "contact")


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _checks(purposes: Sequence[str], kinds: Sequence[str]) -> None:
    for table, column, values in (
        (CALLS, "purpose", purposes),
        (CALLS, "kind", kinds),
        (GROWTH, "purpose", purposes),
    ):
        name = op.f(f"ck_{table}_{column}")
        op.drop_constraint(name, table, schema=CORE, type_="check")
        op.create_check_constraint(name, table, _in_list(column, values), schema=CORE)


def upgrade() -> None:
    op.create_table(
        CLICKS,
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column(
            "at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("app", sa.String(length=40), nullable=False),
        sa.Column("ref", sa.String(length=80), nullable=False),
        sa.Column("company", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("credits", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.CheckConstraint("kind IN ('email', 'phone')", name=op.f("ck_contact_clicks_kind")),
        sa.CheckConstraint(
            "status IN ('asked', 'found', 'none', 'failed')",
            name=op.f("ck_contact_clicks_status"),
        ),
        sa.CheckConstraint("credits >= 0", name=op.f("ck_contact_clicks_credits")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            [f"{CORE}.users.id"],
            name=op.f("fk_contact_clicks_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_contact_clicks")),
        schema=CORE,
    )
    op.create_index("ix_contact_clicks_kind_at", CLICKS, ["kind", "at"], schema=CORE)
    _checks(NEW_PURPOSES, NEW_KINDS)


def downgrade() -> None:
    op.execute(f"DELETE FROM {CORE}.{CALLS} WHERE purpose = 'contacts' OR kind = 'contact'")
    op.execute(f"DELETE FROM {CORE}.{GROWTH} WHERE purpose = 'contacts'")
    _checks(OLD_PURPOSES, OLD_KINDS)
    op.drop_index("ix_contact_clicks_kind_at", table_name=CLICKS, schema=CORE)
    op.drop_table(CLICKS, schema=CORE)
