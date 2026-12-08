"""The Lead Finder's part of a person's AI work (PLAN-V31 T2-4, choice 19): its runs.

`GET /api/v1/running` (core/ai_work.py) lists the runs the person started that are going now, or
ended in the last 10 minutes, for the top bar's "Running: 2". One small query of the person's
own runs (`core.runs`, `ix_runs_started_by`). Never a schedule's run, and never a research of one
company from the Research tab or the Assistant (`from_assistant`): Companies lists those as
research, with their report.

A run's subject reads after a verb, like "new leads in Perth" or "Northwind and 2 more". A run has
no steps of its own here: its page keeps its progress bar and feed. A run that ended without its
leads (failed, stopped or cut off by a restart) is failed, with its own words.
"""

from collections.abc import Mapping, Sequence
from typing import Any, Final

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.ai_work import MOST, AiWorkPart, WorkAsk, WorkItem, whose
from core.runs.manager import FAILED_SHORT
from core.runs.models import Run

APP: Final = "lead_finder"
GOING: Final = ("queued", "running")
TICKS: Final = ("lead_finder.results", "lead_finder.start_run")  # a run's page needs one
# A run's "Australia" is the rest of the country, past the cities it names, or the whole country
# when it is the run's only place (as the run's page says).
AUSTRALIA: Final = "Australia"
REST_OF_AUSTRALIA: Final = "the rest of Australia"
ALL_OF_AUSTRALIA: Final = "all of Australia"


def _and_list(words: Sequence[str]) -> str:
    """ "Melbourne, Adelaide and Perth"."""
    if len(words) <= 1:
        return "".join(words)
    return f"{', '.join(words[:-1])} and {words[-1]}"


def _place(city: str, *, alone: bool) -> str:
    """A run's place in words: "Perth", "the rest of Australia", or "all of Australia" alone."""
    if city != AUSTRALIA:
        return city
    return ALL_OF_AUSTRALIA if alone else REST_OF_AUSTRALIA


def run_subject(mode: str, params: Mapping[str, Any]) -> str:
    """What a run works on, to read after a verb: "new leads in Perth and the rest of Australia",
    "new leads in all of Australia", "the HubSpot watchlist", "the test set", or the companies
    asked for: "Northwind and 2 more"."""
    if mode == "discovery":
        cities = [str(city) for city in params.get("cities") or []]
        places = [_place(city, alone=len(cities) == 1) for city in cities]
        return f"new leads in {_and_list(places)}" if places else "new leads"
    if mode == "company":
        names = [
            str(company.get("name") or "").strip()
            for company in params.get("companies") or []
            if isinstance(company, Mapping)
        ]
        names = [name for name in names if name]
        if names:
            more = len(names) - 1
            return names[0] + (f" and {more} more" if more else "")
        return "companies by name"
    if mode == "watchlist":
        return "the HubSpot watchlist"
    if mode == "testset":
        return "the test set"
    return "a Lead Finder run"


async def my_runs(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's own runs going now or ended since `ask.since`, newest first (with
    `ask.others`, everyone else's, PLAN-V36 T5-1). A deleted run (PLAN-V34) is left out."""
    rows = await session.execute(
        select(
            Run.id,
            Run.mode,
            Run.params,
            Run.status,
            Run.error,
            Run.stop_reason,
            Run.created_at,
            Run.finished_at,
            Run.started_by,
        )
        .where(
            Run.app == APP,
            whose(Run.started_by, ask),
            Run.schedule_id.is_(None),
            Run.params["from_assistant"].as_boolean().is_not(True),
            Run.deleted_at.is_(None),
            or_(Run.status.in_(GOING), Run.finished_at >= ask.since),
        )
        .order_by(Run.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem] = []
    for row in rows.all():
        going = row.status in GOING
        failed = not going and row.status != "done"
        items.append(
            WorkItem(
                kind="lead_finder_run",
                id=row.id,
                subject=run_subject(row.mode, row.params or {}),
                status="running" if going else "failed" if failed else "ready",
                started_at=row.created_at,
                link=f"/runs/{row.id}",
                finished_at=None if going else row.finished_at,
                error=(row.error or row.stop_reason or FAILED_SHORT) if failed else None,
                by=row.started_by,
            )
        )
    return items


AI_WORK: Final = (AiWorkPart(kind="lead_finder_run", ticks=TICKS, read=my_runs),)
