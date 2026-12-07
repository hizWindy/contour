"""Leads that worked (PLAN-V35 T5-6, choice 37): which sources, signs and industries brought the
leads that became meetings and deals. It shows under BD pipeline.

- **A lead** is a company a project sent to HubSpot (the Lead Finder's), with what found it. The
  project hands them over through core's hook (`core/dashboard_facts.py`, `found_leads`), so
  Reporting never imports it. One lead a HubSpot company: its first send in the month.
- **It worked** when the company had a meeting that wasn't cancelled, or a deal opened, within 4
  weeks of the send (`WITHIN_DAYS`, 28), from our HubSpot copy. Four weeks, because that is the
  longest every lead of a month has had by the 1st of the month after next (February has 28
  days), and our meetings copy only reaches 90 days back: a longer wait would count the leads
  sent late in a month on less time than the others, or lose the first leads' meetings (TBC).
- **Saved monthly.** The job (`jobs.py`, on the 1st) counts the leads sent two months before, so
  every lead has had its 4 weeks, and our meetings copy still holds them, also when the job
  runs late in the month. One row a month in `dashboards.notes` keeps that month's counts. A
  second start in the month writes nothing.
- **What shows** is the last 6 saved months together. Until 3 months are saved it says "Not
  enough data yet", and nothing is ranked.
- **Small numbers say so.** A group with fewer than 5 leads (`MIN_LEADS`) is too few to judge: it
  is listed with its counts and a line that says so, never ranked, never called the best, and
  never suggested. "Best" needs two groups with enough leads, and a higher share than the next.
- **What Claude sees:** counts and code's own labels only (a source's, a sign's and an industry's
  name from our rules). The groups with too few leads go as one count together, without their
  names, so Claude can't rank them. Never a company's or a person's name.
- **Its lines are checked** (`core/ai_notes.check_lines`): a sentence with a number that wasn't
  given is thrown out. With none left, code's lines show. Its suggestions are ids from code's own
  list; an id that isn't on it is dropped.
- **Free to read.** The route reads the saved rows: no Claude request and no counting of leads
  when the page opens.
"""

import json
import logging
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, get_args

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import note_store as store
from apps.dashboards import store as copy
from apps.dashboards.ai_tasks import LEADS_WORKED
from apps.dashboards.facts import Deal, Meeting
from apps.dashboards.note_runner import Kept, NoteRequest, Prompt, read_prompt
from apps.dashboards.tables import DashboardNote
from apps.dashboards.words import day_start, melbourne_day, percent_text, plural
from core import bd_counts
from core.ai_notes import MONTH_NAMES, Facts, check_lines, day_words
from core.api.models import OutModel
from core.apps import AppSpec
from core.dashboard_facts import FoundLead

log = logging.getLogger(__name__)

KIND: Final = "leads_worked"
MODULE: Final = "bd"  # it shows under BD pipeline
TITLE: Final = "Leads that worked"
NOT_ENOUGH: Final = "Not enough data yet"
LINK: Final = "/reporting/bd"
WITHIN_DAYS: Final = 28  # a meeting or a deal counts this long after the send (TBC)
WITHIN_WORDS: Final = "4 weeks"
MONTHS_BACK: Final = 2  # a start counts the leads sent this many months before its own month
MONTHS_NEEDED: Final = 3  # before anything is ranked
MONTHS_SHOWN: Final = 6  # the saved months that show together
MIN_LEADS: Final = 5  # a group with fewer leads is too few to judge (TBC)
LINES: Final = 3
LINE_CHARS: Final = 300
LOOK_FOR_MOST: Final = 3
PROMPT_FILE: Final = Path(__file__).with_name("leads_worked.md")
EDGE: Final = timedelta(microseconds=1)

Dimension = Literal["source", "sign", "industry"]
DIMENSIONS: Final[tuple[Dimension, ...]] = get_args(Dimension)
# Suggestions name a sign first, then an industry, then a source.
LOOK_FOR_ORDER: Final[tuple[Dimension, ...]] = ("sign", "industry", "source")
DIMENSION_WORDS: Final[Mapping[Dimension, tuple[str, str]]] = {
    "source": ("source", "sources"),
    "sign": ("sign", "signs"),
    "industry": ("industry", "industries"),
}
HOW: Final = (
    "Counts the leads the Lead Finder sent to HubSpot, by what found them. A lead worked when its "
    f"company had a meeting, or a deal opened, within {WITHIN_WORDS} of being sent. Each month "
    f"counts the leads sent two months before, so each has had its {WITHIN_WORDS}. A group "
    f"with fewer than {MIN_LEADS} leads is too few to judge."
)


# --- Months --------------------------------------------------------------------------------------


def month_of(now: datetime) -> date:
    """The first day of the month it is in Melbourne: a row's period."""
    return melbourne_day(now).replace(day=1)


def months_before(month: date, count: int) -> date:
    """The first day of the month `count` months before `month` (a first day)."""
    index = month.year * 12 + (month.month - 1) - count
    return date(index // 12, index % 12 + 1, 1)


def cohort_of(period: date) -> date:
    """The month whose leads a period's start counts."""
    return months_before(period, MONTHS_BACK)


def month_window(month: date) -> tuple[datetime, datetime]:
    """(since, until) for the hook's window `(since, until]`: every moment of that Melbourne
    month, its first midnight included."""
    return day_start(month) - EDGE, day_start(months_before(month, -1)) - EDGE


def month_words(month: date) -> str:
    """Like "October 2026"."""
    return f"{MONTH_NAMES[month.month - 1]} {month.year}"


def span_words(months: Sequence[date]) -> str:
    """Like "October 2026", or "August 2026 to October 2026"."""
    if not months:
        return ""
    first, last = months[0], months[-1]
    return month_words(first) if first == last else f"{month_words(first)} to {month_words(last)}"


# --- One month's count (pure code) ---------------------------------------------------------------


class GroupCount(BaseModel):
    """One source, sign or industry in one month: its leads, and how many worked."""

    key: str
    label: str
    sent: int = Field(0, ge=0)
    met: int = Field(0, ge=0)
    deals: int = Field(0, ge=0)


class MonthCounts(BaseModel):
    """The leads sent in one month, as a row keeps them: counts only."""

    month: date  # the first day of the month the leads were sent in
    sent: int = Field(0, ge=0)
    met: int = Field(0, ge=0)
    deals: int = Field(0, ge=0)
    source: list[GroupCount] = Field(default_factory=list)
    sign: list[GroupCount] = Field(default_factory=list)
    industry: list[GroupCount] = Field(default_factory=list)


@dataclass(frozen=True)
class Outcome:
    """One lead, and whether it worked."""

    lead: FoundLead
    met: bool  # a meeting that wasn't cancelled, within 4 weeks of the send
    deal: bool  # a deal opened within 4 weeks of the send


def outcomes_of(
    leads: Iterable[FoundLead], meetings: Iterable[Meeting], deals: Iterable[Deal]
) -> list[Outcome]:
    """Each lead's outcome (see the module text). One lead a HubSpot company: its first send."""
    held = bd_counts.held_by_company(meetings)
    opened: dict[str, list[date]] = {}
    for deal in deals:
        if deal.opened is not None:
            opened.setdefault(deal.company_id, []).append(deal.opened)
    found: list[Outcome] = []
    seen: set[str] = set()
    for lead in sorted(leads, key=lambda lead: (lead.sent_at, lead.id)):
        company = lead.hubspot_company_id
        if company in seen:
            continue
        seen.add(company)
        until = lead.sent_at + timedelta(days=WITHIN_DAYS)
        sent_day = melbourne_day(lead.sent_at)
        last_day = sent_day + timedelta(days=WITHIN_DAYS)
        found.append(
            Outcome(
                lead=lead,
                met=any(
                    lead.sent_at <= meeting.starts_at <= until for meeting in held.get(company, ())
                ),
                deal=any(sent_day <= day <= last_day for day in opened.get(company, ())),
            )
        )
    return found


def _add(groups: dict[str, GroupCount], key: str | None, label: str | None, one: Outcome) -> None:
    if not key:
        return
    group = groups.setdefault(key, GroupCount(key=key, label=label or key))
    group.sent += 1
    group.met += one.met
    group.deals += one.deal


def count_month(month: date, outcomes: Sequence[Outcome]) -> MonthCounts:
    """One month's leads by source, sign and industry. A lead with no sign or no industry isn't
    in that grouping."""
    by: dict[Dimension, dict[str, GroupCount]] = {name: {} for name in DIMENSIONS}
    for one in outcomes:
        lead = one.lead
        _add(by["source"], lead.source, lead.source_label, one)
        _add(by["sign"], lead.sign, lead.sign_label, one)
        _add(by["industry"], lead.industry, lead.industry_label, one)
    return MonthCounts(
        month=month,
        sent=len(outcomes),
        met=sum(one.met for one in outcomes),
        deals=sum(one.deal for one in outcomes),
        **{
            name: sorted(groups.values(), key=lambda group: group.key)
            for name, groups in by.items()
        },
    )


# --- The months together -------------------------------------------------------------------------


@dataclass(frozen=True)
class Group:
    """One source, sign or industry over the months shown."""

    by: Dimension
    key: str
    label: str
    sent: int
    met: int
    deals: int

    @property
    def enough(self) -> bool:
        return self.sent >= MIN_LEADS

    @property
    def rate(self) -> Decimal:
        """The share of its leads that had a meeting, 0 to 100."""
        return Decimal(self.met * 100) / self.sent if self.sent else Decimal(0)

    @property
    def too_few_words(self) -> str | None:
        if self.enough:
            return None
        return f"Only {self.sent} {plural(self.sent, 'lead', 'leads')}: too few to judge."


def _display_order(group: Group) -> tuple[bool, Decimal, int, str]:
    """Groups with enough leads first, then the highest share, then the most leads."""
    return (not group.enough, -group.rate, -group.sent, group.label.casefold())


@dataclass(frozen=True)
class Window:
    """The saved months that show together."""

    months: tuple[date, ...]  # the months the leads were sent in, the oldest first
    sent: int
    met: int
    deals: int
    groups: Mapping[Dimension, tuple[Group, ...]]  # each grouping, in the order it shows

    @property
    def enough_months(self) -> bool:
        return len(self.months) >= MONTHS_NEEDED

    def judged(self, by: Dimension) -> list[Group]:
        """A grouping's groups with enough leads to judge, the best first."""
        return [group for group in self.groups[by] if group.enough]

    def best(self, by: Dimension) -> Group | None:
        """The group that did best in a grouping: only among two or more with enough leads, with
        a meeting, and a higher share than the next. None otherwise: nothing is "the best"
        on too little."""
        if not self.enough_months:
            return None
        judged = self.judged(by)
        if len(judged) < 2:
            return None
        top, second = judged[0], judged[1]
        return top if top.met > 0 and top.rate > second.rate else None


def window_of(months: Iterable[MonthCounts]) -> Window:
    """Months added together, each month once (the newest row of a month wins)."""
    by_month: dict[date, MonthCounts] = {}
    for counts in months:
        by_month.setdefault(counts.month, counts)
    kept = [by_month[month] for month in sorted(by_month)]
    groups: dict[Dimension, dict[str, Group]] = {name: {} for name in DIMENSIONS}
    for counts in kept:
        for name in DIMENSIONS:
            for one in getattr(counts, name):
                before = groups[name].get(one.key)
                groups[name][one.key] = Group(
                    by=name,
                    key=one.key,
                    label=one.label,  # the newest month's words for it
                    sent=one.sent + (before.sent if before else 0),
                    met=one.met + (before.met if before else 0),
                    deals=one.deals + (before.deals if before else 0),
                )
    return Window(
        months=tuple(counts.month for counts in kept),
        sent=sum(counts.sent for counts in kept),
        met=sum(counts.met for counts in kept),
        deals=sum(counts.deals for counts in kept),
        groups={
            name: tuple(sorted(found.values(), key=_display_order))
            for name, found in groups.items()
        },
    )


# --- Code's own lines and suggestions ------------------------------------------------------------


def _totals(window: Window) -> str:
    leads = plural(window.sent, "lead", "leads")
    return (
        f"{window.sent} {leads} went to HubSpot in {span_words(window.months)}: {window.met} had "
        f"a meeting within {WITHIN_WORDS}, and {window.deals} a deal."
    )


def _best_line(window: Window, by: Dimension) -> str | None:
    """What a grouping shows, in one line. None when it has no group at all."""
    if not window.groups[by]:
        return None
    one, many = DIMENSION_WORDS[by]
    judged = window.judged(by)
    if not judged:
        return f"No {one} has {MIN_LEADS} leads yet: too few to say which works best."
    best = window.best(by)
    if best is not None:
        return (
            f"By {one}, {best.label} did best so far: {best.met} of its {best.sent} leads had a "
            "meeting."
        )
    top = judged[0]
    if len(judged) == 1:
        return (
            f"By {one}, only {top.label} has {MIN_LEADS} leads or more: {top.met} of its "
            f"{top.sent} had a meeting. The other {many} are too few to judge."
        )
    if top.met == 0:
        return f"By {one}, no group with {MIN_LEADS} leads or more had a meeting yet."
    return f"By {one}, no group is clearly ahead yet among those with {MIN_LEADS} leads or more."


def code_lines(window: Window) -> list[str]:
    """Code's own lines, at most 3. Never empty, and never a group ranked on too little."""
    count = len(window.months)
    if not window.enough_months:
        so_far = f" So far: {_totals(window)}" if window.sent else ""
        counted = plural(count, "is", "are")
        return [
            f"{NOT_ENOUGH}: {count} of the {MONTHS_NEEDED} months it needs {counted} "
            f"counted.{so_far}"
        ]
    if window.sent == 0:
        return [f"No leads went to HubSpot in {span_words(window.months)}, so nothing is ranked."]
    lines = [_totals(window)]
    lines += [line for by in LOOK_FOR_ORDER if (line := _best_line(window, by)) is not None]
    return lines[:LINES]


def code_look_for(window: Window) -> list[Group]:
    """Code's own suggestions: in each grouping, the group with the highest share among those
    with enough leads and a meeting. A sign first, then an industry, then a source."""
    if not window.enough_months:
        return []
    found = [
        next((group for group in window.judged(by) if group.met > 0), None) for by in LOOK_FOR_ORDER
    ]
    return [group for group in found if group is not None][:LOOK_FOR_MOST]


def saved_picks(groups: Sequence[Group]) -> list[dict[str, str]]:
    return [{"by": group.by, "key": group.key, "label": group.label} for group in groups]


# --- What Claude is asked ------------------------------------------------------------------------


class LeadsWorkedAnswer(BaseModel):
    """Claude's form: its three lines, and what to look for more (core.claude.forms)."""

    lines: list[str] = Field(description="Exactly 3 short lines on which leads worked.")
    look_for: list[str] = Field(
        description="The ids of up to 3 groups to look for more, the best first, like g1."
    )


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    return read_prompt(PROMPT_FILE, "leads-worked")


@dataclass(frozen=True)
class Ask:
    """What Claude is asked for one month's note, and what checks its answer."""

    text: str
    said: tuple[str, ...]  # every fact in the request, as it was said: counts and labels only
    facts: Facts
    listed: Mapping[str, Group]  # each id Claude may answer with, and its group


def _json_line(values: Mapping[str, str], said: list[str], *, quiet: Sequence[str] = ()) -> str:
    """One JSON line that can't close the block it sits in. Every value is a fact said, except
    the keys in `quiet` (an id is not a number)."""
    said += [value for key, value in values.items() if key not in quiet]
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def ask_of(window: Window, now: datetime) -> Ask | None:
    """The request for the months together. None when there is too little to write about: under
    3 months, or no group with enough leads. Then code's lines stand, and Claude isn't asked."""
    judged = [group for by in LOOK_FOR_ORDER for group in window.judged(by)]
    if not window.enough_months or not judged:
        return None
    said: list[str] = []
    today_line = f"Today is {day_words(melbourne_day(now))}."
    period = _json_line(
        {
            "months_counted": f"{len(window.months)}",
            "from": month_words(window.months[0]),
            "to": month_words(window.months[-1]),
            "leads_sent": f"{window.sent}",
            "had_a_meeting": f"{window.met}",
            "deals": f"{window.deals}",
            "a_lead_worked_within": f"{WITHIN_WORDS} of being sent",
        },
        said,
    )
    listed = {f"g{place}": group for place, group in enumerate(judged, start=1)}
    groups = [
        _json_line(
            {
                "id": key,
                "by": group.by,
                "name": group.label,
                "leads": f"{group.sent}",
                "had_a_meeting": f"{group.met}",
                "deals": f"{group.deals}",
                "share_with_a_meeting": percent_text(group.rate),
            },
            said,
            quiet=("id",),
        )
        for key, group in listed.items()
    ]
    too_few = []
    for by in LOOK_FOR_ORDER:
        small = [group for group in window.groups[by] if not group.enough]
        if small:
            too_few.append(
                _json_line(
                    {
                        "by": by,
                        "groups_with_too_few_leads": f"{len(small)}",
                        "their_leads_together": f"{sum(group.sent for group in small)}",
                        "too_few_means": f"fewer than {MIN_LEADS} leads each",
                    },
                    said,
                )
            )
    text = "\n\n".join(
        [
            f"<today>\n{today_line}\n</today>",
            f"<period>\n{period}\n</period>",
            "<groups>\n" + "\n".join(groups) + "\n</groups>",
            "<too_few>\n" + "\n".join(too_few) + "\n</too_few>",
        ]
    )
    names = [group.label for group in judged]  # a label's own digits are never a number
    facts = Facts.of(today_line, *said, days=(melbourne_day(now),), names=names)
    return Ask(text=text, said=(today_line, *said), facts=facts, listed=listed)


def keep(answer: LeadsWorkedAnswer, ask: Ask) -> Kept:
    """Claude's answer after code's checks: its lines through the number check, and its
    suggestions only when each is a group code listed, each once."""
    checked = check_lines(answer.lines, ask.facts, most=LINES, line_max=LINE_CHARS)
    picked: list[Group] = []
    refused = 0
    for said in answer.look_for:
        group = ask.listed.get(said.strip().lower())
        if group is None or group in picked:
            refused += 1  # not one of code's groups, or the same one again
        elif len(picked) < LOOK_FOR_MOST:
            picked.append(group)
    extra: dict[str, Any] = {}
    if picked:
        extra = {"look_for": saved_picks(picked), "look_for_by": "ai"}
    return Kept(lines=checked.lines, extra=extra, dropped=checked.dropped + refused)


def request_of(ask: Ask | None) -> NoteRequest[LeadsWorkedAnswer] | None:
    if ask is None:
        return None
    return NoteRequest(
        helper="leads_worked",
        task=LEADS_WORKED,
        prompt=prompt(),
        text=ask.text,
        form=LeadsWorkedAnswer,
        keep=lambda answer: keep(answer, ask),
    )


# --- Counting a month, and saving it -------------------------------------------------------------


def found_readers(specs: Sequence[AppSpec]) -> list[Any]:
    """Every loaded project's reader of found leads (the Lead Finder's)."""
    return [
        spec.dashboard_facts.found_leads
        for spec in specs
        if spec.dashboard_facts is not None and spec.dashboard_facts.found_leads is not None
    ]


async def month_counts(session: AsyncSession, specs: Sequence[AppSpec], month: date) -> MonthCounts:
    """One month's leads and their outcomes, from the projects' hooks and our HubSpot copy."""
    since, until = month_window(month)
    leads: list[FoundLead] = []
    for reader in found_readers(specs):
        leads += list(await reader(session, since, until))
    ids = {lead.hubspot_company_id for lead in leads}
    meetings = await copy.meetings_of(session, ids)
    deals = await copy.deals(session, ids)
    return count_month(month, outcomes_of(leads, meetings, deals))


def counts_of(row: DashboardNote) -> MonthCounts | None:
    """The month's counts a row keeps. None when they can't be read."""
    try:
        return MonthCounts.model_validate((row.extra or {}).get("month"))
    except ValidationError:
        log.warning("leads_worked_bad_row", extra={"note_id": str(row.id)})
        return None


async def saved_months(session: AsyncSession, *, until: date, limit: int) -> list[DashboardNote]:
    """The saved rows up to a period, the newest first."""
    return await store.newest(session, module=MODULE, kind=KIND, until=until, limit=limit)


async def start_month(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    now: datetime,
    *,
    retake: uuid.UUID | None = None,
) -> tuple[uuid.UUID, NoteRequest[LeadsWorkedAnswer] | None] | None:
    """Counts this month's leads and saves its row with code's lines in it, ready for Claude to
    look at. None when the month has a row already (another start made it). `retake`: the
    month's row that has no AI text, taken for a new go with the counts as they are now (None
    when another start took it first, or it has AI text by now). Asks Claude nothing."""
    period = month_of(now)
    counts = await month_counts(session, specs, cohort_of(period))
    earlier = await saved_months(session, until=period - timedelta(days=1), limit=MONTHS_SHOWN - 1)
    kept = [counts, *(found for row in earlier if (found := counts_of(row)) is not None)]
    window = window_of(kept)
    ask = ask_of(window, now)
    code = code_lines(window)
    facts: dict[str, Any] = {"said": list(ask.said) if ask is not None else []}
    extra = {
        "month": counts.model_dump(mode="json"),
        "look_for": saved_picks(code_look_for(window)),
        "look_for_by": "code",
    }
    made: uuid.UUID | None
    if retake is None:
        made = await store.add(
            session,
            module=MODULE,
            kind=KIND,
            period_start=period,
            code_lines=code,
            facts=facts,
            extra=extra,
        )
    else:
        facts["retaken"] = True
        took = await store.retake(session, retake, code_lines=code, facts=facts, extra=extra)
        made = retake if took else None
    await session.commit()
    return (made, request_of(ask)) if made is not None else None


# --- Reading it for the page (free: saved rows only) ---------------------------------------------


class LeadsWorkedGroup(OutModel):
    """One source, sign or industry over the months shown."""

    key: str = Field(examples=["fast_growth"])
    label: str = Field(examples=["Fast growth"])
    sent: int = Field(description="Leads sent to HubSpot")
    met: int = Field(description="Of those, how many had a meeting within 4 weeks of being sent")
    deals: int = Field(description="Of those, how many had a deal opened within 4 weeks")
    enough: bool = Field(description="It has 5 leads or more, so its share can be judged")
    met_share: Decimal | None = Field(
        description="The share with a meeting, 0 to 100. Empty with too few leads"
    )
    met_share_text: str | None = Field(examples=["40%"])
    note: str | None = Field(
        description="Why it isn't judged, in plain words. Empty with enough leads",
        examples=["Only 2 leads: too few to judge."],
    )
    best: bool = Field(
        description="It did best in its grouping: only among two or more groups with enough "
        "leads, with a meeting, and a higher share than the next. Never a small group"
    )


class LeadsWorkedPick(OutModel):
    """One thing the Lead Finder should look for more."""

    by: Dimension = Field(description="source, sign or industry")
    key: str
    label: str = Field(examples=["Fast growth"])


class LeadsWorkedOut(OutModel):
    """Leads that worked, under BD pipeline (PLAN-V35 T5-6)."""

    title: str = Field(examples=["Leads that worked"])
    status: Literal["not_enough", "ready"] = Field(
        description="not_enough: fewer than 3 months are saved, so the page says 'Not enough "
        "data yet' and nothing is ranked. ready: 3 months or more"
    )
    status_words: str | None = Field(
        description="'Not enough data yet' while not_enough. Empty when ready"
    )
    months: int = Field(description="How many months are counted, 6 at most")
    months_needed: int = Field(examples=[3])
    first_month: date | None = Field(description="The first day of the oldest month counted")
    last_month: date | None = Field(description="The first day of the newest month counted")
    period_words: str | None = Field(examples=["August 2026 to October 2026"])
    sent: int = Field(description="Leads sent to HubSpot in those months")
    met: int = Field(description="Of those, how many had a meeting within 4 weeks of being sent")
    deals: int = Field(description="Of those, how many had a deal opened within 4 weeks")
    lines: list[str] = Field(
        description="Up to 3 lines to show. Never empty: with no month saved, one line says so"
    )
    ai_written: bool = Field(
        description="True: the lines are Claude's, so the page marks them 'Written by AI'. "
        "False: they are code's own"
    )
    reason: str | None = Field(
        description="When AI was asked and the lines are still code's own: why, in one plain "
        "sentence. Empty otherwise"
    )
    made_at: datetime | None = Field(description="When the newest month was written")
    by_source: list[LeadsWorkedGroup] = Field(
        description="Each grouping: the groups with enough leads first, by their share"
    )
    by_sign: list[LeadsWorkedGroup]
    by_industry: list[LeadsWorkedGroup] = Field(
        description="Only leads an industry's search found are in this grouping"
    )
    look_for: list[LeadsWorkedPick] = Field(
        description="What the Lead Finder should look for more, the best first, at most 3: "
        "groups with enough leads and a meeting. Empty while not_enough. Also for the "
        "link on Admin's Search log"
    )
    how: str = Field(description="How it is counted, in plain words, for the page")
    min_leads: int = Field(description="A group needs this many leads to be judged")
    within_days: int = Field(description="A meeting or a deal counts this long", examples=[28])
    link: str = Field(description="Where it shows: BD pipeline", examples=["/reporting/bd"])


def _group_out(group: Group, best: Group | None) -> LeadsWorkedGroup:
    return LeadsWorkedGroup(
        key=group.key,
        label=group.label,
        sent=group.sent,
        met=group.met,
        deals=group.deals,
        enough=group.enough,
        met_share=group.rate.quantize(Decimal("0.1")) if group.enough else None,
        met_share_text=percent_text(group.rate) if group.enough else None,
        note=group.too_few_words,
        best=best is not None and group.key == best.key,
    )


def _picks(row: DashboardNote, window: Window) -> list[LeadsWorkedPick]:
    """The row's suggestions that are still groups with enough leads and a meeting."""
    found: list[LeadsWorkedPick] = []
    for item in (row.extra or {}).get("look_for") or ():
        if not isinstance(item, dict) or item.get("by") not in DIMENSIONS:
            continue
        by: Dimension = item["by"]
        group = next((one for one in window.judged(by) if one.key == item.get("key")), None)
        if group is not None and group.met > 0:
            found.append(LeadsWorkedPick(by=by, key=group.key, label=group.label))
    return found[:LOOK_FOR_MOST]


def _shown_lines(row: DashboardNote) -> list[str]:
    kept = row.lines if row.ai_written and row.lines else row.code_lines
    return [str(line) for line in kept or () if str(line).strip()][:LINES]


def out_of(rows: Sequence[DashboardNote]) -> LeadsWorkedOut:
    """What the page shows from the saved rows, the newest first."""
    readable = [(row, counts) for row in rows if (counts := counts_of(row)) is not None]
    window = window_of(counts for _, counts in readable)
    newest = readable[0][0] if readable else None
    ready = window.enough_months
    lines = _shown_lines(newest) if newest is not None else []
    ai_written = bool(newest is not None and newest.ai_written and newest.lines)
    return LeadsWorkedOut(
        title=TITLE,
        status="ready" if ready else "not_enough",
        status_words=None if ready else NOT_ENOUGH,
        months=len(window.months),
        months_needed=MONTHS_NEEDED,
        first_month=window.months[0] if window.months else None,
        last_month=window.months[-1] if window.months else None,
        period_words=span_words(window.months) or None,
        sent=window.sent,
        met=window.met,
        deals=window.deals,
        lines=lines or code_lines(window),
        ai_written=ai_written,
        reason=newest.error if newest is not None and not ai_written else None,
        made_at=(newest.finished_at or newest.created_at) if newest is not None else None,
        by_source=[_group_out(group, window.best("source")) for group in window.groups["source"]],
        by_sign=[_group_out(group, window.best("sign")) for group in window.groups["sign"]],
        by_industry=[
            _group_out(group, window.best("industry")) for group in window.groups["industry"]
        ],
        look_for=_picks(newest, window) if newest is not None and ready else [],
        how=HOW,
        min_leads=MIN_LEADS,
        within_days=WITHIN_DAYS,
        link=LINK,
    )


async def read_leads_worked(session: AsyncSession, now: datetime) -> LeadsWorkedOut:
    """Leads that worked as it was last saved: one query, no Claude request, no counting."""
    rows = await saved_months(session, until=month_of(now), limit=MONTHS_SHOWN)
    return out_of(rows)
