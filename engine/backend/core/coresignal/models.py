"""Core Signal's tables (PLAN-V30 T1-2, T2-3 and T2-5), in the `core` schema, since the Lead
Finder, My accounts, Today and the dashboards all read them.

- `core.coresignal_calls`: every request to Core Signal, free or paid: when, why (the purpose),
  what kind, its answer, the credits it was charged, the credits Core Signal said were left, the
  error's title in our own words, how long it took, and the run that asked. A paid call is
  written down before it is sent (`ms` empty while it is going), so the month's budget counts it.
- `core.company_growth`: one snapshot of a company's numbers each month (PLAN-V30 choice 15),
  by its website's domain and the Melbourne month, so the trend keeps building. The headline
  numbers are columns; the whole kept record (the 3-year lines, the executives' job titles and
  days, the offices, the funding rounds) is `record`, as `core.coresignal.record.GrowthRecord`
  writes it.
- `core.coresignal_changes`: what changed at a company, from two places (PLAN-V30 T2-3 and T2-5):
  Core Signal's change alerts, saved as they come (`source` alerts), and the monthly tracking's
  comparisons that found a big move (`source` tracking). Each row has the company (its website's
  domain, Core Signal's id, its HubSpot id, or the project whose tick opens it, with its name and
  page), which fields changed, the numbers we keep, and its big moves (`moves`, as
  core/coresignal/moves.py writes them), which make "Jump on this now" in My accounts, a line in
  Today and an item in the Overview. Migration 0038 added the company's parts and the moves.

Company numbers only. Never a person's name or profile, an email address or a phone number.
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    text,
)
from sqlalchemy import Uuid as SaUuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from core.coresignal.ledger import CALL_KINDS, PURPOSES
from core.db.base import CORE_SCHEMA, Base


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class CoreSignalCall(Base):
    __tablename__ = "coresignal_calls"
    __table_args__ = (
        CheckConstraint(_in_list("purpose", PURPOSES), name="purpose"),
        CheckConstraint(_in_list("kind", CALL_KINDS), name="kind"),
        CheckConstraint("status IS NULL OR status BETWEEN 100 AND 599", name="status"),
        CheckConstraint("credits >= 0", name="credits"),
        CheckConstraint("credits_left IS NULL OR credits_left >= 0", name="credits_left"),
        CheckConstraint("ms IS NULL OR ms >= 0", name="ms"),
        # A month's calls and credits, and the newest answer with a balance.
        Index("ix_coresignal_calls_at", "at"),
        # A run's calls.
        Index("ix_coresignal_calls_run_id", "run_id", postgresql_where=text("run_id IS NOT NULL")),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    purpose: Mapped[str] = mapped_column(String(12))
    kind: Mapped[str] = mapped_column(String(12))
    # Core Signal's HTTP status. Empty: no answer (a timeout or no connection), or still going.
    status: Mapped[int | None] = mapped_column(SmallInteger)
    # Charged: the price for a 200 and for a timeout (it may have been), else 0. A paid call
    # still going counts its price.
    credits: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    credits_left: Mapped[int | None] = mapped_column(Integer)  # x-credits-remaining, if sent
    error: Mapped[str | None] = mapped_column(String(200))  # the error's title, in our words
    run_id: Mapped[uuid.UUID | None] = mapped_column(SaUuid)  # a soft link to core.runs
    ms: Mapped[int | None] = mapped_column(Integer)  # how long it took. Empty while going


class CompanyGrowth(Base):
    __tablename__ = "company_growth"
    __table_args__ = (
        CheckConstraint(_in_list("purpose", PURPOSES), name="purpose"),
        CheckConstraint("extract(day from month) = 1", name="month"),
        CheckConstraint(
            "(headcount IS NULL OR headcount >= 0) AND (headcount_12m_ago IS NULL OR "
            "headcount_12m_ago >= 0) AND (headcount_au IS NULL OR headcount_au >= 0) AND "
            "(open_jobs IS NULL OR open_jobs >= 0)",
            name="counts",
        ),
        # A HubSpot company's newest snapshot (call prep, My accounts).
        Index(
            "ix_company_growth_hubspot_company_id",
            "hubspot_company_id",
            postgresql_where=text("hubspot_company_id IS NOT NULL"),
        ),
        # A change alert's company (T2-5).
        Index(
            "ix_company_growth_coresignal_id",
            "coresignal_id",
            postgresql_where=text("coresignal_id IS NOT NULL"),
        ),
        {"schema": CORE_SCHEMA},
    )

    domain: Mapped[str] = mapped_column(String(100), primary_key=True)  # like northwind.com.au
    month: Mapped[date] = mapped_column(Date, primary_key=True)  # the Melbourne month's 1st day
    coresignal_id: Mapped[int | None] = mapped_column(BigInteger)
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))  # a soft link
    name: Mapped[str | None] = mapped_column(String(200))  # the company's, as Core Signal has it
    headcount: Mapped[int | None] = mapped_column(Integer)
    headcount_12m_ago: Mapped[int | None] = mapped_column(Integer)
    headcount_au: Mapped[int | None] = mapped_column(Integer)
    open_jobs: Mapped[int | None] = mapped_column(Integer)
    record: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    purpose: Mapped[str] = mapped_column(String(12))
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


# Where a change came from: a change alert, or the monthly tracking's comparison (PLAN-V30).
CHANGE_SOURCES = ("alerts", "tracking")


class CoreSignalChange(Base):
    __tablename__ = "coresignal_changes"
    __table_args__ = (
        CheckConstraint(_in_list("source", CHANGE_SOURCES), name="source"),
        CheckConstraint("jsonb_typeof(moves) = 'array'", name="moves"),
        Index("ix_coresignal_changes_coresignal_id", "coresignal_id"),
        # The alerts not handled yet, oldest first.
        Index(
            "ix_coresignal_changes_waiting",
            "received_at",
            postgresql_where=text("handled_at IS NULL"),
        ),
        # The newest big moves (the Overview's "Needs you today", Today, My accounts).
        Index(
            "ix_coresignal_changes_moves",
            "received_at",
            postgresql_where=text("moves <> '[]'::jsonb"),
        ),
        # A company's changes, by its website or its HubSpot id.
        Index(
            "ix_coresignal_changes_domain", "domain", postgresql_where=text("domain IS NOT NULL")
        ),
        Index(
            "ix_coresignal_changes_hubspot_company_id",
            "hubspot_company_id",
            postgresql_where=text("hubspot_company_id IS NOT NULL"),
        ),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    coresignal_id: Mapped[int | None] = mapped_column(BigInteger)  # the company, as the alert says
    domain: Mapped[str | None] = mapped_column(String(100))  # its website, once known
    # The fields that changed, like ["employees_count", "key_executive_arrivals"].
    changed: Mapped[list[str]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    # What changed, in our own shape: company numbers only, never a person.
    numbers: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    handled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(300))  # what it meant, in plain words
    # Migration 0038 (PLAN-V30 T2-3 and T2-5):
    source: Mapped[str] = mapped_column(String(12), server_default=text("'alerts'"))
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))  # a soft link
    # The project whose tick opens the company, like lead_finder; empty for a HubSpot company.
    app: Mapped[str | None] = mapped_column(String(32))
    name: Mapped[str | None] = mapped_column(String(200))  # the company's, for the line
    link: Mapped[str | None] = mapped_column(String(200))  # its page, like /leads/<id>
    # Its big moves (core/coresignal/moves.py `Move`s, as JSON). Empty: no big move.
    moves: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
