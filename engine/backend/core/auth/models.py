"""The sign-in tables: who may sign in (core.users), who is signed in (core.sessions) and the log
of every sign-in (core.audit_log). PLAN-V6 B1.

- **Users.** One Admin for now. The email (and the username, if there is one) is saved in lower
  case, so "compared in lower case" is a plain unique key. A username can't hold an `@`, so a
  sign-in name never means two people. Only the password's argon2id hash is kept.
- **Sessions.** One row for each signed-in browser. Only a hash of the cookie's random token is
  kept (the database refuses anything that isn't a SHA-256 hex text), so a copy of the database
  can't be used to sign in. A session ends when `ended_at` is set, when `expires_at` has passed, or
  (unless "keep me signed in") after the idle time: that rule is in `core.auth.sessions`.
- **The log.** Every sign-in, failure, lock, sign-out and password change, with the time and the IP
  address. Never a password, a token or a login name that was typed (`details` is for facts like
  how many sessions ended, a username an admin changed, and which admin made a change). It keeps
  its rows when a user is deleted (the user becomes empty).
- **Who a user is in HubSpot** (PLAN-V17 T1-4): a HubSpot owner's id, so the calls a rep logs land
  under their name, and how it was matched (`email` by the sync, or `person`: set by an Admin).
  Never the owner's email. `core.hubspot.owners` keeps it.
- **Live voice** (PLAN-V28 choice 16): each person's switch for the paid live voice, off until
  the Platform admin turns it on.
- **How long an account lasts** (7 Dec 2026): `expires_at`, set from the People tab's days. From
  that moment the account can't sign in and its sessions end, as if switched off. None: no end.
- **The password to show** (7 Dec 2026): `shown_password` is the password the Platform admin made
  or typed on the People tab, encrypted (`core.auth.shown`), so the tab can show and copy it. Any
  other change of password clears it, so a password a person chose is never kept this way.
- **The invite** (PLAN-V37 Part 1, choice 2): a link that works once, for 7 days, where a new
  person sets their own password (`core.auth.invites`). Only the code's SHA-256 is kept for the
  lookup (`invite_hash`, like a session's token), with an encrypted copy (`invite_sealed`) so the
  People tab can give the same link again until it is used or ends. Using it clears all four.
  `invite_send_failed` says the last email with the link didn't go.
- **Deleted** (PLAN-V37 Part 2, choice 9): `deleted_at` and `deleted_by` hide a person and keep
  the record, like a run's recycle bin. Restore clears both.
- **The department** (1 Jan 2027): where the person works, by its name in `core.auth.departments`.
  It gives no access by itself: picking one on the People tab sets the ticks (`features`).
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from core.auth.features import ROLES as ROLES
from core.db.base import CORE_SCHEMA, Base

# How a user's HubSpot owner was found: the sync matched the email, or an Admin chose it by hand.
OWNER_MATCHES = ("email", "person")

# The kinds of entry in the log. A fixed list, so the Account tab can switch on each one.
AUDIT_EVENTS = (
    "sign_in",  # a successful sign-in
    "sign_in_failed",  # a wrong login or password (or an account that is switched off)
    "account_locked",  # too many wrong tries in a row: the account is locked for a while
    "sign_out",  # a person signed out
    "sign_out_everywhere",  # every session of a user ended (by the person, or by a command)
    "password_changed",  # a new password was set (a reset by command, or a change)
    "account_created",  # `create-admin`, `engine migrate` with FIRST_ADMIN_*, or the People tab
    "account_changed",  # an Admin changed a person's projects, role or sign-in (PLAN-V9 E1)
    "invite_sent",  # an invite link was made or emailed again (PLAN-V37 choice 7)
    "invite_used",  # a person set their own password with their invite link
    "account_deleted",  # the Platform admin deleted a person: hidden, record kept (choice 9)
    "account_restored",  # a deleted person was brought back
)

USER_AGENT_MAX = 300  # the browser's name is cut to this many characters before it is saved
IP_MAX = 45  # the longest text an IPv6 address can have

# A username starts with a letter or digit, then letters, digits, dots, dashes and underscores.
# No `@` and no capitals, so it never equals an email, and never differs only by case.
USERNAME_PATTERN = "^[a-z0-9][a-z0-9._-]{2,63}$"
TOKEN_HASH_PATTERN = "^[0-9a-f]{64}$"  # a SHA-256 in hex: nothing else is a hash of a token


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(_in_list("role", ROLES), name="role"),
        CheckConstraint("email = lower(btrim(email)) AND position('@' IN email) > 1", name="email"),
        CheckConstraint(f"username IS NULL OR username ~ '{USERNAME_PATTERN}'", name="username"),
        CheckConstraint("failed_attempts >= 0", name="failed_attempts"),
        CheckConstraint(
            "hubspot_owner_matched_by IS NULL OR "
            + _in_list("hubspot_owner_matched_by", OWNER_MATCHES),
            name="hubspot_owner_matched_by",
        ),
        # A link is an owner id and how it was matched, or neither.
        CheckConstraint(
            "(hubspot_owner_id IS NULL) = (hubspot_owner_matched_by IS NULL)",
            name="hubspot_owner_link",
        ),
        CheckConstraint(
            f"invite_hash IS NULL OR invite_hash ~ '{TOKEN_HASH_PATTERN}'", name="invite_hash"
        ),
        # An invite always has its end, and an end belongs to an invite.
        CheckConstraint("(invite_hash IS NULL) = (invite_ends_at IS NULL)", name="invite_ends"),
        Index(
            "ix_users_one_platform_admin",
            "role",
            unique=True,
            postgresql_where=text("role = 'platform_admin'"),
        ),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # lower case
    username: Mapped[str | None] = mapped_column(String(64), unique=True)  # lower case, or none
    name: Mapped[str] = mapped_column(String(120))  # what the top bar shows
    position: Mapped[str | None] = mapped_column(String(80))  # optional job title (PLAN-V19 T1-5)
    # A name from `core.auth.departments`, or none. No check on it: the list isn't final.
    department: Mapped[str | None] = mapped_column(String(32))
    role: Mapped[str] = mapped_column(String(16), server_default="admin")
    password_hash: Mapped[str] = mapped_column(Text)  # argon2id, with its settings in the text
    password_changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    last_signed_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The projects this person may use, by name, like ["lead_finder"] (PLAN-V9 E1). Kept synced
    # from `features` so rolling back still works (PLAN-V19 Choice 3).
    apps: Mapped[list[str]] = mapped_column(
        ARRAY(String(64)), default=list, server_default=text("'{}'::varchar[]")
    )
    # The eight feature ticks (PLAN-V19 T1-4), like ["lead_finder.results", "companies.call_logs"].
    features: Mapped[list[str]] = mapped_column(
        ARRAY(String(64)), default=list, server_default=text("'{}'::varchar[]")
    )
    # Who this person is in HubSpot (PLAN-V17 T1-4): an owner's id, or none. Never the email.
    hubspot_owner_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_owner_matched_by: Mapped[str | None] = mapped_column(String(16))  # OWNER_MATCHES
    # The "No HubSpot user" mark (PLAN-V23 T1-2, decision 4): this person has no HubSpot login,
    # like a designer. False until someone picks it. PLAN-V23 T3-1 reads it with the link above as
    # `hubspot`: linked, none (this mark) or not_set.
    no_hubspot_user: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )
    # "Live voice (paid by the minute)" (PLAN-V28 choice 16): off for everyone, set only by the
    # Platform admin in Edit person. Not a tick: an Admin gets every tick by itself, and this
    # turns on a paid service. It works only with the server's switch and the key too.
    live_voice: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # How long the account lasts (7 Dec 2026): from this moment it can't sign in and its sessions
    # end. None: no end. Set from the People tab's days.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The password the Platform admin made or typed, encrypted (core.auth.shown), for the People
    # tab's Show password. Never the plain text. Cleared by any other change of password.
    shown_password: Mapped[str | None] = mapped_column(Text)
    # "Gets a weekly report" (PLAN-V35 choice 33, A2): on for everyone, and an admin can switch
    # one person off in Edit person. The report itself also needs a HubSpot user and the Call
    # logs tick (apps/companies/weekly_report.py).
    weekly_report: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    # The invite (PLAN-V37 choice 2): the code's SHA-256 (the lookup), its encrypted copy (so
    # "Copy invite link" gives the same link again), when it was last sent and when it ends. All
    # empty once it is used, and for a person who never had one.
    invite_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    invite_sealed: Mapped[str | None] = mapped_column(Text)
    invite_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    invite_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    invite_send_failed: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )
    # Deleted (PLAN-V37 choice 9): hidden, can't sign in, record kept. Restore clears both.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )


class UserSession(Base):
    __tablename__ = "sessions"
    __table_args__ = (
        CheckConstraint(f"token_hash ~ '{TOKEN_HASH_PATTERN}'", name="token_hash"),
        # A user's open sessions: the Account tab, "sign out everywhere" and the daily clean-up.
        Index("ix_sessions_user_open", "user_id", postgresql_where=text("ended_at IS NULL")),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # the lookup on every request
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # the longest it can last
    remember: Mapped[bool] = mapped_column(  # "Keep me signed in"
        Boolean, default=False, server_default=text("false")
    )
    ip: Mapped[str | None] = mapped_column(String(IP_MAX))
    user_agent: Mapped[str | None] = mapped_column(String(USER_AGENT_MAX))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuditEntry(Base):
    """One thing that happened: a sign-in, a failure, a lock, a sign-out or a password change."""

    __tablename__ = "audit_log"
    __table_args__ = (
        CheckConstraint(_in_list("event", AUDIT_EVENTS), name="event"),
        Index("ix_audit_log_created_at", text("created_at DESC")),  # the newest 100 entries
        # How many failures came from one address lately (the limit on tries from one IP).
        Index("ix_audit_log_ip_created_at", "ip", text("created_at DESC")),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    event: Mapped[str] = mapped_column(String(32))
    ip: Mapped[str | None] = mapped_column(String(IP_MAX))
    user_agent: Mapped[str | None] = mapped_column(String(USER_AGENT_MAX))
    details: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
