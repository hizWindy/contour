"""The search log: every Claude request, what it searched, what it found, and its cost."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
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

from core.db.base import CORE_SCHEMA, Base


class SearchLog(Base):
    __tablename__ = "searches"
    __table_args__ = (
        # For the Searches page (newest first) and the 24-hour daily-cap sum. Migration 0005
        # made it. It sits here, with the table, so `alembic check` stays clean whichever
        # modules are loaded.
        Index("ix_searches_created_at", "created_at"),
        # A person's spending on the Activity page (PLAN-V26 T3-1). Migration 0029 made it.
        Index(
            "ix_searches_user_id_created_at",
            "user_id",
            text("created_at DESC"),
            postgresql_where=text("user_id IS NOT NULL"),
        ),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    app: Mapped[str] = mapped_column(String(64))
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, index=True)  # a lead or a slice id
    run_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, index=True)  # the run that asked
    subject: Mapped[str | None] = mapped_column(String(300), index=True)  # like a company name
    step: Mapped[str] = mapped_column(String(64))  # like "search:property" or "extract"
    model: Mapped[str] = mapped_column(String(64))
    prompt_version: Mapped[str | None] = mapped_column(String(64))
    queries: Mapped[list[str]] = mapped_column(JSONB, default=list)
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    web_searches: Mapped[int] = mapped_column(Integer, default=0)
    web_fetches: Mapped[int] = mapped_column(Integer, default=0)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_read_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_write_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6))
    stop_reason: Mapped[str | None] = mapped_column(String(32))
    answer_ok: Mapped[bool] = mapped_column(Boolean)  # the answer fitted the form
    request_id: Mapped[str | None] = mapped_column(String(128))
    note: Mapped[str | None] = mapped_column(Text)
    # Who asked (PLAN-V26 T3-1): the person whose work it was (`core.work`). None for work nobody
    # started, like a scheduled job, and for requests from before that migration.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    # How long the request took and the effort it was sent at (PLAN-V31 T1-2, migration 0039):
    # from its first send to its answer, paused turns and busy waits included, never the wait for
    # a lane place. None for requests from before that migration.
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    effort: Mapped[str | None] = mapped_column(String(16))
