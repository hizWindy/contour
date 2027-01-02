"""Calendar's own tables, in the calendar schema (PLAN-V35 T6-1, choices 39, 40 and 43).

`calendar.connections` has one row for each person who started connecting their own Outlook
calendar. It keeps who they are at Microsoft, their two tokens (locked with CALENDAR_TOKEN_KEY,
`apps/calendar/lock.py`), when the access token runs out, their time zone, and the last error in
plain words. Disconnect deletes the row, and the tokens with it. A sign-in on its way keeps its
`state` here too, as a hash, with the browser it started in and the time it stops working, so it
survives a restart between the click and the return. A token, a state or a code is never shown,
logged or sent: Admin's Data tab lists none of those columns. `teams_ok` says whether this account
can make Teams meetings (PLAN-V41 choice 23): asked when someone connects and once a day after
that (`teams_checked_at`), so the booking form knows before they pick.

`calendar.bookings` has one row for each meeting booked here: who booked it and from where, its
ids in Outlook and in HubSpot, the company, deal and contact (HubSpot's ids, and two names to
show), when it is (UTC, with the zone it was booked in), where, its title, how it stands, the
pre-read's id and the follow-up's state. The guest's email is never kept: it is read from our
HubSpot copy when the invite is sent. `send_key` makes a second click a no-op.

PLAN-V41 T2-8 adds what the meeting is about and where it is online:

- **`about`** is the person's own words, 1,000 characters at most. It stays inside Contour (the
  brief, the pre-read's draft and the week's summary) unless `about_in_invite` is on. It starts off,
  so a private note never reaches the client by accident.
- **`online_with`** is the platform: `teams`, `zoom`, `meet`, or empty for any other place.
  **`join_url`** is its link, `https` only: the one Outlook made for Teams, or the one pasted in
  for the other two. Empty with `teams`: Outlook gave no link. A meeting moved to an office keeps
  both, because Microsoft can't take a Teams link off a meeting. The link is shown only on the
  person's own booking, and never logged or listed on Admin's Data tab.

Other projects' rows are named by a plain id (the pre-read's `meeting_form_id`), never by a
foreign key, so Calendar never needs their tables.
"""

import uuid
from datetime import datetime
from typing import Any, Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from core.db.base import CORE_SCHEMA, Base

CALENDAR_SCHEMA: Final = "calendar"

# A connection: `connecting` (the person went to Microsoft and isn't back yet), `connected`, or
# `reconnect` (Microsoft refused to renew the sign-in, so the person must connect again).
CONNECTION_STATUSES: Final = ("connecting", "connected", "reconnect")
# Where a booking came from: the Assistant's booking card, call prep's Free times, a call note,
# or the Calendar tab itself.
BOOKING_SOURCES: Final = ("assistant", "call_prep", "call_note", "calendar")
# How a booking stands. `sending`: the row is saved and Outlook hasn't confirmed the event yet.
# `failed`: Outlook refused it, so no invite went.
BOOKING_STATUSES: Final = ("sending", "booked", "moved", "cancelled", "failed")
# Where the meeting is.
PLACE_KINDS: Final = ("their_office", "our_office", "online", "other")
# Its copy in HubSpot. `off`: not logged there (the tick was off, or there is no company).
# `waiting`: still to be written. `failed`: HubSpot didn't take it; it can be finished later.
HUBSPOT_STATES: Final = ("off", "waiting", "done", "failed")
# "How did it go?" (T6-8): not asked yet, asked on Today, answered, or skipped.
FOLLOW_UP_STATES: Final = ("none", "asked", "done", "skipped")
# The platform of an online meeting (PLAN-V41 choice 21): Microsoft Teams, Zoom or Google Meet.
ONLINE_WITH: Final = ("teams", "zoom", "meet")
ABOUT_MAX_CHARS: Final = 1_000  # "What it's about" (PLAN-V41 choice 20), as on a pre-read


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class Connection(Base):
    """One person's Outlook calendar, as connected to Contour HQ."""

    __tablename__ = "connections"
    __table_args__ = (
        CheckConstraint(_in_list("status", CONNECTION_STATUSES), name="status"),
        # An answer about Teams has the time it was given, so the next day asks again.
        CheckConstraint("teams_ok IS NULL OR teams_checked_at IS NOT NULL", name="teams_ok"),
        # A sign-in on its way is found by its state's hash, and by nothing else.
        Index(
            "ux_connections_state_hash",
            "state_hash",
            unique=True,
            postgresql_where=text("state_hash IS NOT NULL"),
        ),
        {"schema": CALENDAR_SCHEMA},
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(String(16), server_default="connecting")
    # Who they are at Microsoft: the account's address and its id. Empty until connected.
    email: Mapped[str | None] = mapped_column(String(254))
    microsoft_id: Mapped[str | None] = mapped_column(String(64))
    # The two tokens, locked (Fernet). Never shown, logged or sent anywhere but to Microsoft.
    access_token: Mapped[str | None] = mapped_column(Text)
    refresh_token: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    time_zone: Mapped[str] = mapped_column(String(64), server_default="Australia/Melbourne")
    last_error: Mapped[str | None] = mapped_column(Text)  # plain words only
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    connected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # A sign-in on its way: the state's hash, the hash of the cookie its browser holds, the
    # locked PKCE verifier, and when it stops working. Cleared the moment it is used.
    state_hash: Mapped[str | None] = mapped_column(String(64))
    state_browser_hash: Mapped[str | None] = mapped_column(String(64))
    state_verifier: Mapped[str | None] = mapped_column(Text)
    state_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    # Whether this account can make Teams meetings, and when Outlook was last asked (PLAN-V41
    # choice 23). None: not known, because it wasn't asked yet or Outlook didn't say.
    teams_ok: Mapped[bool | None] = mapped_column(Boolean)
    teams_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Booking(Base):
    """One meeting booked here."""

    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint(_in_list("source", BOOKING_SOURCES), name="source"),
        CheckConstraint(_in_list("status", BOOKING_STATUSES), name="status"),
        CheckConstraint(_in_list("place_kind", PLACE_KINDS), name="place_kind"),
        CheckConstraint(_in_list("hubspot_state", HUBSPOT_STATES), name="hubspot_state"),
        CheckConstraint(_in_list("follow_up", FOLLOW_UP_STATES), name="follow_up"),
        CheckConstraint("ends_at > starts_at", name="ends_after_start"),
        CheckConstraint(
            f"online_with IS NULL OR {_in_list('online_with', ONLINE_WITH)}", name="online_with"
        ),
        CheckConstraint("join_url IS NULL OR left(join_url, 8) = 'https://'", name="join_url"),
        CheckConstraint(f"char_length(about) <= {ABOUT_MAX_CHARS}", name="about"),
        # A second click with the same key finds the first booking and makes nothing.
        Index("ux_bookings_user_send_key", "user_id", "send_key", unique=True),
        Index("ix_bookings_user_starts_at", "user_id", "starts_at"),
        Index("ix_bookings_company_starts_at", "hubspot_company_id", "starts_at"),
        Index(
            "ix_bookings_hubspot_meeting",
            "hubspot_meeting_id",
            postgresql_where=text("hubspot_meeting_id IS NOT NULL"),
        ),
        {"schema": CALENDAR_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Who booked it. Kept when the account is removed: the meeting still happened.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    source: Mapped[str] = mapped_column(String(16))  # BOOKING_SOURCES
    source_ref: Mapped[str | None] = mapped_column(String(80))  # like the call note's id
    send_key: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(16), server_default="sending")
    title: Mapped[str] = mapped_column(String(300))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    time_zone: Mapped[str] = mapped_column(String(64))  # the zone it was booked in
    place_kind: Mapped[str] = mapped_column(String(16))  # PLACE_KINDS
    place: Mapped[str | None] = mapped_column(Text)  # the address, or what the invite says
    # Outlook's event, once it is made.
    outlook_event_id: Mapped[str | None] = mapped_column(Text)
    outlook_link: Mapped[str | None] = mapped_column(Text)
    # HubSpot's records, by id. The two names are for our own screens only.
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_contact_id: Mapped[str | None] = mapped_column(String(32))
    company_name: Mapped[str | None] = mapped_column(String(300))
    contact_name: Mapped[str | None] = mapped_column(String(240))
    # Its copy in HubSpot: the meeting's id there, and the write that made it.
    hubspot_state: Mapped[str] = mapped_column(String(16), server_default="off")
    hubspot_meeting_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_write_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    # The pre-read drafted for it (companies.meeting_forms), as a plain id.
    meeting_form_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    follow_up: Mapped[str] = mapped_column(String(16), server_default="none")
    # A move or a cancel on its way: its key, its kind and the new times, until Outlook has
    # answered. The last change's key makes a second click of it a no-op.
    pending_change: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    last_change_key: Mapped[str | None] = mapped_column(String(80))
    error: Mapped[str | None] = mapped_column(Text)  # plain words only
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    # What it's about, and the online platform with its link (PLAN-V41 T2-8; the module text).
    about: Mapped[str | None] = mapped_column(Text)
    about_in_invite: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )
    online_with: Mapped[str | None] = mapped_column(String(16))  # ONLINE_WITH
    join_url: Mapped[str | None] = mapped_column(Text)


__all__ = [
    "ABOUT_MAX_CHARS",
    "BOOKING_SOURCES",
    "BOOKING_STATUSES",
    "CALENDAR_SCHEMA",
    "CONNECTION_STATUSES",
    "FOLLOW_UP_STATES",
    "HUBSPOT_STATES",
    "ONLINE_WITH",
    "PLACE_KINDS",
    "Booking",
    "Connection",
]
