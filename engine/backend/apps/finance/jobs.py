"""The client job a claim belongs to (PLAN-V35 choice 14): the list to pick from, and the check
of a pick.

The list has Ops jobs first (from whichever loaded project offers some, through
`core/job_picks.py`: Finance never imports Ops), then HubSpot companies from our copy by a search
word, then "No client (office cost)", always last. Nothing here asks HubSpot: the companies are
the rows we already hold.

**From 2 letters** (`SEARCH_MIN`). The rule is kept here, once, before any project's picks are
asked: with fewer letters the list is "No client (office cost)" alone. So no project's jobs and
no company are ever listed for an empty word, whatever a project's own search does with one.

A claim saves the kind, the id and the label. The label always comes from our own read
(`checked`), never from the browser, so a claim can't carry a name somebody typed.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.schemas import NO_CLIENT, JobPickOut, JobPicksOut
from apps.finance.tables import LIMITS
from core import job_picks
from core.api.errors import Problem
from core.apps import AppSpec
from core.hubspot.models import HubSpotCompany

SEARCH_MIN: Final = 2  # the fewest letters a search word has before anything is looked up
HUBSPOT: Final = "hubspot_company"
NONE: Final = "none"
PICK_TITLE: Final = "Some fields need a fix"
PICK_FROM_LIST: Final = "Pick the client job from the list."
JOB_GONE: Final = "That job isn't in the list any more. Pick another, or No client."


@dataclass(frozen=True)
class Job:
    """A claim's client job as it is saved. `none`: no id and no label."""

    kind: str
    id: str | None
    label: str | None


NO_JOB: Final = Job(kind=NONE, id=None, label=None)


def refused(message: str) -> Problem:
    return Problem(
        422,
        PICK_TITLE,
        message,
        code="job_not_found",
        errors=[{"field": "body.job_id", "message": message}],
    )


def _like(words: str) -> str:
    """The words as a LIKE pattern that matches them anywhere, with LIKE's own marks escaped."""
    escaped = words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def companies(
    session: AsyncSession, q: str, limit: int, offset: int = 0
) -> tuple[list[JobPickOut], bool]:
    """A page of HubSpot companies from our copy whose name matches, and whether there are more:
    a name that starts with the words first, then shorter names. With fewer than 2 letters: none,
    so the list never dumps every company."""
    words = " ".join(q.split())
    if len(words) < SEARCH_MIN:
        return [], False
    starts = func.lower(HubSpotCompany.name).like(_like(words.lower())[1:], escape="\\")
    found = await session.execute(
        select(HubSpotCompany.hubspot_id, HubSpotCompany.name, HubSpotCompany.city)
        .where(HubSpotCompany.name.ilike(_like(words), escape="\\"))
        .order_by(
            starts.desc(),
            func.length(HubSpotCompany.name),
            HubSpotCompany.name,
            HubSpotCompany.hubspot_id,
        )
        .limit(limit + 1)
        .offset(offset)
    )
    rows = found.all()
    listed = [
        JobPickOut(kind="hubspot_company", id=row.hubspot_id, label=row.name, detail=row.city)
        for row in rows[:limit]
    ]
    return listed, len(rows) > limit


async def picks(
    session: AsyncSession, specs: Sequence[AppSpec], q: str, limit: int, offset: int = 0
) -> JobPicksOut:
    """The jobs to pick from for a search word. The first page: at most `limit` Ops jobs, then
    at most `limit` HubSpot companies, then "No client (office cost)". A later page (`offset`)
    has the next HubSpot companies only. A word under 2 letters looks nothing up: the first page
    is "No client (office cost)" alone."""
    words = " ".join(q.split())
    none = JobPickOut(kind="none", id=None, label=NO_CLIENT, detail=None)
    if len(words) < SEARCH_MIN:
        return JobPicksOut(picks=[none] if offset == 0 else [], more=False)
    listed: list[JobPickOut] = []
    if offset == 0:
        offered = await job_picks.search(session, specs, words, limit)
        listed += [
            JobPickOut(kind="ops_job", id=pick.id, label=pick.label, detail=None)
            for pick in offered
            if pick.kind == "ops_job"
        ]
    found, more = await companies(session, words, limit, offset)
    listed += found
    if offset == 0:
        listed.append(none)
    return JobPicksOut(picks=listed, more=more)


async def checked(
    session: AsyncSession, specs: Sequence[AppSpec], kind: str, job_id: str | None
) -> Job:
    """The job to save for what was picked, with the label we hold for it, or the plain refusal:
    a kind with no id, an id with no kind, or an id that isn't in the list."""
    picked = (job_id or "").strip()
    if kind == NONE:
        if picked:
            raise refused(PICK_FROM_LIST)
        return NO_JOB
    if not picked:
        raise refused(PICK_FROM_LIST)
    if kind == HUBSPOT:
        name = await session.scalar(
            select(HubSpotCompany.name).where(HubSpotCompany.hubspot_id == picked)
        )
        if name is None or not name.strip():
            raise refused(JOB_GONE)
        return Job(kind=kind, id=picked, label=name.strip()[: LIMITS["claim.job_label"]])
    offered = await job_picks.find(session, specs, kind, picked)
    if offered is None:
        raise refused(JOB_GONE)
    return Job(kind=kind, id=offered.id, label=offered.label[: LIMITS["claim.job_label"]])
