"""Locks each person's saved Microsoft tokens before they go in the database (PLAN-V35 choice 40).

Fernet (AES with an HMAC, from the `cryptography` package), like the People tab's Show password
(`core/auth/shown.py`), with a key of its own: CALENDAR_TOKEN_KEY. A copy of the database alone
opens no calendar.

There is **no fallback key**. Without CALENDAR_TOKEN_KEY, or with one under 32 characters, nothing
is locked and nobody can connect: Calendar says it isn't set up yet. A changed key leaves the
saved tokens unreadable, and each person connects again. Nothing here is ever logged.
"""

import base64
import hashlib
import hmac

from cryptography.fernet import Fernet, InvalidToken

from core.config import CALENDAR_KEY_MIN, Settings

_LABEL = b"contour calendar tokens v1"  # a new label makes every saved token unreadable


class NoKey(Exception):
    """The server has no key to lock tokens with, so none may be saved."""


def _fernet(settings: Settings) -> Fernet | None:
    chosen = settings.calendar_token_key
    secret = chosen.get_secret_value().strip() if chosen is not None else ""
    if len(secret) < CALENDAR_KEY_MIN:
        return None
    key = hmac.new(secret.encode(), _LABEL, hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def set_up(settings: Settings) -> bool:
    """Whether tokens can be locked on this server."""
    return _fernet(settings) is not None


def seal(value: str, settings: Settings) -> str:
    """The value, locked for the database. Raises `NoKey` rather than save it in the open."""
    cipher = _fernet(settings)
    if cipher is None:
        raise NoKey
    return cipher.encrypt(value.encode()).decode()


def unseal(sealed: str | None, settings: Settings) -> str | None:
    """The value back, or None: nothing saved, no key, or a key that changed since."""
    cipher = _fernet(settings)
    if not sealed or cipher is None:
        return None
    try:
        return cipher.decrypt(sealed.encode()).decode()
    except (InvalidToken, ValueError):
        return None
