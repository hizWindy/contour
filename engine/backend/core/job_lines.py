"""A deal's job and a company's jobs, for the other tabs' pages (PLAN-V35 T4-4): a won deal's page
shows its job's stage and handover, and a company's page shows its jobs.

The jobs live in a project's own tables (Ops), and the core never imports a project. So the
project that keeps jobs hands over one reader in `AppSpec.job_lines`, with the tick that opens
its jobs. The core's route (`core/api/job_lines.py`) asks it for someone with that tick, and
answers with no jobs for anyone else: a page of another tab never gets an error because its
reader lacks the Ops tick.

- **Fixed rules, no AI.** The reader reads its own tables only: no Claude, no HubSpot request and
  no website. It never writes.
- **A line** (`JobLine`) is a job as a row on another page: its client, site, stage, handover day,
  whether it is late or over budget by the project's own rules, one line of words ready to show,
  and the page that opens it. Never a person's email address or phone number, and no note text.
- **Never a deleted job.**
"""

from collections.abc import Awaitable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import TYPE_CHECKING, Final, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from core.apps import AppSpec

LINES_MAX: Final = 20  # the most jobs a page of another tab shows


@dataclass(frozen=True)
class JobLine:
    """One job, as a row on another tab's page."""

    id: str
    client_name: str
    site_address: str
    stage: str
    stage_label: str  # the stage in the words on screen
    done: bool
    handover_day: date | None  # the day handed over, else expected, else agreed
    late: bool
    days_late: int
    over_budget: bool
    status_label: str  # On time, Late or Done
    line: str  # ready to show, like "On site. Handover due Thu 10 Dec. On time."
    link: str  # the job's own page, like /ops/jobs?job=<id>


@dataclass(frozen=True)
class JobLinesFound:
    lines: tuple[JobLine, ...]  # open jobs first, the soonest handover first
    total: int  # how many there are in all


class JobLinesReader(Protocol):
    """(session, now, deal_id or company_id, limit): that deal's job, or that company's jobs."""

    def __call__(
        self,
        session: AsyncSession,
        now: datetime,
        /,
        *,
        deal_id: str | None,
        company_id: str | None,
        limit: int,
    ) -> Awaitable[JobLinesFound]: ...


@dataclass(frozen=True)
class JobLines:
    """The hook (see the module text). `feature` is the tick that opens the project's jobs."""

    app: str
    feature: str
    read: JobLinesReader


def hook_of(specs: Sequence["AppSpec"]) -> JobLines | None:
    """The loaded project that keeps jobs, or None. Read with a default, so a project written
    before this hook says nothing."""
    for spec in specs:
        found: JobLines | None = getattr(spec, "job_lines", None)
        if found is not None:
            return found
    return None
