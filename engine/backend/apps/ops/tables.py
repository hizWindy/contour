"""Ops' own tables, in the ops schema (PLAN-V35 T4-1, choices 27 to 30).

`ops.jobs` keeps one fit-out after its deal is won: the client (the HubSpot company's id as our
copy keeps it, with its name saved on the job, so the job still reads right if the copy changes),
the deal (HubSpot's deal id: one deal makes one job, deleted or not), the site, the project
manager (an account), the stage, the dates, the budget and what is spent (whole cents), how much
is done (0 to 100), a note, and where it came from: a won deal (`deal`), a person (`hand`) or the
old tool's file (`csv`). Deleting marks it (`deleted_at`) and keeps the row, so a deleted job's
deal never comes back as a new job. `version` goes up by one at every change, so an edit made
from an old copy is refused instead of undoing someone else's.

`handed_over_on` is the Melbourne day the job moved to Done. Only a Done job has one, and one
loaded as Done from the old tool may have none.

`ops.variations` keeps each change the client must approve: what it is, its amount in cents (a
credit is below zero), the day it was sent, and whether it is waiting, approved or declined, with
the day it was decided.

`ops.job_changes` is the history: who changed what and when, with the value before and after as
text. It keeps the stage's moves (choice 30), and the handover dates, the budget and the project
manager too, since "late" and "over budget" rest on them.

`ops.csv_layouts` remembers which column of the old tool's file is which, by the file's header
(its hash), so a second file with the same header loads in one step.

No table points at another project's tables. No contact email or phone is kept.
"""

import uuid
from datetime import date, datetime
from typing import Any, Final

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

import core.auth.models  # noqa: F401  (a job points at core.users)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "ops"
# In the order a job moves through them (choice 27).
STAGES: Final = ("design_approvals", "ordering", "on_site", "handover", "done")
SOURCES: Final = ("deal", "hand", "csv")
VARIATION_STATUSES: Final = ("waiting", "approved", "declined")
# What the history keeps (choice 30, and what "late" and "over budget" rest on).
CHANGE_FIELDS: Final = (
    "created",
    "stage",
    "agreed_handover",
    "expected_handover",
    "budget_cents",
    "manager",
    "deleted",
    "restored",
)

NAME_MAX: Final = 300
SITE_MAX: Final = 500
NOTE_MAX: Final = 4_000
DESCRIPTION_MAX: Final = 1_000
# A$1 billion in cents: far above any fit-out, and far inside a bigint.
CENTS_MAX: Final = 100_000_000_000

_USERS: Final = f"{CORE_SCHEMA}.users.id"
_NOW: Final = text("now()")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _person() -> Mapped[uuid.UUID | None]:
    """An account, kept as empty when the account is deleted."""
    return mapped_column(Uuid, ForeignKey(_USERS, ondelete="SET NULL"))


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint(_in_list("stage", STAGES), name="stage"),
        CheckConstraint(_in_list("source", SOURCES), name="source"),
        CheckConstraint(
            f"client_name = btrim(client_name) AND char_length(client_name) BETWEEN 1 AND "
            f"{NAME_MAX}",
            name="client_name",
        ),
        CheckConstraint(f"char_length(site_address) <= {SITE_MAX}", name="site_address"),
        CheckConstraint(f"char_length(note) <= {NOTE_MAX}", name="note"),
        CheckConstraint(
            f"budget_cents IS NULL OR budget_cents BETWEEN 0 AND {CENTS_MAX}", name="budget_cents"
        ),
        CheckConstraint(f"spent_cents BETWEEN 0 AND {CENTS_MAX}", name="spent_cents"),
        CheckConstraint("percent_done BETWEEN 0 AND 100", name="percent_done"),
        CheckConstraint("version >= 1", name="version"),
        # A job from a deal names its deal.
        CheckConstraint("source <> 'deal' OR hubspot_deal_id IS NOT NULL", name="deal_source"),
        # Only a Done job was handed over.
        CheckConstraint("handed_over_on IS NULL OR stage = 'done'", name="handed_over"),
        # A handover can't be before the start.
        CheckConstraint(
            "start_on IS NULL OR agreed_handover IS NULL OR agreed_handover >= start_on",
            name="agreed_after_start",
        ),
        CheckConstraint(
            "start_on IS NULL OR expected_handover IS NULL OR expected_handover >= start_on",
            name="expected_after_start",
        ),
        # Deleted: when and (where known) by whom, or neither.
        CheckConstraint("deleted_by IS NULL OR deleted_at IS NOT NULL", name="deleted"),
        # One deal makes one job, deleted or not: a deleted job's deal doesn't come back.
        Index(
            "uq_jobs_hubspot_deal_id",
            "hubspot_deal_id",
            unique=True,
            postgresql_where=text("hubspot_deal_id IS NOT NULL"),
        ),
        # The old tool's file never loads the same job (client and site) twice.
        Index(
            "uq_jobs_csv_client_site",
            text("lower(client_name)"),
            text("lower(btrim(site_address))"),
            unique=True,
            postgresql_where=text("source = 'csv'"),
        ),
        Index("ix_jobs_stage", "stage"),
        Index("ix_jobs_manager_id", "manager_id"),
        Index("ix_jobs_hubspot_company_id", "hubspot_company_id"),
        Index("ix_jobs_created_at", "created_at"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    client_name: Mapped[str] = mapped_column(String(NAME_MAX))
    # The HubSpot company's id as our copy keeps it. No foreign key: the job outlives the copy.
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(32))
    deal_name: Mapped[str | None] = mapped_column(String(NAME_MAX))
    site_address: Mapped[str] = mapped_column(Text, default="", server_default=text("''"))
    manager_id: Mapped[uuid.UUID | None] = _person()  # the project manager
    stage: Mapped[str] = mapped_column(String(24), default=STAGES[0])
    start_on: Mapped[date | None] = mapped_column(Date)
    agreed_handover: Mapped[date | None] = mapped_column(Date)
    expected_handover: Mapped[date | None] = mapped_column(Date)
    handed_over_on: Mapped[date | None] = mapped_column(Date)
    budget_cents: Mapped[int | None] = mapped_column(BigInteger)  # None: not known yet
    spent_cents: Mapped[int] = mapped_column(BigInteger, default=0, server_default=text("0"))
    percent_done: Mapped[int] = mapped_column(SmallInteger, default=0, server_default=text("0"))
    note: Mapped[str] = mapped_column(Text, default="", server_default=text("''"))
    source: Mapped[str] = mapped_column(String(16))
    version: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"))
    created_by: Mapped[uuid.UUID | None] = _person()  # None: the daily job, or sign-in is off
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = _person()


class Variation(Base):
    __tablename__ = "variations"
    __table_args__ = (
        CheckConstraint(_in_list("status", VARIATION_STATUSES), name="status"),
        CheckConstraint(
            f"description = btrim(description) AND char_length(description) BETWEEN 1 AND "
            f"{DESCRIPTION_MAX}",
            name="description",
        ),
        CheckConstraint(f"amount_cents BETWEEN -{CENTS_MAX} AND {CENTS_MAX}", name="amount_cents"),
        # Waiting has no decision day; approved and declined have one.
        CheckConstraint("(status = 'waiting') = (decided_on IS NULL)", name="decided"),
        CheckConstraint("decided_on IS NULL OR decided_on >= sent_on", name="decided_after_sent"),
        Index("ix_variations_job_id", "job_id"),
        Index("ix_variations_status_sent_on", "status", "sent_on"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.jobs.id", ondelete="CASCADE")
    )
    description: Mapped[str] = mapped_column(Text)
    amount_cents: Mapped[int] = mapped_column(BigInteger)  # below zero: a credit
    sent_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16), default="waiting")
    decided_on: Mapped[date | None] = mapped_column(Date)
    created_by: Mapped[uuid.UUID | None] = _person()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class JobChange(Base):
    __tablename__ = "job_changes"
    __table_args__ = (
        CheckConstraint(_in_list("field", CHANGE_FIELDS), name="field"),
        # A stage's move names the stage it left and the one it reached. (An empty value would
        # slip past a plain IN list: a check passes on "unknown".)
        CheckConstraint(
            "field <> 'stage' OR (from_value IS NOT NULL AND to_value IS NOT NULL AND "
            + _in_list("from_value", STAGES)
            + " AND "
            + _in_list("to_value", STAGES)
            + " AND from_value <> to_value)",
            name="stage_values",
        ),
        Index("ix_job_changes_job_id_changed_at", "job_id", "changed_at"),
        Index("ix_job_changes_changed_by", "changed_by"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.jobs.id", ondelete="CASCADE")
    )
    changed_by: Mapped[uuid.UUID | None] = _person()  # None: the daily job, or sign-in is off
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
    field: Mapped[str] = mapped_column(String(32))
    from_value: Mapped[str | None] = mapped_column(Text)  # the value before, as text
    to_value: Mapped[str | None] = mapped_column(Text)  # the value after, as text


class CsvLayout(Base):
    __tablename__ = "csv_layouts"
    __table_args__ = (
        CheckConstraint("header_hash ~ '^[0-9a-f]{64}$'", name="header_hash"),
        {"schema": SCHEMA},
    )

    # sha256 of the file's header row, tidied: the same header finds the same choice.
    header_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    # Which column is which: {"client": "Customer", "site": "Address", ...}, by header name.
    columns: Mapped[dict[str, Any]] = mapped_column(JSONB)
    saved_by: Mapped[uuid.UUID | None] = _person()
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
