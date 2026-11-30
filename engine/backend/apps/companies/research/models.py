"""One research's row, `companies.research_reports` (PLAN-V29 T3-1, choice 16).

A row is made when a research starts, as `running`, with its run. When the run ends it becomes
`done`, with the report (`report`, core's `CompanyReport` as JSON) and copies of its result, tier
and score for lists, or `failed`, with why in plain words (`error`). Nobody needs the page open:
the run engine fills it when the run ends (`service.run_finished`).

- **The company** is kept as it was asked for: the name and city, the website's domain and the
  HubSpot id when known, and the cleaned name and city the key uses (`keys.py`). A research that
  finds the website or a sure HubSpot match adds them when it ends, if that company's name is the
  one asked about (`keys.same_name`, PLAN-V29 T3-5).
- **The key** (`company_key`) is the HubSpot id when known, else the domain, else the name and
  city: `hubspot:301`, `domain:northwind.com.au` or `name:northwind|melbourne`.
- **The current report** of a company is its newest `done` one (`store.current`).
- **Money** is an exact decimal, to a millionth of a dollar: what the run cost. Times are UTC.
- **No email address and no phone number:** the project blanks them in every text it copies from
  its card (the Lead Finder's `card_report`, PLAN-V29 T3-5). A text may still name a person, as a
  public page did.
- `lead_id` is the Lead Finder's card, with no foreign key: Companies never depends on another
  project's tables.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import TextClause

import core.auth.models  # a report points at core.users
import core.runs.models  # noqa: F401  (and at core.runs)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "companies"
STATUSES: Final = ("running", "done", "failed")
STYLES: Final = ("standard", "deep")  # `assistant_research_style` when it started (choice 22)
KEY_CHARS: Final = 300
NAME_CHARS: Final = 300
CITY_CHARS: Final = 120
DOMAIN_CHARS: Final = 255
HUBSPOT_ID_CHARS: Final = 32
NAME_KEY_CHARS: Final = 200
CITY_KEY_CHARS: Final = 80
COST_PLACES: Final = 6  # US$ to a millionth


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now() -> TextClause:
    return text("now()")


class ResearchReport(Base):
    """One research of one company, and its report once the run ends (see the module text)."""

    __tablename__ = "research_reports"
    __table_args__ = (
        CheckConstraint(_in_list("status", STATUSES), name="status"),
        CheckConstraint(_in_list("style", STYLES), name="style"),
        CheckConstraint("btrim(company_key) <> ''", name="company_key"),
        # A finished report has its body, a failed one its words, a running one neither.
        CheckConstraint("(status = 'done') = (report IS NOT NULL)", name="report"),
        CheckConstraint("(status = 'failed') = (error IS NOT NULL)", name="error"),
        CheckConstraint("(status = 'running') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One report for each run: a repeated start, and the run's end, find the same row.
        Index(
            "ux_research_reports_run",
            "run_id",
            unique=True,
            postgresql_where=text("run_id IS NOT NULL"),
        ),
        # A company's reports by each kind of key (choice 16), newest first.
        Index(
            "ix_research_reports_hubspot",
            "hubspot_id",
            text("finished_at DESC"),
            postgresql_where=text("hubspot_id IS NOT NULL"),
        ),
        Index(
            "ix_research_reports_domain",
            "domain",
            text("finished_at DESC"),
            postgresql_where=text("domain IS NOT NULL"),
        ),
        Index("ix_research_reports_name", "name_key", "city_key", text("finished_at DESC")),
        # Every report, newest first (the Reports view), and a person's own.
        Index("ix_research_reports_created_at", text("created_at DESC")),
        Index("ix_research_reports_made_by", "made_by", text("created_at DESC")),
        {"schema": SCHEMA},
    )
    # Fetch server defaults (created_at) in the same statement, so async code never lazy-loads.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # hubspot:<id>, domain:<domain> or name:<name>|<city> (keys.company_key)
    company_key: Mapped[str] = mapped_column(String(KEY_CHARS))
    company_name: Mapped[str] = mapped_column(String(NAME_CHARS))  # as asked for
    city: Mapped[str | None] = mapped_column(String(CITY_CHARS))  # as asked for, or none
    domain: Mapped[str | None] = mapped_column(String(DOMAIN_CHARS))  # like northwind.com.au
    hubspot_id: Mapped[str | None] = mapped_column(String(HUBSPOT_ID_CHARS))
    name_key: Mapped[str] = mapped_column(String(NAME_KEY_CHARS))  # the cleaned name
    city_key: Mapped[str] = mapped_column(  # the cleaned city, or '' when none was given
        String(CITY_KEY_CHARS), server_default=""
    )
    status: Mapped[str] = mapped_column(String(16), server_default="running")
    style: Mapped[str] = mapped_column(String(16))
    # The run of one company. A run deleted later leaves its report.
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.runs.id", ondelete="SET NULL")
    )
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)  # the Lead Finder's card
    result: Mapped[str | None] = mapped_column(String(32))  # pass, director_review, watch, drop
    tier: Mapped[str | None] = mapped_column(String(16))  # A, B, C or discard
    score: Mapped[int | None] = mapped_column(Integer)
    # core's CompanyReport. None is SQL's NULL, never JSON's null, so the checks above hold.
    report: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    cost_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, COST_PLACES), default=Decimal("0"), server_default="0"
    )
    error: Mapped[str | None] = mapped_column(Text)  # plain words, for a failed report
    # Who started it. With sign-in off nobody is signed in, so there is no user.
    made_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
