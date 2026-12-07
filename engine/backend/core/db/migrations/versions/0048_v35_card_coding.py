"""PLAN-V35 T3-1: Card coding's tables, in the `finance` schema (choices 20 to 25).

Six new tables. All start empty, and nothing older is touched.

- `finance.accounts`: Contour's account list, loaded from a file exported from Xero or MYOB: the
  code, the name, the kind and whether it can still be picked. An account is never deleted,
  because card lines point at it by its code.
- `finance.column_maps`: which column of a bank's file is the date, the description, the amount
  and the card holder, and whether a spend is written above or below zero there. Kept by the
  header's hash, so next month's file loads in one step.
- `finance.statements`: one loaded card statement file: its month (the month's first day), a
  label, how many lines it brought, who loaded it and when, when it was last exported and in which
  layout, and where Claude's suggestions stand. The file itself is never kept.
- `finance.card_exports`: one export of a month's coded lines, in Xero's or MYOB's layout. Its
  lines point at it, so the same export always gives the same file.
- `finance.card_lines`: one line of a statement: the day, the description, the amount in whole
  cents (a spend above zero, a refund below), the card holder as a card's last 4 digits or a
  name, a suggestion (sure with a code, or a question with two different answer codes), the
  account it is coded to with who and when, a note, its step (to_code, coded, exported), a key
  that is unique so the same line never loads twice, and a version that goes up with every
  change.
- `finance.card_receipts`: a card line's receipt, the file itself, like a claim's: 2 MB at most,
  a JPEG, PNG or PDF, one a line.

The checks keep impossible rows out: a month that isn't a first day, an amount of zero or past
A$1 million, a "sure" with no code, a question without two different answers, a line to code that
has an account (or a coded one without), and an exported line that points at no export.

The people columns go empty when an account is deleted (`ON DELETE SET NULL`): who coded a line
is a note. No table points at another project's tables.

Going down drops the six tables, with every statement, line and receipt in them. The `finance`
schema stays: it is the claims' too (0047).

Revision ID: 0048_v35_card_coding
Revises: 0047_v35_claims
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0048_v35_card_coding"
down_revision: str | Sequence[str] | None = "0047_v35_claims"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "accounts",
        sa.Column("code", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("kind", sa.String(length=60), nullable=True),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("ck_accounts_name")),
        sa.CheckConstraint("code <> '' AND code = btrim(code)", name=op.f("ck_accounts_code")),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_accounts")),
        schema="finance",
    )
    op.create_table(
        "card_exports",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("format", sa.String(length=8), nullable=False),
        sa.Column("line_count", sa.Integer(), nullable=False),
        sa.Column("total_cents", sa.BigInteger(), nullable=False),
        sa.Column("made_by", sa.Uuid(), nullable=True),
        sa.Column("made_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("format IN ('xero', 'myob')", name=op.f("ck_card_exports_format")),
        sa.CheckConstraint(
            "month = date_trunc('month', month)::date", name=op.f("ck_card_exports_month")
        ),
        sa.CheckConstraint("line_count > 0", name=op.f("ck_card_exports_line_count")),
        sa.ForeignKeyConstraint(
            ["made_by"],
            ["core.users.id"],
            name=op.f("fk_card_exports_made_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_exports")),
        schema="finance",
    )
    op.create_index(
        "ix_card_exports_month", "card_exports", ["month"], unique=False, schema="finance"
    )
    op.create_table(
        "column_maps",
        sa.Column("header_hash", sa.String(length=64), nullable=False),
        sa.Column("columns", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("spend_sign", sa.String(length=8), nullable=False),
        sa.Column("saved_by", sa.Uuid(), nullable=True),
        sa.Column(
            "saved_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "header_hash ~ '^[0-9a-f]{64}$'", name=op.f("ck_column_maps_header_hash")
        ),
        sa.CheckConstraint(
            "spend_sign IN ('positive', 'negative')", name=op.f("ck_column_maps_spend_sign")
        ),
        sa.ForeignKeyConstraint(
            ["saved_by"],
            ["core.users.id"],
            name=op.f("fk_column_maps_saved_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("header_hash", name=op.f("pk_column_maps")),
        schema="finance",
    )
    op.create_table(
        "statements",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("line_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("loaded_by", sa.Uuid(), nullable=True),
        sa.Column("loaded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("exported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("export_format", sa.String(length=8), nullable=True),
        sa.Column("suggest_status", sa.String(length=8), nullable=True),
        sa.Column("suggest_by", sa.Uuid(), nullable=True),
        sa.Column("suggest_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("suggest_finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("suggest_note", sa.Text(), nullable=True),
        sa.Column(
            "suggest_cost_usd",
            sa.Numeric(precision=10, scale=6),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("btrim(label) <> ''", name=op.f("ck_statements_label")),
        sa.CheckConstraint(
            "export_format IS NULL OR export_format IN ('xero', 'myob')",
            name=op.f("ck_statements_export_format"),
        ),
        sa.CheckConstraint(
            "month = date_trunc('month', month)::date", name=op.f("ck_statements_month")
        ),
        sa.CheckConstraint(
            "suggest_status IS NULL OR suggest_status IN ('running', 'ready', 'failed')",
            name=op.f("ck_statements_suggest_status"),
        ),
        sa.CheckConstraint(
            "(exported_at IS NULL) = (export_format IS NULL)", name=op.f("ck_statements_exported")
        ),
        sa.CheckConstraint("line_count >= 0", name=op.f("ck_statements_line_count")),
        sa.CheckConstraint("suggest_cost_usd >= 0", name=op.f("ck_statements_suggest_cost")),
        sa.ForeignKeyConstraint(
            ["loaded_by"],
            ["core.users.id"],
            name=op.f("fk_statements_loaded_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["suggest_by"],
            ["core.users.id"],
            name=op.f("fk_statements_suggest_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_statements")),
        schema="finance",
    )
    op.create_index("ix_statements_month", "statements", ["month"], unique=False, schema="finance")
    op.create_table(
        "card_lines",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("statement_id", sa.Uuid(), nullable=False),
        sa.Column("row", sa.Integer(), nullable=False),
        sa.Column("spent_on", sa.Date(), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("card_holder", sa.String(length=80), nullable=True),
        sa.Column("merchant_key", sa.String(length=120), nullable=False),
        sa.Column("line_key", sa.String(length=64), nullable=False),
        sa.Column("suggestion", sa.String(length=8), nullable=True),
        sa.Column("suggested_by", sa.String(length=4), nullable=True),
        sa.Column("suggested_code", sa.String(length=20), nullable=True),
        sa.Column("question", sa.String(length=240), nullable=True),
        sa.Column("answer_a_code", sa.String(length=20), nullable=True),
        sa.Column("answer_b_code", sa.String(length=20), nullable=True),
        sa.Column("account_code", sa.String(length=20), nullable=True),
        sa.Column("coded_by", sa.Uuid(), nullable=True),
        sa.Column("coded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=8), server_default="to_code", nullable=False),
        sa.Column("export_id", sa.Uuid(), nullable=True),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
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
        sa.CheckConstraint(
            "(status = 'exported') = (export_id IS NOT NULL)", name=op.f("ck_card_lines_exported")
        ),
        sa.CheckConstraint(
            "(status = 'to_code') = (account_code IS NULL) "
            "AND (account_code IS NULL) = (coded_at IS NULL)",
            name=op.f("ck_card_lines_coded"),
        ),
        sa.CheckConstraint(
            "(suggestion IS NOT DISTINCT FROM 'question') = (question IS NOT NULL) "
            "AND (question IS NULL) = (answer_a_code IS NULL) "
            "AND (question IS NULL) = (answer_b_code IS NULL) "
            "AND (question IS NULL OR answer_a_code <> answer_b_code)",
            name=op.f("ck_card_lines_question"),
        ),
        sa.CheckConstraint(
            "(suggestion IS NULL) = (suggested_by IS NULL) "
            "AND (suggestion IS NOT DISTINCT FROM 'sure') = (suggested_code IS NOT NULL)",
            name=op.f("ck_card_lines_sure"),
        ),
        sa.CheckConstraint("btrim(description) <> ''", name=op.f("ck_card_lines_description")),
        sa.CheckConstraint("line_key ~ '^[0-9a-f]{64}$'", name=op.f("ck_card_lines_line_key")),
        sa.CheckConstraint(
            "status IN ('to_code', 'coded', 'exported')", name=op.f("ck_card_lines_status")
        ),
        sa.CheckConstraint(
            "suggested_by IS NULL OR suggested_by IN ('ai', 'rule')",
            name=op.f("ck_card_lines_suggested_by"),
        ),
        sa.CheckConstraint(
            "suggestion IS NULL OR suggestion IN ('sure', 'question')",
            name=op.f("ck_card_lines_suggestion"),
        ),
        sa.CheckConstraint(
            "amount_cents <> 0 AND amount_cents BETWEEN -100000000 AND 100000000",
            name=op.f("ck_card_lines_amount"),
        ),
        sa.CheckConstraint("row >= 1", name=op.f("ck_card_lines_row")),
        sa.CheckConstraint("version >= 1", name=op.f("ck_card_lines_version")),
        sa.ForeignKeyConstraint(
            ["account_code"],
            ["finance.accounts.code"],
            name=op.f("fk_card_lines_account_code_accounts"),
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["answer_a_code"],
            ["finance.accounts.code"],
            name=op.f("fk_card_lines_answer_a_code_accounts"),
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["answer_b_code"],
            ["finance.accounts.code"],
            name=op.f("fk_card_lines_answer_b_code_accounts"),
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["coded_by"],
            ["core.users.id"],
            name=op.f("fk_card_lines_coded_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["export_id"],
            ["finance.card_exports.id"],
            name=op.f("fk_card_lines_export_id_card_exports"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["statement_id"],
            ["finance.statements.id"],
            name=op.f("fk_card_lines_statement_id_statements"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["suggested_code"],
            ["finance.accounts.code"],
            name=op.f("fk_card_lines_suggested_code_accounts"),
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_lines")),
        schema="finance",
    )
    op.create_index(
        "ix_card_lines_export",
        "card_lines",
        ["export_id"],
        unique=False,
        schema="finance",
        postgresql_where=sa.text("export_id IS NOT NULL"),
    )
    op.create_index(
        "ix_card_lines_merchant_coded",
        "card_lines",
        ["merchant_key", sa.literal_column("coded_at DESC")],
        unique=False,
        schema="finance",
        postgresql_where=sa.text("account_code IS NOT NULL"),
    )
    op.create_index(
        "ix_card_lines_statement_row",
        "card_lines",
        ["statement_id", "row"],
        unique=False,
        schema="finance",
    )
    op.create_index(
        "ix_card_lines_status", "card_lines", ["status"], unique=False, schema="finance"
    )
    op.create_index(
        "uq_card_lines_line_key", "card_lines", ["line_key"], unique=True, schema="finance"
    )
    op.create_table(
        "card_receipts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("line_id", sa.Uuid(), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("content_type", sa.String(length=32), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("added_by", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'application/pdf')",
            name=op.f("ck_card_receipts_content_type"),
        ),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_card_receipts_sha256")),
        sa.CheckConstraint(
            "size_bytes BETWEEN 1 AND 2097152 AND size_bytes = octet_length(content)",
            name=op.f("ck_card_receipts_size"),
        ),
        sa.ForeignKeyConstraint(
            ["added_by"],
            ["core.users.id"],
            name=op.f("fk_card_receipts_added_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["line_id"],
            ["finance.card_lines.id"],
            name=op.f("fk_card_receipts_line_id_card_lines"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_receipts")),
        sa.UniqueConstraint("line_id", name=op.f("uq_card_receipts_line_id")),
        schema="finance",
    )
    op.create_index(
        "ix_card_receipts_sha256", "card_receipts", ["sha256"], unique=False, schema="finance"
    )


def downgrade() -> None:
    op.drop_index("ix_card_receipts_sha256", table_name="card_receipts", schema="finance")
    op.drop_table("card_receipts", schema="finance")
    op.drop_index("uq_card_lines_line_key", table_name="card_lines", schema="finance")
    op.drop_index("ix_card_lines_status", table_name="card_lines", schema="finance")
    op.drop_index("ix_card_lines_statement_row", table_name="card_lines", schema="finance")
    op.drop_index(
        "ix_card_lines_merchant_coded",
        table_name="card_lines",
        schema="finance",
        postgresql_where=sa.text("account_code IS NOT NULL"),
    )
    op.drop_index(
        "ix_card_lines_export",
        table_name="card_lines",
        schema="finance",
        postgresql_where=sa.text("export_id IS NOT NULL"),
    )
    op.drop_table("card_lines", schema="finance")
    op.drop_index("ix_statements_month", table_name="statements", schema="finance")
    op.drop_table("statements", schema="finance")
    op.drop_table("column_maps", schema="finance")
    op.drop_index("ix_card_exports_month", table_name="card_exports", schema="finance")
    op.drop_table("card_exports", schema="finance")
    op.drop_table("accounts", schema="finance")
