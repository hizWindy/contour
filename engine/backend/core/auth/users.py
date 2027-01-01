"""The users table (core.users): find a user, make one, change a password.

These add to the caller's transaction. The caller commits.
"""

import uuid
from collections.abc import Iterable, Sequence
from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import clean
from core.auth.models import User


class LoginTaken(ValueError):
    """The email or the username belongs to someone already. `field` says which."""

    def __init__(self, field: str) -> None:
        self.field = field
        super().__init__(f"That {field} is already used by an account.")


async def find_by_login(db: AsyncSession, login: str, *, lock: bool = False) -> User | None:
    """The user whose email or username is `login`, in any case. None if there is no one.

    A username can't hold an @ and an email always does, so at most one user can match. With
    `lock` the row is locked until the transaction ends, so two tries at one account are checked
    one after the other, and a burst of parallel guesses can't all pass the count before it moves.
    """
    value = clean.login(login)
    if not value:
        return None
    query = select(User).where(or_(User.email == value, User.username == value))
    return await db.scalar(query.with_for_update() if lock else query)


async def find_by_id(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await db.get(User, user_id)


async def admin_exists(db: AsyncSession) -> bool:
    """True when at least one Platform admin or Admin account exists."""
    return (
        await db.scalar(select(User.id).where(User.role.in_(("platform_admin", "admin"))).limit(1))
        is not None
    )


async def platform_admin_name(db: AsyncSession) -> str | None:
    """The Platform admin's display name, for the 'Ask ...' error words, or None."""
    return await db.scalar(
        select(User.name).where(User.role == "platform_admin").order_by(User.created_at).limit(1)
    )


async def platform_admin(db: AsyncSession) -> User | None:
    """The Platform admin's account, or None: who an invite names and where a reply goes."""
    return await db.scalar(
        select(User).where(User.role == "platform_admin").order_by(User.created_at).limit(1)
    )


def first_name(name: str) -> str:
    """ "Al-khair Pama" becomes "Al-khair": how a page greets a person or names who to ask."""
    words = name.split()
    return words[0] if words else name


async def names_of(db: AsyncSession, user_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Each person's display name, by id. A removed account has none."""
    wanted = set(user_ids)
    if not wanted:
        return {}
    rows = await db.execute(select(User.id, User.name).where(User.id.in_(wanted)))
    return {row.id: row.name for row in rows.all()}


async def find_by_email(db: AsyncSession, email: str, *, lock: bool = False) -> User | None:
    value = clean.email(email)
    query = select(User).where(User.email == value)
    return await db.scalar(query.with_for_update() if lock else query)


async def create(
    db: AsyncSession,
    *,
    email: str,
    username: str | None,
    name: str,
    password_hash: str,
    role: str = "admin",
    position: str | None = None,
    department: str | None = None,
    apps: Sequence[str] = (),
    features: Sequence[str] = (),
    now: datetime,
) -> User:
    """Makes a user. `email` and `username` must already be clean (`core.auth.clean`).

    Raises `LoginTaken` if either is in use. The transaction is rolled back first, because the
    database has refused the row and nothing else in it can be saved.
    """
    user = User(
        email=email,
        username=username,
        name=name,
        position=position,
        department=department,
        role=role,
        apps=list(apps),
        features=list(features),
        password_hash=password_hash,
        password_changed_at=now,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as error:
        await db.rollback()
        diag = getattr(error.orig, "diag", None)
        constraint = str(getattr(diag, "constraint_name", "") or "")
        if "uq_users_" not in constraint:
            raise  # a rule other than "taken": that is a bug, not a name in use
        raise LoginTaken("username" if "username" in constraint else "email") from error
    return user


async def change_username(db: AsyncSession, user: User, username: str | None) -> None:
    """Gives a user another username, or none: then they sign in with their email (PLAN-V26
    choice 8). `username` must already be clean.

    Raises `LoginTaken` if it is in use. The transaction is rolled back first, as in `create`.
    """
    user.username = username
    try:
        await db.flush()
    except IntegrityError as error:
        await db.rollback()
        diag = getattr(error.orig, "diag", None)
        if "uq_users_username" not in str(getattr(diag, "constraint_name", "") or ""):
            raise  # a rule other than "taken": that is a bug, not a name in use
        raise LoginTaken("username") from error


def set_password(user: User, password_hash: str, now: datetime) -> None:
    """The new hash is the only password. A lock and the count of wrong tries start again. The
    copy the People tab could show goes too: the Platform admin's change saves its own after.
    An open invite stops too (the review of PLAN-V37 T1-4), so the People row and the link
    agree: the person has a password to sign in with now."""
    user.password_hash = password_hash
    user.password_changed_at = now
    user.shown_password = None
    end_invite(user)
    unlock(user)


def end_invite(user: User) -> bool:
    """Their invite link stops for good (PLAN-V37): it was used, the person signed in with a
    password, got a new password, or was deleted. Nothing usable is left: the code's hash and its
    encrypted copy go. True when there was one."""
    had = user.invite_hash is not None
    user.invite_hash = None
    user.invite_sealed = None
    user.invite_sent_at = None
    user.invite_ends_at = None
    user.invite_send_failed = False
    return had


def expired(user: User, now: datetime) -> bool:
    """The account's time is up (the People tab's days): it can't sign in, as if switched off."""
    return user.expires_at is not None and user.expires_at <= now


def is_deleted(user: User) -> bool:
    """Deleted on the People tab (PLAN-V37 choice 9): hidden, can't sign in, record kept. Delete
    also switches the account off, so code that only checks `active` keeps them out too."""
    return user.deleted_at is not None


async def deleted_with_login(
    db: AsyncSession, *, email: str, username: str | None
) -> tuple[User, str] | None:
    """A deleted person who has this email or this username, with which of the two, or None
    (PLAN-V37 choice 14: their email and username stay theirs, so Add person offers Restore).
    Both must already be clean. The email is looked at first."""
    found = await db.scalar(select(User).where(User.email == email, User.deleted_at.is_not(None)))
    if found is not None:
        return found, "email"
    if username is None:
        return None
    found = await db.scalar(
        select(User).where(User.username == username, User.deleted_at.is_not(None))
    )
    return (found, "username") if found is not None else None


def unlock(user: User) -> None:
    """Lifts the lock and clears the count of wrong tries."""
    user.failed_attempts = 0
    user.locked_until = None
