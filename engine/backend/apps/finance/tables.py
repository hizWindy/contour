"""Finance's tables, in the `finance` schema (PLAN-V35 T2-1).

`finance.categories` keeps what a claim can be for, like "Travel and parking" (choice 13). The
migration puts the first eight in. An admin renames one or switches it off in Admin's Data tab; a
category that claims use is never deleted.

`finance.claims` keeps each claim: who it is for, the day of the spend, what it was for, its
category, the client job it belongs to, the amount and the GST in whole cents, a note, and where
it stands.

- **Money is whole cents** (integers), so A$84.50 is 8450. The amount includes GST, and the GST is
  between 0 and the amount.
- **The client job** (choice 14) is a kind (`ops_job`, `hubspot_company` or `none`), the job's or
  company's id as plain text, and its name as it was when the claim was sent. There is no foreign
  key: an Ops job lives in another project's schema, and a claim keeps its label even if the job or
  the company goes.
- **The steps** (`status`, choice 15): `sent`, then `approved`, then `paid`; or `sent_back` with a
  note, which an edit sends again; or `withdrawn` by its person. The checks keep impossible rows
  out: an approved or paid claim says who decided and when, a sent-back claim has its note, a paid
  claim has its pay date, who marked it paid and when, and a claim that is only sent has no
  decision yet. The pay date is never before the day of the spend.
- **A soft delete** (`deleted_at`): a deleted claim stays in the table and every read leaves it
  out. Nothing deletes one yet.
- **Who:** the person, who decided and who marked it paid point at `core.users`. An account with a
  claim can't be deleted (it is switched off instead), so the pay run never loses a name.

`finance.receipts` keeps a claim's receipt in a table of its own, so listing claims never loads a
file: the bytes, the type (JPEG, PNG or PDF, read from the file's first bytes), the size (2 MB at
most) and the SHA-256 of the bytes, indexed, to spot the same receipt on two claims later. One
receipt a claim; it goes when its claim's row does.

**Card coding** (PLAN-V35 T3-1, choices 20 to 25) has six tables.

- `finance.accounts`: Contour's account list (the chart of accounts), loaded from a file exported
  from Xero or MYOB. An account is never deleted, because card lines point at it: a load that no
  longer has it switches it off.
- `finance.column_maps`: which column of a bank's file is the date, the description, the amount
  and the card holder, and whether a spend is written above or below zero there. Kept by the
  header's hash, so next month's file loads in one step (choice 20).
- `finance.statements`: one loaded card statement file: its month (the month's first day), a
  label, how many lines it brought, who loaded it and when, when it was last exported and in which
  layout, and where Claude's suggestions stand (running, ready or failed, with one plain line).
  The file itself is never kept, only its lines (choice 21).
- `finance.card_lines`: one line of a statement. The day, the description, the amount in whole
  cents (**a spend is above zero, a refund below**), and the card holder as the last 4 digits of
  a card or a name. Anything that looks like a card number keeps its last 4 digits only. A
  suggestion (`sure` with a code, or `question` with two answer codes) from Claude (`ai`) or from
  code's own rule (`rule`: the same merchant was coded before). The account it is coded to, who
  coded it and when, a note, and its step: `to_code`, `coded`, `exported`. `line_key` is unique,
  so the same line never loads twice. `version` goes up with every change, so a change made from
  an old copy is refused.
- `finance.card_exports`: one export of a month's coded lines, in Xero's or MYOB's layout. Its
  lines point at it, so the same export always gives the same file.
- `finance.card_receipts`: a card line's receipt, the file itself, like a claim's.

Card coding's people columns (`loaded_by`, `coded_by` and the rest) go empty when the account is
deleted: who coded a line is a note, not a debt.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

import core.auth.models  # noqa: F401  (a claim points at core.users)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "finance"

CLAIM_STATUSES: Final = ("sent", "approved", "paid", "sent_back", "withdrawn")
JOB_KINDS: Final = ("ops_job", "hubspot_company", "none")
RECEIPT_TYPES: Final = ("image/jpeg", "image/png", "application/pdf")
RECEIPT_MAX_BYTES: Final = 2 * 1024 * 1024  # 2 MB (choice 8)

CATEGORY_KEY_PATTERN: Final = "^[a-z][a-z0-9_]{1,39}$"
SHA256_PATTERN: Final = "^[0-9a-f]{64}$"

# Card coding (PLAN-V35 T3-1).
CARD_LINE_STATUSES: Final = ("to_code", "coded", "exported")
CARD_SUGGESTIONS: Final = ("sure", "question")
CARD_SUGGESTED_BY: Final = ("ai", "rule")
CARD_EXPORT_FORMATS: Final = ("xero", "myob")
CARD_SUGGEST_STATES: Final = ("running", "ready", "failed")
CARD_SPEND_SIGNS: Final = ("positive", "negative")
CARD_CENTS_MAX: Final = 100_000_000  # A$1 million: the most one card line can be for

# The longest text each column takes. The API checks the same numbers.
LIMITS: Final = {
    "category.key": 40,
    "category.name": 80,
    "claim.what_for": 200,
    "claim.job_id": 64,
    "claim.job_label": 300,
    "claim.note": 2000,
    "claim.send_back_note": 1000,
    "account.code": 20,
    "account.name": 150,
    "account.kind": 60,
    "statement.label": 120,
    "statement.suggest_note": 400,
    "line.description": 300,
    "line.card_holder": 80,
    "line.merchant_key": 120,
    "line.question": 240,
    "line.note": 1000,
}


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class Category(Base):
    """What a claim can be for (choice 13), like "Travel and parking"."""

    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint(f"key ~ '{CATEGORY_KEY_PATTERN}'", name="key"),
        CheckConstraint("btrim(name) <> ''", name="name"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    key: Mapped[str] = mapped_column(String(LIMITS["category.key"]), primary_key=True)
    name: Mapped[str] = mapped_column(String(LIMITS["category.name"]), unique=True)
    position: Mapped[int] = mapped_column(Integer, server_default=text("0"))  # its place in lists
    # Off: it can't be picked for a new claim. Claims that have it keep it.
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class Claim(Base):
    """One claim (see the module text)."""

    __tablename__ = "claims"
    __table_args__ = (
        CheckConstraint(_in_list("status", CLAIM_STATUSES), name="status"),
        CheckConstraint(_in_list("job_kind", JOB_KINDS), name="job_kind"),
        CheckConstraint("btrim(what_for) <> ''", name="what_for"),
        CheckConstraint("amount_cents > 0", name="amount"),
        CheckConstraint("gst_cents >= 0 AND gst_cents <= amount_cents", name="gst"),
        # A job is a kind with its id and its label, or none of the three.
        CheckConstraint(
            "(job_kind = 'none') = (job_id IS NULL) AND (job_kind = 'none') = (job_label IS NULL)",
            name="job",
        ),
        # A claim that is only sent has no decision yet; one approved, paid or sent back says who
        # decided and when.
        CheckConstraint(
            "status <> 'sent' OR (decided_by IS NULL AND decided_at IS NULL)", name="sent"
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'paid', 'sent_back') "
            "OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)",
            name="decided",
        ),
        CheckConstraint(
            "status <> 'sent_back' OR btrim(coalesce(send_back_note, '')) <> ''",
            name="sent_back",
        ),
        # Paid: the pay date, who marked it and when, all three or none; and only a paid claim.
        CheckConstraint(
            "(status = 'paid') = (paid_on IS NOT NULL) "
            "AND (paid_on IS NULL) = (paid_by IS NULL) "
            "AND (paid_on IS NULL) = (paid_at IS NULL)",
            name="paid",
        ),
        CheckConstraint("paid_on IS NULL OR paid_on >= spent_on", name="paid_on"),
        # My claims, the newest first.
        Index(
            "ix_claims_person_sent_at",
            "person_id",
            text("sent_at DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # The approver's list: by step, the longest wait first.
        Index(
            "ix_claims_status_sent_at",
            "status",
            "sent_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # What was paid in a month, for the Claims report.
        Index(
            "ix_claims_paid_on",
            "paid_on",
            postgresql_where=text("paid_on IS NOT NULL AND deleted_at IS NULL"),
        ),
        {"schema": SCHEMA},
    )
    # Fetch server defaults (created_at) in the same statement, so async code never lazy-loads.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    person_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="RESTRICT")
    )
    spent_on: Mapped[date] = mapped_column(Date)  # the day on the receipt
    what_for: Mapped[str] = mapped_column(String(LIMITS["claim.what_for"]))  # the shop, or what
    category: Mapped[str] = mapped_column(
        String(LIMITS["category.key"]),
        ForeignKey(f"{SCHEMA}.categories.key", ondelete="RESTRICT", onupdate="CASCADE"),
    )
    job_kind: Mapped[str] = mapped_column(String(20), server_default="none")
    job_id: Mapped[str | None] = mapped_column(String(LIMITS["claim.job_id"]))
    job_label: Mapped[str | None] = mapped_column(String(LIMITS["claim.job_label"]))
    amount_cents: Mapped[int] = mapped_column(Integer)  # what was paid, GST included
    gst_cents: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12), server_default="sent")
    # When it was last sent: the first time, or again after it was sent back and fixed.
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Who approved it or sent it back, and when. None while it is only sent.
    decided_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="RESTRICT")
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # What needs fixing. It stays after the claim is sent again, so the approver sees what was
    # asked.
    send_back_note: Mapped[str | None] = mapped_column(Text)
    paid_on: Mapped[date | None] = mapped_column(Date)  # the pay date, a Melbourne day
    paid_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="RESTRICT")
    )
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # when it was marked
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class Receipt(Base):
    """A claim's receipt: the file itself (see the module text). Private (choice 18)."""

    __tablename__ = "receipts"
    __table_args__ = (
        CheckConstraint(_in_list("content_type", RECEIPT_TYPES), name="content_type"),
        CheckConstraint(
            f"size_bytes BETWEEN 1 AND {RECEIPT_MAX_BYTES} AND size_bytes = octet_length(content)",
            name="size",
        ),
        CheckConstraint(f"sha256 ~ '{SHA256_PATTERN}'", name="sha256"),
        # The same file on two claims has the same hash.
        Index("ix_receipts_sha256", "sha256"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    claim_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.claims.id", ondelete="CASCADE"), unique=True
    )
    # Deferred: reading a receipt's row never loads the file unless the code asks for it.
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    content_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


# --- Card coding (PLAN-V35 T3-1) -----------------------------------------------------------------

_USER: Final = f"{CORE_SCHEMA}.users.id"
_ACCOUNT: Final = f"{SCHEMA}.accounts.code"


def _account_fk() -> ForeignKey:
    """A line points at an account by its code. An account is never deleted (it is switched
    off), and a code that changes carries its lines with it."""
    return ForeignKey(_ACCOUNT, ondelete="RESTRICT", onupdate="CASCADE")


class CardAccount(Base):
    """One account of Contour's account list, like "6-1200 Travel" (choice 22)."""

    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint("code <> '' AND code = btrim(code)", name="code"),
        CheckConstraint("btrim(name) <> ''", name="name"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    code: Mapped[str] = mapped_column(String(LIMITS["account.code"]), primary_key=True)
    name: Mapped[str] = mapped_column(String(LIMITS["account.name"]))
    # What kind of account the file says it is, like "Expense". Empty when the file has none.
    kind: Mapped[str | None] = mapped_column(String(LIMITS["account.kind"]))
    # Off: it can't be picked for a line, and Claude never gets it. Lines that have it keep it.
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class CardColumnMap(Base):
    """Which column of a bank's file is which, kept by the header's hash (choice 20)."""

    __tablename__ = "column_maps"
    __table_args__ = (
        CheckConstraint(f"header_hash ~ '{SHA256_PATTERN}'", name="header_hash"),
        CheckConstraint(_in_list("spend_sign", CARD_SPEND_SIGNS), name="spend_sign"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    header_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    # {"date": "Date", "description": "Narrative", "amount": "Amount", "card_holder": "Card"}
    columns: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # How this bank writes a spend: above zero (`positive`) or below (`negative`).
    spend_sign: Mapped[str] = mapped_column(String(8))
    saved_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey(_USER, ondelete="SET NULL"))
    saved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class CardStatement(Base):
    """One loaded card statement file (see the module text). The file itself is never kept."""

    __tablename__ = "statements"
    __table_args__ = (
        CheckConstraint("month = date_trunc('month', month)::date", name="month"),
        CheckConstraint("btrim(label) <> ''", name="label"),
        CheckConstraint("line_count >= 0", name="line_count"),
        CheckConstraint(
            "export_format IS NULL OR " + _in_list("export_format", CARD_EXPORT_FORMATS),
            name="export_format",
        ),
        CheckConstraint("(exported_at IS NULL) = (export_format IS NULL)", name="exported"),
        CheckConstraint(
            "suggest_status IS NULL OR " + _in_list("suggest_status", CARD_SUGGEST_STATES),
            name="suggest_status",
        ),
        CheckConstraint("suggest_cost_usd >= 0", name="suggest_cost"),
        Index("ix_statements_month", "month"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    month: Mapped[date] = mapped_column(Date)  # the statement's month, as its first day
    label: Mapped[str] = mapped_column(String(LIMITS["statement.label"]))
    line_count: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    loaded_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(_USER, ondelete="SET NULL")
    )
    loaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # The last export that took lines of this statement. Whether the statement is done is read
    # from its lines, never from these two.
    exported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    export_format: Mapped[str | None] = mapped_column(String(8))
    # Claude's suggestions for this statement: None (never asked), running, ready or failed. One
    # guarded statement moves it to running, so two clicks ask Claude once.
    suggest_status: Mapped[str | None] = mapped_column(String(8))
    suggest_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(_USER, ondelete="SET NULL")
    )
    suggest_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suggest_finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suggest_note: Mapped[str | None] = mapped_column(Text)  # one plain line for a person
    suggest_cost_usd: Mapped[Decimal] = mapped_column(Numeric(10, 6), server_default=text("0"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class CardExport(Base):
    """One export of a month's coded lines (choice 24). Its lines point at it."""

    __tablename__ = "card_exports"
    __table_args__ = (
        CheckConstraint("month = date_trunc('month', month)::date", name="month"),
        CheckConstraint(_in_list("format", CARD_EXPORT_FORMATS), name="format"),
        CheckConstraint("line_count > 0", name="line_count"),
        Index("ix_card_exports_month", "month"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    month: Mapped[date] = mapped_column(Date)
    format: Mapped[str] = mapped_column(String(8))
    line_count: Mapped[int] = mapped_column(Integer)
    total_cents: Mapped[int] = mapped_column(BigInteger)  # spends less refunds, in whole cents
    made_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey(_USER, ondelete="SET NULL"))
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class CardLine(Base):
    """One line of a card statement (see the module text)."""

    __tablename__ = "card_lines"
    __table_args__ = (
        CheckConstraint(_in_list("status", CARD_LINE_STATUSES), name="status"),
        CheckConstraint("row >= 1", name="row"),
        CheckConstraint("btrim(description) <> ''", name="description"),
        CheckConstraint(
            f"amount_cents <> 0 AND amount_cents BETWEEN -{CARD_CENTS_MAX} AND {CARD_CENTS_MAX}",
            name="amount",
        ),
        CheckConstraint(f"line_key ~ '{SHA256_PATTERN}'", name="line_key"),
        CheckConstraint("version >= 1", name="version"),
        # A suggestion is sure with a code, or a question with two different answer codes.
        CheckConstraint(
            "suggestion IS NULL OR " + _in_list("suggestion", CARD_SUGGESTIONS), name="suggestion"
        ),
        CheckConstraint(
            "suggested_by IS NULL OR " + _in_list("suggested_by", CARD_SUGGESTED_BY),
            name="suggested_by",
        ),
        CheckConstraint(
            "(suggestion IS NULL) = (suggested_by IS NULL) "
            "AND (suggestion IS NOT DISTINCT FROM 'sure') = (suggested_code IS NOT NULL)",
            name="sure",
        ),
        CheckConstraint(
            "(suggestion IS NOT DISTINCT FROM 'question') = (question IS NOT NULL) "
            "AND (question IS NULL) = (answer_a_code IS NULL) "
            "AND (question IS NULL) = (answer_b_code IS NULL) "
            "AND (question IS NULL OR answer_a_code <> answer_b_code)",
            name="question",
        ),
        # A line still to code has no account; a coded or exported one says which and when.
        CheckConstraint(
            "(status = 'to_code') = (account_code IS NULL) "
            "AND (account_code IS NULL) = (coded_at IS NULL)",
            name="coded",
        ),
        CheckConstraint("(status = 'exported') = (export_id IS NOT NULL)", name="exported"),
        # The same line (day, amount, description, and which one of its twins) loads once.
        Index("uq_card_lines_line_key", "line_key", unique=True),
        Index("ix_card_lines_statement_row", "statement_id", "row"),
        Index("ix_card_lines_status", "status"),
        # Code's own suggestion: the last code this merchant got.
        Index(
            "ix_card_lines_merchant_coded",
            "merchant_key",
            text("coded_at DESC"),
            postgresql_where=text("account_code IS NOT NULL"),
        ),
        Index(
            "ix_card_lines_export",
            "export_id",
            postgresql_where=text("export_id IS NOT NULL"),
        ),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    statement_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.statements.id", ondelete="CASCADE")
    )
    row: Mapped[int] = mapped_column(Integer)  # its row in the file, the header being row 1
    spent_on: Mapped[date] = mapped_column(Date)
    description: Mapped[str] = mapped_column(String(LIMITS["line.description"]))
    amount_cents: Mapped[int] = mapped_column(Integer)  # a spend above zero, a refund below
    # The last 4 digits of the card ("**** 1234") or a name. Never sent to Claude.
    card_holder: Mapped[str | None] = mapped_column(String(LIMITS["line.card_holder"]))
    # The description without its digits and marks, in lower case: "uber trip sydney".
    merchant_key: Mapped[str] = mapped_column(String(LIMITS["line.merchant_key"]))
    line_key: Mapped[str] = mapped_column(String(64))
    suggestion: Mapped[str | None] = mapped_column(String(8))
    suggested_by: Mapped[str | None] = mapped_column(String(4))
    suggested_code: Mapped[str | None] = mapped_column(
        String(LIMITS["account.code"]), _account_fk()
    )
    question: Mapped[str | None] = mapped_column(String(LIMITS["line.question"]))
    answer_a_code: Mapped[str | None] = mapped_column(String(LIMITS["account.code"]), _account_fk())
    answer_b_code: Mapped[str | None] = mapped_column(String(LIMITS["account.code"]), _account_fk())
    account_code: Mapped[str | None] = mapped_column(String(LIMITS["account.code"]), _account_fk())
    coded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey(_USER, ondelete="SET NULL"))
    coded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(8), server_default="to_code")
    export_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.card_exports.id", ondelete="RESTRICT")
    )
    version: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class CardReceipt(Base):
    """A card line's receipt: the file itself, checked like a claim's (`files.py`)."""

    __tablename__ = "card_receipts"
    __table_args__ = (
        CheckConstraint(_in_list("content_type", RECEIPT_TYPES), name="content_type"),
        CheckConstraint(
            f"size_bytes BETWEEN 1 AND {RECEIPT_MAX_BYTES} AND size_bytes = octet_length(content)",
            name="size",
        ),
        CheckConstraint(f"sha256 ~ '{SHA256_PATTERN}'", name="sha256"),
        Index("ix_card_receipts_sha256", "sha256"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    line_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.card_lines.id", ondelete="CASCADE"), unique=True
    )
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    content_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    added_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey(_USER, ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
