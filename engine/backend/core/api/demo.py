"""The demo site's two routes, for Settings → Demo (PLAN-V39 choices 10 and 12).

- `POST /demo/reset`: "Reset now" (T2-3). The reset itself is the demo's own code, in the
  `demo/` folder that live's image leaves out. The demo's wiring puts a function on the app
  (`app.state.demo_reset`), and this route calls it. It answers once the reset is done.
- `GET /demo`: what the page shows without writing it itself (T3-1): when the samples reset each
  night, and each project's switch, in the menu's order.

On live there is nothing to call: both answer 404, like a route that doesn't exist, when demo mode
is off or the app holds no such function. Live's rules apply as for any other route: a session,
and the origin guard for the POST. Then only the Platform admin may use them.
"""

import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from core import demo
from core.api.errors import Problem
from core.api.signin import NowDep, PlatformAdminDep
from core.config import get_settings
from core.demo import DemoNight, ResetHook

log = logging.getLogger(__name__)

router = APIRouter(prefix="/demo", tags=["demo"])

RESET_FAILED = Problem(
    503,
    "The reset didn't finish",
    "Some samples may be missing. Wait a minute, then press Reset now again.",
    code="demo_reset_failed",
)


class DemoReset(BaseModel):
    """What "Reset now" did."""

    finished_at: datetime = Field(
        description="When the reset finished (UTC)", examples=["2027-01-29T16:00:07Z"]
    )
    sample_groups: int = Field(
        ge=0, description="How many groups of samples were filled again", examples=[14]
    )


class DemoProjectOut(BaseModel):
    """One project of the menu, and its switch."""

    id: str = Field(
        description="The project, as `hidden_projects` in sign-in's answers names it",
        examples=["assistant"],
    )
    label: str = Field(description="Its name in the menu", examples=["Assistant"])
    setting: str = Field(
        description="Its switch: the yes-or-no setting to change with `PATCH /settings`",
        examples=["demo_show_assistant"],
    )
    shown: bool = Field(description="False while it is switched off, so hidden for everyone")


class DemoSite(BaseModel):
    """What Settings → Demo shows."""

    resets_at: str = Field(
        description="The time of day the samples reset by themselves, on a 24-hour clock",
        examples=["03:00"],
    )
    time_zone: str = Field(
        description="Whose clock `resets_at` is", examples=["Australia/Melbourne"]
    )
    next_reset_at: datetime = Field(
        description="The next reset by itself (UTC)", examples=["2027-01-29T16:00:00Z"]
    )
    projects: list[DemoProjectOut] = Field(description="Every project, in the menu's order")


def demo_night(request: Request) -> DemoNight:
    """When the demo resets each night, or a 404 like any path that isn't a route: on live, and
    on an app the demo's wiring didn't build."""
    found = demo.night(request.app, get_settings())
    if found is None:
        raise HTTPException(status_code=404)
    return found


@router.get(
    "",
    response_model=DemoSite,
    # First of all, before the role is looked at: on live nobody learns this route is here.
    dependencies=[Depends(demo_night)],
    summary="What Settings → Demo shows",
    description=(
        "Only on the demo site: anywhere else it answers 404, like a route that doesn't exist. "
        "When the samples reset each night, as the server knows it, and every project of the "
        "menu with its switch, in the menu's order. A project is switched with `PATCH "
        "/settings` (its `setting`), and the change holds from the next request. Free: it "
        "reads nothing from the database. Platform admin only (403 `platform_admin_only`)."
    ),
    response_description="The night's reset and the projects' switches",
)
async def demo_site(
    request: Request,
    night: Annotated[DemoNight, Depends(demo_night)],
    admin: PlatformAdminDep,
    now: NowDep,
) -> DemoSite:
    hidden = demo.hidden_now(request.app)
    return DemoSite(
        resets_at=night.at.strftime("%H:%M"),
        time_zone=night.zone,
        next_reset_at=night.next(now).astimezone(UTC),
        projects=[
            DemoProjectOut(
                id=project.id,
                label=project.label,
                setting=demo.switch_of(project.id),
                shown=project.id not in hidden,
            )
            for project in demo.PROJECTS
        ],
    )


def reset_hook(request: Request) -> ResetHook:
    """The demo's reset, or a 404 like any path that isn't a route: on live, and on an app the
    demo's wiring didn't build."""
    hook = demo.reset_hook(request.app, get_settings())
    if hook is None:
        raise HTTPException(status_code=404)
    return hook


@router.post(
    "/reset",
    response_model=DemoReset,
    # First of all, before the role is looked at: on live nobody learns this route is here.
    dependencies=[Depends(reset_hook)],
    summary="Reset the demo's samples now",
    description=(
        "Only on the demo site: anywhere else it answers 404, like a route that doesn't exist. "
        "Every sample goes back to how it started, with today's dates. People, passwords and "
        "the Settings page's choices stay. It answers when the reset is done, which takes "
        "under a minute. While it runs every other request answers 503 `demo_resetting` with "
        "`Retry-After`. A second reset asked for meanwhile waits and gets the first's answer. "
        "Platform admin only (403 `platform_admin_only`). 503 `demo_reset_failed` when it "
        "couldn't finish: press it again."
    ),
    response_description="When it finished, and how many groups of samples it filled",
)
async def reset_demo(
    hook: Annotated[ResetHook, Depends(reset_hook)], admin: PlatformAdminDep
) -> DemoReset:
    try:
        done = await hook()
    except Exception as error:  # the detail is for the log, under the request's id
        log.exception("demo_reset_failed")
        raise RESET_FAILED from error
    return DemoReset(finished_at=done.finished_at, sample_groups=done.groups)
