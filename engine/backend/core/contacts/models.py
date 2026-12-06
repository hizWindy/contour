"""The click log of Get email and Get phone (PLAN-V34 T5-3, choice 37): `core.contact_clicks`.

One row a click: who asked, when, for which company (the project, its own reference, like a lead's
id, and the company's name), the kind (email or phone), how it went and the credits it cost.
**Never the email or the phone**, and never the person's name: the table has no column for them.
A month's credits of each kind are summed here for its cap (core/contacts/clicks.py).
"""

import uuid
from datetime import datetime
from typing import Final, Literal

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from core.db.base import CORE_SCHEMA, Base

ContactKind = Literal["email", "phone"]
# asked: sent, the answer not in yet (a phone's comes later); found; none: nothing found;
# failed: the service didn't answer well
ClickStatus = Literal["asked", "found", "none", "failed"]
KINDS: Final[tuple[ContactKind, ...]] = ("email", "phone")
STATUSES: Final[tuple[ClickStatus, ...]] = ("asked", "found", "none", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class ContactClick(Base):
    __tablename__ = "contact_clicks"
    __table_args__ = (
        CheckConstraint(_in_list("kind", KINDS), name="kind"),
        CheckConstraint(_in_list("status", STATUSES), name="status"),
        CheckConstraint("credits >= 0", name="credits"),
        # A month's credits of one kind, for its cap
        Index("ix_contact_clicks_kind_at", "kind", "at"),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    # Who asked. Empty where sign-in is off (the laptop), or once the person is removed.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    app: Mapped[str] = mapped_column(String(40))  # the project, like lead_finder
    ref: Mapped[str] = mapped_column(String(80))  # its own reference, like the lead's id
    company: Mapped[str] = mapped_column(String(200))  # the company's name
    kind: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(12))
    # The credits it cost: its price while it is asked or may have been charged, else 0
    credits: Mapped[int] = mapped_column(Integer, server_default=text("0"))
