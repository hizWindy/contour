"""ABN Lookup's saved answers (PLAN-V34 T6-2, choice 41): `core.abn_lookups`.

ABN Lookup is free, but asking it again for every run is slow and unkind to the ABR. So each
answer is kept and used for a month (`core/abn/store.py`, `lookup.FRESH_DAYS`), like Signal Hire's
company details. Two kinds of row:
- `abn`: one ABN's record, asked by its 11 digits: the official name, active or cancelled, the day
  that status began, the entity type and the state. With `abn` empty, the ABR has no such ABN.
- `name`: one search by name in one state, asked by the name as compared (`numbers.name_key`)
  and the state, like "northwindpartners|VIC": the ABN it matched, or empty for no sure match.

Public register data about a business only: never an email, a phone or a person's details.
"""

from datetime import date, datetime
from typing import Final, Literal

from sqlalchemy import CheckConstraint, Date, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from core.db.base import CORE_SCHEMA, Base

AnswerKind = Literal["abn", "name"]
KINDS: Final[tuple[AnswerKind, ...]] = ("abn", "name")
STATUSES: Final = ("active", "cancelled")
ASKED_MAX_CHARS: Final = 220


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class AbnAnswer(Base):
    __tablename__ = "abn_lookups"
    __table_args__ = (
        CheckConstraint(_in_list("kind", KINDS), name="kind"),
        CheckConstraint(f"status IS NULL OR {_in_list('status', STATUSES)}", name="status"),
        {"schema": CORE_SCHEMA},
    )

    kind: Mapped[str] = mapped_column(String(8), primary_key=True)
    # What was asked: an ABN's 11 digits, or a name search's name and state
    asked: Mapped[str] = mapped_column(String(ASKED_MAX_CHARS), primary_key=True)
    # The ABN the answer is about: the record's, or the one a name search matched. Empty: none
    abn: Mapped[str | None] = mapped_column(String(11))
    # A record's details, as the ABR has them (empty for a name search, but its state)
    name: Mapped[str | None] = mapped_column(String(200))  # the official (entity) name
    status: Mapped[str | None] = mapped_column(String(10))  # active or cancelled
    status_since: Mapped[date | None] = mapped_column(Date)  # when that status began
    entity_type: Mapped[str | None] = mapped_column(String(200))  # like Australian Private Company
    # A record's main business location, like VIC, or the state a name search was for
    state: Mapped[str | None] = mapped_column(String(3))
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # when the ABR was asked
