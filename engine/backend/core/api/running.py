"""What is running, for the top bar's "Running" sign (PLAN-V36 T5-1, choices 17 to 22):
`GET /api/v1/running`.

One answer, three lists, each with the same roles and ticks as today (choice 17):
- **`yours`:** your own work, as `GET /ai/work` lists it (`core/ai_work.py`), running or ended in
  the last 10 minutes. `can_stop` says where Stop exists today: your own Lead Finder run, for
  someone who may stop it (never a Viewer).
- **`shared`:** the shared jobs (the schedules) running now or ended in the last 10 minutes that
  you may see: one of the job's ticks, or the Platform admin for a job with none
  (`core/schedules/shared.py`). Title, start and page only: never a person's name or a number.
  The page is one your ticks open, or none.
- **`everyone`:** the Platform admin's "Everyone's work": everyone else's own work, with who
  started it, as on the Activity page. Null for anyone else, and with sign-in off.

`running` counts only your own work ("Running: 2"). The website asks every 5 seconds while your
own work runs, every 30 while only the rest does, and not at all while nothing does.

`GET /ai/work` keeps answering for one release (choice 22), so a page open from before the deploy
doesn't break. Nothing here writes, and nothing waits on Claude, HubSpot or a website.
"""

import uuid
from dataclasses import replace
from datetime import datetime
from typing import Final

from fastapi import APIRouter, Request
from pydantic import Field

from core import ai_work, demo
from core.ai_work import WorkAsk, WorkItem
from core.api.access import SignedInDep, can_feature
from core.api.ai_work import AiWorkItem, shown_work
from core.api.deps import SessionDep
from core.api.models import OutModel
from core.api.signin import NowDep
from core.auth import users
from core.auth.features import is_platform_admin, is_viewer
from core.auth.sessions import AuthContext
from core.schedules.runtime import shown_jobs
from core.schedules.shared import SharedStatus, shared_jobs

router = APIRouter(prefix="/running", tags=["ai"])

STOP_TICK: Final = "lead_finder.start_run"  # who may stop a Lead Finder run, as runs.py says


class YourWorkItem(AiWorkItem):
    """One task you started."""

    can_stop: bool = Field(
        description="Stop shows on it: your own Lead Finder run while it runs, for someone who "
        "may stop it (`POST /runs/{run_id}/cancel`, with this id). Never for a Viewer"
    )


class TheirWorkItem(AiWorkItem):
    """One task someone else started, for the Platform admin."""

    by: str | None = Field(
        description="Who started it, by their name. None: the account was removed",
        examples=["Jo Sample"],
    )


class SharedJobItem(OutModel):
    """One shared job (a schedule): its title, its start and its page only."""

    job: str = Field(description="The job's key", examples=["core.hubspot_sync"])
    title: str = Field(examples=["Copy HubSpot"])
    status: SharedStatus = Field(description="`running`, or `ended` in the last 10 minutes")
    started_at: datetime | None = Field(
        description="When its last start began. None when that isn't known: it ran on from an "
        "earlier start"
    )
    by_hand: bool = Field(description="Started with Run now, not by the schedule. Never who")
    link: str | None = Field(
        description="The website page that shows what it does, like '/companies': only a page "
        "your ticks open. None: none of its pages is one you may open",
        examples=["/companies", "/runs"],
    )


class RunningOut(OutModel):
    yours: list[YourWorkItem] = Field(
        description="Your own work: the running ones first, then those that ended in the last "
        "10 minutes, each newest first. At most 20"
    )
    running: int = Field(description="How many of your own are running, for 'Running: 2'")
    shared: list[SharedJobItem] = Field(
        description="The shared jobs you may see: the running ones first, then those that ended "
        "in the last 10 minutes"
    )
    shared_running: int = Field(description="How many shared jobs are running")
    everyone: list[TheirWorkItem] | None = Field(
        description="The Platform admin's 'Everyone's work': everyone else's own work, as "
        "`yours`. Null for anyone else, and with sign-in off"
    )
    everyone_running: int = Field(
        description="How many of everyone else's are running. 0 when `everyone` is null"
    )


def may_stop(auth: AuthContext | None, item: WorkItem) -> bool:
    """Stop's rules today (`core/api/runs.py`): a Lead Finder run, by someone who isn't a Viewer
    and has "Start a run". Open with sign-in off."""
    if item.kind != "lead_finder_run" or item.status != "running":
        return False
    if auth is None:
        return True
    return not is_viewer(auth.user.role) and can_feature(auth, STOP_TICK)


@router.get(
    "",
    response_model=RunningOut,
    summary="What is running: yours, the shared jobs you may see, and for the Platform admin, "
    "everyone's",
    description=(
        "Your own AI work, as GET /ai/work lists it, with `can_stop`. The shared jobs (the "
        "schedules) running now or ended in the last 10 minutes that you may see: a job with "
        "one of your ticks, and for the Platform admin every job, those with no tick too. A "
        "shared job says only its title, its start and its page: never a person's name or a "
        "number. For the Platform admin only, everyone else's own work, with who started it. "
        "With sign-in off, the work nobody signed in started and every shared job. Free: it "
        "reads our own tables and asks each job whether it runs."
    ),
)
async def running_now(
    request: Request, session: SessionDep, auth: SignedInDep, now: NowDep
) -> RunningOut:
    app = request.app

    def may(tick: str) -> bool:
        return can_feature(auth, tick)

    ask = WorkAsk(user_id=auth.user.id if auth is not None else None, now=now, may=may, app=app)
    # Less a project the demo site hides now: its work and its jobs keep running, and
    # aren't listed (PLAN-V39 choice 11).
    specs = demo.shown_apps(app)
    mine = shown_work(app, await ai_work.my_work(session, specs, ask))
    platform_admin = auth is not None and is_platform_admin(auth.user.role)
    listed = await shared_jobs(
        session, app, shown_jobs(app), may=may, everything=auth is None or platform_admin, now=now
    )
    # A job whose page is in a hidden project stays listed, with no page to open.
    shared = [replace(job, link=None) if demo.link_hidden(app, job.link) else job for job in listed]
    everyone: list[TheirWorkItem] | None = None
    everyone_running = 0
    if platform_admin:
        theirs = shown_work(app, await ai_work.my_work(session, specs, replace(ask, others=True)))
        names = await users.names_of(session, _people(theirs.items))
        everyone = [
            TheirWorkItem.model_validate(
                {**_fields(item), "by": names.get(item.by) if item.by else None}
            )
            for item in theirs.items
        ]
        everyone_running = theirs.running
    return RunningOut(
        yours=[
            YourWorkItem.model_validate({**_fields(item), "can_stop": may_stop(auth, item)})
            for item in mine.items
        ],
        running=mine.running,
        shared=[SharedJobItem.model_validate(job, from_attributes=True) for job in shared],
        shared_running=sum(1 for job in shared if job.status == "running"),
        everyone=everyone,
        everyone_running=everyone_running,
    )


def _fields(item: WorkItem) -> dict[str, object]:
    """The task as `GET /ai/work` gives it."""
    return AiWorkItem.model_validate(item, from_attributes=True).model_dump()


def _people(items: list[WorkItem]) -> set[uuid.UUID]:
    return {item.by for item in items if item.by is not None}
