"""AI task 7, keep the list right (PLAN-V38 T6-3, choices 9 and 43): the monthly check of the open
deals and the projects on the list against the sheet's five rules, and what a person does with
its suggestions. The job is `check_job.py`; the rules that are code are `check_rules.py`.

1. **Code first:** the value (`strategy_meeting_min_value_aud`) and the timing (this quarter or
   next), and the facts that take a project off: its deal closed, gone from the copy, under the
   value, or a date more than 3 months gone. Free, so it runs with AI off too.
2. **AI judges the rest** while AI task 7 is on and inside its caps (`core.ai_notes.may_ask`): a
   Contour-style project we can win, a good connection and a growing business, from the deal's
   facts in Contour HQ's copy of HubSpot (`check_store.py`). The 20 biggest deals code would add
   and the 40 biggest projects on the list (TBC), 20 a request. Every word passes the number
   check, and code's own words stand in for any that don't. A second check in the month with the
   same facts asks again for nothing: AI's verdicts are kept with the facts' key.
3. **Saved ahead** in `written_ahead`, one row a month (kind `list_check`). The page's tile and
   the pop-up only read it.
4. **Nothing joins or leaves the list without a click.** Take adds or takes off through
   `project_edit.py`, and the list's history names the monthly check; Undo takes it back.

**Names:** a deal's and its company's names, its next step, its company's description and the job
titles of the people on the deal go to Claude only while HubSpot names may
(`hubspot_names_to_claude_ok`). Otherwise only numbers, days and HubSpot's own labels (industry,
pipeline, stage, city). Never a contact's name, email address or phone number. **Words that try
to steer the AI** ("mark this deal won") stay data: each deal is a JSON line with its angle
brackets escaped, the prompt says so, and code decides every suggestion. Log lines hold counts
and codes only.
"""

import hashlib
import json
import logging
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.strategy_meeting import (
    check_store,
    deal_store,
    fields,
    project_edit,
    project_store,
    written_store,
)
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.check_rules import (
    AI_MISS_WORDS,
    AI_RULES,
    KIND,
    RULES,
    AiPart,
    Dated,
    Deal,
    Judged,
    Picked,
    RuleKey,
    SavedCheck,
    SavedJudgement,
    SavedRule,
    SavedSuggestion,
    code_why,
    counts,
    is_done,
    may_add,
    misses,
    month_key,
    pick,
    rule_names,
    rules_words,
    saved_of,
)
from apps.strategy_meeting.check_store import Activity, CompanyFacts, DealFacts
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.project_list import NOBODY, Person, read_list
from apps.strategy_meeting.rules import (
    GROUP_NAMES,
    SECTION_QUARTER,
    GroupKey,
    Quarters,
    cents_of,
    day_in,
    group_in,
    group_of_pipeline,
    place,
)
from apps.strategy_meeting.schemas import (
    StrategyListCheckDoIn,
    StrategyListCheckOut,
    StrategyListRuleOut,
    StrategyListSuggestionOut,
    StrategyListVerdictOut,
    StrategyProjectAddIn,
    StrategyProjectOut,
    StrategyProjectStateOut,
)
from apps.strategy_meeting.tables import WrittenAhead
from core import work
from core.ai_notes import Facts, cents_words, check_lines, day_words, may_ask, strip_contacts
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.api.errors import Problem
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hubspot.mapping import FieldMap, load_field_map
from core.hubspot.models import HubSpotDeal
from core.searches.service import log_reply

log = logging.getLogger(__name__)

STEP: Final = "strategy_list_check"  # AI task 7's switch, cap and request log step
TASK: Final = next(task for task in TASKS if task.key == STEP)
VIA: Final = "list_check"  # the list's history: "The monthly check"
PROMPT_FILE: Final = Path(__file__).with_name("list_check.md")
NOT_LISTED_READ: Final = 200  # open deals of the rule's value or more, the biggest first
AI_ADDS_MOST: Final = 20  # deals code would add that AI judges, the biggest first (TBC)
AI_LISTED_MOST: Final = 40  # projects on the list that AI judges, the biggest first (TBC)
DEALS_A_REQUEST: Final = 20
ACTIVITY_DAYS: Final = 180  # calls and meetings over this many days (TBC)
TEXT_CHARS: Final = 400  # a next step or a description, as Claude sees it
WORDS_MAX: Final = 80  # a rule's words
WHY_MAX: Final = 300  # a reason
TYPICAL_USD: Final = Decimal("0.05")  # one request of 20 deals (TBC)
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# Why AI's part isn't all there, saved with the check and shown in the pop-up (AI was on).
AGAIN: Final = "The next weekly start tries again."
CAP_NOTE: Final = (
    f"AI didn't check this time: Keep the list right had reached its AI limit for today. {AGAIN}"
)
DAILY_NOTE: Final = (
    f"AI didn't check this time: AI had reached today's limit for all of Contour. {AGAIN}"
)
STOPPED_NOTE: Final = (
    f"AI's check stopped at its limit for today, so some deals show code's two rules only. {AGAIN}"
)
FAILED_NOTE: Final = f"AI's check didn't finish, so some deals show code's two rules only. {AGAIN}"

type ClaudeSource = Callable[[], Claude]


# --- Words for errors (plain words: never a setting's name) --------------------------------------


def no_check() -> Problem:
    return Problem(
        404,
        "No monthly check yet",
        "The list hasn't been checked yet. The check runs early each month.",
        code="no_list_check",
    )


def not_suggested() -> Problem:
    return Problem(
        404,
        "Not in this month's check",
        "That deal isn't one of the monthly check's suggestions. Open Keep the list right again.",
        code="not_suggested",
    )


def already_off() -> Problem:
    return Problem(
        409,
        "Already off the list",
        "That project is off the key projects list already.",
        code="already_off_list",
    )


def nothing_to_undo() -> Problem:
    return Problem(
        409,
        "Nothing to undo",
        "That suggestion isn't done, so there is nothing to undo. Open Keep the list right again.",
        code="nothing_to_undo",
    )


def version_needed() -> Problem:
    return Problem(
        422,
        "Open it again",
        "This change needs the project as you last saw it. Open Keep the list right again, then "
        "try again.",
        code="version_needed",
    )


# --- The prompt and the answer -----------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-list-check-{digest}")


class RuleAnswer(BaseModel):
    """One rule for one deal. Every field is required and none may be null."""

    verdict: Literal["met", "not_met", "unknown"] = Field(
        description="met, not_met, or unknown when the facts don't say either way."
    )
    words: str = Field(
        description="When not_met: why, in 8 words or fewer, starting with a small letter. "
        "Otherwise an empty string."
    )


class DealAnswer(BaseModel):
    """AI's three rules for one deal."""

    id: str = Field(description="The deal's id, exactly as given, like d3.")
    fit: RuleAnswer = Field(description="A Contour-style project we can win.")
    connection: RuleAnswer = Field(description="A good connection.")
    growth: RuleAnswer = Field(description="A growing business.")
    why: str = Field(
        description="One sentence of 25 words or fewer, the strongest reason from the facts, "
        "or an empty string."
    )


class ListCheckAnswer(BaseModel):
    """Claude's form (core.claude.forms): each deal it was given, judged."""

    deals: list[DealAnswer] = Field(description="Each deal given, once.")


# --- What the check sees -------------------------------------------------------------------------


@dataclass(frozen=True)
class Seen:
    """One deal as the check sees it: code's facts, and what AI may be told."""

    deal: Deal
    deal_name: str
    company_name: str | None
    strategy_on: date | None
    close_on: date | None
    found: DealFacts | None  # the deal in the copy


@dataclass(frozen=True)
class Gathered:
    """What one check read: every deal code looked at, the list first."""

    today: date
    quarters: Quarters
    min_cents: int
    seen: tuple[Seen, ...]

    def for_ai(self) -> list[Seen]:
        """The deals AI judges: the biggest code would add, then the biggest on the list."""

        def biggest(item: Seen) -> tuple[int, str]:
            cents = item.deal.cents
            return (-(cents if cents is not None else -1), item.deal.deal_id)

        adds = [item for item in self.seen if may_add(item.deal, self.min_cents, self.quarters)]
        listed = [item for item in self.seen if item.deal.on_list]
        return (
            sorted(adds, key=biggest)[:AI_ADDS_MOST] + sorted(listed, key=biggest)[:AI_LISTED_MOST]
        )


def _mapped(
    settings: Settings, field_name: fields.TabField, deal: HubSpotDeal, field_map: FieldMap
) -> str | None:
    """A mapped field's value in the copy. None: not mapped, or empty."""
    spot = fields.place(settings, field_name)
    return fields.copy_value(deal, spot.hubspot, field_map) if spot.hubspot is not None else None


def _would_be(
    settings: Settings, deal: HubSpotDeal, field_map: FieldMap
) -> tuple[GroupKey, date | None]:
    """A deal off the list as the list would show it once added: its group (the mapped field,
    else the guess from its pipeline) and its strategy date (only while it is mapped)."""
    group = group_in(_mapped(settings, "group", deal, field_map)) or group_of_pipeline(
        deal.pipeline
    )
    return group, day_in(_mapped(settings, "strategy_date", deal, field_map))


async def gather(session: AsyncSession, settings: Settings, now: datetime) -> Gathered:
    """Every project on the list and the biggest open deals off it, as code checks them."""
    listing = await read_list(session, settings, now, NOBODY)
    quarters = Quarters.of(listing.week.today)
    least: Decimal = settings.strategy_meeting_min_value_aud
    listed: list[StrategyProjectOut] = sorted(
        listing.rows.values(), key=lambda row: row.hubspot_deal_id
    )
    open_deals = await deal_store.not_listed(session, most=NOT_LISTED_READ, min_amount=least)
    found = await check_store.deal_facts(
        session,
        [row.hubspot_deal_id for row in listed]
        + [item.deal.hubspot_deal_id for item in open_deals],
    )
    seen: list[Seen] = []
    for row in listed:
        facts = found.get(row.hubspot_deal_id)
        deal = Deal(
            deal_id=row.hubspot_deal_id,
            project_id=row.id,
            on_list=True,
            in_copy=row.in_copy,
            closed=facts.closed if facts is not None else None,
            taken_off_on=None,
            cents=row.amount_cents,
            group=row.group,
            section=row.section,
            dated=Dated(row.date_kind, row.date_on, row.focus),
        )
        seen.append(
            Seen(deal, row.deal_name, row.company_name, row.strategy_on, row.close_on, facts)
        )
    field_map = load_field_map()
    for item in open_deals:
        group, strategy_on = _would_be(settings, item.deal, field_map)
        placed = place(group, False, strategy_on, item.deal.close_date, quarters)
        deal = Deal(
            deal_id=item.deal.hubspot_deal_id,
            project_id=None,
            on_list=False,
            in_copy=True,
            closed=False,
            taken_off_on=today_of(item.taken_off_at) if item.taken_off_at is not None else None,
            cents=cents_of(item.deal.amount_aud),
            group=group,
            section=placed.section,
            dated=Dated(placed.kind, placed.day, False),
        )
        seen.append(
            Seen(
                deal,
                item.deal.name,
                item.company_name,
                strategy_on,
                item.deal.close_date,
                found.get(item.deal.hubspot_deal_id),
            )
        )
    return Gathered(
        today=quarters.today,
        quarters=quarters,
        min_cents=cents_of(least) or 0,
        seen=tuple(seen),
    )


# --- The request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Asked:
    """One deal as Claude got it, and what checks its words."""

    key: str  # "d3"
    deal_id: str
    facts: Facts


@dataclass(frozen=True)
class Request:
    text: str
    asked: Mapping[str, Asked]


@dataclass(frozen=True)
class Details:
    """What AI is told about the deals it judges, from the copy."""

    companies: Mapping[str, CompanyFacts] = field(default_factory=dict)
    activity: Mapping[str, Activity] = field(default_factory=dict)
    titles: Mapping[str, tuple[str, ...]] = field(default_factory=dict)


async def read_details(
    session: AsyncSession, seen: Sequence[Seen], now: datetime, *, names_ok: bool
) -> Details:
    companies = {item.found.company_id for item in seen if item.found is not None}
    return Details(
        companies=await check_store.company_facts(session, companies, today_of(now)),
        activity=await check_store.activity(
            session, companies, since=now - timedelta(days=ACTIVITY_DAYS), until=now
        ),
        titles=(
            await check_store.deal_titles(session, [item.deal.deal_id for item in seen])
            if names_ok
            else {}
        ),
    )


def _text(value: str | None) -> str | None:
    """A free text as Claude sees it: no contact details, one line, cut short."""
    text = " ".join(strip_contacts(value or "").split())[:TEXT_CHARS].strip()
    return text or None


def deal_line(
    key: str, item: Seen, details: Details, *, names_ok: bool, min_cents: int
) -> tuple[dict[str, Any], Facts]:
    """One deal for Claude (see the module text), and the facts its words are checked against."""
    deal, found = item.deal, item.found
    company = details.companies.get(found.company_id) if found is not None else None
    line: dict[str, Any] = {"id": key, "on_the_list": deal.on_list}
    names: list[str] = []
    if names_ok:
        line["project"] = item.deal_name
        names.append(item.deal_name)
        if item.company_name:
            line["company"] = item.company_name
            names.append(item.company_name)
    line["group"] = GROUP_NAMES[deal.group]
    if found is not None and found.pipeline:
        line["pipeline"] = found.pipeline
    if found is not None and found.stage:
        line["stage"] = found.stage
    line["value"] = cents_words(deal.cents) if deal.cents is not None else "not in HubSpot"
    days: list[date] = []
    for name, day in (
        ("contract_date", item.close_on),
        ("strategy_date", item.strategy_on),
        ("made_in_hubspot", found.created_on if found is not None else None),
    ):
        if day is not None:
            line[name] = day_words(day)
            days.append(day)
    if names_ok and found is not None and (step := _text(found.next_step)):
        line["next_step"] = step
    if company is not None:
        for name, value in (
            ("industry", company.industry),
            ("city", company.city),
            ("state", company.state),
            ("lifecycle_stage", company.lifecycle_stage),
        ):
            if value:
                line[name] = value
        if company.employees is not None:
            line["employees_in_hubspot"] = str(company.employees)
        if company.staff_au is not None:
            line["staff_in_australia_on_linkedin"] = str(company.staff_au)
        line["offices_in_hubspot"] = str(company.offices)
        if company.lease_ends_on is not None:
            line["soonest_lease_end"] = day_words(company.lease_ends_on)
            days.append(company.lease_ends_on)
        if names_ok and (description := _text(company.description)):
            line["description"] = description
    done = details.activity.get(found.company_id) if found is not None else None
    done = done or Activity()
    line["calls_in_180_days"] = str(done.calls)
    line["connected_calls_in_180_days"] = str(done.connected)
    line["meetings_held_in_180_days"] = str(done.meetings)
    for name, moment in (("last_call", done.last_call_at), ("last_meeting", done.last_meeting_at)):
        if moment is not None:
            line[name] = day_words(today_of(moment))
            days.append(today_of(moment))
    titles = details.titles.get(deal.deal_id, ()) if names_ok else ()
    if titles:
        line["job_titles_on_the_deal"] = list(titles)
    said = [value for value in line.values() if isinstance(value, str)]
    facts = Facts.of(*said, *titles, cents_words(min_cents), "180 days", days=days, names=names)
    return line, facts


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line. Nothing in it can close the block it sits in."""
    text = json.dumps(values, ensure_ascii=False, separators=(", ", ": "))
    return text.replace("<", "\\u003c").replace(">", "\\u003e")


@dataclass(frozen=True)
class Requests:
    """Every request of one check, and the key of the facts they hold."""

    requests: tuple[Request, ...]
    key: str
    deal_ids: tuple[str, ...]


def build_requests(
    seen: Sequence[Seen], details: Details, *, today: date, names_ok: bool, min_cents: int
) -> Requests:
    """The deals for AI, 20 a request, and their facts' key: their lines, the prompt's version and
    the names switch. Today isn't in the key: the same facts later in the month ask nothing."""
    lines: list[tuple[dict[str, Any], Asked]] = []
    for number, item in enumerate(seen, 1):
        key = f"d{number}"
        line, facts = deal_line(key, item, details, names_ok=names_ok, min_cents=min_cents)
        lines.append((line, Asked(key, item.deal.deal_id, facts)))
    requests: list[Request] = []
    for start in range(0, len(lines), DEALS_A_REQUEST):
        part = lines[start : start + DEALS_A_REQUEST]
        body = "\n".join(_json_line(line) for line, _ in part)
        requests.append(
            Request(
                text=f"<today>{day_words(today)}</today>\n<deals>\n{body}\n</deals>",
                asked={asked.key: asked for _, asked in part},
            )
        )
    digest = hashlib.sha256(
        json.dumps(
            {
                "prompt": prompt().version,
                "names": names_ok,
                "lines": [line for line, _ in lines],
            },
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()
    return Requests(tuple(requests), digest, tuple(item.deal.deal_id for item in seen))


# --- AI's answer, checked ------------------------------------------------------------------------


def _checked(text: str, facts: Facts, limit: int) -> str | None:
    """One piece of AI's words after the number check, or None: nothing passed. A label in braces
    is never one code gave: no names are hidden here."""
    found = check_lines([text], facts, most=1, line_max=limit)
    if not found.lines:
        return None
    kept = found.lines[0].strip()
    if not kept or "{" in kept or "}" in kept:
        return None
    return kept


def _rule_words(text: str, facts: Facts) -> str | None:
    """A rule's words after the checks, without a full stop: they follow "Meets 4 of 5:"."""
    kept = _checked(text, facts, WORDS_MAX)
    if kept is None:
        return None
    return kept.rstrip(".").strip() or None


@dataclass
class Judgements:
    """AI's verdicts for the deals it judged, by deal id, after the checks."""

    rules: dict[str, dict[RuleKey, Judged]] = field(default_factory=dict)
    why: dict[str, str] = field(default_factory=dict)


def check_answer(answer: ListCheckAnswer, request: Request, into: Judgements) -> int:
    """Keeps AI's verdicts for the deals in this request (see the module text). Returns how many
    deals it judged. An id code never gave, or a second answer for one deal, is thrown out."""
    judged = 0
    for item in answer.deals:
        asked = request.asked.get(item.id.strip())
        if asked is None or asked.deal_id in into.rules:
            continue
        rules: dict[RuleKey, Judged] = {}
        for rule in AI_RULES:
            said: RuleAnswer = getattr(item, rule)
            words = None
            if said.verdict == "not_met":
                words = _rule_words(said.words, asked.facts) or AI_MISS_WORDS[rule]
            rules[rule] = Judged(rule, said.verdict, words, "ai")
        into.rules[asked.deal_id] = rules
        if item.why.strip() and (why := _checked(item.why, asked.facts, WHY_MAX)):
            into.why[asked.deal_id] = why
        judged += 1
    return judged


def _kept_judgements(found: Judgements | None) -> dict[str, SavedJudgement]:
    """AI's verdicts as the month's row keeps them, for a second check with the same facts."""
    if found is None:
        return {}
    return {
        deal_id: SavedJudgement(
            rules=[
                SavedRule(rule=rule, verdict=said.verdict, words=said.words, by="ai")
                for rule, said in rules.items()
            ],
            why=found.why.get(deal_id),
        )
        for deal_id, rules in found.rules.items()
    }


def _saved_judgements(saved: SavedCheck) -> Judgements:
    found = Judgements()
    for deal_id, item in saved.judged.items():
        found.rules[deal_id] = {
            rule.rule: Judged(rule.rule, rule.verdict, rule.words, "ai") for rule in item.rules
        }
        if item.why:
            found.why[deal_id] = item.why
    return found


# --- The check, to the end ---------------------------------------------------------------------


@dataclass
class Checked:
    """What one check did, for the log and the tests. Counts and codes only."""

    deals: int = 0
    for_ai: int = 0
    requests: int = 0
    judged: int = 0
    reused: bool = False
    to_add: int = 0
    to_drop: int = 0
    gate: str = "ok"
    failed: str | None = None

    def log_extra(self) -> dict[str, object]:
        return {
            "deals": self.deals,
            "for_ai": self.for_ai,
            "requests": self.requests,
            "judged": self.judged,
            "reused": self.reused,
            "to_add": self.to_add,
            "to_drop": self.to_drop,
            "gate": self.gate,
            "failed": self.failed,
        }


async def _ask(
    session: AsyncSession,
    claude: Claude,
    budget: Budget,
    *,
    text: str,
    task: AITaskSettings,
    again: SecondTry | None = None,
) -> Reply[ListCheckAnswer]:
    """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
    budget.check()
    instructions = prompt()
    with work.waiting_as(STEP):
        reply = await claude.ask(
            system=instructions.text,
            prompt=text,
            form=ListCheckAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log never names a deal or a company.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=instructions.version)
    await session.commit()
    return reply


async def _ask_all(
    sessions: async_sessionmaker[AsyncSession],
    claude: Claude,
    settings: Settings,
    asked: Requests,
    left_usd: Decimal,
    checked: Checked,
) -> tuple[Judgements, Decimal, str | None]:
    """Every request, while the cap allows. (AI's verdicts, what they cost, why AI's part isn't
    all there.)"""
    task = ai_task_settings(settings, TASK)
    budget = Budget(cap_usd=left_usd, max_searches=0)
    found = Judgements()
    cost = Decimal(0)
    note: str | None = None
    for request in asked.requests:
        try:
            async with sessions() as session:
                reply = await _ask(session, claude, budget, text=request.text, task=task)
                checked.requests += 1
                cost += reply.cost_usd
                if reply.parsed is None:
                    # One more try, if the cap allows: a cut-off at low effort, else for the form.
                    again = after_cut_off(reply)
                    reply = await _ask(
                        session,
                        claude,
                        budget,
                        text=request.text if again is not None else request.text + FORM_MISS,
                        task=task,
                        again=again,
                    )
                    checked.requests += 1
                    cost += reply.cost_usd
            if reply.parsed is None:
                checked.failed, note = "incomplete", FAILED_NOTE
                continue
            checked.judged += check_answer(reply.parsed, request, found)
        except BudgetSpent:
            checked.failed, note = "budget", STOPPED_NOTE
            break
        except ClaudeError as error:
            log.warning("strategy_list_check_claude_failed", extra={"error": type(error).__name__})
            checked.failed, note = "claude", FAILED_NOTE
            break
    return found, cost, note


def _gate_note(code: str) -> str | None:
    if code == "cap":
        return CAP_NOTE
    if code == "daily_limit":
        return DAILY_NOTE
    return None  # off: the rules' words say AI checks the rest when it is on


def suggestions_of(
    picked: Sequence[Picked],
    gathered: Gathered,
    judgements: Judgements | None,
    ai_on: bool,
) -> list[SavedSuggestion]:
    """What is saved of each suggestion: code's and AI's verdicts and reasons."""
    saved: list[SavedSuggestion] = []
    for item in picked:
        deal = item.deal
        said = judgements.rules.get(deal.deal_id) if judgements is not None else None
        part: AiPart = "judged" if said is not None else ("missed" if ai_on else "off")
        ai_why = judgements.why.get(deal.deal_id) if judgements is not None else None
        # AI's reason shows for an add, and for a drop AI's verdicts decided. A drop for a fact
        # code sees (closed, gone, under the value, an old date) says that fact.
        if item.kind == "drop" and item.facts != ("ai",):
            ai_why = None
        saved.append(
            SavedSuggestion(
                deal_id=deal.deal_id,
                project_id=deal.project_id,
                kind=item.kind,
                group=deal.group,
                section=deal.section,
                cents=deal.cents,
                facts=list(item.facts),
                rules=[
                    SavedRule(
                        rule=found.rule, verdict=found.verdict, words=found.words, by=found.by
                    )
                    for found in item.judged
                ],
                ai_part=part,
                code_why=code_why(
                    item.kind,
                    deal,
                    item.facts,
                    gathered.min_cents,
                    gathered.quarters,
                    ai_misses=misses(said),
                ),
                ai_why=ai_why,
            )
        )
    return saved


async def _save(
    sessions: async_sessionmaker[AsyncSession],
    saved: SavedCheck,
    *,
    key: str | None,
    complete: bool,
    cost: Decimal,
    now: datetime,
) -> None:
    """The month's row: the check, ready, in place of an earlier one this month."""
    async with sessions() as session:
        row = await written_store.by_subject(session, KIND, saved.month, lock=True)
        if row is None:
            row = WrittenAhead(kind=KIND, subject=saved.month)
            written_store.add(session, row)
        row.status = "ready"
        row.facts = {
            "deals_checked": saved.deals_checked,
            "judged": sorted(saved.judged),
            "suggested": [item.deal_id for item in saved.suggestions],
        }
        row.facts_key = key
        row.lines = None
        row.code_lines = []
        row.extra = saved.model_dump(mode="json")
        row.ai_written = complete
        row.error = saved.ai_note
        row.cost_usd = (row.cost_usd or Decimal(0)) + cost
        row.made_at = now
        row.updated_at = now
        try:
            await session.commit()
        except IntegrityError:  # another check made the month's row a moment ago: it stands
            await session.rollback()
            log.warning("strategy_list_check_not_saved")


async def check_list(
    sessions: async_sessionmaker[AsyncSession],
    claude: ClaudeSource,
    settings: Settings,
    now: datetime,
) -> Checked:
    """One check, to the end (see the module text). It changes nothing on the list."""
    checked = Checked()
    with work.doing(work.Work()):
        async with sessions() as session:
            gathered = await gather(session, settings, now)
            gate = await may_ask(session, settings, STEP, now=now)
            month = month_key(gathered.today)
            row = await written_store.by_subject(session, KIND, month)
            earlier = saved_of(row.extra) if row is not None else None
            for_ai = gathered.for_ai() if gate.ok else []
            details = (
                await read_details(
                    session, for_ai, now, names_ok=settings.hubspot_names_to_claude_ok
                )
                if for_ai
                else Details()
            )
            await session.commit()  # nothing is held while Claude answers
        checked.deals, checked.for_ai, checked.gate = len(gathered.seen), len(for_ai), gate.code
        judgements: Judgements | None = None
        note = _gate_note(gate.code) if not gate.ok else None
        complete = False
        key: str | None = None
        cost = Decimal(0)
        if gate.ok:
            asked = build_requests(
                for_ai,
                details,
                today=gathered.today,
                names_ok=settings.hubspot_names_to_claude_ok,
                min_cents=gathered.min_cents,
            )
            key = asked.key
            if (
                row is not None
                and earlier is not None
                and row.ai_written
                and row.facts_key == asked.key
            ):
                judgements, complete, checked.reused = _saved_judgements(earlier), True, True
            else:
                judgements, cost, note = await _ask_all(
                    sessions, claude(), settings, asked, gate.left_usd, checked
                )
                complete = note is None
        picked = pick(
            [item.deal for item in gathered.seen],
            gathered.min_cents,
            gathered.quarters,
            judgements.rules if judgements is not None else None,
        )
        saved = SavedCheck(
            checked_on=gathered.today,
            month=month,
            ai=complete,
            ai_note=note,
            min_cents=gathered.min_cents,
            deals_checked=len(gathered.seen),
            suggestions=suggestions_of(picked, gathered, judgements, gate.code != "off"),
            judged=_kept_judgements(judgements),
        )
        await _save(sessions, saved, key=key, complete=complete, cost=cost, now=now)
    found = counts(saved, [item.deal.deal_id for item in gathered.seen if item.deal.on_list])
    checked.to_add, checked.to_drop = found.to_add, found.to_drop
    log.info("strategy_list_check_done", extra=checked.log_extra())
    return checked


# --- The pop-up ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Newest:
    row: WrittenAhead
    saved: SavedCheck


async def _newest(session: AsyncSession) -> _Newest:
    row = await written_store.newest_ready(session, KIND)
    saved = saved_of(row.extra) if row is not None else None
    if row is None or saved is None:
        raise no_check()
    return _Newest(row, saved)


def _judged_of(rules: Iterable[SavedRule]) -> list[Judged]:
    by_rule = {rule.rule: Judged(rule.rule, rule.verdict, rule.words, rule.by) for rule in rules}
    return [
        by_rule.get(rule) or Judged(rule, "unknown", None, "ai" if rule in AI_RULES else "code")
        for rule in RULES
    ]


async def read_check(
    session: AsyncSession, settings: Settings, now: datetime
) -> StrategyListCheckOut:
    """The newest check, with each suggestion's names, value and place read again, and whether
    it is done."""
    newest = await _newest(session)
    saved = newest.saved
    listing = await read_list(session, settings, now, NOBODY)
    rows = {row.hubspot_deal_id: row for row in listing.rows.values()}
    ids = [item.deal_id for item in saved.suggestions]
    projects = await project_store.by_deals(session, ids)
    deals = await check_store.deal_facts(session, ids)
    companies = await check_store.company_facts(
        session, {found.company_id for found in deals.values()}, listing.week.today
    )
    out: list[StrategyListSuggestionOut] = []
    for item in saved.suggestions:
        row = rows.get(item.deal_id)
        project = projects.get(item.deal_id)
        deal = deals.get(item.deal_id)
        company = companies.get(deal.company_id) if deal is not None else None
        judged = _judged_of(item.rules)
        if row is not None:
            deal_name, company_name, location = row.deal_name, row.company_name, row.location
            amount, group, section = row.amount_cents, row.group, row.section
        else:
            deal_name = (
                deal.deal_name
                if deal is not None
                else (project.deal_name if project is not None else f"Deal {item.deal_id}")
            )
            company_name = (
                company.name
                if company is not None
                else (project.company_name if project is not None else None)
            )
            location = company.city if company is not None else None
            amount = deal.cents if deal is not None else item.cents
            group, section = item.group, item.section
        ai_why = item.ai_why
        out.append(
            StrategyListSuggestionOut(
                hubspot_deal_id=item.deal_id,
                project_id=project.id if project is not None else item.project_id,
                version=project.version if project is not None else None,
                kind=item.kind,
                deal_name=deal_name,
                company_name=company_name,
                location=location,
                amount_cents=amount,
                group=group,
                section=section,
                quarter=SECTION_QUARTER[section],
                why=ai_why or item.code_why,
                ai_written=ai_why is not None,
                rules=[
                    StrategyListVerdictOut(
                        rule=found.rule, verdict=found.verdict, words=found.words, by=found.by
                    )
                    for found in judged
                ],
                met=sum(1 for found in judged if found.verdict == "met"),
                rules_words=rules_words(judged, ai=item.ai_part),
                done=is_done(item.kind, row is not None),
            )
        )
    left = counts(saved, rows.keys())
    names = rule_names(saved.min_cents)
    return StrategyListCheckOut(
        checked_on=saved.checked_on,
        ai=saved.ai,
        ai_note=saved.ai_note,
        rules=[
            StrategyListRuleOut(key=rule, name=names[rule], by="ai" if rule in AI_RULES else "code")
            for rule in RULES
        ],
        deals_checked=saved.deals_checked,
        to_add=left.to_add,
        to_drop=left.to_drop,
        words=left.words,
        suggestions=out,
    )


# --- Take and Undo -----------------------------------------------------------------------------


async def _suggestion(session: AsyncSession, deal_id: str) -> SavedSuggestion:
    newest = await _newest(session)
    for item in newest.saved.suggestions:
        if item.deal_id == deal_id:
            return item
    raise not_suggested()


def _version(body: StrategyListCheckDoIn) -> int:
    if body.version is None:
        raise version_needed()
    return body.version


async def take(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    deal_id: str,
    body: StrategyListCheckDoIn,
    person: Person,
) -> StrategyProjectStateOut:
    """Does one suggestion: an add puts the deal on the list, a drop takes its project off. The
    history says the monthly check did it, at the person's click."""
    item = await _suggestion(session, deal_id)
    project = await project_store.by_deal(session, deal_id)
    on_list = project is not None and project.removed_at is None
    if item.kind == "add":
        if on_list:
            raise project_edit.already_on_list()
        await session.commit()  # lets the read go before the change
        return await project_edit.add(
            session,
            StrategyProjectAddIn(hubspot_deal_id=deal_id, group=item.group, focus=False),
            by=person.user_id,
            now=now,
            via=VIA,
        )
    if project is None or not on_list:
        raise already_off()
    version = _version(body)
    await session.commit()
    return await project_edit.take_off(session, settings, now, project.id, version, person, via=VIA)


async def undo(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    deal_id: str,
    body: StrategyListCheckDoIn,
    person: Person,
) -> StrategyProjectStateOut:
    """Takes one done suggestion back: an add's project comes off the list, and a drop's project
    goes back on as it was."""
    item = await _suggestion(session, deal_id)
    project = await project_store.by_deal(session, deal_id)
    on_list = project is not None and project.removed_at is None
    if project is None or not is_done(item.kind, on_list):
        raise nothing_to_undo()
    version = _version(body)
    await session.commit()
    if item.kind == "add":
        return await project_edit.take_off(
            session, settings, now, project.id, version, person, via=VIA
        )
    return await project_edit.put_back(session, now, project.id, version, person, via=VIA)
