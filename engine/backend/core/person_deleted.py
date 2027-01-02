"""What a project forgets when a person is deleted (PLAN-V37 choice 10), through a hook: the core
never imports a project.

Delete hides a person and keeps the record (`core.auth.deletion`). Some of what a project keeps
for that person is only for them, and must go with their sign-in: Calendar's saved Outlook keys,
and Companies' day plans, call tips and week summaries (PLAN-V41 T1-5). A project hands over one
function in `AppSpec.person_deleted`: an async function of the app, a database session and the
person's id that deletes what it keeps for them, in the caller's transaction (it never commits),
and gives back the names of what it changed, like ["outlook_calendar"], for the sign-in log's
"account deleted". Nothing is written to HubSpot or anywhere outside our database.

`forget_for` asks each loaded project in order. A failure goes on up, so the Delete fails as a
whole and nothing is half done: the person is never deleted with their keys still saved.
"""

import uuid
from collections.abc import Awaitable, Callable, Sequence
from typing import TYPE_CHECKING

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from core.apps import AppSpec

type OnPersonDeleted = Callable[[FastAPI, AsyncSession, uuid.UUID], Awaitable[Sequence[str]]]


async def forget_for(
    app: FastAPI, session: AsyncSession, specs: Sequence["AppSpec"], user_id: uuid.UUID
) -> list[str]:
    """Each project forgets what it keeps for this person only. Returns what changed, by name,
    in the projects' order. The caller commits."""
    changed: list[str] = []
    for spec in specs:
        hook = spec.person_deleted
        if hook is not None:
            changed.extend(await hook(app, session, user_id))
    return changed
