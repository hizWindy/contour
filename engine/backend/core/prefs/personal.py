"""Each person's own choices (PLAN-V30 T3-1), kept in `core.user_prefs`: one row for each person and
key, like `dashboards.star` (the dashboard that opens first for them).

A choice changes only that person's own view, never anyone else's or any data, so the code that
uses one decides who may make it (the Dashboards let a Viewer star a module). The Settings page's
team-wide settings are `core.settings` (`service.py`), which only the Platform admin changes.

- `read_pref(session, user_id, key)`: the saved value, or None.
- `save_pref(session, user_id, key, value)`: saves it and commits. None removes the row. Two saves
  at once never fail: the last one wins (`ON CONFLICT`).

A key is a short lower-case name, with dots between its parts. The code that owns a key names it.
"""

import re
import uuid
from typing import Any, Final

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.prefs.models import UserPref

KEY_MAX: Final = 64
KEY_PATTERN: Final = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*")


def _checked(key: str) -> str:
    """The key as it is, or ValueError: a key is code's own name, never a person's words."""
    if len(key) > KEY_MAX or not KEY_PATTERN.fullmatch(key):
        raise ValueError(f"{key!r} isn't a key for a person's own choice")
    return key


async def read_pref(session: AsyncSession, user_id: uuid.UUID, key: str) -> Any:
    """The person's saved value for `key`, or None when they have none."""
    _checked(key)
    return await session.scalar(
        select(UserPref.value).where(UserPref.user_id == user_id, UserPref.key == key)
    )


async def save_pref(session: AsyncSession, user_id: uuid.UUID, key: str, value: Any) -> None:
    """Saves the person's value for `key` (a plain JSON value), or removes it for None, and
    commits."""
    _checked(key)
    if value is None:
        await session.execute(
            delete(UserPref).where(UserPref.user_id == user_id, UserPref.key == key)
        )
    else:
        statement = insert(UserPref).values(user_id=user_id, key=key, value=value)
        await session.execute(
            statement.on_conflict_do_update(
                index_elements=[UserPref.user_id, UserPref.key],
                set_={"value": statement.excluded.value, "updated_at": func.now()},
            )
        )
    await session.commit()
