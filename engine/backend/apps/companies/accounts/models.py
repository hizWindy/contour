"""My accounts' tables (PLAN-V29 T4-1, choices 23 to 26 and 28).

- `companies.account_scans`: one row a month (Melbourne months), the scan as a whole. It is
  `running`, then `done`; `stopped` when the backend stopped under it, or `failed`, each with why
  in plain words. It keeps how far the news pass got (`news`), which HubSpot owners it covers,
  how many companies and picks, and what the month's news checks cost (an exact decimal), under
  which cap.
- `companies.account_news`: one row a month for each HubSpot company the news pass checked, with
  what it found (each item with its kind, its words, its day, its link and whether it is strong)
  and what the check cost. A second start in the same month reuses it, so a company is paid for
  once a month. One whose answer didn't fit its form, twice, is kept as unknown (`answered`
  false), and the next start asks it again.
- `companies.account_picks`: each HubSpot owner's companies most worth a call that month, ranked,
  each with its score, "Jump on this now" and its reasons, each reason with its source and link.
  They are kept by the owner's HubSpot id, so two accounts linked to one HubSpot user share one
  list. The company's name is kept as it was, for a company that leaves our copy.

No email address and no phone number: the news words are scrubbed before they are saved. No
foreign key to our HubSpot copy, which a sync may change under them.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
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

from core.db.base import Base

SCHEMA: Final = "companies"
STATUSES: Final = ("running", "done", "stopped", "failed")
# How far the news pass got: every company it meant to check has its news (`checked`); it didn't
# run, because HubSpot names may not go to Claude (`names_off`); or it stopped at the month's cap,
# at the daily limit for Claude, or because Claude couldn't be reached.
NEWS_STATES: Final = ("checked", "names_off", "cap", "daily_limit", "claude_off")
HUBSPOT_ID_CHARS: Final = 32
NAME_CHARS: Final = 300
COST_PLACES: Final = 6  # US$ to a millionth


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class AccountScan(Base):
    __tablename__ = "account_scans"
    __table_args__ = (
        CheckConstraint(_in_list("status", STATUSES), name="status"),
        CheckConstraint(f"news IS NULL OR {_in_list('news', NEWS_STATES)}", name="news"),
        CheckConstraint("(status = 'running') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("(status IN ('stopped', 'failed')) = (error IS NOT NULL)", name="error"),
        CheckConstraint("cost_usd >= 0 AND cap_usd >= 0", name="money"),
        CheckConstraint("jsonb_typeof(owner_ids) = 'array'", name="owner_ids"),
        CheckConstraint(
            "owners >= 0 AND companies >= 0 AND picks >= 0 AND news_planned >= 0 "
            "AND news_checked >= 0 AND news_unknown >= 0",
            name="counts",
        ),
        {"schema": SCHEMA},
    )
    # Fetch server defaults in the same statement, so async code never lazy-loads them.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    month: Mapped[date] = mapped_column(Date, unique=True)  # the month's first day, Melbourne
    status: Mapped[str] = mapped_column(String(16), server_default="running")
    news: Mapped[str | None] = mapped_column(String(16))
    owners: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # The HubSpot owners it covers, so a list can say "no change for you" or "not in it yet".
    owner_ids: Mapped[list[str]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    companies: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    picks: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    news_planned: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    news_checked: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Companies whose news is unknown this month: Claude's answer didn't fit its form, twice
    # (PLAN-V29 T4-4). The next start asks them again.
    news_unknown: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cost_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, COST_PLACES), default=Decimal(0), server_default="0"
    )
    cap_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AccountNews(Base):
    __tablename__ = "account_news"
    __table_args__ = (
        # A company is checked once a month: a second start finds its row.
        Index("ux_account_news_month_company", "month", "hubspot_id", unique=True),
        CheckConstraint("cost_usd >= 0", name="cost"),
        CheckConstraint("jsonb_typeof(items) = 'array'", name="items"),
        {"schema": SCHEMA},
    )
    # Fetch server defaults in the same statement, so async code never lazy-loads them.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    month: Mapped[date] = mapped_column(Date)
    hubspot_id: Mapped[str] = mapped_column(String(HUBSPOT_ID_CHARS))
    items: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    # False: Claude's answer didn't fit its form, twice, so the news is unknown (not "nothing
    # found"), and the next start asks again (PLAN-V29 T4-4).
    answered: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    cost_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, COST_PLACES), default=Decimal(0), server_default="0"
    )
    checked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class AccountPick(Base):
    __tablename__ = "account_picks"
    __table_args__ = (
        # An owner's list for a month, best first, and the newest month an owner has.
        Index("ux_account_picks_rank", "owner_id", "month", "rank", unique=True),
        Index("ux_account_picks_company", "owner_id", "month", "hubspot_id", unique=True),
        CheckConstraint("rank >= 1", name="rank"),
        CheckConstraint("jsonb_typeof(reasons) = 'array'", name="reasons"),
        {"schema": SCHEMA},
    )
    # Fetch server defaults in the same statement, so async code never lazy-loads them.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    month: Mapped[date] = mapped_column(Date)
    owner_id: Mapped[str] = mapped_column(String(HUBSPOT_ID_CHARS))  # core.hubspot_owners
    hubspot_id: Mapped[str] = mapped_column(String(HUBSPOT_ID_CHARS))
    company_name: Mapped[str] = mapped_column(String(NAME_CHARS))  # as it was at the scan
    rank: Mapped[int] = mapped_column(Integer)
    score: Mapped[int] = mapped_column(Integer)
    jump: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    reasons: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
