"""The demo site's one route: "Reset now" (PLAN-V39 T2-3, choice 12).

The reset itself is the demo's own code, in the `demo/` folder that live's image leaves out. The
demo's wiring puts a function on the app (`app.state.demo_reset`), and this route calls it. So
on live there is nothing to call: the route answers 404, like a route that doesn't exist, when
demo mode is off or the app holds no such function.

Live's rules for a POST apply as for any other: the origin guard and a session. Then only the
Platform admin may press it. It answers once the reset is done.
"""

import logging
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from core import demo
from core.api.errors import Problem
from core.api.signin import PlatformAdminDep
from core.config import get_settings
from core.demo import ResetHook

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
