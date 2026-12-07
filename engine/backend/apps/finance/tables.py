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

Card coding's tables (PLAN-V35 T3-1) join this file next.
"""

import uuid
from datetime import date, datetime
from typing import Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    Uuid,
    text,
)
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

# The longest text each column takes. The API checks the same numbers.
LIMITS: Final = {
    "category.key": 40,
    "category.name": 80,
    "claim.what_for": 200,
    "claim.job_id": 64,
    "claim.job_label": 300,
    "claim.note": 2000,
    "claim.send_back_note": 1000,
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
