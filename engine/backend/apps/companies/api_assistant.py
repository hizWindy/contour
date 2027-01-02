"""The Assistant's routes (PLAN-V22, the contract's parts 1 to 4), under
/api/v1/companies/assistant.

Behind the Call logs or the Meetings tick; adding a task takes the Deals tick too, but only on a
deal (PLAN-V29 T5-4: the Deals tab's "Make it a task"). Viewers get no V (choice 18), so the
command step refuses one, though it changes nothing; every route that changes something refuses
one too. The services are assistant.py (the command), today.py (Today), assistant_tasks.py (a
task on its own, Done and reopen), tasks_page.py (the Tasks page, PLAN-V33 Part 3),
team_email.py (the team email), assistant_find.py (a company said again on the card, PLAN-V24)
and assistant_research.py (research in the Assistant, PLAN-V27 Part 4).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Path, Query, Request, Response

from apps.companies import (
    assistant_add,
    assistant_find,
    assistant_learned,
    assistant_names,
    assistant_research,
    assistant_tasks,
    tasks_page,
    team_email,
    today,
)
from apps.companies.api_meetings import SourceDep, WriterDep
from apps.companies.assistant import Assistant, CommandLimit, check_on, read_command
from apps.companies.assistant_add import CompanyAdds
from apps.companies.assistant_find import Context, EstimateFn
from apps.companies.assistant_names import HintCache
from apps.companies.assistant_rank import Asker
from apps.companies.assistant_schemas import (
    FIND_WORDS_MAX_CHARS,
    RESEARCH_NAME_MAX_CHARS,
    AssistantCommand,
    AssistantCommandIn,
    AssistantCompanyAdded,
    AssistantCompanyFind,
    AssistantCompanyIn,
    AssistantCompanyPreview,
    AssistantEmailIn,
    AssistantNames,
    AssistantResearch,
    AssistantResearchIn,
    AssistantResearchStarted,
    AssistantTaskIn,
    AssistantTaskMoved,
    AssistantTaskMoveIn,
    AssistantTaskPanel,
    AssistantTasks,
    LearnedNameIn,
    LearnedNamePage,
    TasksView,
    TeamEmail,
    Today,
)
from apps.companies.deals import not_now
from apps.companies.deals.not_now import DealNotNowOut
from apps.companies.deps import LeadsDep
from apps.companies.notes import MELBOURNE
from apps.companies.tasks_page import TasksCopy
from apps.companies.team_email import TeamEmailBook
from apps.companies.today import DoneToday, TaskCopy
from core import demo
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import OFFSET_MAX, SafeText
from core.api.runs import IDEMPOTENCY_PATTERN, manager_of
from core.api.signin import AdminDep, NowDep
from core.config import Settings
from core.hubspot.writer import WriteOut

router = APIRouter(prefix="/assistant")


def assistant_state(request: Request) -> Assistant:
    """The app's command step, made on first use. A test puts its own in app.state."""
    found: Assistant | None = getattr(request.app.state, "assistant", None)
    if found is None:
        found = Assistant()
        request.app.state.assistant = found
    return found


async def assistant_on(settings: SettingsDep) -> Settings:
    """The settings in use, once the command step works (409 `assistant_off` otherwise)."""
    return check_on(settings)


def run_estimate(request: Request) -> EstimateFn | None:
    """The run manager's estimate, for what a research costs. None while the run engine isn't
    running: the card then says the plan's US$0.40."""
    manager = getattr(request.app.state, "run_manager", None)
    return manager.estimate if manager is not None else None


def task_copy(request: Request) -> TaskCopy:
    """Each person's HubSpot tasks, kept for 5 minutes, made on first use. A test puts its own in
    app.state."""
    found: TaskCopy | None = getattr(request.app.state, "today_tasks", None)
    if found is None:
        found = TaskCopy()
        request.app.state.today_tasks = found
    return found


def tasks_copy(request: Request) -> TasksCopy:
    """The Tasks page's views, each kept for 5 minutes (PLAN-V33 T3-2), made on first use. A test
    puts its own in app.state."""
    found: TasksCopy | None = getattr(request.app.state, "tasks_page", None)
    if found is None:
        found = TasksCopy()
        request.app.state.tasks_page = found
    return found


def done_today(request: Request) -> DoneToday:
    """Each person's tasks done today, for My week, counted with their tasks' reads (PLAN-V33
    T4-1), made on first use. A test puts its own in app.state."""
    found: DoneToday | None = getattr(request.app.state, "today_done", None)
    if found is None:
        found = DoneToday()
        request.app.state.today_done = found
    return found


def task_limit(request: Request) -> CommandLimit:
    """The tasks each person may add in a minute (20, TBC), made on first use. A test puts its
    own in app.state."""
    found: CommandLimit | None = getattr(request.app.state, "task_limit", None)
    if found is None:
        found = assistant_tasks.task_limit()
        request.app.state.task_limit = found
    return found


def team_email_book(request: Request) -> TeamEmailBook:
    """Each person's team emails today and the keys already sent, made on first use. A test
    puts its own in app.state."""
    found: TeamEmailBook | None = getattr(request.app.state, "team_email", None)
    if found is None:
        found = TeamEmailBook()
        request.app.state.team_email = found
    return found


def name_hints(request: Request) -> HintCache:
    """Each person's hint list, kept for 5 minutes, made on first use. A test puts its own in
    app.state."""
    found: HintCache | None = getattr(request.app.state, "name_hints", None)
    if found is None:
        found = HintCache()
        request.app.state.name_hints = found
    return found


def company_adds(request: Request) -> CompanyAdds:
    """The companies each person may add in a minute (5, TBC), and one add at a time, made on
    first use. A test puts its own in app.state."""
    found: CompanyAdds | None = getattr(request.app.state, "company_adds", None)
    if found is None:
        found = CompanyAdds()
        request.app.state.company_adds = found
    return found


AssistantDep = Annotated[Assistant, Depends(assistant_state)]
CompanyAddsDep = Annotated[CompanyAdds, Depends(company_adds)]
HintsDep = Annotated[HintCache, Depends(name_hints)]
AssistantOnDep = Annotated[Settings, Depends(assistant_on)]
TaskCopyDep = Annotated[TaskCopy, Depends(task_copy)]
TasksCopyDep = Annotated[TasksCopy, Depends(tasks_copy)]
DoneTodayDep = Annotated[DoneToday, Depends(done_today)]
EmailBookDep = Annotated[TeamEmailBook, Depends(team_email_book)]
TaskLimitDep = Annotated[CommandLimit, Depends(task_limit)]
TaskId = Annotated[
    str, Path(min_length=1, max_length=32, pattern=r"^[0-9]+$", description="HubSpot's task id")
]
CardKey = Annotated[
    str,
    Header(
        min_length=1,
        max_length=64,
        pattern=IDEMPOTENCY_PATTERN,
        description="Any unique text (a UUID is fine), made when the review card opens. A "
        "repeated key from the same person gives back the first answer, and sends nothing again",
    ),
]
CHANGES = need("companies.call_logs", "companies.meetings", write=True)
# A task on its own: the Deals tab's "Make it a task" too (PLAN-V29 T5-4, choice 35). With the
# Deals tick only, the service takes a task only on a deal (`assistant_tasks.may_add_any_task`).
TASK_CHANGES = need("companies.call_logs", "companies.meetings", "companies.deals", write=True)


@router.post(
    "/command",
    response_model=AssistantCommand,
    dependencies=[Depends(need("companies.call_logs", "companies.meetings", write=True))],
    summary="Read a command",
    description=(
        "Turns one thing a rep said or typed into one action for the review card: `pre_read`, "
        "`log_call`, `task`, `email`, `open` or `research`, or on an open card (`card`) "
        "`change`, `send` or `cancel`. `research` (PLAN-V27 T4-1, 'Research Northwind') comes "
        "with `research`: what we know and what happens next, settled from our copies with no "
        "Claude request (see GET /assistant/research); plainly 'research' and a name, or "
        "'research' alone, needs no Claude request at all. `book_meeting`, `move_meeting` and "
        "`cancel_meeting` (PLAN-V35 T6-4, 'Meeting with Jo at Northwind, Tuesday 10') come "
        "with `booking`: the company and the guest as HubSpot ids, the day and the time read "
        "by code in my own time zone, the length, the place and an online meeting's platform, "
        "named as POST /calendar/bookings/draft takes them, for a new meeting what it is about "
        "(`about`) and what was heard and fits no part (`unplaced`), and for a move or a cancel "
        "which of my own upcoming bookings is meant (`found`, or `choices` when several fit or "
        "none does). They book, move and cancel nothing: the review card is the confirm, and it "
        "calls Calendar's own routes. Without the Book meetings tick, with Calendar off or Outlook "
        "not connected, `booking.state` says which and `read_back` says so in plain words. "
        "With `is_booking` (PLAN-V41 T2-9, the booking form's 'Speak it') the words are one "
        "meeting to book, whatever they say, so the answer is only ever `book_meeting` or "
        "`unclear`: a part that wasn't said is null, `unsure` doesn't ask for it, and 'send it' "
        "sends nothing. "
        "Anything else is `unknown`, and `read_back` lists what the Assistant can do. "
        "Words too unclear to make a command are `unclear` (PLAN-V23): `read_back` holds the "
        "words as heard and `unsure` the stop line; words too short to be a command (like 'um') "
        "are `unclear` with no Claude request. "
        "One small Claude request, on the call notes' model and within their cap for one note; "
        "a card's plain 'send it' or 'cancel' needs none. Claude gets only the words (emails and "
        "phone numbers blanked), today's date and an open card's box names. Code finds the "
        "company, the person, the meeting and the teammates in our HubSpot copy: each comes "
        "back as `heard`, then `found` (one match) or `choices` (two or more, best first). With "
        "no company named, the one on screen (`on_page`). A company is found in this order: the "
        "one on screen when the words are close to it, the team's learned names, our copy, "
        "then HubSpot's own search (one free request), which reads what it finds into our copy "
        "(`from_hubspot`). Found nowhere after HubSpot was searched: `can_add`, so the card may "
        "offer to add it. With no HubSpot connection it isn't searched, and `can_add` is false. "
        "It writes nothing to HubSpot, sends nothing and keeps no copy of the words; its cost "
        "goes to the search log. Behind the Call logs or "
        "the Meetings tick; a Viewer gets 403 `viewer_read_only`. 409 `assistant_off` while "
        "call notes or their AI sort are off, or Claude isn't set up. 422 `command_empty`, or "
        "`command_too_long` over 2,000 characters. 429 `too_many_commands` over 20 in a minute "
        "for one person, with `Retry-After`. 503 `claude_unavailable` when Claude takes over 15 "
        "seconds, is down, or today's limit is reached, with `Retry-After`."
    ),
)
async def read_assistant_command(
    body: AssistantCommandIn,
    request: Request,
    session: SessionDep,
    settings: AssistantOnDep,
    auth: SignedInDep,
    leads: LeadsDep,
    source: SourceDep,
    assistant: AssistantDep,
    now: NowDep,
) -> AssistantCommand:
    return await read_command(
        session,
        body,
        assistant=assistant,
        settings=settings,
        auth=auth,
        meetings=source,
        leads=leads,
        now=now,
        app=request.app,
        estimate=run_estimate(request),
    )


@router.get(
    "/today",
    response_model=Today,
    dependencies=[Depends(need("companies.call_logs", "companies.meetings"))],
    summary="Today",
    description=(
        "The Assistant's first page, the most urgent first (`parts` says which this person "
        "sees). `tasks`: my open HubSpot tasks, overdue first, then today's, then the next 7 "
        "days' (Melbourne days), at most 100, latest due kept (`tasks_more` counts older overdue "
        "ones). They are read from HubSpot (two free requests: the tasks, then their companies) "
        "and kept for 5 minutes a person; `fresh=true` (Sync) reads them again, but HubSpot is "
        "asked at most once a minute a person. `tasks_state`: `ok`, `no_owner` (no HubSpot link: "
        "the rest still shows), `no_access` (HubSpot won't let the key read tasks), `off` "
        "(HubSpot isn't connected), `failed` (HubSpot didn't answer and no earlier read is "
        "kept) or `none` (PLAN-V23 T3-3: my account has no HubSpot user, so HubSpot isn't asked "
        "and `parts` is only `pre_reads` and `calls`), with `tasks_sentence` in plain words (none "
        "for `none`); a read that fails after a good one keeps "
        "the good one, and the sentence says from when. `meetings`: mine today and tomorrow, not "
        "cancelled, each with its pre-read (`form`), and my typed-in pre-reads. `pre_reads` "
        "(PLAN-V23 T2-3): the pre-reads sent to me, by my HubSpot user or my own address, for "
        "meetings from today on, soonest first, at most 20, each with the meeting's title and "
        "time, its company, who sent it and `form_id` (one on a Lead Finder lead only for "
        "those who may see the lead). `calls`: my "
        "notes to confirm and those that need a look. `deals`: my open deals whose close date "
        "has passed or whose company nobody has talked to for `quiet_days` days, at most 50 "
        "(`deals_more`). `deal_steps` (PLAN-V29 T5-6): with the Deals tick (never a Viewer), my "
        "active deals with a check to act on, red first, at most 10, each with its top check and "
        "one action, without those I said Not now to. `checked_at`: when the tasks were read. "
        "PLAN-V33 T4-1: each meeting says who is coming (`attendees`, names only) and where its "
        "pre-read is (`pre_read`); deals and deal steps carry `amount_aud`; tasks, meetings, "
        "pre-reads, deals, deal steps and moves carry their `context` (the last contact, the "
        "newest call's note on one line with emails and phone numbers blanked, and the deal), "
        "one read for all of them; `since_yesterday` counts what changed since the last working "
        "day began, each count with its link; `my_week` gives my calls since Monday and my "
        "first meetings this month as Reporting counts them, with targets only for the BD team, "
        "and my tasks done today (one more free HubSpot request, made with each read of my tasks "
        "and kept with them, so HubSpot is still asked at most once a minute a person). "
        "A new part that can't be read is left out, and the rest still shows. "
        "PLAN-V35 T1-4: `items` holds what the other projects add, like Finance's claims to "
        "approve, each for Next up or for Waiting on you (`place`), in a fixed order, at most 5 "
        "in each; a project that can't be read is left out. "
        "No Claude request: it is free. "
        "Behind the Call logs or the Meetings tick (403 `feature_not_allowed`); a Viewer may "
        "read it."
    ),
)
async def read_today(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    copy: TaskCopyDep,
    done: DoneTodayDep,
    now: NowDep,
    leads: LeadsDep,
    fresh: Annotated[
        bool,
        Query(description="Sync: read the tasks from HubSpot again (at most once a minute)"),
    ] = False,
) -> Today:
    return await today.build_today(
        session,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        copy=copy,
        done=done,
        now=now,
        fresh=fresh,
        leads=leads,
        # What the other projects add to Today: none from one the demo site hides now.
        specs=demo.shown_apps(request.app),
        companies_shown=demo.shows(request.app, "companies"),
    )


# --- Not now on a deal's line in Today (PLAN-V29 T5-6, choice 37) --------------------------------

DEAL_CHANGES = need("companies.deals", write=True)
DealId = Annotated[
    str, Path(min_length=1, max_length=32, pattern=r"^[0-9]+$", description="HubSpot's deal id")
]


@router.post(
    "/today/deals/{deal_id}/not-now",
    response_model=DealNotNowOut,
    dependencies=[Depends(DEAL_CHANGES)],
    summary="Not now: hide a deal's line in Today",
    description=(
        "Hides one deal's line in Today's `deal_steps` for 7 days (TBC), for me only. Pressed "
        "again, the 7 days start again. Free: nothing goes to HubSpot. 404 `deal_not_found` "
        "for a deal our copy hasn't. Needs the Deals tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def deal_not_now(
    deal_id: DealId, session: SessionDep, auth: SignedInDep, now: NowDep
) -> DealNotNowOut:
    return await not_now.hide(session, auth, deal_id, now)


@router.delete(
    "/today/deals/{deal_id}/not-now",
    status_code=204,
    dependencies=[Depends(DEAL_CHANGES)],
    summary="Show a deal's line in Today again",
    description=(
        "Takes my Not now away (the toast's Undo): the deal's line shows in Today again at once. "
        "Nothing to take away is fine (204). 404 `deal_not_found` for a deal our copy hasn't. "
        "Needs the Deals tick; a Viewer gets 403 `viewer_read_only`."
    ),
)
async def deal_show_again(deal_id: DealId, session: SessionDep, auth: SignedInDep) -> Response:
    await not_now.show_again(session, auth, deal_id)
    return Response(status_code=204)


# --- The mic's hint list (PLAN-V23 T1-1) ---------------------------------------------------------


@router.get(
    "/names",
    response_model=AssistantNames,
    dependencies=[Depends(CHANGES)],
    summary="The names the mic listens for",
    description=(
        "The names this person is most likely to say, most likely first, each once, at most the "
        "Settings page's number (50 to start): the company on screen (`company_key`), its "
        "people, its open deals' client names and its next meeting's people; my meetings today "
        "and tomorrow and my tasks due (as Today last read them); the companies I called in the "
        "last 30 days, then those I own; my teammates; the companies the mic gets wrong (they "
        "have learned names); then the words fitout, test fit, pre-read and follow up. A "
        "company is said without Pty Ltd and the like. The voice bar loads it when the page is "
        "idle or on the first V: the speech service's hints, and the list a misheard name is "
        "fixed against on every page. It reads our copy only, never HubSpot, so it is free, and "
        "each list is kept for 5 minutes for each person and company on screen. Another rep's "
        "companies stay out unless I called them. Behind the Call logs or the Meetings tick; a "
        "Viewer gets 403 `viewer_read_only` (no V)."
    ),
)
async def read_assistant_names(
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    leads: LeadsDep,
    source: SourceDep,
    copy: TaskCopyDep,
    hints: HintsDep,
    now: NowDep,
    company_key: Annotated[
        SafeText | None,
        Query(max_length=64, description="The company on screen: a HubSpot id, or lead:<id>"),
    ] = None,
) -> AssistantNames:
    return await assistant_names.hint_list(
        session,
        auth=auth,
        settings=settings,
        company_key=company_key,
        leads=leads,
        source=source,
        copy=copy,
        hints=hints,
        now=now,
    )


# --- Research in the Assistant (PLAN-V27 Part 4) -------------------------------------------------


@router.get(
    "/research",
    response_model=AssistantResearch,
    dependencies=[Depends(CHANGES)],
    summary="What we know about a company, before researching it",
    description=(
        "The research card's block for one company the card has settled (PLAN-V27 T4-1): the "
        "choice picked (`company_key`), or a new company by its `name`. It is the command's "
        "`research` again, free, with no Claude request: HubSpot's view from our copy (`new`, "
        "`in_hubspot`, `open_deal`, `dissolved_deal` or `quiet`, with `last_activity`); for "
        "people with a Lead Finder tick, its lead card from the last 30 days and Property "
        "Daily's lease end and size from our copy, each with its day and source (`known`). "
        "`next`: `open_lead` (open the card, no cost), `open_prep` (in HubSpot and not quiet: "
        "open its call prep), `ask` (new or quiet: `question` like 'Research Northwind? About "
        "US$0.40.', with `cost_usd` from past research or US$0.40) or `needs_name`. "
        "`can_start` false: `blocked` has the words ('Researching a new company needs the Lead "
        "Finder. Ask your Platform admin.'). 404 `company_not_found` when `company_key` isn't "
        "open to this person. Behind the Call logs or the Meetings tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def read_assistant_research(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    leads: LeadsDep,
    source: SourceDep,
    now: NowDep,
    name: Annotated[
        SafeText,
        Query(
            max_length=RESEARCH_NAME_MAX_CHARS,
            description="The rep's words for the company, as heard (never a choice's HubSpot "
            "name): the block's `company` comes from them",
            examples=["Northwind"],
        ),
    ] = "",
    company_key: Annotated[
        SafeText | None,
        Query(max_length=64, description="The choice picked: a HubSpot id, or lead:<id>"),
    ] = None,
) -> AssistantResearch:
    context = Context(
        said=name,
        typed=name,
        on_page=None,
        card=None,
        auth=auth,
        settings=settings,
        meetings=source,
        leads=leads,
        now=now,
        today=now.astimezone(MELBOURNE).date(),
        estimate=run_estimate(request),
    )
    return await assistant_research.known_research(session, name, company_key, context)


@router.post(
    "/research",
    response_model=AssistantResearchStarted,
    status_code=201,
    dependencies=[Depends(CHANGES)],
    summary="Research a company",
    description=(
        "Starts a Lead Finder run of one company in the background, after the card's Enter, "
        "'yes' or tap (PLAN-V27 choices 18 to 20), and answers its `run_id` at once: follow it "
        "with GET /runs/{run_id}/events. Each `finding` event is one line with its source, as "
        "it arrives; `company_done` has the lead and its `tier`; `run_finished` ends it. It is "
        "a run like any other: the company cap, the run cap and the daily limit stop it as they "
        "stop a run, and it shows on the Runs page. It asks Claude behind people's own "
        "requests, with at most 2 at once, so nobody else waits. About US$0.34 to 0.42 a "
        "company (TBC). Send the card's `Idempotency-Key`: the same key and body give back the "
        "first run, so a double press starts one. A research of the same company going now "
        "(from the Research tab, or a click a moment ago) comes back with its run and report, "
        "and nothing starts (PLAN-V36 T4-4). Needs the Lead Finder's Start a run tick: "
        "403 `feature_not_allowed` otherwise ('Researching a new company needs the Lead Finder. "
        "Ask your Platform admin.'), and a Viewer gets 403 `viewer_read_only`. Another run "
        "going never stops it (PLAN-V36): 409 `too_many_runs` only past the run engine's safety "
        "net, `idempotency_key_reused` for a key sent with another body. 422 `research_name` "
        "for a name or city that can't be "
        "researched. 503 `runs_not_ready` while the run engine isn't running."
    ),
)
async def start_assistant_research(
    body: AssistantResearchIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    leads: LeadsDep,
    idempotency_key: Annotated[
        str | None,
        Header(
            min_length=1,
            max_length=64,
            pattern=IDEMPOTENCY_PATTERN,
            description="Any unique text (a UUID is fine), made when the card asks. The same key "
            "and body give back the first run",
        ),
    ] = None,
) -> AssistantResearchStarted:
    if not assistant_research.may_start(auth, leads):  # before the run engine is looked up
        raise assistant_research.needs_lead_finder()
    return await assistant_research.start_research(
        session,
        body,
        runs=manager_of(request),
        auth=auth,
        leads=leads,
        key=idempotency_key,
        settings=settings,
    )


# --- A task on its own, Done and reopen (T1-4) ---------------------------------------------------


@router.get(
    "/tasks",
    response_model=AssistantTasks,
    dependencies=[Depends(need("companies.call_logs", "companies.meetings"))],
    summary="Tasks",
    description=(
        "The Tasks page (PLAN-V33 T3-2): one view's open HubSpot tasks of any date, those with "
        "no due date too, at most 500 (TBC). Past it, `more` counts the ones left out: those "
        "with no due date first, then the furthest ahead, and the oldest overdue only when the "
        "tasks due by Sunday fill the cap on their own. "
        "`view`: `mine` (the default); `team`, the owners in my HubSpot teams, me included, as "
        "Meetings' My team (`team_state` says why it is empty); or `assigned`, the tasks Contour "
        "made in my name for someone else (an Assistant task, a pre-read's tasks on the forms I "
        "sent, and my call logs' follow-ups; the newest 1,000, TBC), each read from HubSpot by "
        "id: only the open ones someone else owns, and `more` counts those past the cap. Tasks "
        "made in HubSpot itself aren't in `assigned`. `tasks` come in "
        "five groups by Melbourne days: overdue, today, this_week (to Sunday), later and "
        "no_date. `done` (Mine only): Done lately, my tasks done in the last 14 days (TBC), "
        "newest done first. Each task has its subject, type, due time, status, owner, company "
        "and `can_change` (my own, and not a Viewer). Every task up to the cap comes, so the "
        "type filter and the search work on the page. Read from HubSpot (free: a few searches, "
        "100 tasks a page, and their companies) and kept for 5 minutes a view; `fresh=true` "
        "(Sync) reads again, but HubSpot is asked at most once a minute a view. A Done, an Open "
        "again, a Move or a new task made here or on Today shows at once. `state` and "
        "`sentence` work as Today's `tasks_state` and `tasks_sentence`. No email address or "
        "phone number. No Claude request: it is free. Behind the Call logs or the Meetings "
        "tick (403 `feature_not_allowed`); a Viewer may read it."
    ),
)
async def read_assistant_tasks(
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    source: SourceDep,
    tasks: TasksCopyDep,
    now: NowDep,
    view: Annotated[
        TasksView, Query(description="mine (the default), team (My team) or assigned")
    ] = "mine",
    fresh: Annotated[
        bool,
        Query(description="Sync: read the tasks from HubSpot again (at most once a minute)"),
    ] = False,
) -> AssistantTasks:
    return await tasks_page.build_tasks(
        session,
        app=request.app,
        auth=auth,
        source=source,
        copy=tasks,
        view=view,
        now=now,
        fresh=fresh,
    )


@router.post(
    "/tasks/preview",
    response_model=WriteOut,
    dependencies=[Depends(TASK_CHANGES)],
    summary="Check a task before adding it",
    description=(
        "What adding this task would do: the company as HubSpot has it now (one free read), "
        "the task in words (`plan.tasks`: what, its kind, when it is due and for whom), any "
        "warning (like no HubSpot owner linked to my account, so HubSpot shows it unassigned), "
        "and whether HubSpot can be written now (`can_write`, `waiting_for`). Nothing is sent; "
        "it works while writing is off. `owner_id`: me by default, or a teammate from GET "
        "/team. The task is due at 9:00 am on its day, Melbourne time. Send the card's "
        "`Idempotency-Key`: the send with the same key adds this task once. With `deal_id` "
        "(the Deals tab's 'Make it a task', PLAN-V29), the task is linked to the deal too. 404 "
        "`company_not_found`. 422 `not_in_hubspot` (a Lead Finder company), `task_empty`, "
        "`task_in_past`, `day_out_of_range`, `owner_not_found`, `deal_not_on_company`. 503 "
        "`hubspot_not_connected` or `hubspot_unavailable` (HubSpot didn't answer). Behind the "
        "Call logs, the Meetings or the Deals tick; with the Deals tick only, a task needs "
        "`deal_id` (403 `feature_not_allowed` without it, before anything is checked). A Viewer "
        "gets 403 `viewer_read_only`."
    ),
)
async def preview_assistant_task(
    body: AssistantTaskIn,
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    writer: WriterDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> WriteOut:
    return await assistant_tasks.preview_task(
        session, body, app=request.app, auth=auth, writer=writer, key=idempotency_key, now=now
    )


@router.post(
    "/tasks",
    response_model=WriteOut,
    status_code=201,
    dependencies=[Depends(TASK_CHANGES)],
    summary="Add a task",
    description=(
        "Adds one HubSpot task on the company, for me or a teammate, through the same writer "
        "as a call note's follow-ups. The Deals tab's 'Make it a task' (PLAN-V29 choice 35) "
        "sends a deal review's suggested email here as one task (`kind` `email`, its subject "
        "and lines, `deal_id`), linked to the deal too: Contour sends no email itself. It "
        "answers with the write: `status` (`done` when it is "
        "in HubSpot, `failed` or `uncertain` otherwise) and its step `task:1` in words, with "
        "HubSpot's id once made. HubSpot's search may take a few seconds to show it; Today "
        "shows it at once. Send an `Idempotency-Key`: the same key from the same person gives "
        "back the first write (200), so HubSpot gets one task, even for a double press. A send "
        "that timed out is never sent again blind: HubSpot is searched for it first. 409 "
        "`hubspot_writing_off` while HubSpot can't be written (nothing is sent), `task_sending` "
        "while the same task is being sent. 429 `too_many_tasks` over 20 new tasks in a "
        "minute for one person (TBC), with `Retry-After`; a repeated key isn't counted. 404 "
        "`company_not_found`. 422 `not_in_hubspot`, `task_empty`, `task_in_past`, "
        "`day_out_of_range`, `owner_not_found`, `deal_not_on_company`. 503 "
        "`hubspot_unavailable`. Behind the Call logs, the Meetings or the Deals tick; with the "
        "Deals tick only, a task needs `deal_id` (403 `feature_not_allowed` without it, and "
        "nothing is sent). A Viewer gets 403 `viewer_read_only`."
    ),
    responses={200: {"model": WriteOut, "description": "The first task added with this key"}},
)
async def add_assistant_task(
    body: AssistantTaskIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    writer: WriterDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    limit: TaskLimitDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> WriteOut:
    written, new = await assistant_tasks.add_task(
        session,
        body,
        app=request.app,
        auth=auth,
        settings=settings,
        writer=writer,
        copy=copy,
        limit=limit,
        key=idempotency_key,
        now=now,
        tasks=tasks,
    )
    if not new:
        response.status_code = 200
    return written


@router.post(
    "/tasks/{task_id}/done",
    status_code=204,
    dependencies=[Depends(CHANGES)],
    summary="Tick a task done",
    description=(
        "Ticks my HubSpot task done at once (choice 7: Undo is reopen). HubSpot is read first: "
        "a task that isn't mine is never changed (403 `not_your_task`). A task done already "
        "sends nothing. Each change is a row in HubSpot's write log. Today and Tasks show it at "
        "once. 404 "
        "`task_not_found`. 409 `hubspot_writing_off` while HubSpot can't be written, "
        "`no_hubspot_link` when my account has no HubSpot owner linked. 502 `task_not_changed` "
        "when HubSpot didn't take it "
        "(trying again is safe). 503 `hubspot_unavailable`. A Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def tick_assistant_task_done(
    task_id: TaskId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    now: NowDep,
) -> Response:
    await assistant_tasks.change_status(
        session,
        task_id,
        done=True,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        copy=copy,
        now=now,
        tasks=tasks,
    )
    return Response(status_code=204)


@router.post(
    "/tasks/{task_id}/reopen",
    status_code=204,
    dependencies=[Depends(CHANGES)],
    summary="Open a task again",
    description=(
        "Opens my HubSpot task again (the Undo of Done): it gets back the status it had before "
        "its last Done here, like In progress, else Not started. HubSpot is read first: a task "
        "that isn't mine is never changed (403 `not_your_task`). A task open already sends "
        "nothing. Each change is a row in HubSpot's write log. 404 `task_not_found`. 409 "
        "`hubspot_writing_off`, `no_hubspot_link`. 502 `task_not_changed`. 503 "
        "`hubspot_unavailable`. A Viewer gets 403 `viewer_read_only`."
    ),
)
async def reopen_assistant_task(
    task_id: TaskId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    now: NowDep,
) -> Response:
    await assistant_tasks.change_status(
        session,
        task_id,
        done=False,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        copy=copy,
        now=now,
        tasks=tasks,
    )
    return Response(status_code=204)


# --- One task, and Move it to (PLAN-V33 T3-3) -----------------------------------------------------


@router.get(
    "/tasks/{task_id}",
    response_model=AssistantTaskPanel,
    dependencies=[Depends(need("companies.call_logs", "companies.meetings"))],
    summary="One task, for its side panel",
    description=(
        "The Tasks page's side panel (PLAN-V33 T3-3): the task as the list shows it and its "
        "note, read from HubSpot just now (four free requests: the task, then its note, its "
        "company and its deals). `note`: plain text with email addresses and phone numbers left "
        "out, at most 1,000 characters (TBC); it is read for this one task only and never "
        "logged. From our copy: the company's `last_contact`, the `deal` (name, stage and "
        "amount: the one the task is linked to, else the company's only open deal), the owner, "
        "and `made_by` when Contour made it. It opens for my own task, a task of someone in my "
        "HubSpot teams (as My team), and a task Contour made in my name; any other: 403 "
        "`task_not_open`, decided on the task's owner before its note is read. 404 "
        "`task_not_found` for a task that was open to me (as far as Contour knows) and HubSpot "
        "doesn't have now; any other task HubSpot doesn't have: 403 `task_not_open`, so the "
        "answer never tells whether someone else's task exists. 503 `hubspot_not_connected`, "
        "`hubspot_no_access` (HubSpot won't let Contour read tasks) or `hubspot_unavailable`. "
        "No Claude request: it is free. Behind the Call logs or the Meetings tick (403 "
        "`feature_not_allowed`); a Viewer may read it."
    ),
)
async def read_assistant_task(
    task_id: TaskId,
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    source: SourceDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    now: NowDep,
) -> AssistantTaskPanel:
    return await tasks_page.task_panel(
        session,
        task_id,
        app=request.app,
        auth=auth,
        source=source,
        copy=copy,
        tasks=tasks,
        now=now,
    )


@router.post(
    "/tasks/{task_id}/move",
    response_model=AssistantTaskMoved,
    dependencies=[Depends(CHANGES)],
    summary="Move a task to another day",
    description=(
        "Move it to (PLAN-V33 T3-3): writes my HubSpot task's due date (`hs_timestamp`) at 9:00 "
        "am on the day picked (`day`), Melbourne time, as a new task is; or, for Undo, the exact "
        "time `due_at` (the answer's `old_due_at`). HubSpot is read first: a task that isn't "
        "mine is never changed (403 `not_your_task`). A task due then already sends nothing "
        "(`changed` false). Each move is a row in HubSpot's write log. Today and Tasks show it "
        "at once. 404 `task_not_found`. 409 `hubspot_writing_off` while HubSpot can't be "
        "written (nothing is sent), `no_hubspot_link` when my account has no HubSpot owner "
        "linked, `task_done` when the task is done (open it again first; nothing is sent). 422 "
        "`move_needs_a_day` (neither `day` nor `due_at`, or both), `task_in_past`, "
        "`day_out_of_range`. 502 `task_not_changed` when HubSpot didn't take it (trying again "
        "is safe). 503 `hubspot_unavailable`. A Viewer gets 403 `viewer_read_only`."
    ),
)
async def move_assistant_task(
    task_id: TaskId,
    body: AssistantTaskMoveIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    now: NowDep,
) -> AssistantTaskMoved:
    return await tasks_page.move(
        session,
        task_id,
        body,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        copy=copy,
        tasks=tasks,
        now=now,
    )


# --- Finding a company said again on the card (PLAN-V24 T3-2, choice 19) ------------------------


@router.get(
    "/companies/find",
    response_model=AssistantCompanyFind,
    dependencies=[Depends(CHANGES)],
    summary="Find a company said again",
    description=(
        "Finds the company a rep says (or types) again on the review card, as the command step "
        "finds it, with no Claude request and no company on screen: the team's learned names, "
        "then our copy, then HubSpot's own search (free, at most 8 seconds), which reads what it "
        "finds into our copy (`from_hubspot`). `company` has the command's shape: `heard`, then "
        "`found` (one match) or `choices` (two or more, best first, at most 5). Found nowhere "
        "after HubSpot was searched: `can_add`, so the card may offer Add to HubSpot. With no "
        "HubSpot connection, or HubSpot not answering, it isn't searched, and `can_add` is false. "
        "`line` is the command's line for the company. It writes nothing to HubSpot and keeps no "
        "copy of the words. It works while the AI sort is off. Meant for a name said or entered, "
        "not for each key typed: a name our copy doesn't have asks HubSpot each time. Behind the "
        "Call logs or the Meetings tick; a Viewer gets 403 `viewer_read_only`. 422 when `words` "
        "is empty or over 120 characters, `words_empty` when nothing is left to search for once "
        "tidied, and `contact_details` for an email address or a phone number in the words."
    ),
)
async def find_assistant_company(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    leads: LeadsDep,
    auth: SignedInDep,
    source: SourceDep,
    now: NowDep,
    words: Annotated[
        SafeText,
        Query(
            min_length=1,
            max_length=FIND_WORDS_MAX_CHARS,
            description="The company's name as said or typed, 1 to 120 characters",
            examples=["North Wind"],
        ),
    ],
) -> AssistantCompanyFind:
    owner = await source.owner_of(session, auth.user.id) if auth is not None else None
    asker = Asker(
        owner_id=owner,
        now=now,
        today=now.astimezone(MELBOURNE).date(),
        meetings=source,
    )
    return await assistant_find.find_said(
        session, words, settings=settings, leads=leads, app=request.app, asker=asker
    )


# --- Adding a company (PLAN-V23 T1-4) -----------------------------------------------------------


@router.post(
    "/companies/preview",
    response_model=AssistantCompanyPreview,
    dependencies=[Depends(CHANGES)],
    summary="Check a company before adding it",
    description=(
        "What adding this company to HubSpot would do, for the card's 'Add to HubSpot': "
        "`similar`, HubSpot's companies with a close name (its own search, one free request), "
        "best first, at most 5, each read into our copy so the card can use it; `exists`, a "
        "company with this name already (adding it again is refused); whether it can be added "
        "now (`can_write`, `waiting_for`); and the card's line (`sentence`). Nothing is written "
        "to HubSpot. With no HubSpot connection, none are listed and it can't be added. 422 "
        "`company_name_empty`, `contact_details`. 503 `hubspot_unavailable` when HubSpot didn't "
        "answer. A Viewer gets 403 `viewer_read_only`."
    ),
)
async def preview_assistant_company(
    body: AssistantCompanyIn, request: Request, session: SessionDep, settings: SettingsDep
) -> AssistantCompanyPreview:
    return await assistant_add.preview_company(session, body, app=request.app, settings=settings)


@router.post(
    "/companies",
    response_model=AssistantCompanyAdded,
    status_code=201,
    dependencies=[Depends(CHANGES)],
    summary="Add a company to HubSpot",
    description=(
        "Makes the company in HubSpot, with its name and city only, through core's writer: its "
        "duplicate check looks for the name in HubSpot first, the write is a row in HubSpot's "
        "write log, and the company is in our copy at once. Answers its `company_key`. Send the "
        "card's `Idempotency-Key`: the same key from the same person gives back the first "
        "company (200), so HubSpot gets one, even for a double press. A send that timed out is "
        "never sent again blind: HubSpot is searched by name first. 409 `company_exists` when "
        "HubSpot or our copy has a company with this name (case and spaces aside, in any city: "
        "TBC), `hubspot_writing_off` while companies can't be added (nothing is sent), "
        "`company_adding` while the same add is on its way. 429 `too_many_companies` over 5 new "
        "companies in a minute for one person (TBC), with `Retry-After`; a repeated key isn't "
        "counted. 422 `company_name_empty`, `contact_details`. 502 `company_not_added` when "
        "HubSpot refused it or didn't say whether it was made (trying again is safe). 503 "
        "`hubspot_unavailable`. A Viewer gets 403 `viewer_read_only`."
    ),
    responses={
        200: {"model": AssistantCompanyAdded, "description": "The first company with this key"}
    },
)
async def add_assistant_company(
    body: AssistantCompanyIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    adds: CompanyAddsDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> AssistantCompanyAdded:
    added, new = await assistant_add.add_company(
        session,
        body,
        app=request.app,
        auth=auth,
        settings=settings,
        adds=adds,
        key=idempotency_key,
        now=now,
    )
    if not new:
        response.status_code = 200
    return added


# --- The team email (T1-5) -----------------------------------------------------------------------


@router.post(
    "/email/preview",
    response_model=TeamEmail,
    dependencies=[Depends(CHANGES)],
    summary="Check a team email before sending it",
    description=(
        "The email as it would go: the subject, the plain text and the HTML (every value "
        "escaped, ending 'Sent by {name} from Contour HQ', with a link to the company when "
        "`company_key` is given), who it goes to (1 to 20 people, each once), whether a reply "
        "goes to my own Contour address (`reply_to_me`), whether it can be sent now "
        "(`can_send`, `waiting_for`), and my sends left today (30 a day, TBC). Nothing is sent. "
        "Teammates come from GET /team, each with a Contour account; Contour addresses can be "
        "typed in full. 422 `outside_address` (one outside address refuses the whole email, "
        "and is named), `no_account` (a teammate who can't get it, with why), "
        "`owner_not_found`, `no_one`, `too_many_recipients`, `subject_empty`, `body_empty`, "
        "`not_in_hubspot` (a Lead Finder company). 404 `company_not_found`. A Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def preview_team_email(
    body: AssistantEmailIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    book: EmailBookDep,
    now: NowDep,
) -> TeamEmail:
    return await team_email.preview_email(
        session,
        body,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        book=book,
        now=now,
    )


@router.post(
    "/email",
    response_model=TeamEmail,
    status_code=201,
    dependencies=[Depends(CHANGES)],
    summary="Send a team email",
    description=(
        "Sends the email to Contour people only, through the same sender as a pre-read, and "
        "answers with it as it went (`sent_at`). It isn't copied to HubSpot, and nothing is "
        "saved. Send an `Idempotency-Key`: the same key from the same person gives back the "
        "first send (200) and sends nothing again; the email service gets the same key too. At "
        "most 30 sends a day a person, by the Melbourne day (TBC): 429 `too_many_emails`, with "
        "`Retry-After`. 409 `email_not_set_up` while email isn't set up (nothing is sent), "
        "`email_sending` while the same email is on its way. 502 `email_failed` when the email "
        "service didn't take it (trying again is safe). The same 422 and 404 as the preview. A "
        "Viewer gets 403 `viewer_read_only`."
    ),
    responses={200: {"model": TeamEmail, "description": "The first send with this key"}},
)
async def send_team_email(
    body: AssistantEmailIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    source: SourceDep,
    book: EmailBookDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> TeamEmail:
    sent, new = await team_email.send_email(
        session,
        body,
        app=request.app,
        auth=auth,
        settings=settings,
        source=source,
        book=book,
        key=idempotency_key,
        now=now,
    )
    if not new:
        response.status_code = 200
    return sent


# --- Learned names (PLAN-V23 T1-2, the contract's part 2) ---------------------------------------


@router.post(
    "/learned",
    status_code=204,
    dependencies=[Depends(CHANGES)],
    summary="Teach the mic a name",
    description=(
        "Keeps a name the rep fixed on the card, for the whole team: the words as heard (1 to 80 "
        "characters, like North Wind) and the company they picked (like Northwind). The card "
        "sends it after the send, when the rep picked the company by hand. The command step "
        "then tries it before the close-name match. Words only, never audio. It is saved only "
        "when the words differ from the company's name, case and spaces aside, and only once; "
        "the same words taught for two companies give both as choices (at most 5). Either way "
        "it answers 204. 404 `company_not_found` when the company isn't open to this person. "
        "422 `contact_details` for an email address or a phone number in the words. A Viewer "
        "gets 403 `viewer_read_only`."
    ),
)
async def teach_assistant_name(
    body: LearnedNameIn, session: SessionDep, auth: SignedInDep, leads: LeadsDep
) -> Response:
    await assistant_learned.learn(session, body, auth=auth, leads=leads)
    return Response(status_code=204)


@router.get(
    "/learned",
    response_model=LearnedNamePage,
    summary="List the learned names",
    description=(
        "Every name the team taught the mic, the newest first, a page at a time: the words as "
        "heard, the company (its name in our copy now), who taught it and when. For the "
        "Settings page, where an Admin removes one. Admins only (403 `admin_only`)."
    ),
)
async def list_learned_names(
    session: SessionDep,
    auth: AdminDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> LearnedNamePage:
    return await assistant_learned.list_pairs(session, limit=limit, offset=offset)


@router.delete(
    "/learned/{pair_id}",
    status_code=204,
    summary="Remove a learned name",
    description=(
        "Removes one learned name, so the command step no longer tries it. Admins only (403 "
        "`admin_only`). 404 `learned_not_found` when it was removed already."
    ),
)
async def remove_learned_name(
    pair_id: Annotated[uuid.UUID, Path(description="The learned name's id")],
    session: SessionDep,
    auth: AdminDep,
) -> Response:
    await assistant_learned.remove_pair(session, pair_id)
    return Response(status_code=204)
