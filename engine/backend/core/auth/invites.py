"""Invite links (PLAN-V37 Part 1, choices 2, 3, 5 and 7): how a new person sets their own password.

**The code.** 32 random bytes (`secrets.token_urlsafe`), in a link like
`https://<the site>/welcome#<code>`. It sits after the #, so a browser never sends it to the server
in an address, and it never reaches a log. Only its SHA-256 is saved, for the lookup, like a
session's token: the code is random, so a fast hash is right and there is nothing to slow down.
An encrypted copy (`core.auth.shown.seal_code`) lets "Copy invite link" give the same link again
until it is used or ends. With no key on the server nothing is kept: the link shows once, and
"Send again" makes a new one.

**Once, for 7 days.** Using it clears the hash, the copy and both times, so the same code never
works twice. Making a new one replaces the hash, so the old one stops at once. A switched-off,
expired or deleted account's code doesn't work either. A sign-in with a password, or a new
password from the Platform admin, clears the link (`users.end_invite`; the review of T1-4), and a
link that went before the person's last sign-in never works (`sent_since_sign_in`).

**The Welcome page's two routes** (`check` and `accept` here, `POST /auth/welcome/check` and
`POST /auth/welcome`) need no session, like the sign-in. Opening the page only checks the code;
only the button uses it, so an email scanner that opens links can't use it up. A code that matches
nothing counts as a wrong sign-in from that internet address (`sign_in_failed`, reason
`unknown_invite`), so many wrong codes from one address wait as sign-in's do (`throttle.ip_wait`).
A used, ended or unknown code gets the same words, so the answer never says which.

**The email** (choice 3) goes to the account's own address, with the Platform admin as the reply
address. It says who added the person, the link, the day it ends and what they sign in with, in
Contour HQ's own look since 12 Dec 2026 (`core.auth.invite_email`, with its plain text beside it).
Never a password. A failed email never stops the account: the caller keeps the link to copy. On
a server with the log sender (`SERVER_MODE` with `EMAIL_PROVIDER=log`) nothing would leave, so the
email counts as not set up and isn't written, and the answer says so. It goes after the code is
committed, so no row is locked while it waits, and `record_sent` then logs
"invite sent" and marks a failed email on the person (PLAN-V37 T1-2).

**Send again** gives the same link while it works and a copy is kept, for 7 more days from then
(`renew`), else a new one (`give`), and the old one stops.

**Any number of times, joined or not** (Al-khair's ask of 14 Dec 2026): the Platform admin can
send an invite to anyone who can sign in, even once they have joined. For a person who has joined,
the link sets a new password in place of their old one. A sign-in with their own password still
stops it, so a link they don't need never stays a key.

These functions add to the caller's transaction, except `check` and `accept`, which commit (they
are called with a database session of their own, one request).
"""

import hashlib
import logging
import secrets
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import audit, invite_email, sessions, shown, throttle, users
from core.auth.models import User
from core.auth.passwords import Hasher, get_hasher, require_good_password
from core.auth.service import LoginResult, TooManyTries
from core.auth.sessions import Limits
from core.auth.throttle import Rules
from core.config import Settings
from core.email import sender
from core.email.internal import only_internal

log = logging.getLogger(__name__)

LIFETIME = timedelta(days=7)  # how long a link works (A1, TBC)
CODE_BYTES = 32  # 256 bits
MAX_CODE_CHARS = 256  # a code is 43 characters; anything much longer isn't one, and isn't hashed
UNKNOWN = "unknown_invite"  # the reason a wrong code is logged with, as a failed sign-in
NO_SEND = "The email service had a problem"  # an email that failed in a way we didn't foresee
# A server whose email is the log sender: nothing would leave (the review of T1-4). The page says
# "The email didn't go: email isn't set up on this server. Copy the link and send it yourself."
NOT_SET_UP = "Email isn't set up on this server"


class InviteNotValid(Exception):
    """The code was used, has ended, matches nothing, or its account can't sign in. One answer
    for all four, so it never says which."""


@dataclass(frozen=True)
class Welcome:
    """What the Welcome page greets the person with."""

    first_name: str
    login: str  # what they will sign in with: their username, else their email


@dataclass(frozen=True)
class Emailed:
    """How the invite's email went. `error` is the email's own plain title when it didn't go."""

    sent: bool
    error: str | None = None


def new_code() -> str:
    return secrets.token_urlsafe(CODE_BYTES)


def hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def app_url(settings: Settings) -> str:
    """The website's address for links: APP_URL, else the public origin, else the laptop's (as
    the run email builds its links, `apps/lead_finder/run_email.py`)."""
    for url in (settings.app_url, settings.public_origin, *settings.cors_origins):
        if url:
            return url.rstrip("/")
    return "http://localhost:5173"


def link(settings: Settings, code: str) -> str:
    """The Welcome page's link. The code goes after the #, so the server never sees it."""
    return f"{app_url(settings)}/welcome#{code}"


def login_of(user: User) -> str:
    """What a person signs in with: their username, else their email."""
    return user.username or user.email


def is_outside(email: str, settings: Settings) -> bool:
    """Not a Contour address (choice 4): its domain isn't one of `internal_email_domains`."""
    return not only_internal([email], settings.internal_email_domains).allowed


def has_one(user: User) -> bool:
    """The person has an invite that hasn't been used (it may have ended)."""
    return user.invite_hash is not None


def has_ended(user: User, now: datetime) -> bool:
    return user.invite_ends_at is None or user.invite_ends_at <= now


def can_sign_in(user: User, now: datetime) -> bool:
    """The account itself may sign in: switched on, its days not up, not deleted."""
    return user.active and not users.expired(user, now) and user.deleted_at is None


def sent_since_sign_in(user: User) -> bool:
    """The link went after the person last signed in, or they never have. A sign-in stops a link
    (`users.end_invite`), so one that went before it was left by older code: it never works, and
    Send again makes a new one in its place."""
    signed_in = user.last_signed_in_at
    if signed_in is None:
        return True
    return user.invite_sent_at is not None and user.invite_sent_at > signed_in


def waiting(user: User) -> bool:
    """The person has an invite that counts: not used, and sent since their last sign-in (it may
    have ended)."""
    return has_one(user) and sent_since_sign_in(user)


def give(user: User, settings: Settings, now: datetime) -> str:
    """A new code for this person, from now for 7 days. Any old one stops. Returns the code, the
    only time it is in the clear: for the link and the email."""
    code = new_code()
    user.invite_hash = hash_code(code)
    user.invite_sealed = shown.seal_code(code, settings)
    user.invite_sent_at = now
    user.invite_ends_at = now + LIFETIME
    user.invite_send_failed = False
    return code


def renew(user: User, now: datetime) -> None:
    """The same link goes again ("Send again" while it works): from now it works 7 more days, so
    the email's "for 7 days" stays true. The code doesn't change."""
    user.invite_sent_at = now
    user.invite_ends_at = now + LIFETIME
    user.invite_send_failed = False


def unused_password() -> str:
    """The password an invited account starts with (choice 1): random, never shown, never kept,
    so nobody can sign in with it. The person sets their own with the link."""
    return secrets.token_urlsafe(CODE_BYTES)


def kept_code(user: User, settings: Settings, now: datetime) -> str | None:
    """The code of a link that still works, from its encrypted copy, or None: no invite, used,
    ended, sent before their last sign-in, no copy kept, or a key that changed since."""
    if not waiting(user) or has_ended(user, now):
        return None
    code = shown.unseal_code(user.invite_sealed, settings)
    if code is None or hash_code(code) != user.invite_hash:
        return None
    return code


def stop(user: User) -> None:
    """The link stops: it was used, or the person was deleted (`users.end_invite`)."""
    users.end_invite(user)


async def find(db: AsyncSession, code: str, *, lock: bool = False) -> User | None:
    """The person whose invite this code is, or None. With `lock` the row is locked until the
    transaction ends, so two clicks on one link can't both use it."""
    cleaned = code.strip()
    if not cleaned or len(cleaned) > MAX_CODE_CHARS:
        return None
    query = select(User).where(User.invite_hash == hash_code(cleaned))
    return await db.scalar(query.with_for_update() if lock else query)


def email(
    user: User,
    code: str,
    *,
    added_by: str | None,
    reply_to: str | None,
    ends_at: datetime,
    settings: Settings,
) -> invite_email.InviteEmail:
    """The invite email for this person and code: its subject, its text and its HTML."""
    return invite_email.build(
        name=user.name,
        added_by=added_by,
        link=link(settings, code),
        login=login_of(user),
        to=user.email,
        ends_at=ends_at,
        site=app_url(settings),
        can_reply=reply_to is not None,
    )


async def send_email(
    user: User,
    code: str,
    *,
    added_by: str | None,
    reply_to: str | None,
    ends_at: datetime,
    settings: Settings,
) -> Emailed:
    """Emails the link to the person's own address. Never raises: a failure comes back with the
    email's own plain title, for "The email didn't go: ...". On a server, the log sender counts as
    email that isn't set up: it would only write the email to the server's log."""
    if settings.server_mode and settings.email_provider == "log":
        return Emailed(False, NOT_SET_UP)
    made = email(
        user, code, added_by=added_by, reply_to=reply_to, ends_at=ends_at, settings=settings
    )
    try:
        await sender.send(
            [user.email], made.subject, made.text, made.html, settings=settings, reply_to=reply_to
        )
    except sender.EmailError as error:
        log.warning("invite_send_failed", extra={"title": error.title})
        return Emailed(False, error.title)
    except Exception:  # an account is never lost to an email: the link is still there to copy
        log.exception("invite_send_failed")
        return Emailed(False, NO_SEND)
    return Emailed(True)


async def record_sent(
    db: AsyncSession,
    user: User,
    code: str,
    *,
    emailed: Emailed,
    again: bool,
    new_link: bool,
    made_by: Mapping[str, object],
    now: datetime,
) -> None:
    """After the email: a failed one is marked on the person (only if this link is still theirs),
    and the log gets "invite sent", with who sent it and how the email went. No address goes in
    the log: the entry names the person. Commits."""
    if not emailed.sent:
        await db.execute(
            update(User)
            .where(User.id == user.id, User.invite_hash == hash_code(code))
            .values(invite_send_failed=True)
        )
    audit.add_entry(
        db,
        "invite_sent",
        user_id=user.id,
        details={"again": again, "new_link": new_link, "emailed": emailed.sent, **made_by},
        at=now,
    )
    await db.commit()


# --- The Welcome page ---------------------------------------------------------------------------


async def _usable(
    db: AsyncSession,
    code: str,
    *,
    lock: bool,
    ip: str | None,
    user_agent: str | None,
    now: datetime,
    rules: Rules,
) -> User:
    """The person whose code this is, if it works now. Raises `TooManyTries` when this address
    has made too many wrong tries, and `InviteNotValid` otherwise. A code that matches nothing is
    logged and committed as a wrong try first, since the refusal rolls the request back."""
    wait = await throttle.ip_wait(db, ip, rules, now)
    if wait is not None:
        raise TooManyTries(wait)
    user = await find(db, code, lock=lock)
    if user is None:
        audit.add_entry(
            db,
            "sign_in_failed",
            ip=ip,
            user_agent=user_agent,
            details={"reason": UNKNOWN},
            at=now,
        )
        await db.commit()
        raise InviteNotValid
    # A sign-in since the link went means they have a password: the link is done (the review of
    # T1-4). A sign-in clears it too; this is for a row from before that. A link the Platform
    # admin sent after their last sign-in works (14 Dec 2026).
    if has_ended(user, now) or not can_sign_in(user, now) or not sent_since_sign_in(user):
        await db.rollback()  # let the row go
        raise InviteNotValid
    return user


async def check(
    db: AsyncSession,
    code: str,
    *,
    ip: str | None,
    user_agent: str | None,
    now: datetime,
    rules: Rules,
) -> Welcome:
    """What the Welcome page shows for this code. It doesn't use the code."""
    user = await _usable(db, code, lock=False, ip=ip, user_agent=user_agent, now=now, rules=rules)
    return Welcome(first_name=users.first_name(user.name), login=login_of(user))


async def accept(
    db: AsyncSession,
    *,
    code: str,
    password: str,
    remember: bool,
    ip: str | None,
    user_agent: str | None,
    now: datetime,
    limits: Limits,
    rules: Rules,
    hasher: Hasher | None = None,
) -> LoginResult:
    """Sets the person's own password with their code, uses the code, and signs them in.

    Raises `TooManyTries`, `InviteNotValid`, or `PasswordRefused` (today's rules, today's words;
    the code still works then). The kept copy of a password the Platform admin made goes
    (`users.set_password`), any open session ends, and the log gets "invite used", the password
    change (by the person, so no "starting password" note follows) and the sign-in.
    """
    hasher = hasher or get_hasher()
    user = await _usable(db, code, lock=True, ip=ip, user_agent=user_agent, now=now, rules=rules)
    try:
        require_good_password(password, email=user.email, username=user.username)
    except Exception:
        await db.rollback()
        raise
    users.set_password(user, await hasher.ahash(password), now)
    stop(user)
    ended = await sessions.end_for_user(db, user.id, now)
    audit.add_entry(db, "invite_used", user_id=user.id, ip=ip, user_agent=user_agent, at=now)
    audit.add_entry(
        db,
        "password_changed",
        user_id=user.id,
        ip=ip,
        user_agent=user_agent,
        details={"by": "person", "via": "invite", "sessions_ended": ended},
        at=now,
    )
    user.last_signed_in_at = now
    session, token = await sessions.start(
        db, user, remember=remember, ip=ip, user_agent=user_agent, now=now, limits=limits
    )
    audit.add_entry(
        db,
        "sign_in",
        user_id=user.id,
        ip=ip,
        user_agent=user_agent,
        details={"keep_signed_in": remember, "via": "invite"},
        at=now,
    )
    await sessions.clean_up(db, now)
    await db.commit()
    return LoginResult(user, session, token)
