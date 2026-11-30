"""My accounts' routes (PLAN-V29 T4-1, for T4-2's screens), under /api/v1/companies/accounts.

Behind the Research tick (`companies.research`, which also opens My accounts): reading needs it,
and a Viewer may read. No route here starts a scan: the monthly job does, or the Platform admin's
"Run now" on Admin, Schedules (`POST /schedules/{id}/run`), so no Viewer ever can.

- `GET /picks`: my companies most worth a call this month, best first, a page at a time. Today's
  "Worth a call this month" reads its first 5.

The Companies list's "Worth a call" filter is `GET /companies?worth_a_call=true` (`api.py`).
"""

from datetime import date
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Query

from apps.companies.accounts import picks
from apps.companies.accounts.schemas import AccountPicksPage
from apps.companies.deps import LeadsDep
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep

router = APIRouter(prefix="/accounts")

READ: Final = need("companies.research")
MONTH_PATTERN: Final = r"^20[0-9]{2}-(0[1-9]|1[0-2])$"


@router.get(
    "/picks",
    response_model=AccountPicksPage,
    dependencies=[Depends(READ)],
    summary="My accounts worth a call this month",
    description=(
        "Free: our database only (PLAN-V29 choices 26 and 27). The signed-in person's HubSpot "
        "companies most worth a call, from the newest monthly scan that covers them (or "
        "`month`, like 2026-12), best first: Jump on this now first, then the score. Each has "
        "its reasons, each with its source, day and link. The property tools' lease ends show "
        "only with a Lead Finder tick. `scan` says how the month's scan went, and `scan_on` and "
        "`next_scan_on` when the next one runs. With no list, `empty_reason` says why: nobody "
        "signed in, no HubSpot user or not linked yet, the scan is off or hasn't run, it is "
        "running, or no company showed a change. Today's part asks with `limit=5`. Needs the "
        "Research tick."
    ),
)
async def my_picks(
    session: SessionDep,
    auth: SignedInDep,
    leads: LeadsDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=100, description="Companies on a page")] = 50,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX, description="Companies to skip")] = 0,
    month: Annotated[
        str | None,
        Query(pattern=MONTH_PATTERN, description="Another month's list, like 2026-11"),
    ] = None,
) -> AccountPicksPage:
    shown = date.fromisoformat(f"{month}-01") if month is not None else None
    return await picks.picks_page(
        session, auth=auth, leads=leads, now=now, limit=limit, offset=offset, month=shown
    )
