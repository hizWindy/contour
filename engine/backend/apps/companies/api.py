"""Companies endpoints, under /api/v1/companies (PLAN-V10).

Everyone with the Companies tick sees the HubSpot copy. A person who also has the Lead Finder tick
sees its good leads that aren't in HubSpot yet, and its column and panel section. The server leaves
those out for anyone else: hiding them in the browser would not be enough (PLAN-V10 B2).

This file has the reads. The call prep routes are in api_preps.py, the script edits and style
notes (PLAN-V14) in api_script.py, the call notes (PLAN-V17) in api_notes.py, Meetings
(PLAN-V17) in api_meetings.py, the Assistant (PLAN-V22) in api_assistant.py, Deals (PLAN-V29)
in api_deals.py, and Try again, call tips, Plan my day, what we promised and the week's summary
(PLAN-V41) in api_try_again.py, api_call_tips.py, api_day_plan.py, api_promises.py and
api_week_summary.py.
"""

from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.companies import (
    api_assistant,
    api_call_tips,
    api_day_plan,
    api_deals,
    api_meetings,
    api_notes,
    api_preps,
    api_promises,
    api_script,
    api_try_again,
    api_week_summary,
    api_weekly,
    meeting_store,
    store,
)
from apps.companies.accounts import api as accounts_api
from apps.companies.accounts import picks as account_picks
from apps.companies.deals.stages import DealState
from apps.companies.deps import LeadsDep
from apps.companies.live_voice import api as live_voice_api
from apps.companies.research import api as research_api
from apps.companies.schemas import (
    CompanyDetail,
    CompanyFacets,
    CompanyPage,
    CompanySearch,
    SortKey,
    SortOrder,
    Source,
)
from core import demo
from core.api.access import SignedInDep, can_feature, feature_not_allowed, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import OFFSET_MAX, SafeText
from core.api.signin import NowDep
from core.auth import users

router = APIRouter()
ACCOUNTS_FEATURE: Final = "companies.research"  # My accounts goes with Research (choice 2)


Key = Annotated[
    str,
    Path(
        min_length=1,
        max_length=64,
        description="A HubSpot company id, or lead:<id> for a lead not in HubSpot yet",
    ),
]


def not_found() -> Problem:
    return Problem(
        404,
        "We can't find that company",
        "It may have been removed, or it isn't open to your account. Go back to the list "
        "and pick it again.",
        code="company_not_found",
    )


@router.get(
    "",
    response_model=CompanyPage,
    dependencies=[Depends(need("companies.companies", "companies.call_logs"))],
    summary="List companies",
    description=(
        "One page of companies from the HubSpot copy. `sort`: `last_activity` (the default: "
        "the newest of HubSpot's Last activity date and Last contacted, newest first), `name`, "
        "`staff`, `lease` or `last_talk`; `order` turns it round. An empty value goes last, "
        "then ties go A to Z. With the Lead Finder tick, its good leads that aren't in HubSpot "
        "yet are added (`source` lead, with no last activity, so they come last), and each row "
        "has the Lead Finder's newest result. `q` looks in the name, website and industry. "
        "`city` matches the company's city or any of its offices. `worth_a_call` keeps only my "
        "HubSpot companies most worth a call this month (My accounts, PLAN-V29): it needs the "
        "Research tick (403 `feature_not_allowed` without), and with no HubSpot user it finds "
        "none. `new_sign` keeps only the HubSpot companies with a new sign: fresh news a project "
        "kept when it left the company out (PLAN-V36), shown on the row as `new_sign`."
    ),
)
async def list_companies(
    session: SessionDep,
    leads: LeadsDep,
    auth: SignedInDep,
    q: Annotated[SafeText | None, Query(max_length=200)] = None,
    city: Annotated[SafeText | None, Query(max_length=120)] = None,
    owner: Annotated[SafeText | None, Query(max_length=120)] = None,
    deal: DealState | None = None,
    source: Source | None = None,
    sort: SortKey = "last_activity",
    order: SortOrder | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = store.PAGE_SIZE,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
    worth_a_call: Annotated[
        bool, Query(description="Only my companies worth a call this month (My accounts)")
    ] = False,
    new_sign: Annotated[
        bool, Query(description="Only the HubSpot companies with a new sign (PLAN-V36)")
    ] = False,
) -> CompanyPage:
    only: tuple[str, ...] | None = None
    if worth_a_call:
        if not can_feature(auth, ACCOUNTS_FEATURE):
            raise feature_not_allowed(ACCOUNTS_FEATURE, await users.platform_admin_name(session))
        only = tuple(await account_picks.pick_ids(session, auth))
    query = store.ListQuery(
        q=q or None,
        city=city or None,
        owner=owner or None,
        deal=deal,
        source=source,
        sort=sort,
        order=order,
        limit=limit,
        offset=offset,
        only=only,
        new_sign=new_sign,
    )
    return await store.list_companies(session, query, leads)


@router.get(
    "/facets",
    response_model=CompanyFacets,
    dependencies=[Depends(need("companies.companies"))],
    summary="What the filters offer",
    description="The cities, with how many companies have an office there, and the owners.",
)
async def company_facets(session: SessionDep, leads: LeadsDep) -> CompanyFacets:
    return await store.facets(session, leads)


@router.get(
    "/search",
    response_model=CompanySearch,
    dependencies=[
        Depends(
            need(
                "companies.call_prep",
                "companies.companies",
                "companies.call_logs",
                "companies.meetings",
            )
        )
    ],
    summary="Matches for the prep box",
    description=(
        "Up to 4 people (once HubSpot's contacts are copied) and up to 4 companies whose name "
        "matches `q`, best first. Fewer than 2 letters give nothing."
    ),
)
async def search_companies(
    session: SessionDep,
    leads: LeadsDep,
    q: Annotated[SafeText, Query(max_length=120)],
) -> CompanySearch:
    return await store.search(session, q, leads)


# The prep, script, call note, meeting and Assistant routes have fixed paths (/preps/...,
# /script-edits, /script-style/..., /call-notes/..., /meetings/..., /assistant/...), so they go
# before /{key}.
router.include_router(api_preps.router)
router.include_router(api_script.router)
router.include_router(api_notes.router)
router.include_router(api_meetings.router)
router.include_router(api_assistant.router)
router.include_router(api_deals.router)  # PLAN-V29: Deals
router.include_router(live_voice_api.router)  # PLAN-V28: live voice
router.include_router(research_api.router)  # PLAN-V29 T3-2: Research
router.include_router(accounts_api.router)  # PLAN-V29 T4-1: My accounts
router.include_router(api_weekly.router)  # PLAN-V35 T5-2: the weekly report
router.include_router(api_try_again.router)  # PLAN-V41 T3-1: who to ring again
router.include_router(api_call_tips.router)  # PLAN-V41 T3-8: what my best calls share
router.include_router(api_day_plan.router)  # PLAN-V41 T3-5: Plan my day
router.include_router(api_promises.router)  # PLAN-V41 T3-3: what we promised
router.include_router(api_week_summary.router)  # PLAN-V41 T2-6: my week, summed up


@router.get(
    "/{key}",
    response_model=CompanyDetail,
    dependencies=[Depends(need("companies.companies"))],
    summary="One company",
    description=(
        "What it does, its offices, deals and owner, the last talk, saved notes under 30 days "
        "old from any project, and (with HubSpot's contacts and calls) its people and calls. "
        "The Lead Finder section comes only with the Lead Finder tick. `meetings`: its next "
        "three client meetings and its last 20, while Meetings are on and HubSpot's meetings "
        "are read; each says whether the Meetings page lists it (`in_meetings`). `calls_more` "
        "and `meetings_more` say it has older calls or meetings than the 20 sent. 404 "
        "`company_not_found` when there is no such company, or it isn't open to this account."
    ),
)
async def get_company(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    leads: LeadsDep,
    auth: SignedInDep,
    source: api_meetings.SourceDep,
    now: NowDep,
    key: Key,
) -> CompanyDetail:
    if not store.valid_key(key):
        raise not_found()
    detail = await store.company_detail(session, key, leads)
    if detail is None:
        raise not_found()
    # Meetings are the Assistant's: each one on the record opens a page of it. So none while
    # the demo site hides the Assistant (PLAN-V39 T4-3). On live it always shows.
    if not demo.shows(request.app, "assistant"):
        return detail
    meetings = await meeting_store.company_meetings(
        session,
        key,
        source=source,
        settings=settings,
        now=now,
        me=await meeting_store.my_owner(session, auth, source),
        user_id=auth.user.id if auth is not None else None,
    )
    detail.meetings, detail.meetings_more = meetings.items, meetings.more_past
    # Calendar says which were booked here: nothing while the demo site hides it.
    await meeting_store.mark_booked_here(session, demo.shown_apps(request.app), detail.meetings)
    return detail
