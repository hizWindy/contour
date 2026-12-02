"""Core Signal's use, for Admin (PLAN-V30 T1-2, choice 12). Platform admin only, like the Health
tab beside it.

- `GET /coresignal/usage`: this month's credits against the month's budget (with its level: ok,
  amber from 80%, stopped once a company read no longer fits), Core Signal's own balance from its
  newest answer, this month's newest error, and each month's calls and credits by purpose, this
  month first. Read from the call log only: it asks Core Signal nothing and costs nothing.
"""

from typing import Annotated

from fastapi import APIRouter, Query

from core.api.deps import SessionDep, SettingsDep
from core.api.signin import NowDep, PlatformAdminDep
from core.coresignal.usage import CoreSignalUsage, usage_of

router = APIRouter(prefix="/coresignal", tags=["coresignal"])


@router.get(
    "/usage",
    response_model=CoreSignalUsage,
    summary="Core Signal's credits this month and the months before, for Admin",
    description=(
        "This month's credits against the month's budget, Core Signal's own balance from its "
        "newest answer, this month's newest error, and each month's calls and credits by "
        "purpose (research, trigger, tracking, check, alerts), this month first. Months are "
        "Melbourne months. Read from the call log only, so it is free and asks Core Signal "
        "nothing. For the Platform admin."
    ),
)
async def coresignal_usage(
    session: SessionDep,
    settings: SettingsDep,
    now: NowDep,
    admin: PlatformAdminDep,
    months: Annotated[
        int, Query(ge=1, le=12, description="How many months, this one included")
    ] = 3,
) -> CoreSignalUsage:
    return await usage_of(
        session, budget=settings.coresignal_monthly_credits, now=now, months=months
    )
