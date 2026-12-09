"""The password the Platform admin made or typed for a person, kept so the People tab can show
and copy it (7 Dec 2026, Al-khair's ask).

Only that password is kept, in `core.users.shown_password`. Any other change of password (the
person's own, or the server command) clears it in `users.set_password`, so a password a person
chose for themselves is never kept this way. It is encrypted with Fernet (AES with an HMAC, from
the `cryptography` package), so a copy of the database alone doesn't show it. The key comes from
PEOPLE_PASSWORD_KEY or, without one, from POSTGRES_PASSWORD. A changed key leaves the old copies
unreadable: the People tab then says to make a new password. Never logged or put in an error.

An invite's code (PLAN-V37 choice 2) is kept the same way, under its own label (`seal_code`,
`unseal_code`), so a sealed password can never be read back as a code, or a code as a password.
"""

import base64
import hashlib
import hmac

from cryptography.fernet import Fernet, InvalidToken

from core.config import Settings

_LABEL = b"contour people password v1"  # a new label makes every old copy unreadable
_CODE_LABEL = b"contour invite code v1"  # an invite's code: its own key from the same secret


def _fernet(settings: Settings, label: bytes = _LABEL) -> Fernet | None:
    """The cipher, or None when the server has no secret to make a key from."""
    chosen = settings.people_password_key or settings.postgres_password
    secret = chosen.get_secret_value()
    if not secret:
        return None
    key = hmac.new(secret.encode(), label, hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def set_up(settings: Settings) -> bool:
    """Whether passwords can be kept to show on this server."""
    return _fernet(settings) is not None


def seal(password: str, settings: Settings) -> str | None:
    """The password, encrypted for `core.users.shown_password`. None when no key can be made."""
    cipher = _fernet(settings)
    return None if cipher is None else cipher.encrypt(password.encode()).decode()


def unseal(sealed: str | None, settings: Settings) -> str | None:
    """The password back, or None: nothing kept, no key, or a key that changed since."""
    cipher = _fernet(settings)
    if not sealed or cipher is None:
        return None
    try:
        return cipher.decrypt(sealed.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def seal_code(code: str, settings: Settings) -> str | None:
    """An invite's code, encrypted for `core.users.invite_sealed`. None when no key can be made:
    then the link shows once, and "Send again" makes a new one."""
    cipher = _fernet(settings, _CODE_LABEL)
    return None if cipher is None else cipher.encrypt(code.encode()).decode()


def unseal_code(sealed: str | None, settings: Settings) -> str | None:
    """The invite's code back, or None: nothing kept, no key, or a key that changed since."""
    cipher = _fernet(settings, _CODE_LABEL)
    if not sealed or cipher is None:
        return None
    try:
        return cipher.decrypt(sealed.encode()).decode()
    except (InvalidToken, ValueError):
        return None
