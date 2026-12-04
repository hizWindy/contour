"""The BD pipeline (PLAN-V30 T4-1, choice 24): "Are we booking enough first meetings, and where do
leads stall?" For BD reps every morning, and Levi on Mondays.

- **The four KPIs** are in `metrics.py` (`BD_KPIS`): first meetings booked, calls made, the call
  to meeting rate, and leads waiting for a follow-up.
- **The funnel** (the main chart): the new leads of the last 30 days, and how far each got: New
  leads, Called, Meeting booked, Pre-read sent, Deal opened. A lead counts at its furthest step
  (one with a meeting but no call logged has been reached, in effect), so the steps only go down.
  Each step has its count, the share that went on, and how many stopped there. The step where
  most stopped is the biggest drop (the earlier step on a tie). A click on a step lists who
  stopped there: 25 at most, the most urgent first, with the full count. "Draft all" goes with
  the biggest drop when its rows' button drafts something (a follow-up or a pre-read). Its note
  is the median days from a lead's first call to its first meeting over the last 90 days
  (`metrics.days_to_first_meeting`, PLAN-V31 choice 30), from 5 leads, while its setting is on.
- **The side chart**: first meetings by rep against each rep's target (whole team), the reps by
  name, never ranked (PLAN-V31 choice 31), or week by week for 8 weeks against a week's share of
  the monthly target (just me). A click on a bar
  lists the first meetings it counts: 25 at most, those with no deal yet first (Open a deal),
  the oldest first, with the full count. The person's own bar is marked (`you`) as each person
  reads it (`service.marked_for`): the chart is counted once for everyone.
- **Do next**: at most 8 rows, one per company, taken in turn from four lists, each the most
  urgent first: first meetings in the next 7 days with no pre-read sent (Draft the pre-read),
  leads waiting for a follow-up (Draft a follow-up, Set a reminder), first meetings held with no
  deal opened (Open a deal), and new leads not called yet (Call now, Set a reminder).
- **The answer line**: the verdict from first meetings booked, "12 of 16 first meetings
  booked.", then where leads stall.

**New leads** (TBC, T4-4 checks them on real data): a company HubSpot got in the last 30 days with
an owner counted here, or one the Lead Finder sent there, owned by someone counted here or, for
the whole team, by nobody yet. A company with a deal opened before is not a new lead.

Pure code: it runs in a thread, from `BdFacts` (`facts.py`).
"""

from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final

from apps.dashboards.actions import action
from apps.dashboards.facts import (
    BdFacts,
    BdIndex,
    Call,
    Deal,
    Meeting,
    Named,
    NewLead,
    PreReadFact,
    Who,
    active_owners,
)
from apps.dashboards.metrics import (
    BD_KPIS,
    STATUS_WORDS,
    WINDOW_DAYS,
    Evaluated,
    answer_of,
    evaluate,
    first_meetings_in,
    funnel_note,
    light,
    status_of,
    verdict_of,
    week_ends,
)
from apps.dashboards.schemas import (
    AnswerOut,
    BarOut,
    BarsChart,
    BulkActionOut,
    CompanyRef,
    DashboardOut,
    FunnelChart,
    FunnelStep,
    ReminderOut,
    RowOut,
    Scope,
    StepKey,
    TaskKind,
)
from apps.dashboards.words import (
    ago,
    count_text,
    day_ago,
    day_start,
    melbourne_day,
    next_working_day,
    on_day,
    percent_text,
    plural,
    short_day,
)
from core.config import Settings
from core.hubspot.owners import shown_name

TITLE: Final = "BD pipeline"
QUESTION: Final = "Are we booking enough first meetings, and where do leads stall?"
SCOPES: Final[tuple[Scope, ...]] = ("team", "me")

STEPS: Final[tuple[tuple[StepKey, str], ...]] = (
    ("new", "New leads"),
    ("called", "Called"),
    ("meeting", "Meeting booked"),
    ("pre_read", "Pre-read sent"),
    ("deal", "Deal opened"),
)
LAST_STEP: Final = len(STEPS) - 1
STALL_WORDS: Final[dict[StepKey, str]] = {
    "new": "Leads stall before the first call.",
    "called": "Leads stall after the first call.",
    "meeting": "Leads stall before the pre-read.",
    "pre_read": "Leads stall before a deal.",
}
NO_NEW_LEADS: Final = "No new leads in the last 30 days."
ROWS_MAX: Final = 25  # each step's click list, and the reps' bars
DO_NEXT_MAX: Final = 8
PRE_READ_DAYS: Final = 7  # a first meeting this close needs its pre-read (TBC)
ONE_PLACE: Final = Decimal("0.1")

FUNNEL_TITLE: Final = "Where new leads stall, last 30 days"
FUNNEL_HOW: Final = (
    "Each step shows how many of the last 30 days' new leads got that far. Click a step to see "
    "who stopped there."
)
REPS_KEY: Final = "first_meetings_by_rep"
REPS_TITLE: Final = "First meetings by rep, last 30 days"
REPS_HOW: Final = (
    "Each bar is one rep's first meetings with new leads. The line is each rep's target. Click "
    "a bar to see its meetings."
)
WEEKS_TITLE: Final = "My first meetings, week by week"
WEEKS_HOW: Final = (
    "Each bar is one week's first meetings with new leads, to the day under it. The line is a "
    "week's share of the monthly target. Click a bar to see its meetings."
)
EVERYONE_COUNTED: Final = (
    "so the whole team here is everyone who made a call or booked a meeting in the last 30 days"
)
SET_THE_TEAM: Final = "The Platform admin sets the BD team in Admin settings."
NO_REPS_NOTICE: Final = (
    "Nobody made a call or booked a meeting in the last 30 days, so the team's targets wait."
)


# --- How far each new lead got ---------------------------------------------------------------


@dataclass(frozen=True)
class LeadPath:
    """One new lead of the last 30 days and its furthest step (0 New lead ... 4 Deal opened)."""

    company_id: str
    lead: NewLead
    step: int
    last_call: Call | None
    meeting: Meeting | None
    pre_read: PreReadFact | None
    deal: Deal | None


def _counted(lead: NewLead, owner_id: str | None, who: Who) -> bool:
    """A new lead counts here (see the module text)."""
    if owner_id is not None:
        return who.has(owner_id)
    return lead.via == "lead_finder" and who.basis != "me"


def paths_of(index: BdIndex, who: Who) -> list[LeadPath]:
    """The new leads of the last 30 days counted here, each with how far it got by now."""
    facts = index.facts
    now = facts.now
    since = now - timedelta(days=WINDOW_DAYS)
    earliest: dict[str, NewLead] = {}
    for lead in facts.new_leads:
        if not since < lead.since <= now:
            continue
        company = facts.companies.get(lead.company_id)
        if not _counted(lead, company.owner_id if company else None, who):
            continue
        known = earliest.get(lead.company_id)
        if known is None or lead.since < known.since:
            earliest[lead.company_id] = lead
    paths: list[LeadPath] = []
    for company_id, lead in earliest.items():
        day = melbourne_day(lead.since)
        if not index.is_lead(company_id, day):
            continue
        start = day_start(day)
        called = index.first_call_since(company_id, start, now) is not None
        meeting = index.meeting_after(company_id, start, now)
        pre_read = index.company_pre_read_since(company_id, start)
        deal = index.deal_since(company_id, day)
        step = 4 if deal else 3 if pre_read else 2 if meeting else 1 if called else 0
        paths.append(
            LeadPath(
                company_id=company_id,
                lead=lead,
                step=step,
                last_call=index.last_call(company_id, now) if called else None,
                meeting=meeting,
                pre_read=pre_read,
                deal=deal,
            )
        )
    return paths


# --- Rows and their buttons ------------------------------------------------------------------


def company_ref(facts: Named, company_id: str) -> CompanyRef:
    company = facts.companies.get(company_id)
    if company is None:
        return CompanyRef(
            hubspot_id=company_id, name=f"HubSpot company {company_id}", hubspot_url=None
        )
    return CompanyRef(hubspot_id=company_id, name=company.name, hubspot_url=company.hubspot_url)


def owner_name(facts: Named, owner_id: str | None) -> str | None:
    return shown_name(owner_id, facts.owner_names.get(owner_id)) if owner_id else None


def reminder(kind: TaskKind, subject: str, now: datetime) -> ReminderOut:
    return ReminderOut(subject=subject, due=next_working_day(now), kind=kind)


def new_lead_row(facts: BdFacts, path: LeadPath) -> RowOut:
    """A new lead not called yet: Call now, or Set a reminder."""
    now = facts.now
    company = company_ref(facts, path.company_id)
    known = facts.companies.get(path.company_id)
    owner_id = known.owner_id if known is not None else None
    came = "Sent by the Lead Finder" if path.lead.via == "lead_finder" else "New lead"
    return RowOut(
        key=f"call:{path.company_id}",
        kind="call",
        company=company,
        owner_id=owner_id,
        owner=owner_name(facts, owner_id),
        line=f"{came} {ago(path.lead.since, now)}. Not called yet.",
        at=path.lead.since,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[
            action("call_now"),
            action("set_reminder", reminder("call", f"Call {company.name}", now)),
        ],
    )


def follow_up_row(facts: BdFacts, company_id: str, last_call: Call) -> RowOut:
    """Called, with no meeting since: Draft a follow-up, or Set a reminder."""
    now = facts.now
    company = company_ref(facts, company_id)
    return RowOut(
        key=f"follow_up:{company_id}",
        kind="follow_up",
        company=company,
        owner_id=last_call.owner_id,
        owner=owner_name(facts, last_call.owner_id),
        line=f"Called {ago(last_call.at, now)}. No meeting since.",
        at=last_call.at,
        meeting_id=None,
        contact_id=last_call.contact_id,
        deal_id=None,
        form_id=None,
        actions=[
            action("draft_follow_up"),
            action("set_reminder", reminder("todo", f"Follow up with {company.name}", now)),
        ],
    )


def pre_read_row(index: BdIndex, meeting: Meeting) -> RowOut:
    """A first meeting coming with no pre-read sent: Draft the pre-read."""
    facts = index.facts
    assert meeting.company_id is not None  # only a company's meeting is on a list
    draft = index.draft_pre_read(meeting)
    return RowOut(
        key=f"pre_read:{meeting.company_id}",
        kind="pre_read",
        company=company_ref(facts, meeting.company_id),
        owner_id=meeting.owner_id,
        owner=owner_name(facts, meeting.owner_id),
        line=f"First meeting {on_day(meeting.starts_at, facts.now)}. No pre-read sent.",
        at=meeting.starts_at,
        meeting_id=meeting.id,
        contact_id=None,
        deal_id=None,
        form_id=draft.form_id if draft is not None else None,
        actions=[action("draft_pre_read")],
    )


def ready_meeting_row(facts: BdFacts, meeting: Meeting) -> RowOut:
    """A first meeting coming with its pre-read sent: nothing to do yet."""
    assert meeting.company_id is not None
    return RowOut(
        key=f"meeting:{meeting.company_id}",
        kind="meeting",
        company=company_ref(facts, meeting.company_id),
        owner_id=meeting.owner_id,
        owner=owner_name(facts, meeting.owner_id),
        line=f"First meeting {on_day(meeting.starts_at, facts.now)}. Pre-read sent.",
        at=meeting.starts_at,
        meeting_id=meeting.id,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[],
    )


def open_deal_row(
    facts: BdFacts,
    company_id: str,
    meeting: Meeting | None,
    *,
    pre_read: PreReadFact | None = None,
) -> RowOut:
    """Met, with no deal opened: Open a deal (in HubSpot)."""
    now = facts.now
    if meeting is not None:
        line = f"Met {ago(meeting.starts_at, now)}. No deal yet."
        if pre_read is not None:
            line = f"Met {ago(meeting.starts_at, now)}. Pre-read sent, no deal yet."
        at: datetime | None = meeting.starts_at
    else:  # a pre-read for a meeting typed in, not in HubSpot
        sent = pre_read.sent_at if pre_read is not None else None
        line = f"Pre-read sent {ago(sent, now)}. No deal yet." if sent else "No deal yet."
        at = sent
    owner_id = meeting.owner_id if meeting is not None else None
    return RowOut(
        key=f"open_deal:{company_id}",
        kind="open_deal",
        company=company_ref(facts, company_id),
        owner_id=owner_id,
        owner=owner_name(facts, owner_id),
        line=line,
        at=at,
        meeting_id=meeting.id if meeting is not None else None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[action("open_deal")],
    )


def first_meeting_row(index: BdIndex, meeting: Meeting) -> RowOut:
    """A first meeting on a bar's click list: held with no deal yet (Open a deal), or with a
    deal opened since (nothing to do)."""
    facts = index.facts
    assert meeting.company_id is not None  # only a company's meeting is a first meeting
    deal = index.deal_since(meeting.company_id, melbourne_day(meeting.starts_at))
    if deal is None or deal.opened is None:
        return open_deal_row(facts, meeting.company_id, meeting)
    return RowOut(
        key=f"met:{meeting.company_id}",
        kind="met",
        company=company_ref(facts, meeting.company_id),
        owner_id=meeting.owner_id,
        owner=owner_name(facts, meeting.owner_id),
        line=(
            f"Met {ago(meeting.starts_at, facts.now)}. Deal opened "
            f"{day_ago(deal.opened, melbourne_day(facts.now))}."
        ),
        at=meeting.starts_at,
        meeting_id=meeting.id,
        contact_id=None,
        deal_id=deal.id,
        form_id=None,
        actions=[],
    )


def bar_rows(index: BdIndex, meetings: Sequence[Meeting]) -> tuple[list[RowOut], int]:
    """(a bar's click list, its full count): its first meetings, those with no deal yet first,
    the oldest first, 25 at most."""
    rows = [first_meeting_row(index, meeting) for meeting in meetings]
    rows.sort(key=lambda row: (row.kind != "open_deal", row.at or index.now, row.key))
    return rows[:ROWS_MAX], len(rows)


# --- The funnel --------------------------------------------------------------------------------


def _stopped_rows(index: BdIndex, step: int, paths: Sequence[LeadPath]) -> list[RowOut]:
    """Who stopped at a step, the most urgent first."""
    facts = index.facts
    now = facts.now
    stopped = [path for path in paths if path.step == step]
    if step == 0:  # not called: the oldest lead first
        stopped.sort(key=lambda path: (path.lead.since, path.company_id))
        return [new_lead_row(facts, path) for path in stopped]
    if step == 1:  # called, no meeting: the oldest call first
        stopped.sort(key=lambda path: (_last_call_at(path), path.company_id))
        return [
            follow_up_row(facts, path.company_id, path.last_call)
            for path in stopped
            if path.last_call is not None
        ]
    if step == 2:  # a meeting, no pre-read: the meetings coming first, the soonest first
        stopped.sort(key=lambda path: _meeting_order(path.meeting, now))
        return [
            pre_read_row(index, path.meeting)
            if path.meeting.starts_at > now
            else open_deal_row(facts, path.company_id, path.meeting)
            for path in stopped
            if path.meeting is not None
        ]
    if step == 3:  # a pre-read, no deal: the meetings held first (a deal is next), the oldest first
        stopped.sort(key=lambda path: _held_first(path.meeting, now))
        return [
            ready_meeting_row(facts, path.meeting)
            if path.meeting is not None and path.meeting.starts_at > now
            else open_deal_row(facts, path.company_id, path.meeting, pre_read=path.pre_read)
            for path in stopped
        ]
    return []


def _last_call_at(path: LeadPath) -> datetime:
    """When its last call was; a lead that got this far was called, so it has one."""
    return path.last_call.at if path.last_call is not None else path.lead.since


def _meeting_order(meeting: Meeting | None, now: datetime) -> tuple[int, datetime]:
    if meeting is None:
        return (2, now)
    return (0, meeting.starts_at) if meeting.starts_at > now else (1, meeting.starts_at)


def _held_first(meeting: Meeting | None, now: datetime) -> tuple[int, datetime]:
    if meeting is None:
        return (1, now)
    return (1, meeting.starts_at) if meeting.starts_at > now else (0, meeting.starts_at)


def funnel_chart(
    index: BdIndex, paths: Sequence[LeadPath], *, note: str | None = None
) -> FunnelChart:
    """The funnel (see the module text), with its note (`metrics.funnel_note`)."""
    counts = [sum(1 for path in paths if path.step >= step) for step in range(len(STEPS))]
    stopped = [sum(1 for path in paths if path.step == step) for step in range(LAST_STEP)]
    biggest = max(range(LAST_STEP), key=lambda step: (stopped[step], -step))
    if stopped[biggest] == 0:
        biggest = -1
    steps: list[FunnelStep] = []
    draft_all: BulkActionOut | None = None
    for number, (key, label) in enumerate(STEPS):
        went_on: Decimal | None = None
        if number < LAST_STEP and counts[number]:
            went_on = (Decimal(counts[number + 1]) * 100 / counts[number]).quantize(
                ONE_PLACE, rounding=ROUND_HALF_UP
            )
        rows = _stopped_rows(index, number, paths)
        shown = rows[:ROWS_MAX]
        if number == biggest:
            draft_all = _draft_all(shown)
        steps.append(
            FunnelStep(
                key=key,
                label=label,
                count=counts[number],
                went_on=went_on,
                went_on_line=f"{percent_text(went_on)} went on" if went_on is not None else None,
                stopped=stopped[number] if number < LAST_STEP else 0,
                biggest_drop=number == biggest,
                rows=shown,
                rows_total=len(rows),
            )
        )
    return FunnelChart(
        key="funnel",
        title=FUNNEL_TITLE,
        how_to_read=FUNNEL_HOW,
        steps=steps,
        biggest_drop=STEPS[biggest][0] if biggest >= 0 else None,
        draft_all=draft_all,
        note=note,
    )


def _draft_all(rows: Sequence[RowOut]) -> BulkActionOut | None:
    """ "Draft all" for the biggest drop: its rows whose main button drafts something."""
    drafts = [row.actions[0].action for row in rows if row.actions]
    for kind in ("draft_follow_up", "draft_pre_read"):
        count = sum(1 for found in drafts if found == kind)
        if count:
            return BulkActionOut(action=kind, label=f"Draft all {count}", count=count)
    return None


# --- The side chart ----------------------------------------------------------------------------


def side_chart(index: BdIndex, who: Who, settings: Settings) -> BarsChart:
    """First meetings by rep (whole team), or week by week (just me)."""
    each = settings.bd_target_first_meetings
    if who.basis == "me":
        return _weeks_chart(index, who, each)
    return _reps_chart(index, who, each)


def _reps_chart(index: BdIndex, who: Who, each: int | None) -> BarsChart:
    facts = index.facts
    now = facts.now
    reps = who.owners if who.owners is not None else active_owners(facts)
    met: dict[str | None, list[Meeting]] = defaultdict(list)
    for meeting in first_meetings_in(index, who, now - timedelta(days=WINDOW_DAYS), now):
        met[meeting.owner_id].append(meeting)
    target = Decimal(each) if each is not None else None
    bars: list[BarOut] = []
    for owner_id in reps:
        count = len(met[owner_id])
        rows, total = bar_rows(index, met[owner_id])
        bars.append(
            BarOut(
                key=owner_id,
                label=owner_name(facts, owner_id) or owner_id,
                value=Decimal(count),
                value_text=count_text(count),
                target=target,
                status=status_of(Decimal(count), target),
                rows=rows,
                rows_total=total,
            )
        )
    bars.sort(key=lambda bar: (bar.label.casefold(), bar.key))  # by name, never ranked
    return BarsChart(
        key=REPS_KEY,
        title=REPS_TITLE,
        how_to_read=REPS_HOW,
        bars=bars[:ROWS_MAX],
        target=target,
        target_line=f"Target {each} a rep a month" if each is not None else None,
        more=max(len(bars) - ROWS_MAX, 0),
    )


def _weeks_chart(index: BdIndex, who: Who, each: int | None) -> BarsChart:
    weekly = (
        (Decimal(each) * 7 / WINDOW_DAYS).quantize(ONE_PLACE, rounding=ROUND_HALF_UP)
        if each is not None
        else None
    )
    bars = []
    for end in week_ends(index.now):
        found = first_meetings_in(index, who, end - timedelta(weeks=1), end)
        rows, total = bar_rows(index, found)
        day = melbourne_day(end)
        bars.append(
            BarOut(
                key=day.isoformat(),
                label=short_day(day),
                value=Decimal(len(found)),
                value_text=count_text(len(found)),
                target=weekly,
                status=None,
                rows=rows,
                rows_total=total,
            )
        )
    return BarsChart(
        key="first_meetings_by_week",
        title=WEEKS_TITLE,
        how_to_read=WEEKS_HOW,
        bars=bars,
        target=weekly,
        target_line=f"Target {count_text(weekly)} a week" if weekly is not None else None,
        more=0,
    )


# --- Do next -------------------------------------------------------------------------------


def do_next(
    index: BdIndex, who: Who, paths: Sequence[LeadPath], waiting: Sequence[str]
) -> list[RowOut]:
    """At most 8 rows, one per company, in turn from the four lists (see the module text)."""
    facts = index.facts
    now = facts.now
    today = melbourne_day(now)
    pre_reads = [
        pre_read_row(index, meeting)
        for meeting in first_meetings_in(index, who, now, now + timedelta(days=PRE_READ_DAYS))
        if index.sent_pre_read(meeting, now) is None
    ]
    follow_ups = [
        follow_up_row(facts, company_id, last)
        for company_id in waiting
        if (last := index.last_call(company_id, now)) is not None
    ]
    deals = [
        open_deal_row(facts, meeting.company_id, meeting)
        for meeting in first_meetings_in(index, who, now - timedelta(days=WINDOW_DAYS), now)
        if meeting.company_id is not None and not index.deal_by(meeting.company_id, today)
    ]
    calls = _stopped_rows(index, 0, paths)
    return in_turn((pre_reads, follow_ups, deals, calls), DO_NEXT_MAX)


def _company_of(row: RowOut) -> str:
    return row.company.hubspot_id


def in_turn(
    lists: Sequence[Sequence[RowOut]],
    most: int,
    same: Callable[[RowOut], str] = _company_of,
) -> list[RowOut]:
    """One row from each list in turn, skipping one already taken (by `same`: one row per company
    here, one per deal on the Sales pipeline), up to `most`."""
    taken: list[RowOut] = []
    seen: set[str] = set()
    places = [0] * len(lists)
    while len(taken) < most and any(places[n] < len(rows) for n, rows in enumerate(lists)):
        for number, rows in enumerate(lists):
            while places[number] < len(rows):
                row = rows[places[number]]
                places[number] += 1
                if same(row) not in seen:
                    seen.add(same(row))
                    taken.append(row)
                    break
            if len(taken) >= most:
                break
    return taken


# --- The answer, the notices, and the whole dashboard -------------------------------------------


def answer(cards: Sequence[Evaluated], funnel: FunnelChart, leads: int) -> AnswerOut:
    """ "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." (see
    `metrics.py`)."""
    headline, others = cards[0], cards[1:]
    verdict = verdict_of(headline.status, others_amber=any(card.card.amber for card in others))
    value = headline.card.value or Decimal(0)
    target = headline.card.target
    if target is not None:
        said = f"{count_text(value)} of {count_text(target)} first meetings booked."
    else:
        words = plural(int(value), "meeting", "meetings")
        said = f"{count_text(value)} first {words} booked in the last 30 days."
    stall = STALL_WORDS[funnel.biggest_drop] if funnel.biggest_drop is not None else None
    if leads == 0:
        stall = NO_NEW_LEADS
    return answer_of(verdict, [said, stall])


def notices(facts: BdFacts, who: Who) -> list[str]:
    """How the whole team was counted, when it isn't the BD team."""
    if who.basis != "everyone":
        return []
    if facts.team_name:
        why = f'HubSpot has no team called "{facts.team_name}", {EVERYONE_COUNTED}'
    else:
        why = f"The BD team isn't set yet, {EVERYONE_COUNTED}"
    people = f"{who.reps} {plural(who.reps, 'person', 'people')}"
    said = [f"{why}: {people}. {SET_THE_TEAM}"]
    if who.reps == 0:
        said.append(NO_REPS_NOTICE)
    return said


def build(facts: BdFacts, who: Who, scope: Scope, settings: Settings) -> DashboardOut:
    """The BD pipeline, counted from the facts. Pure: it runs in a thread."""
    index = BdIndex(facts)
    cards = [
        evaluate(spec, index, who, facts.now, settings, headline=number == 0)
        for number, spec in enumerate(BD_KPIS)
    ]
    paths = paths_of(index, who)
    funnel = funnel_chart(index, paths, note=funnel_note(index, who, settings))
    headline = cards[0]
    return DashboardOut(
        key="bd",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(cards, funnel, len(paths)),
        status=headline.status,
        status_word=STATUS_WORDS[headline.status] if headline.status is not None else None,
        amber=sum(1 for card in cards if card.card.amber),
        kpis=light([card.card for card in cards]),
        charts=[funnel, side_chart(index, who, settings)],
        do_next=do_next(index, who, paths, cards[3].measure.items),
        notices=notices(facts, who),
        counted_at=facts.now,
    )
