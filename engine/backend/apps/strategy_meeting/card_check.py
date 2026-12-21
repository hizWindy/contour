"""A card's check on Key projects, sealed (PLAN-V40 T6-7, K-REVIEW's decision): what the check saw
and what the save will write, given to the website and sent back with the save as it is. So a
check writes nothing on the server, and one never saved leaves nothing behind.

- **Sealed** with Fernet (AES with an HMAC, from the `cryptography` package): the website can't
  read it or change it. A changed or foreign one, or one older than `LIVES`, is refused
  (`unseal` gives None), and the person presses Save again.
- **Its key** comes from the server's own secret (PEOPLE_PASSWORD_KEY, else POSTGRES_PASSWORD),
  under its own label, so it is never another part's key (`core/auth/shown.py` does the same for
  a shown password). A server with neither (the tests, a laptop) makes one when it starts: a
  check then lasts until a restart.
- It holds ids, a day, the next action and a digest of the value the check saw (`digest`): never
  a contact's detail, and never logged.
"""

import base64
import hashlib
import hmac
import uuid
from datetime import date, datetime, timedelta
from typing import Final

from cryptography.fernet import Fernet, InvalidToken
from pydantic import BaseModel, ConfigDict, ValidationError

from apps.strategy_meeting.schemas import OnlyField
from core.config import Settings

LIVES: Final = timedelta(minutes=10)  # a check older than this needs a fresh one
_LABEL: Final = b"contour strategy card check v1"  # a new label makes every old check unreadable
_SPARE: Final = Fernet.generate_key()  # this process's own key, for a server with no secret


class CardCheck(BaseModel):
    """What one card's check saw, and what its save writes."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    project_id: uuid.UUID
    field: OnlyField
    meeting_on: date  # the meeting the project's update is for
    version: int  # the update's version at the check (0: it had none)
    by: uuid.UUID | None  # who checked it, and the only one who may save it (None: sign-in off)
    on: date | None = None  # Strategy by or Contract by
    what: str | None = None  # the next action
    due_on: date | None = None
    owner_id: uuid.UUID | None = None
    before: str  # the value there at the check (`digest`)
    write_id: uuid.UUID | None = None  # HubSpot's preview, for a field kept in HubSpot


def digest(text: str | None) -> str:
    """A short digest of a value, so a check stays small and holds no copy of it. No value and
    an empty one differ."""
    marked = "-" if text is None else f"={text}"
    return hashlib.sha256(marked.encode()).hexdigest()[:32]


def _fernet(settings: Settings) -> Fernet:
    chosen = settings.people_password_key or settings.postgres_password
    secret = chosen.get_secret_value()
    if not secret:
        return Fernet(_SPARE)
    key = hmac.new(secret.encode(), _LABEL, hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(check: CardCheck, settings: Settings, now: datetime) -> str:
    """The check, sealed at `now` (the request's clock)."""
    plain = check.model_dump_json().encode()
    return _fernet(settings).encrypt_at_time(plain, int(now.timestamp())).decode()


def unseal(sealed: str, settings: Settings, now: datetime) -> CardCheck | None:
    """The check back, or None: changed, sealed by another key, or older than `LIVES`."""
    try:
        plain = _fernet(settings).decrypt_at_time(
            sealed.encode(), int(LIVES.total_seconds()), int(now.timestamp())
        )
        return CardCheck.model_validate_json(plain)
    except (InvalidToken, ValidationError, ValueError):
        return None
