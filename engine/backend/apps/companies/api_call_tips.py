"""Call tips' route (PLAN-V41 T3-8, choice 40), under /api/v1/companies/call-tips.

Behind the Call logs tick, where History is. **It answers only for the person who is signed in:**
it takes nobody's id, so an Admin gets their own tips too, and there is no way to ask for someone
else's. Admin's Data tab shows who has tips and when they were written, never a word of them. It
asks HubSpot and Claude nothing, so it is free. The rules are in `call_tips.py`.
"""

from fastapi import APIRouter, Depends

from apps.companies.call_tips import MyCallTips, my_tips
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.signin import NowDep

router = APIRouter(prefix="/call-tips")


@router.get(
    "",
    response_model=MyCallTips,
    dependencies=[Depends(need("companies.call_logs"))],
    summary="What my best calls share",
    description=(
        "Up to 3 things my best calls share, like 'You asked about the lease in 6 of your 9 best "
        "calls.', each with the calls that show it. A best call got through, has a note, and led "
        "to a meeting there within 21 days or to a deal within 30. AI names them every 4 weeks, "
        "on a Monday, and code counts them. Without them, `state` and `sentence` say why, like "
        "too few calls. **Only mine, for an Admin too:** nobody can ask for someone else's. Free: "
        "our own tables only."
    ),
)
async def get_my_call_tips(
    session: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> MyCallTips:
    return await my_tips(session, auth.user if auth is not None else None, settings, now)
