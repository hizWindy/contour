"""PLAN-V35 T2-1: Finance's first tables, for claims.

A new schema, `finance`, with three new tables:

- `finance.categories`: what a claim can be for (choice 13). The eight to start with are put in
  here: Travel and parking, Meals and entertainment, Client gifts, Office supplies, Materials and
  samples, Phone and internet, Training, Other.
- `finance.claims`: each claim. Money is whole cents. The client job is a kind, an id as plain text
  and a label, with no foreign key (an Ops job lives in another schema). Checks keep impossible
  rows out: a positive amount, GST between 0 and the amount, a decision on every approved, paid or
  sent-back claim, a note on a sent-back one, and a pay date, who and when on a paid one. Indexes
  for "my claims", for the approver's list by step and sent time, and for what was paid in a month.
- `finance.receipts`: a claim's receipt, the file itself, in its own table so listing claims never
  loads a file. Its SHA-256 is indexed, to spot the same receipt twice.

All three start empty but the categories, so nothing is locked for long and the older code, which
knows nothing of Finance, is not touched.

Going down drops the three tables and the schema, with every claim and receipt in them.

Revision ID: 0047_v35_claims
Revises: 0046_people_days_password
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0047_v35_claims"
down_revision: str | Sequence[str] | None = "0046_people_days_password"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
FINANCE = "finance"
CATEGORIES = "categories"
CLAIMS = "claims"
RECEIPTS = "receipts"

# The lists, frozen here as they are on 7 Dec 2026 (apps/finance/tables.py).
STATUSES = ("sent", "approved", "paid", "sent_back", "withdrawn")
JOB_KINDS = ("ops_job", "hubspot_company", "none")
RECEIPT_TYPES = ("image/jpeg", "image/png", "application/pdf")
RECEIPT_MAX_BYTES = 2 * 1024 * 1024
# Choice 13's eight, in the order the list shows them (TBC in the side-by-side week).
FIRST_CATEGORIES = (
    ("travel", "Travel and parking"),
    ("meals", "Meals and entertainment"),
    ("gifts", "Client gifts"),
    ("office", "Office supplies"),
    ("materials", "Materials and samples"),
    ("phone", "Phone and internet"),
    ("training", "Training"),
    ("other", "Other"),
)


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _user(column: str, table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column],
        [f"{CORE}.users.id"],
        name=op.f(f"fk_{table}_{column}_users"),
        ondelete="RESTRICT",
    )


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {FINANCE}")

    categories = op.create_table(
        CATEGORIES,
        sa.Column("key", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("position", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("key ~ '^[a-z][a-z0-9_]{1,39}$'", name=op.f("ck_categories_key")),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("ck_categories_name")),
        sa.PrimaryKeyConstraint("key", name=op.f("pk_categories")),
        sa.UniqueConstraint("name", name=op.f("uq_categories_name")),
        schema=FINANCE,
    )
    op.bulk_insert(
        categories,
        [
            {"key": key, "name": name, "position": place}
            for place, (key, name) in enumerate(FIRST_CATEGORIES, start=1)
        ],
    )

    op.create_table(
        CLAIMS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("spent_on", sa.Date(), nullable=False),
        sa.Column("what_for", sa.String(length=200), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False),
        sa.Column("job_kind", sa.String(length=20), server_default="none", nullable=False),
        sa.Column("job_id", sa.String(length=64), nullable=True),
        sa.Column("job_label", sa.String(length=300), nullable=True),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("gst_cents", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=12), server_default="sent", nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_by", sa.Uuid(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("send_back_note", sa.Text(), nullable=True),
        sa.Column("paid_on", sa.Date(), nullable=True),
        sa.Column("paid_by", sa.Uuid(), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(_in_list("status", STATUSES), name=op.f("ck_claims_status")),
        sa.CheckConstraint(_in_list("job_kind", JOB_KINDS), name=op.f("ck_claims_job_kind")),
        sa.CheckConstraint("btrim(what_for) <> ''", name=op.f("ck_claims_what_for")),
        sa.CheckConstraint("amount_cents > 0", name=op.f("ck_claims_amount")),
        sa.CheckConstraint(
            "gst_cents >= 0 AND gst_cents <= amount_cents", name=op.f("ck_claims_gst")
        ),
        sa.CheckConstraint(
            "(job_kind = 'none') = (job_id IS NULL) AND (job_kind = 'none') = (job_label IS NULL)",
            name=op.f("ck_claims_job"),
        ),
        sa.CheckConstraint(
            "status <> 'sent' OR (decided_by IS NULL AND decided_at IS NULL)",
            name=op.f("ck_claims_sent"),
        ),
        sa.CheckConstraint(
            "status NOT IN ('approved', 'paid', 'sent_back') "
            "OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)",
            name=op.f("ck_claims_decided"),
        ),
        sa.CheckConstraint(
            "status <> 'sent_back' OR btrim(coalesce(send_back_note, '')) <> ''",
            name=op.f("ck_claims_sent_back"),
        ),
        sa.CheckConstraint(
            "(status = 'paid') = (paid_on IS NOT NULL) "
            "AND (paid_on IS NULL) = (paid_by IS NULL) "
            "AND (paid_on IS NULL) = (paid_at IS NULL)",
            name=op.f("ck_claims_paid"),
        ),
        sa.CheckConstraint(
            "paid_on IS NULL OR paid_on >= spent_on", name=op.f("ck_claims_paid_on")
        ),
        _user("person_id", CLAIMS),
        _user("decided_by", CLAIMS),
        _user("paid_by", CLAIMS),
        sa.ForeignKeyConstraint(
            ["category"],
            [f"{FINANCE}.{CATEGORIES}.key"],
            name=op.f("fk_claims_category_categories"),
            ondelete="RESTRICT",
            onupdate="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_claims")),
        schema=FINANCE,
    )
    op.create_index(
        "ix_claims_person_sent_at",
        CLAIMS,
        ["person_id", sa.text("sent_at DESC")],
        schema=FINANCE,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_claims_status_sent_at",
        CLAIMS,
        ["status", "sent_at"],
        schema=FINANCE,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_claims_paid_on",
        CLAIMS,
        ["paid_on"],
        schema=FINANCE,
        postgresql_where=sa.text("paid_on IS NOT NULL AND deleted_at IS NULL"),
    )

    op.create_table(
        RECEIPTS,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("claim_id", sa.Uuid(), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("content_type", sa.String(length=32), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            _in_list("content_type", RECEIPT_TYPES), name=op.f("ck_receipts_content_type")
        ),
        sa.CheckConstraint(
            f"size_bytes BETWEEN 1 AND {RECEIPT_MAX_BYTES} AND size_bytes = octet_length(content)",
            name=op.f("ck_receipts_size"),
        ),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_receipts_sha256")),
        sa.ForeignKeyConstraint(
            ["claim_id"],
            [f"{FINANCE}.{CLAIMS}.id"],
            name=op.f("fk_receipts_claim_id_claims"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_receipts")),
        sa.UniqueConstraint("claim_id", name=op.f("uq_receipts_claim_id")),
        schema=FINANCE,
    )
    op.create_index("ix_receipts_sha256", RECEIPTS, ["sha256"], schema=FINANCE)


def downgrade() -> None:
    op.drop_index("ix_receipts_sha256", table_name=RECEIPTS, schema=FINANCE)
    op.drop_table(RECEIPTS, schema=FINANCE)
    op.drop_index("ix_claims_paid_on", table_name=CLAIMS, schema=FINANCE)
    op.drop_index("ix_claims_status_sent_at", table_name=CLAIMS, schema=FINANCE)
    op.drop_index("ix_claims_person_sent_at", table_name=CLAIMS, schema=FINANCE)
    op.drop_table(CLAIMS, schema=FINANCE)
    op.drop_table(CATEGORIES, schema=FINANCE)
    op.execute(f"DROP SCHEMA IF EXISTS {FINANCE}")
