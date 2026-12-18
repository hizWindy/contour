"""Admin's AI tasks (PLAN-V31 choice 11), for the Platform admin only, like the Settings page
they sit on. The rows and their rules are in `core.ai_tasks`.

- `GET /ai/tasks`: one row for each kind of request to Claude, with its model, effort, Think first
  and output limit, how long it usually takes and its failures, the last 30 days. Free: it reads
  the settings and the request log only.
- `POST /ai/tasks/{key}/reset`: deletes the row's own overrides only, so the row follows its
  defaults again. Every other setting stays.

A row's values change through `PATCH /settings`, with the keys the row names in `setting`.
"""

from typing import Annotated

from fastapi import APIRouter, Path, Request

from core import ai_tasks as service
from core import demo
from core.api.deps import SessionDep
from core.api.models import SafeText
from core.api.signin import PlatformAdminDep

router = APIRouter(prefix="/ai/tasks", tags=["settings"])


@router.get(
    "",
    response_model=service.AITasksOut,
    summary="Admin's AI tasks",
    description=(
        "One row for each kind of request to Claude, each project's rows together (`group`), "
        "the projects in the server's order. A row has its model, its effort, Think first "
        "(`shown` only for Claude Sonnet 5.5) and its output limit, each with the setting that "
        "changes it through `PATCH /settings` and what Reset gives back. Then how long one "
        "request usually takes (the median of the last 30 days, null with fewer than 5 timed "
        "requests), and its requests and failures in that time. A change to a row's own "
        "settings changes no other row. Free: it asks Claude nothing."
    ),
)
async def list_ai_tasks(
    request: Request, session: SessionDep, admin: PlatformAdminDep
) -> service.AITasksOut:
    # A project the demo site hides now brings no rows (PLAN-V39 choice 11).
    return await service.task_rows(session, demo.shown_apps(request.app))


@router.post(
    "/{key}/reset",
    response_model=service.AITaskOut,
    summary="Put one AI task back to its defaults",
    description=(
        "Deletes the overrides of the row's own four settings (its model, effort, Think first "
        "and output limit), so it follows its defaults again, and gives the row as it is then. "
        "A row with no override is fine. Every other setting stays as it is. An unknown `key` "
        "is a 404 `ai_task_not_found`."
    ),
)
async def reset_ai_task(
    key: Annotated[SafeText, Path(max_length=64, examples=["deal_review"])],
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
) -> service.AITaskOut:
    return await service.reset_task(session, demo.shown_apps(request.app), key)
