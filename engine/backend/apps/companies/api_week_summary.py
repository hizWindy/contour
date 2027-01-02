"""The week's summary: its two routes (PLAN-V41 T2-6, choices 18 and 19), under
/api/v1/companies/week-summary.

Behind the Meetings tick, like Calendar's other reads of client meetings. They answer only for the
person who is signed in, and take nobody's id. A Viewer may read, and never starts one.

- **Reading** is free and quick: our own tables only, never Claude and never HubSpot. The meetings
  are the ones of this moment, each with its step and its button, and the saved lines are put on
  them. So a meeting booked since shows at once, with code's own lines, and the page says that
  meetings changed.
- **A line goes with its promise:** once the promise it rests on is done, or was none, a line about
  a meeting still to come isn't shown. Code's own takes its place, and the page says so and offers
  "Write it again".
- **Code's own lines** stand wherever AI's don't: what the meeting is about as it was booked, or its
  title, and the last contact with the company.
- **"Write it again"** starts one in the background, and the page reads it until it is ready.

Nothing here writes to HubSpot. How a summary is made is in `week_summary.py` and
`week_summary_job.py`.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated, Final, Literal, NoReturn

from fastapi import APIRouter, Depends, FastAPI, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import week_summary_store as store
from apps.companies.helper_models import WeekSummary
from apps.companies.meeting_range import rows_of, what_is_missing
from apps.companies.schemas import MeetingRangeItem
from apps.companies.week_summary import (
    MEETINGS_MOST,
    NO_COMPANY,
    NOTHING_YET,
    SourceKind,
    last_contact_line,
    own_week_line,
)
from apps.companies.week_summary_gather import (
    MyWeek,
    Person,
    SavedSource,
    Written,
    about_of,
    monday_of,
    read_week,
    written_of,
)
from apps.companies.week_summary_job import (
    GATE_WORDS,
    OFF,
    STEPS,
    STUCK,
    STUCK_WORDS,
    WeekSummaryRunner,
    week_summary_runner,
)
from core import demo
from core.ai_notes import MELBOURNE, may_ask
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import FIRST_DAY, LAST_DAY
from core.api.signin import NowDep
from core.auth.sessions import AuthContext
from core.config import Settings
from core.person_zone import zone_for

router = APIRouter(prefix="/week-summary")

READS = need("companies.meetings")
CHANGES = need("companies.meetings", write=True)

SummaryState = Literal["ready", "writing", "own", "no_meetings", "signed_out"]

# --- Words for a person ---------------------------------------------------------------------------

PROMISE_CHANGED: Final = (
    "A promise changed since this was written, so the line about it isn't shown."
)
FROM_BEFORE: Final = "This is the summary from before."
WHAT_WE_KNOW: Final = "Here's what we know."
TASKS_MISSING: Final = "HubSpot was slow, so your open tasks aren't in this summary."
ONLY_THE_FIRST: Final = (
    f"AI writes about your next {MEETINGS_MOST} meetings. For the others, here's what we know."
)
OFF_TITLE: Final = "AI is off for this"
OFF_LINE: Final = "An admin can switch it on in Admin, AI."
OVER_TITLE: Final = "There is nothing left to sum up"
OVER: Final = "Each client meeting of this week has started or is over."
NONE_TITLE: Final = "No client meetings this week"
NONE: Final = "So there's nothing to sum up."
LIMIT_TITLE: Final = f"You've had this written {store.WRITES_A_DAY} times today"
LIMIT: Final = "That is the most for one day. It is written again by itself when a meeting changes."
NOT_NOW_TITLE: Final = "AI can't write this now"
NOT_FOR_YOU_TITLE: Final = "There is no summary for this account"
NOT_FOR_YOU: Final = "Sign in to see your own week."


# --- The answer -----------------------------------------------------------------------------------


class SummarySource(BaseModel):
    """Where a line comes from."""

    kind: SourceKind
    label: str = Field(description="Ready to show, like 'Call, 11 Dec'")
    url: str | None = Field(
        description="Its page in HubSpot, or the news page. None: show the label only"
    )


class SummaryMeeting(BaseModel):
    """One client meeting, with what is written about it."""

    meeting: MeetingRangeItem = Field(
        description="The meeting as it is now, the same as in GET /companies/meetings/range: its "
        "time, company, step and button"
    )
    about: str = Field(
        description="What it's about: AI's line, else the words it was booked with, else its title"
    )
    about_sources: list[SummarySource] = Field(
        description="What AI's line rests on. Empty: on the meeting's own words"
    )
    suggestion: str | None = Field(
        description="AI's one suggestion. None once the meeting has started, once the promise it "
        "rests on isn't open any more, and when there is none"
    )
    suggestion_sources: list[SummarySource] = Field(
        description="What it rests on: at least one with a suggestion"
    )
    known: str | None = Field(
        description="Code's own line in place of a suggestion, like 'Last contact 11 Dec, a "
        "call.'. None with a suggestion, and once the meeting has started"
    )


class MyWeekSummary(BaseModel):
    state: SummaryState = Field(
        description="`ready`: AI's summary is here. `writing`: one is being written, and the one "
        "from before, or code's own lines, are here while it is: read it again every 2 seconds. "
        "`own`: code's own lines only. `no_meetings`: nothing to sum up. `signed_out`: show nothing"
    )
    week_start: date = Field(description="The week's Monday, in my time zone")
    time_zone: str = Field(description="The person's own, like Australia/Perth: show times in it")
    week: str | None = Field(
        description="One line for the week: AI's, or code's own. None with no meetings"
    )
    ai_written: bool = Field(description="AI wrote lines that are here: show its mark and the time")
    written_at: datetime | None = Field(description="When AI wrote it")
    copied_at: datetime | None = Field(
        description="How new its facts are: when the copy of HubSpot it was written from was made"
    )
    changed: bool = Field(
        description="Meetings changed since it was written. It is written again by itself 3 "
        "minutes after the last change, 4 times a day at most"
    )
    notes: list[str] = Field(
        description="Plain lines about this summary, ready to show: why AI didn't write it, what "
        "is missing, or that a promise changed since"
    )
    meetings: list[SummaryMeeting] = Field(
        description="Every client meeting of the week, the soonest first, without the cancelled "
        "ones. The ones that are over are here too"
    )
    can_write: bool = Field(description="'Write it again' would start one now")
    worth_it: bool = Field(
        description="There is a reason to press it, so offer it: meetings or a promise changed, AI "
        "hasn't written it, its last try went wrong, or its tasks are missing"
    )
    why_not: str | None = Field(
        description="Why it wouldn't, in plain words: like the 409's title and its line"
    )
    writes_left: int = Field(description="How often it can still be pressed today")
    stage: int = Field(description="With `writing`: how many steps are done")
    steps: int = Field(description="Reading the meetings, then writing")


# --- Reading mine ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Mine:
    """Everything the answer is made from."""

    person: Person
    week: MyWeek
    row: WeekSummary | None
    writing: bool
    written: dict[str, Written]
    promise_changed: bool  # so a line about a meeting still to come is left out of `written`

    @property
    def has_text(self) -> bool:
        return self.row is not None and self.row.written_at is not None

    @property
    def changed(self) -> bool:
        return (
            self.row is not None and self.has_text and self.row.fingerprint != self.week.fingerprint
        )


async def _read(
    session: AsyncSession,
    *,
    app: FastAPI,
    person: Person,
    runner: WeekSummaryRunner,
    week_start: date | None,
    now: datetime,
) -> Mine:
    specs = demo.shown_apps(app)
    zone = await zone_for(session, specs, person.user_id)
    monday = monday_of(week_start or now.astimezone(zone).date())
    week = await read_week(session, app, person, monday, specs=specs)
    row = await store.of_week(session, person.user_id, monday)
    # One a restart left half made isn't being written any more, whatever its row says.
    writing = row is not None and (
        row.status == "drafting" and (runner.running(row.id) or row.started_at >= now - STUCK)
    )
    written = written_of(row)
    to_come = {item.key: written[item.key] for item in week.to_come(now) if item.key in written}
    promises = {promise for one in to_come.values() for promise in one.promises}
    settled = promises - await store.still_to_keep(session, promises)
    # Not for a meeting that is over: that is how it was, and nothing writes about it again.
    written |= {key: one.without(settled) for key, one in to_come.items()}
    return Mine(person, week, row, writing, written, promise_changed=bool(settled))


def _sources(every: Sequence[SavedSource]) -> list[SummarySource]:
    return [SummarySource(kind=one.kind, label=one.label, url=one.link) for one in every]


async def _meetings(
    session: AsyncSession, mine: Mine, settings: Settings, now: datetime
) -> list[SummaryMeeting]:
    """Each meeting of the week as it is now, with its lines."""
    week = mine.week
    rows = await rows_of(
        session,
        week.items,
        asking=week.asking,
        call_notes=settings.call_notes_enabled,
        now=now,
    )
    to_come = {item.key for item in week.to_come(now)}
    companies = {item.company_key for item in week.items if item.key in to_come}
    last = await store.last_contacts(session, {key for key in companies if key}, now)
    today = now.astimezone(week.zone).date()
    found: list[SummaryMeeting] = []
    for item, row in zip(week.items, rows, strict=True):
        written = mine.written.get(item.key)
        if written is not None and written.lines.company != item.company_key:
            written = None  # it was about another client
        lines = written.lines if written is not None else None
        suggestion = lines.suggestion if lines is not None and item.key in to_come else None
        known: str | None = None
        if item.key in to_come and suggestion is None:
            contact = last.get(item.company_key or "")
            if item.company_key is None:
                known = NO_COMPANY
            elif contact is None and lines is not None and lines.nothing:
                known = NOTHING_YET
            else:
                known = last_contact_line(contact, week.zone, today)
        by_ai = lines is not None and lines.about is not None
        found.append(
            SummaryMeeting(
                meeting=row,
                about=(lines.about if lines is not None else None) or about_of(item) or row.title,
                about_sources=_sources(written.about_sources) if written and by_ai else [],
                suggestion=suggestion,
                suggestion_sources=(
                    _sources(written.suggestion_sources) if written and suggestion else []
                ),
                known=known,
            )
        )
    return found


async def _notes(
    session: AsyncSession, mine: Mine, settings: Settings, auth: AuthContext, now: datetime
) -> list[str]:
    """What the summary says about itself, the most useful first."""
    week, row, text = mine.week, mine.row, mine.has_text
    found: list[str] = []
    why: str | None = None
    if not settings.ai_week_summary_enabled:
        why = OFF
    elif row is not None and row.status == "drafting":
        why = STUCK_WORDS
    elif row is not None and row.error:
        why = row.error
    elif not text and week.to_come(now):
        gate = await may_ask(session, settings, "week_summary", now=now)
        why = GATE_WORDS.get(gate.code)
    if why is not None and not mine.writing:
        found.append(f"{why} {FROM_BEFORE if text else WHAT_WE_KNOW}")
    if mine.promise_changed and not mine.writing:
        found.append(PROMISE_CHANGED)
    if text and row is not None and row.tasks_missing:
        found.append(TASKS_MISSING)
    if text and len(week.to_come(now)) > MEETINGS_MOST:
        found.append(ONLY_THE_FIRST)
    missing = what_is_missing(week.status, "mine", auth, week.asking.owner_id, "ready")
    return [*found, missing] if missing is not None else found


def _may_write(mine: Mine, settings: Settings, left: int, now: datetime) -> tuple[str, str] | None:
    """Why "Write it again" can't start one now: a title and a line. None: it can."""
    if not settings.ai_week_summary_enabled:
        return OFF_TITLE, OFF_LINE
    if not mine.week.items:
        return NONE_TITLE, NONE
    if not mine.week.to_come(now):
        return OVER_TITLE, OVER
    return (LIMIT_TITLE, LIMIT) if left <= 0 else None


async def _answer(
    session: AsyncSession, mine: Mine, *, settings: Settings, auth: AuthContext, now: datetime
) -> MyWeekSummary:
    week, row, text = mine.week, mine.row, mine.has_text
    used = await store.used_today(session, mine.person.user_id, now.astimezone(MELBOURNE).date())
    left = max(0, store.WRITES_A_DAY - used)
    why = _may_write(mine, settings, left, now)
    state: SummaryState = "ready" if text else "own"
    if mine.writing:
        state = "writing"
    elif not week.items:
        state = "no_meetings"
    own = own_week_line(week.days) if week.items else None
    return MyWeekSummary(
        state=state,
        week_start=week.monday,
        time_zone=week.zone.key,
        week=(row.headline if row is not None and text and week.items else None) or own,
        ai_written=text and bool(week.items),
        written_at=row.written_at if row is not None else None,
        copied_at=row.copied_at if row is not None else None,
        changed=mine.changed,
        notes=await _notes(session, mine, settings, auth, now),
        meetings=await _meetings(session, mine, settings, now),
        can_write=why is None and not mine.writing,
        worth_it=bool(week.items)
        and (
            mine.changed
            or mine.promise_changed
            or row is None
            or not text
            or bool(row.error)
            or row.tasks_missing
        ),
        why_not=f"{why[0]}. {why[1]}" if why is not None else None,
        writes_left=left,
        stage=row.stage if row is not None and mine.writing else 0,
        steps=STEPS,
    )


def _signed_out(week_start: date | None, now: datetime) -> MyWeekSummary:
    """Sign-in is off, so there is nobody whose week this is."""
    return MyWeekSummary(
        state="signed_out",
        week_start=monday_of(week_start or now.astimezone(MELBOURNE).date()),
        time_zone=MELBOURNE.key,
        week=None,
        ai_written=False,
        written_at=None,
        copied_at=None,
        changed=False,
        notes=[],
        meetings=[],
        can_write=False,
        worth_it=False,
        why_not=f"{NOT_FOR_YOU_TITLE}. {NOT_FOR_YOU}",
        writes_left=0,
        stage=0,
        steps=STEPS,
    )


async def my_week_summary(
    session: AsyncSession,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    runner: WeekSummaryRunner,
    week_start: date | None,
    now: datetime,
) -> MyWeekSummary:
    """The signed-in person's summary of one week."""
    if auth is None:
        return _signed_out(week_start, now)
    person = Person.of(auth.user)
    mine = await _read(
        session, app=app, person=person, runner=runner, week_start=week_start, now=now
    )
    return await _answer(session, mine, settings=settings, auth=auth, now=now)


# --- "Write it again" -----------------------------------------------------------------------------


def _refuse(title: str, detail: str, code: str) -> NoReturn:
    raise Problem(409, title, detail, code=code)


async def write_again(
    session: AsyncSession,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    runner: WeekSummaryRunner,
    week_start: date | None,
    now: datetime,
) -> tuple[MyWeekSummary, bool]:
    """(the person's summary, whether one is being written from this press)."""
    if auth is None:
        _refuse(NOT_FOR_YOU_TITLE, NOT_FOR_YOU, "week_summary_not_for_you")
    person = Person.of(auth.user)
    mine = await _read(
        session, app=app, person=person, runner=runner, week_start=week_start, now=now
    )
    if mine.writing:
        return await _answer(session, mine, settings=settings, auth=auth, now=now), False
    # The day's own limit is checked below, under the lock: two presses at once take one place.
    why = _may_write(mine, settings, 1, now)
    if why is not None:
        _refuse(*why, "week_summary_nothing_to_write" if why[0] != OFF_TITLE else "ai_off")
    gate = await may_ask(session, settings, "week_summary", now=now)
    if not gate.ok:
        _refuse(NOT_NOW_TITLE, GATE_WORDS.get(gate.code, OFF), "week_summary_ai_limit")
    taken = await store.take(
        session, person.user_id, mine.week.monday, "person", now=now, stuck_before=now - STUCK
    )
    await session.commit()
    if taken is not None:
        runner.start(taken, person, mine.week.monday, settings, now)
    mine = await _read(
        session, app=app, person=person, runner=runner, week_start=mine.week.monday, now=now
    )
    if taken is None and not mine.writing:
        _refuse(LIMIT_TITLE, LIMIT, "week_summary_limit")
    return await _answer(session, mine, settings=settings, auth=auth, now=now), taken is not None


# --- The routes -----------------------------------------------------------------------------------


def runner_of(request: Request) -> WeekSummaryRunner:
    """The app's runner, made on first use. A test puts its own in app.state."""
    return week_summary_runner(request.app)


RunnerDep = Annotated[WeekSummaryRunner, Depends(runner_of)]
WeekStart = Annotated[
    date | None,
    Query(
        ge=FIRST_DAY,
        le=LAST_DAY,
        description="Any day of the week asked for, like 2027-01-04. Left out: this week, in my "
        "time zone",
        examples=["2027-01-04"],
    ),
]


@router.get(
    "",
    response_model=MyWeekSummary,
    dependencies=[Depends(READS)],
    summary="My week, summed up",
    description=(
        "The signed-in person's client meetings of one week, the soonest first, with one line for "
        "the week, and for each meeting what it's about and one suggestion with its sources. AI "
        "writes it ahead: each weekday at 6:40 am (on a Friday next week's too), again about 3 "
        "minutes after a meeting changes, and by POST. The meetings are always the ones of now, so "
        "one booked since is here with code's own lines, and `changed` is true. Show the code's "
        "lines and `notes` whenever AI's aren't here. While one is being written (`writing`), read "
        "it every 2 seconds. Free: our own tables only, never Claude and never HubSpot. Behind the "
        "Meetings tick (403 `feature_not_allowed`); a Viewer may read it."
    ),
)
async def read_my_week_summary(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    now: NowDep,
    week_start: WeekStart = None,
) -> MyWeekSummary:
    return await my_week_summary(
        session,
        app=request.app,
        auth=auth,
        settings=settings,
        runner=runner,
        week_start=week_start,
        now=now,
    )


@router.post(
    "",
    response_model=MyWeekSummary,
    status_code=202,
    dependencies=[Depends(CHANGES)],
    summary="Write my week's summary again",
    description=(
        "Starts the signed-in person's summary of one week again, in the background: 202, "
        "`writing`. Read it with GET every 2 seconds. The text from before stays until the new one "
        "is saved over it, and when the new one fails. Their open tasks are read from HubSpot, in "
        "10 seconds at most, then AI is asked once, inside the week's summary's switch, its own "
        "limit for the day and the daily limit. 200 with the summary as it is while one is being "
        "written. At most 6 times a day for one person, over all weeks (409 `week_summary_limit`); "
        "a try that AI never answered doesn't count. 409 `ai_off` while it is switched off, "
        "`week_summary_ai_limit` once its limit or the daily limit is reached, and "
        "`week_summary_nothing_to_write` with no client meeting still to come. It changes nothing "
        "in HubSpot or Outlook. One Claude request, about US$0.03 (TBC). Behind the Meetings tick; "
        "a Viewer gets 403 `viewer_read_only`."
    ),
    responses={
        200: {"model": MyWeekSummary, "description": "One is being written already: as it is"}
    },
)
async def write_my_week_summary_again(
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    now: NowDep,
    week_start: WeekStart = None,
) -> MyWeekSummary:
    summary, started = await write_again(
        session,
        app=request.app,
        auth=auth,
        settings=settings,
        runner=runner,
        week_start=week_start,
        now=now,
    )
    if not started:
        response.status_code = 200
    return summary
