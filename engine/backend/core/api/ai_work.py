"""The person's own AI work, for the top bar (PLAN-V31 T2-4, choices 19 and 20):
`GET /api/v1/ai/work`.

Any signed-in person may ask: the answer holds only their own work, each kind behind its ticks
(`core/ai_work.py`). With sign-in off, the work nobody signed in started. The website asks every
5 seconds while something runs, not at all while nothing does, and once after a task starts.
Nothing here writes, and nothing waits on Claude, HubSpot or a website.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Request
from pydantic import Field

from core import ai_work, demo
from core.ai_work import AiKind, AiStatus, MyWork, WorkAsk
from core.api.access import SignedInDep, can_feature
from core.api.deps import SessionDep
from core.api.models import OutModel
from core.api.signin import NowDep

router = APIRouter(prefix="/ai", tags=["ai"])


class AiWorkItem(OutModel):
    """One AI task the person started."""

    kind: AiKind = Field(
        description="What it is: a deal review, a call prep, a pre-read, a call note's sort, a "
        "research of one company (from the Research tab or the Assistant), a Lead Finder run, a "
        "weekly report's draft, a card statement's codes, the week's summary on Calendar, a "
        "thank-you email, or a day's plan"
    )
    id: uuid.UUID = Field(
        description="Its own id: the review's, the prep's, the pre-read's, the call note's, the "
        "research report's, the run's, and so on"
    )
    subject: str = Field(
        description="What it works on, to read after a verb: 'Northwind', or for a run 'new leads "
        "in Perth'",
        examples=["Northwind", "new leads in Perth"],
    )
    stage: int | None = Field(
        description="How many of its steps are done, as its own answer counts them. None for a "
        "kind with no steps here: research and Lead Finder runs",
        examples=[2],
    )
    steps: int | None = Field(
        description="How many steps it has: 3, or 2 for the shorter kinds, like call notes",
        examples=[3],
    )
    status: AiStatus = Field(description="`running`, `ready`, or `failed`")
    started_at: datetime
    finished_at: datetime | None = Field(description="When it ended. None while it runs")
    error: str | None = Field(description="Why it failed, in plain words. None otherwise")
    link: str = Field(
        description="The website page that shows it, like '/deals/501'",
        examples=["/deals/501", "/assistant/call-logs"],
    )


class AiWorkOut(OutModel):
    items: list[AiWorkItem] = Field(
        description="The running ones first, then those that ended in the last 10 minutes, each "
        "newest first. At most 20"
    )
    running: int = Field(description="How many are running, for 'AI working: 2'")


def shown_work(app: object, work: MyWork) -> MyWork:
    """The work less each task whose page is in a project the demo site hides now (PLAN-V39
    choice 11): a deal review while Companies is off, a pre-read while the Assistant is. The
    task itself keeps running. On live, and with nothing hidden, the same work."""
    items = demo.shown_links(app, work.items)
    if items is work.items:
        return work
    return MyWork(items=items, running=sum(1 for item in items if item.status == "running"))


@router.get(
    "/work",
    response_model=AiWorkOut,
    summary="My AI work: running now, or ended in the last 10 minutes",
    description=(
        "The AI tasks the signed-in person started: deal reviews, call preps, pre-reads, call "
        "note sorts, research and Lead Finder runs, each kind only with a tick that opens it. "
        "Never anyone else's, and never a schedule's or a morning job's. With sign-in off, the "
        "tasks nobody signed in started. A task a restart left running shows as failed. Free: "
        "it reads our own tables only."
    ),
)
async def my_ai_work(
    request: Request, session: SessionDep, auth: SignedInDep, now: NowDep
) -> AiWorkOut:
    ask = WorkAsk(
        user_id=auth.user.id if auth is not None else None,
        now=now,
        may=lambda tick: can_feature(auth, tick),
        app=request.app,
    )
    mine = shown_work(
        request.app, await ai_work.my_work(session, demo.shown_apps(request.app), ask)
    )
    return AiWorkOut(
        items=[AiWorkItem.model_validate(item, from_attributes=True) for item in mine.items],
        running=mine.running,
    )
