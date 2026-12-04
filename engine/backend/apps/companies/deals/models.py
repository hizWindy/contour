"""One deal review's row, `companies.deal_reviews` (PLAN-V29 T5-3, choice 33).

A row is made when a review starts, as `reviewing`. When its one Claude request ends it becomes
`ready`, with the checked review (`review`, `review.ReviewBody` as JSON) and the facts it cites
(`sources`), or `failed`, with why in plain words (`error`). One review runs for a deal at a time
(a partial unique index), so two clicks never pay twice.

- **Reuse:** a ready review of the deal younger than `deal_review_reuse_days` (7) is shown again,
  for free (`review.start_review`). "Review again" makes a new one.
- **`stage`** counts the steps done (PLAN-V31 T2-2, choice 17), as call prep's does: 0 reading the
  deal, 1 checking HubSpot, 2 writing the review, 3 ready. A failed review keeps the step it
  failed at, so the page shows where it stopped.
- **The deal** is a soft link (`hubspot_deal_id`): a deal HubSpot removes takes its row out of our
  copy, and its old reviews simply aren't shown.
- **`report_used`:** the review was made with the company's research report, so it never reaches
  someone without the Research tick.
- **Money** is an exact decimal, to a millionth of a dollar. Times are UTC.
- **No email address and no phone number:** the review is written from scrubbed facts, and a fill
  that holds one is dropped.

`companies.deal_not_now` (T5-6, choice 37) is one person's "Not now" on a deal's line in Today:
the line is hidden until `hidden_until` (7 days on, TBC). One row a person and deal, so a second
"Not now" moves the day on. With sign-in off, nobody signed in has one of their own (`user_id`
None). The deal is a soft link; the row goes with its person.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    Boolean,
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

import core.auth.models  # noqa: F401  (a review points at core.users)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "companies"
STATUSES: Final = ("reviewing", "ready", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now() -> TextClause:
    return text("now()")


class DealReview(Base):
    """One review of one deal (see the module text)."""

    __tablename__ = "deal_reviews"
    __table_args__ = (
        CheckConstraint(_in_list("status", STATUSES), name="status"),
        # A ready review has its body, a failed one its words, a running one neither.
        CheckConstraint("(status = 'ready') = (review IS NOT NULL)", name="review"),
        CheckConstraint("(status = 'failed') = (error IS NOT NULL)", name="error"),
        CheckConstraint("(status = 'reviewing') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        CheckConstraint("btrim(hubspot_deal_id) <> ''", name="deal"),
        # A deal's reviews, newest first: the reuse check and the deal page.
        Index("ix_deal_reviews_deal", "hubspot_deal_id", text("created_at DESC")),
        # A person's own reviews, newest first: their AI work in the top bar (PLAN-V31 T2-4).
        Index("ix_deal_reviews_made_by", "made_by", text("created_at DESC")),
        # One review running for each deal, so two clicks never pay twice.
        Index(
            "ux_deal_reviews_reviewing",
            "hubspot_deal_id",
            unique=True,
            postgresql_where=text("status = 'reviewing'"),
        ),
        {"schema": SCHEMA},
    )
    # Fetch server defaults (created_at) in the same statement, so async code never lazy-loads.
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    hubspot_deal_id: Mapped[str] = mapped_column(String(32))  # soft link: core.hubspot_deals
    status: Mapped[str] = mapped_column(String(16), server_default="reviewing")
    # How many steps are done: 0 reading the deal, 1 checking HubSpot, 2 writing, 3 ready.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    # What it was made with: how many facts of each kind, whether names went to Claude, the
    # rating and flags then, and the prompt's version. Never a name or a deal's text.
    facts: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    review: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # the checked review
    sources: Mapped[list[Any]] = mapped_column(  # the facts its lines cite
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    report_used: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # plain words, for the failed state
    made_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DealNotNow(Base):
    """One person's "Not now" on one deal's line in Today (see the module text)."""

    __tablename__ = "deal_not_now"
    __table_args__ = (
        CheckConstraint("btrim(hubspot_deal_id) <> ''", name="deal"),
        # One a person and deal, and nobody signed in counts as one person: NULLS NOT DISTINCT.
        Index(
            "ux_deal_not_now",
            "user_id",
            "hubspot_deal_id",
            unique=True,
            postgresql_nulls_not_distinct=True,
        ),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID | None] = mapped_column(  # None: nobody signed in (sign-in off)
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    hubspot_deal_id: Mapped[str] = mapped_column(String(32))  # soft link: core.hubspot_deals
    hidden_until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
