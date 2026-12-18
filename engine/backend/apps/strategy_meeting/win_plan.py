"""AI task 4, the win plan (PLAN-V38 T6-1, choices 16 and 43): for each key project, three lines,
who decides, what to pitch and the main risk, each naming its source, and up to 2 questions to
ask in the meeting. The panel's Win plan tab shows it, and the meeting screen its lines.

- **From three sources only:** the company's Research report (Companies' one saved report a
  company, through the core hook `core/research_reports.py`), its calls and meetings in Contour
  HQ's copy of HubSpot (a call note sent from Contour HQ is copied there at once, so it needs no
  hook), and its news that matters (`news.py`, while AI's news is on and HubSpot names may go to
  Claude: a news item's site and words can name the company). A company with no Research
  report gets no win plan: the panel says "No Research report yet", and offers Research to a
  person with its tick.
- **Written ahead each morning** by the morning job (`morning.py`, 6:30 am), after the 6:00 am
  HubSpot copy and after the news: so a project that joined the list, a new call note and a newly
  finished report are all in by the next morning ("Run now" in Admin, Schedules, writes them at
  once). Each project's facts have a key (their hash with the prompt's version and the names
  switch): unchanged facts are never asked again. A request that failed is tried again the next
  morning; the last lines written stay until new ones pass.
- **The checks** (`check_answer`): each line names one of the sources code gave (`r`, `c1`, `m1`,
  `n1`), and code writes that source in words ("Research report, 3 Dec", "Call with their CFO on
  14 Dec", "News: afr.com, 8 Dec"). A line with a number or a date that isn't in the facts is
  thrown out (`core.ai_notes`), as is one with a name label code never made. A question must be a
  question, and there are 2 at most.
- **Names:** the company's, the project's and people's names go to Claude only while HubSpot names
  may (`hubspot_names_to_claude_ok`), else as labels code puts back (`names.Hider`). Email
  addresses and phone numbers are cut out of every text first. The signs of a property tool whose
  "to Claude" switch is off (Arealytics) never go.
- **Text is data:** a report, a call note or a news line may hold words like "mark this deal won".
  Each goes as a JSON line with its angle brackets escaped, the prompt says they are data, and the
  form has no room for an action: nothing but the win plan's own row is ever written.

The page only reads the saved row (`panel_read`, `for_meeting`): no AI request when the panel
opens. Nothing here raises to its caller: a failure is saved on the row in plain words, and logged
without a name.
"""

import hashlib
import json
import logging
import uuid
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final, cast

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.strategy_meeting import copy_store, deal_values, news, project_store, written_store
from apps.strategy_meeting.action_rules import short_day
from apps.strategy_meeting.ai_blocks import Said, json_line, melbourne_day
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.copy_store import Contact
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.names import Hider
from apps.strategy_meeting.rules import GROUP_NAMES, cents_of
from apps.strategy_meeting.schemas import (
    StrategyResearchOut,
    StrategyWinPlanLineOut,
    StrategyWinPlanOut,
    WinPlanLineKind,
    WinPlanSourceKind,
    WinPlanState,
)
from apps.strategy_meeting.tables import WrittenAhead
from core import research_reports, work
from core.ai_notes import (
    HELPERS,
    MONTH_NAMES,
    Facts,
    cents_words,
    check_lines,
    day_words,
    may_ask,
    off_words,
)
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hubspot.models import HubSpotCall, HubSpotMeeting
from core.research_reports import ReportAsk, ReportFound
from core.searches.service import log_reply
from core.sources.types import SOURCE_IDS

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

KIND: Final = "win_plan"
STEP: Final = "strategy_win_plan"
TASK: Final = next(task for task in TASKS if task.key == STEP)
PROMPT_FILE: Final = Path(__file__).with_name("win_plan.md")
CALL_DAYS: Final = 365  # calls and meetings go back a year at most
MOST_CALLS: Final = 6
MOST_MEETINGS: Final = 3
NOTE_CHARS: Final = 800
TEXT_CHARS: Final = 500  # one part of the report, as Claude sees it
TITLE_CHARS: Final = 150
REPORT_MOST: Final = 5  # people, roles, signs and risks from the report, each
LINE_CHARS: Final = 240
QUESTION_CHARS: Final = 200
QUESTIONS_MOST: Final = 2
PROJECTS_A_START: Final = 40  # TBC: far above a usual morning's changes
STUCK: Final = timedelta(minutes=10)  # still drafting after this: a restart left it
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
LINE_KINDS: Final[tuple[WinPlanLineKind, ...]] = ("who_decides", "what_to_pitch", "main_risk")
LINE_LABELS: Final[Mapping[WinPlanLineKind, str]] = {
    "who_decides": "Who decides",
    "what_to_pitch": "What to pitch",
    "main_risk": "Main risk",
}

# What the panel says instead of the lines (plain words: never a setting's name).
NO_REPORT: Final = "No Research report yet."
UNAVAILABLE: Final = "The Research report couldn't be read just now. Try again in a moment."
WAITING: Final = "AI writes the win plan each morning. This one isn't written yet."
FAILED: Final = "AI couldn't write the win plan this time. It tries again tomorrow morning."
NOTHING: Final = "AI's win plan didn't pass our checks, so there isn't one yet."

# Words saved on a row (Admin's Data tab shows them).
NOTHING_KEPT: Final = "AI's win plan didn't pass our checks."
INCOMPLETE: Final = "Claude's answer came back incomplete."
CAP_REACHED: Final = "The win plan has reached its AI limit for today."
DAILY_LIMIT: Final = "Claude has reached today's limit for all of Contour."
CLAUDE_FAILED: Final = "Claude couldn't write the win plan."
SERVER_FAULT: Final = "Something went wrong on our side while AI was writing."

type ClaudeSource = Callable[[], Claude]


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-win-plan-{digest}")


# --- What it is written from ---------------------------------------------------------------------


@dataclass(frozen=True)
class Subject:
    """One project on the list, as its win plan is written from."""

    project_id: uuid.UUID
    group: str
    deal_name: str
    stage: str | None
    cents: int | None
    close_on: date | None
    strategy_on: date | None
    company_id: str | None  # HubSpot's
    ask: ReportAsk | None  # the company, for Research. None: there is none to ask for


async def subjects_of(
    session: AsyncSession, settings: Settings, project_ids: Collection[uuid.UUID] | None = None
) -> list[Subject]:
    """The projects on the list (or these of them), with their deals and companies."""
    listed = await project_store.listed(session)
    if project_ids is not None:
        listed = [item for item in listed if item.project.id in project_ids]
    companies = await copy_store.companies(
        session, [item.deal.hubspot_company_id for item in listed if item.deal is not None]
    )
    found: list[Subject] = []
    for item in listed:
        project, deal = item.project, item.deal
        company_id = deal.hubspot_company_id if deal is not None else None
        company = companies.get(company_id) if company_id else None
        name = " ".join(((company.name if company else None) or project.company_name or "").split())
        ask = (
            ReportAsk(
                name=name,
                hubspot_id=company.hubspot_id if company else None,
                city=company.city if company else None,
                domain=company.domain if company else None,
            )
            if name
            else None
        )
        found.append(
            Subject(
                project_id=project.id,
                group=project.group_key,
                deal_name=deal.name if deal is not None else project.deal_name,
                stage=deal.stage if deal is not None else None,
                cents=cents_of(deal.amount_aud) if deal is not None else None,
                close_on=deal.close_date if deal is not None else None,
                strategy_on=deal_values.strategy_on(settings, project, deal),
                company_id=company_id,
                ask=ask,
            )
        )
    return found


@dataclass(frozen=True)
class Talks:
    """The company's latest calls and meetings, newest first, and the contacts on them."""

    calls: tuple[HubSpotCall, ...] = ()
    meetings: tuple[HubSpotMeeting, ...] = ()
    contacts: Mapping[str, Contact] | None = None


async def talks_of(session: AsyncSession, company_id: str | None, now: datetime) -> Talks:
    """The company's calls and meetings of the last year, and the contacts on them."""
    if not company_id:
        return Talks()
    since = now - timedelta(days=CALL_DAYS)
    calls = await copy_store.calls_between(session, company_id, since, now, most=MOST_CALLS)
    meetings = await copy_store.meetings_between(
        session, company_id, since, now, most=MOST_MEETINGS
    )
    contacts = await copy_store.contacts(
        session,
        [call.hubspot_contact_id for call in calls]
        + [contact for meeting in meetings for contact in meeting.contact_ids],
    )
    return Talks(tuple(calls), tuple(meetings), contacts)


def hidden_tools(settings: Settings) -> frozenset[str]:
    """The property tools whose "to Claude" switch is off: their signs never go to Claude."""
    return frozenset(tool for tool in SOURCE_IDS if not getattr(settings, f"{tool}_to_claude_ok"))


# --- The request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class SourceRef:
    """One source a line may name: its id as Claude sees it, and in words."""

    id: str
    kind: WinPlanSourceKind
    words: str  # "Research report, 3 Dec"
    url: str | None  # a news page, or the call in HubSpot

    def as_json(self) -> dict[str, str | None]:
        return {"id": self.id, "kind": self.kind, "words": self.words, "url": self.url}


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one project, and what code needs to check the answer."""

    project_id: uuid.UUID
    body: str  # the request without today, so a day going by asks nothing again
    facts: Facts
    hider: Hider
    sources: Mapping[str, SourceRef]
    key: str  # the hash of the body, the prompt's version and the names switch
    report_id: uuid.UUID
    report_on: date
    counts: Mapping[str, int]  # calls, meetings and news given: the row's facts

    def text(self, today: date) -> str:
        return f"<today>{day_words(today)}</today>\n{self.body}"


def _when(text: str | None) -> tuple[str | None, date | None]:
    """A report's date ("2026-11-05" or "2026-11") in words, and the day when it is a whole
    day."""
    raw = (text or "").strip()
    try:
        day = date.fromisoformat(raw[:10])
    except ValueError:
        day = None
    if day is not None:
        return day_words(day), day
    parts = raw[:7].split("-")
    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
        month = int(parts[1])
        if 1 <= month <= 12:
            return f"{MONTH_NAMES[month - 1]} {parts[0]}", None
    return None, None


def _report_part(
    built: Said, found: ReportFound, hidden: frozenset[str], day: date
) -> dict[str, Any]:
    """The report as Claude reads it: its words, the people it found by their roles, its signs
    (none from a property tool whose "to Claude" switch is off) and the risks it found."""
    report = found.report
    part: dict[str, Any] = {"id": "r", "finished": built.day(day)}
    for key, value, limit in (
        ("result", report.result_label, 60),
        ("summary", report.summary, TEXT_CHARS),
    ):
        if (said := built.say(value, limit)) is not None:
            part[key] = said
    who = [said for line in report.who_they_are[:3] if (said := built.say(line, TEXT_CHARS))]
    if who:
        part["who_they_are"] = who
    if report.why_now is not None:
        why = report.why_now
        for key, text in (
            ("why_now", why.reason),
            ("likely_next", why.likely_next),
            ("when", why.when),
            ("size", why.size),
        ):
            if (said := built.say(text, TEXT_CHARS)) is not None:
                part[key] = said
    if report.size is not None and (said := built.say(report.size.text, TEXT_CHARS)):
        part["fitout_size"] = said
    people: list[dict[str, str]] = []
    for person in report.people[:REPORT_MOST]:
        role = built.say(person.title, 80)
        name = built.clean(person.name, 80)
        if role:
            people.append({"role": role, "name": name} if name else {"role": role})
    if people:
        part["people"] = people
    roles = [said for role in report.contact_roles[:REPORT_MOST] if (said := built.say(role, 80))]
    if roles:
        part["roles_to_contact"] = roles
    signs: list[dict[str, str]] = []
    for sign in [sign for sign in report.signs if sign.source not in hidden][:REPORT_MOST]:
        entry = {"sign": built.say(sign.label, 80), "what": built.say(sign.what_happened, 300)}
        when, on = _when(sign.date)
        if when:
            entry["when"] = when
            built.texts.append(when)
            if on is not None:
                built.days.add(on)
        signs.append({key: value for key, value in entry.items() if value})
    if signs:
        part["signs"] = signs
    found_risks = [
        item for item in report.dampeners if item.state == "found" and item.source not in hidden
    ]
    risks: list[dict[str, str]] = []
    for risk in found_risks[:REPORT_MOST]:
        entry = {"risk": built.say(risk.label, 80), "what": built.say(risk.evidence, 300)}
        risks.append({key: value for key, value in entry.items() if value})
    if risks:
        part["risks"] = risks
    return part


def build_request(
    subject: Subject,
    found: ReportFound,
    talks: Talks,
    news_items: Sequence[Mapping[str, Any]],
    *,
    names_ok: bool,
    hidden: frozenset[str],
    today: date,
) -> Request:
    """The request for one project's win plan (see the module text). Pure."""
    if not names_ok:
        news_items = ()  # its site and words can name the company: news goes only with the names
    contacts = talks.contacts or {}
    people = [contact.name for contact in contacts.values()]
    people += [person.name for person in found.report.people if person.name]
    hider = Hider(
        names_ok=names_ok,
        company=subject.ask.name if subject.ask is not None else None,
        people=people,
    )
    built = Said(hider)
    sources: dict[str, SourceRef] = {}

    project: dict[str, Any] = {"group": GROUP_NAMES["cr" if subject.group == "cr" else "bd"]}
    if (stage := built.say(subject.stage, TITLE_CHARS)) is not None:
        project["stage"] = stage
    if subject.cents is not None:
        project["value"] = cents_words(subject.cents)
        built.texts.append(project["value"])
    if subject.close_on is not None:
        project["contract_by"] = built.day(subject.close_on)
    if subject.strategy_on is not None:
        project["strategy_by"] = built.day(subject.strategy_on)
    if subject.ask is not None:
        project["company"] = built.clean(subject.ask.name, TITLE_CHARS)
    deal_name: str | None = None
    if names_ok:
        deal_name = built.clean(subject.deal_name, TITLE_CHARS) or None
        if deal_name:
            project["project"] = deal_name

    report_on = melbourne_day(found.finished_at)
    report = _report_part(built, found, hidden, report_on)
    sources["r"] = SourceRef("r", "report", f"Research report, {short_day(report_on, today)}", None)

    lines: list[str] = []
    for number, call in enumerate(talks.calls, 1):
        key = f"c{number}"
        day = melbourne_day(call.called_at) if call.called_at is not None else today
        values: dict[str, Any] = {"id": key, "kind": "call", "day": built.day(day)}
        contact = contacts.get(call.hubspot_contact_id or "")
        title = built.say(contact.job_title, 60) if contact and contact.job_title else None
        if title:
            values["with"] = title
        if (outcome := built.say(call.outcome, 60)) is not None:
            values["outcome"] = outcome
        values["note"] = built.say(call.note, NOTE_CHARS) or ""
        lines.append(json_line(values))
        on = short_day(day, today)
        words = f"Call with their {title} on {on}" if title else f"Call on {on}"
        sources[key] = SourceRef(key, "call", words, call.hubspot_url)
    for number, meeting in enumerate(talks.meetings, 1):
        key = f"m{number}"
        day = melbourne_day(meeting.starts_at)
        values = {"id": key, "kind": "meeting", "day": built.day(day)}
        titles = [contacts[item].job_title for item in meeting.contact_ids if item in contacts]
        if len(titles) == 1 and (title := built.say(titles[0], 60)):
            values["with"] = title
        if names_ok and (heading := built.say(meeting.title, TITLE_CHARS)):
            values["title"] = heading  # a meeting's title often names a person
        values["note"] = built.say(meeting.notes, NOTE_CHARS) or ""
        lines.append(json_line(values))
        on = short_day(day, today)
        sources[key] = SourceRef(key, "meeting", f"Meeting on {on}", meeting.hubspot_url)

    news_lines: list[str] = []
    for number, item in enumerate(news_items, 1):
        key = f"n{number}"
        day = date.fromisoformat(str(item["on"]))
        values = {
            "id": key,
            "kind": news.KIND_LABELS.get(item["kind"], "News"),
            "day": built.day(day),
            "what": built.say(str(item["what"]), 300) or "",
            "site": str(item["site"]),
        }
        news_lines.append(json_line(values))
        words = f"News: {item['site']}, {short_day(day, today)}"
        sources[key] = SourceRef(key, "news", words, str(item["url"]))

    body = "\n".join(
        [
            "<project>\n" + json_line(project) + "\n</project>",
            "<report>\n" + json_line(report) + "\n</report>",
            "<calls>\n" + "\n".join(lines) + "\n</calls>",
            "<news>\n" + "\n".join(news_lines) + "\n</news>",
        ]
    )
    key_text = json.dumps(
        {"prompt": prompt().version, "names": names_ok, "body": body},
        sort_keys=True,
        ensure_ascii=False,
    )
    built.days.add(today)
    return Request(
        project_id=subject.project_id,
        body=body,
        facts=Facts.of(
            *built.texts,
            days=built.days,
            names=[*hider.names(), *([deal_name] if deal_name else [])],
        ),
        hider=hider,
        sources=sources,
        key=hashlib.sha256(key_text.encode("utf-8")).hexdigest(),
        report_id=found.report_id,
        report_on=report_on,
        counts={
            "calls": len(talks.calls),
            "meetings": len(talks.meetings),
            "news": len(news_lines),
        },
    )


# --- The answer and its checks -------------------------------------------------------------------


class WinPlanLine(BaseModel):
    text: str = Field(description="One short sentence, under 25 words.")
    source: str = Field(description="The id of the one part it rests on most, like r, c1 or n1.")


class WinPlanAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    who_decides: WinPlanLine = Field(description="Who decides, and who signs.")
    what_to_pitch: WinPlanLine = Field(description="What Contour should pitch to win it.")
    main_risk: WinPlanLine = Field(description="The one thing most likely to lose it.")
    questions: list[str] = Field(description="Up to 2 questions for the rep, each ending with ?.")


@dataclass(frozen=True)
class Kept:
    """What passed the checks: the lines with their sources' ids, and the questions."""

    lines: tuple[dict[str, str], ...]
    questions: tuple[str, ...]


def _checked(text: str, request: Request, limit: int) -> str | None:
    """One line after the number check, with the names back. None: nothing passed."""
    checked = check_lines([text], request.facts, most=1, line_max=limit)
    if checked.empty:
        return None
    named = request.hider.back_in(checked.lines[0])
    if named is None or "{" in named or "}" in named:
        return None
    return named


def check_answer(answer: WinPlanAnswer, request: Request) -> Kept:
    """Claude's answer after code's checks (see the module text)."""
    lines: list[dict[str, str]] = []
    for kind in LINE_KINDS:
        item: WinPlanLine = getattr(answer, kind)
        source = item.source.strip()
        if source not in request.sources:
            continue
        text = _checked(item.text, request, LINE_CHARS)
        if text is not None:
            lines.append({"kind": kind, "text": text, "source": source})
    questions: list[str] = []
    for question in answer.questions[: QUESTIONS_MOST * 2]:
        text = _checked(question, request, QUESTION_CHARS)
        if text is not None and text.endswith("?") and text not in questions:
            questions.append(text)
    return Kept(tuple(lines), tuple(questions[:QUESTIONS_MOST]))


# --- Writing them ahead --------------------------------------------------------------------------


@dataclass
class Written:
    """What one start did, in counts: for the log and the tests."""

    projects: int = 0
    no_report: int = 0
    asked: int = 0  # projects sent to Claude
    kept: int = 0  # projects with lines that passed
    gate: str = "ok"  # why it stopped early: the gate's code, unavailable, claude or error


def needs_asking(row: WrittenAhead | None, key: str, now: datetime) -> bool:
    """Whether a project's win plan is asked: new facts, a failure, or a restart left it."""
    if row is None or row.facts_key != key or row.status == "failed":
        return True
    return row.status == "drafting" and (row.updated_at is None or now - row.updated_at > STUCK)


async def _requests(
    session: AsyncSession,
    specs: Sequence["AppSpec"],
    settings: Settings,
    now: datetime,
    done: Written,
) -> list[Request] | None:
    """The projects whose facts changed, with their requests. None: Research can't be read."""
    subjects = await subjects_of(session, settings)
    done.projects = len(subjects)
    reports = await research_reports.current(
        session, specs, [subject.ask for subject in subjects if subject.ask is not None]
    )
    if reports is None:
        return None
    ids = [subject.project_id for subject in subjects]
    rows = await written_store.by_projects(session, KIND, ids)
    news_rows = (
        await written_store.by_projects(session, news.KIND, ids)
        if settings.ai_strategy_news_enabled
        else {}
    )
    hidden = hidden_tools(settings)
    today = today_of(now)
    found: list[Request] = []
    for subject in subjects:
        report = reports.get(subject.ask) if subject.ask is not None else None
        if report is None:
            done.no_report += 1
            continue
        talks = await talks_of(session, subject.company_id, now)
        items = [
            {
                "kind": item.kind,
                "what": item.what,
                "on": item.happened_on.isoformat(),
                "site": item.site,
                "url": item.url,
            }
            for item in news.items_of(news_rows.get(subject.project_id))
        ]
        request = build_request(
            subject,
            report,
            talks,
            items,
            names_ok=settings.hubspot_names_to_claude_ok,
            hidden=hidden,
            today=today,
        )
        if needs_asking(rows.get(subject.project_id), request.key, now):
            found.append(request)
    return found


def _claim(
    session: AsyncSession, row: WrittenAhead | None, request: Request, now: datetime
) -> None:
    """Marks a project's row as being written. Its last lines stay until new ones pass."""
    if row is None:
        row = WrittenAhead(
            kind=KIND, subject=str(request.project_id), project_id=request.project_id
        )
        row.cost_usd = Decimal(0)
        written_store.add(session, row)
    row.status = "drafting"
    row.facts = {"report_id": str(request.report_id), **request.counts}
    row.facts_key = request.key
    row.error = None
    row.updated_at = now


async def _ask(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    again: SecondTry | None = None,
) -> Reply[WinPlanAnswer]:
    budget.check()
    with work.waiting_as(STEP):
        reply = await claude.ask(
            system=prompt().text,
            prompt=text,
            form=WinPlanAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log never names a project.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=prompt().version)
    await session.commit()
    return reply


async def _ask_and_save(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    request: Request,
    left_usd: Decimal,
    today: date,
    now: datetime,
) -> bool:
    """One project's request, its checks and its row. True: lines passed."""
    budget = Budget(cap_usd=left_usd, max_searches=0)
    text = request.text(today)
    reply = await _ask(session, claude, task, budget, text)
    cost = reply.cost_usd
    if reply.parsed is None:
        # One more try, if the cap allows: a cut-off at low effort, else for the form.
        again = after_cut_off(reply)
        reply = await _ask(
            session, claude, task, budget, text if again is not None else text + FORM_MISS, again
        )
        cost += reply.cost_usd
    row = await written_store.of_project(session, KIND, request.project_id, lock=True)
    if row is None or row.status != "drafting" or row.facts_key != request.key:
        await session.commit()
        return False  # a later start has it
    row.cost_usd = (row.cost_usd or Decimal(0)) + cost
    row.updated_at = now
    if reply.parsed is None:
        row.status, row.error = "failed", INCOMPLETE
        await session.commit()
        return False
    kept = check_answer(reply.parsed, request)
    row.status = "ready"
    row.lines = list(kept.lines) or None
    row.sources = [source.as_json() for source in request.sources.values()]
    row.extra = {
        "questions": list(kept.questions),
        "report_id": str(request.report_id),
        "report_on": request.report_on.isoformat(),
    }
    row.ai_written = bool(kept.lines)
    row.error = None if kept.lines else NOTHING_KEPT
    row.made_at = now
    await session.commit()
    return bool(kept.lines)


async def _fail(session: AsyncSession, request: Request, why: str) -> None:
    """The claimed row ends failed, in plain words. Its last lines stay on the page."""
    try:
        await session.rollback()
        row = await written_store.of_project(session, KIND, request.project_id, lock=True)
        if row is not None and row.status == "drafting" and row.facts_key == request.key:
            row.status, row.error = "failed", why
        await session.commit()
    except Exception:
        log.exception("strategy_win_plan_not_marked")


async def write_all(
    sessions: async_sessionmaker[AsyncSession],
    specs: Sequence["AppSpec"],
    settings: Settings,
    claude: ClaudeSource,
    now: datetime,
) -> Written:
    """Writes the win plan of each project whose facts changed (see the module text), one after
    the other, until its cap is reached. Never raises."""
    done = Written()
    try:
        async with sessions() as session:
            gate = await may_ask(session, settings, STEP, now=now)
            if not gate.ok:
                done.gate = gate.code
                return done
            requests = await _requests(session, specs, settings, now, done)
            await session.commit()  # nothing is held while Claude answers
    except Exception:
        log.exception("strategy_win_plan_failed")
        done.gate = "error"
        return done
    if requests is None:
        done.gate = "unavailable"
        return done
    task = ai_task_settings(settings, TASK)
    today = today_of(now)
    asker: Claude | None = None
    for request in requests[:PROJECTS_A_START]:
        async with sessions() as session:
            try:
                gate = await may_ask(session, settings, STEP, now=now)
                if not gate.ok:  # the cap is reached: the rest wait for the next morning
                    done.gate = gate.code
                    break
                row = await written_store.of_project(session, KIND, request.project_id, lock=True)
                _claim(session, row, request, now)
                await session.commit()
                asker = asker or claude()
                done.asked += 1
                done.kept += await _ask_and_save(
                    session, asker, task, request, gate.left_usd, today, now
                )
            except BudgetSpent as error:
                daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
                await _fail(session, request, DAILY_LIMIT if daily else CAP_REACHED)
                done.gate = "daily_limit" if daily else "cap"
                break
            except ClaudeError as error:
                log.warning("strategy_win_plan_failed", extra={"kind": type(error).__name__})
                await _fail(session, request, CLAUDE_FAILED)
                done.gate = "claude"
                break
            except Exception:
                log.exception("strategy_win_plan_failed")
                await _fail(session, request, SERVER_FAULT)
    log.info(
        "strategy_win_plan_done",
        extra={
            "projects": done.projects,
            "no_report": done.no_report,
            "asked": done.asked,
            "kept": done.kept,
            "gate": done.gate,
        },
    )
    return done


# --- Reading it ----------------------------------------------------------------------------------


def _research(ask: ReportAsk, found: ReportFound | None) -> StrategyResearchOut:
    return StrategyResearchOut(
        company_name=ask.name,
        city=ask.city,
        domain=ask.domain,
        hubspot_id=ask.hubspot_id,
        report_id=found.report_id if found is not None else None,
        report_on=melbourne_day(found.finished_at) if found is not None else None,
    )


def _lines_of(row: WrittenAhead) -> list[StrategyWinPlanLineOut]:
    """The row's lines, each with its source in words. One that doesn't read right is left
    out."""
    sources = {
        str(item.get("id")): item
        for item in (row.sources if isinstance(row.sources, list) else [])
        if isinstance(item, dict)
    }
    lines: list[StrategyWinPlanLineOut] = []
    for raw in row.lines if isinstance(row.lines, list) else []:
        if not isinstance(raw, dict) or raw.get("kind") not in LINE_LABELS:
            continue
        source = sources.get(str(raw.get("source")))
        text = raw.get("text")
        if source is None or source.get("kind") not in ("report", "call", "meeting", "news"):
            continue
        if not isinstance(text, str) or not text:
            continue
        kind = cast(WinPlanLineKind, raw["kind"])
        url = source.get("url")
        lines.append(
            StrategyWinPlanLineOut(
                kind=kind,
                label=LINE_LABELS[kind],
                text=text,
                source=str(source.get("words") or ""),
                source_kind=cast(WinPlanSourceKind, source["kind"]),
                source_url=url if isinstance(url, str) and url else None,
            )
        )
    return lines


def win_plan_out(
    row: WrittenAhead | None,
    *,
    research: StrategyResearchOut | None,
    can_research: bool,
) -> StrategyWinPlanOut:
    """The win plan as the page shows it, from its row (AI's win plan is on, and the company has
    a report)."""
    lines = _lines_of(row) if row is not None else []
    state: WinPlanState
    words: str | None
    if lines:
        state, words = "ready", None
    elif row is None or row.status == "drafting":
        state, words = "waiting", WAITING
    else:
        state, words = "failed", FAILED if row.status == "failed" else NOTHING
    asked = (row.extra or {}).get("questions", []) if row is not None and lines else []
    return StrategyWinPlanOut(
        state=state,
        words=words,
        lines=lines,
        questions=[item for item in asked if isinstance(item, str)][:QUESTIONS_MOST],
        ai_written=bool(lines) and row is not None and row.ai_written,
        made_at=row.made_at if row is not None and lines else None,
        research=research,
        can_research=can_research,
    )


def _plain(
    state: WinPlanState,
    words: str,
    research: StrategyResearchOut | None,
    can_research: bool,
) -> StrategyWinPlanOut:
    return StrategyWinPlanOut(
        state=state,
        words=words,
        lines=[],
        questions=[],
        ai_written=False,
        made_at=None,
        research=research,
        can_research=can_research,
    )


async def panel_read(
    session: AsyncSession,
    settings: Settings,
    specs: Sequence["AppSpec"],
    project_id: uuid.UUID,
    *,
    may: Callable[[str], bool],
) -> StrategyWinPlanOut | None:
    """A project's Win plan tab: its saved win plan, or why there is none. It reads the
    company's Research report through the hook, and never asks Claude. `may(tick)`: whether the
    person has the tick and may change things. None: Research isn't part of this Contour.

    Switched off, the tab says so first, whatever Research holds, and offers no Research run: a
    report would bring no win plan while it is off."""
    hook = research_reports.hook_of(specs)
    if hook is None:
        return None
    subject = next(iter(await subjects_of(session, settings, {project_id})), None)
    if subject is None:
        return None
    if not settings.ai_strategy_win_plan_enabled:
        return _plain("off", off_words(HELPERS[STEP]), None, False)
    can_research = may(hook.feature)
    if subject.ask is None:
        return _plain("no_report", NO_REPORT, None, False)
    reports = await research_reports.current(session, specs, [subject.ask])
    if reports is None:
        return _plain("unavailable", UNAVAILABLE, _research(subject.ask, None), can_research)
    found = reports.get(subject.ask)
    research = _research(subject.ask, found)
    if found is None:
        return _plain("no_report", NO_REPORT, research, can_research)
    row = await written_store.of_project(session, KIND, project_id)
    return win_plan_out(row, research=research, can_research=can_research)


async def for_meeting(
    session: AsyncSession, settings: Settings, project_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, StrategyWinPlanOut]:
    """The win plans the meeting screen shows, by project: only the ones written, and none
    while AI's win plan is off. Its saved rows only: no Research read, no AI request."""
    if not settings.ai_strategy_win_plan_enabled or not project_ids:
        return {}
    rows = await written_store.by_projects(session, KIND, project_ids)
    found: dict[uuid.UUID, StrategyWinPlanOut] = {}
    for project_id, row in rows.items():
        out = win_plan_out(row, research=None, can_research=False)
        if out.state == "ready":
            found[project_id] = out
    return found
