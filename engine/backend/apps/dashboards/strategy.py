"""The Strategy meeting report (PLAN-V38 T7-1, choice 40): "Are the key projects on track this
quarter?" For Levi, before and after the weekly key projects meeting.

It counts from what the Strategy meeting says about its own list and meetings
(`core/dashboard_facts.py`, `StrategyFacts`): this quarter's total as Key projects adds it up,
each project with what that project's own rules say about it (its section, and whether its date
slipped since the last meeting), and the last 4 meetings that ended. So this report and Key
projects never disagree. Nothing here reads HubSpot or asks AI, and nothing here writes: every
number, bar and row is a link into the Strategy meeting tab, where the work is done.

- **This quarter, BD and CR** (the headline): the total of this quarter's key projects, Business
  development and Client relations together, with its change since the last meeting (when that
  meeting was this quarter), and how many projects and how many with no value in its note. It
  has no target, so no status (TBC: a quarter target could be set later).
- **Dates slipped**: the key projects whose date (a BD project's strategy date, else its close
  date) moved later since the last meeting. A problem count: none is On track, one or more is
  Needs you. Its note says how many left this quarter.
- **Actions done on time**: the actions agreed at the last 4 meetings that were done by their
  day (`value`), out of those done or open past their day (`target`), by the Actions page's own
  rule. On track with all of them, Watch while fewer than 15% are late, Behind past that, by the
  rule every report uses (`metrics.status_of`).
- **Updates ready**: the key projects whose update was ready when the last meeting started
  (`value`), out of those on its list (`target`), by the same rule.
- **Before the first meeting ends** the last three say "Not enough meetings yet", and so does the
  answer.
- **Each card's `link`** opens the list behind its number: Key projects (for Dates slipped, with
  "Show only these" on: what changed since the last meeting), everyone's Actions, and the team's
  Status updates.
- **Only someone who can open the Strategy meeting tab gets a way in** (`for_reader`): the
  report is counted once for everyone, then a reader without either of its ticks gets the same
  numbers with no `link` on a card, a bar or a row, and without each chart's "Click ..."
  sentence. The Overview's card and row are fitted the same way.
- **No 8-week trend:** a meeting is weekly or fortnightly and its days aren't a report's weeks,
  so the cards' trends are empty (TBC).
- **The main chart** (`bars`): each section's total, in the list's order. A click opens Key
  projects on that section's tab. **The side chart:** the projects whose date slipped, the most
  days first (at most 25), each opening its project.
- **Do next** (at most 8, one from each list in turn): the dates that slipped (the most days
  first) and the late actions from the last 4 meetings (the most days late first). Each row opens
  its project, or everyone's Actions. No button: nothing is changed from Reporting.
- **The answer line**: the verdict from the cards with a status (On track when all are, Mostly
  with one at Watch, Not yet with one Behind or Needs you), then "This quarter's key projects
  add up to A$3.3M, down A$300K since 15 Dec. 1 date slipped since 15 Dec. 5 of 6 actions from
  the last 4 meetings were done on time. 7 of 9 updates were ready at the last meeting."
- **Its status** is the worst of its cards' (the headline has none); its amber count is the
  cards' that are amber.
- **Whole team only.** Just me would be "my projects", which goes by the account, not the HubSpot
  user Just me uses elsewhere (TBC with Levi).

Pure code: it runs in a thread.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Final
from urllib.parse import urlencode

from apps.dashboards.bd import in_turn
from apps.dashboards.metrics import AMBER, STATUS_WORDS, answer_of, light, status_of, verdict_of
from apps.dashboards.overview import SEVERITY
from apps.dashboards.schemas import (
    AnswerOut,
    BarOut,
    BarsChart,
    Chart,
    CompanyRef,
    DashboardOut,
    KpiOut,
    RowKind,
    RowOut,
    Scope,
    Status,
    Unit,
)
from apps.dashboards.words import count_text, melbourne_day, money_text, plural, short_day
from core.dashboard_facts import KeyProjectFact, LateActionFact, StrategyFacts

TITLE: Final = "Strategy meeting"
QUESTION: Final = "Are the key projects on track this quarter?"
SCOPES: Final[tuple[Scope, ...]] = ("team",)

BARS_MAX: Final = 25  # the slipped dates chart's projects
DO_NEXT_MAX: Final = 8
CENTS: Final = Decimal(100)
NOT_ENOUGH: Final = "Not enough meetings yet"

TAB: Final = "/strategy-meeting"  # Key projects, the tab's first page
UPDATES: Final = "/strategy-meeting/updates"
ACTIONS: Final = "/strategy-meeting/actions"
# Who can open the tab, and so gets the links into it: either of its ticks (PLAN-V38 choice 2).
TICKS: Final = ("strategy_meeting.join", "strategy_meeting.run")

# The sections' short words, as the prototype's grid writes them.
SECTION_WORDS: Final[dict[str, str]] = {
    "bd_now": "BD · handover/strategy this quarter",
    "bd_next": "BD · handover/strategy next quarter",
    "bd_focus": "BD · focus follow-up",
    "cr_now": "CR · contract this quarter",
    "cr_next": "CR · contract next quarter",
}

SECTIONS_KEY: Final = "value_by_section"
SECTIONS_TITLE: Final = "Key projects by section"
SECTIONS_READ: Final = "Each bar is a section's total, as Key projects adds it up."
SECTIONS_HOW: Final = f"{SECTIONS_READ} Click a bar to see its projects."
SLIPPED_KEY: Final = "dates_slipped"
SLIPPED_READ: Final = (
    "Each bar is a key project whose date moved later since the last meeting, by how many days."
)
SLIPPED_HOW: Final = f"{SLIPPED_READ} Click one to open it."
READ_ONLY_HOW: Final = {SECTIONS_KEY: SECTIONS_READ, SLIPPED_KEY: SLIPPED_READ}
NO_READER: Final = "The Strategy meeting isn't switched on here, so there are no key projects."
OTHER_QUARTER: Final = (
    "The last meeting was in another quarter, so this quarter's total has no change to show yet."
)


def tab_link(**params: str) -> str:
    """Key projects, with these words in its address (`tab`, `project`, `changed`)."""
    return f"{TAB}?{urlencode(params)}" if params else TAB


def project_link(project: KeyProjectFact) -> str:
    """A project's panel on Key projects, on its group's tab, so its row shows."""
    if project.section.startswith("cr"):
        return tab_link(project=project.id, tab="cr")
    return tab_link(project=project.id)


def dollars(cents: int) -> Decimal:
    return Decimal(cents) / CENTS


def days_words(count: int) -> str:
    return f"{count} {plural(count, 'day', 'days')}"


def meetings_words(count: int) -> str:
    """ "the last meeting", "the last 4 meetings" """
    return "the last meeting" if count == 1 else f"the last {count} meetings"


def meetings_period(count: int) -> str:
    """ "Last meeting", "Last 4 meetings" """
    return "Last meeting" if count == 1 else f"Last {count} meetings"


# --- What is counted -----------------------------------------------------------------------------


def last_on(facts: StrategyFacts) -> date | None:
    """The day of the meeting that ended last. None: none has ended yet."""
    return facts.meetings[0].meeting_on if facts.meetings else None


def slipped(facts: StrategyFacts) -> list[KeyProjectFact]:
    """The projects whose date slipped since the last meeting, the most days first."""
    found = [project for project in facts.projects if project.slipped_from is not None]
    return sorted(found, key=lambda project: (-days_later(project), project.deal_name.lower()))


def days_later(project: KeyProjectFact) -> int:
    if project.slipped_from is None or project.date_on is None:
        return 0
    return (project.date_on - project.slipped_from).days


def worst(cards: list[KpiOut]) -> Status | None:
    """The worst status among the cards: Behind or Needs you, then Watch, then On track. None
    when no card has one."""
    known = [found.status for found in cards if found.status is not None]
    return min(known, key=lambda status: SEVERITY[status]) if known else None


# --- The cards -----------------------------------------------------------------------------------


def card(
    key: str,
    name: str,
    meaning: str,
    *,
    unit: Unit,
    value: Decimal | None,
    value_text: str,
    status: Status | None,
    link: str,
    period: str | None = None,
    target: Decimal | None = None,
    target_line: str | None = None,
    change: Decimal | None = None,
    change_line: str | None = None,
    note: str | None = None,
    headline: bool = False,
) -> KpiOut:
    """One card. The meetings keep no weekly history, so a card has no trend."""
    return KpiOut(
        key=key,
        name=name,
        meaning=meaning,
        period=period,
        unit=unit,
        value=value,
        value_text=value_text,
        target=target,
        target_line=target_line,
        pace=None,
        pace_line=None,
        change=change,
        change_line=change_line,
        trend=[],
        status=status,
        status_word=STATUS_WORDS[status] if status is not None else None,
        amber=status in AMBER,
        note=note,
        headline=headline,
        link=link,
    )


def change_words(change_cents: int, day: date) -> str:
    """ "Up A$200K since 15 Dec", "Down A$300K since 15 Dec" or "No change since 15 Dec" """
    if change_cents == 0:
        return f"No change since {short_day(day)}"
    direction = "Up" if change_cents > 0 else "Down"
    return f"{direction} {money_text(dollars(abs(change_cents)))} since {short_day(day)}"


def projects_words(count: int, no_value: int) -> str:
    """ "3 projects, 1 with no value." """
    if count == 0:
        return "No key projects this quarter."
    words = f"{count} {plural(count, 'project', 'projects')}"
    return f"{words}, {no_value} with no value." if no_value else f"{words}."


def total_card(facts: StrategyFacts) -> KpiOut:
    day = last_on(facts)
    change = facts.quarter_change_cents if day is not None else None
    return card(
        "quarter_total",
        "This quarter, BD and CR",
        # The card adds its period, the quarter: "..., Oct to Dec 2026."
        "The key projects' value, Business development and Client relations together, as Key "
        "projects adds it up",
        unit="aud",
        period=facts.quarter_words or None,
        value=dollars(facts.quarter_cents),
        value_text=money_text(dollars(facts.quarter_cents)),
        change=dollars(change) if change is not None else None,
        change_line=change_words(change, day) if change is not None and day is not None else None,
        status=None,
        note=projects_words(facts.quarter_count, facts.quarter_no_value),
        link=TAB,
        headline=True,
    )


def slipped_card(facts: StrategyFacts) -> KpiOut:
    name = "Dates slipped"
    day = last_on(facts)
    if day is None:
        # Nothing has changed since a meeting yet: the name opens Key projects as it is.
        return card(
            "dates_slipped",
            name,
            "Key projects whose date moved later since the last meeting",
            unit="count",
            value=None,
            value_text=NOT_ENOUGH,
            status=None,
            link=TAB,
        )
    found = slipped(facts)
    left = sum(1 for project in found if project.left_quarter)
    return card(
        "dates_slipped",
        name,
        # The card adds its period: "..., since 15 Dec."
        "Key projects whose date moved later",
        unit="count",
        period=f"Since {short_day(day)}",
        value=Decimal(len(found)),
        value_text=count_text(len(found)),
        status=status_of(Decimal(len(found)), None, rule="problems"),
        note=f"{left} of them left this quarter." if left else None,
        # Key projects with "Show only these" on: what changed since the last meeting.
        link=tab_link(changed="1"),
    )


def actions_card(facts: StrategyFacts) -> KpiOut:
    name = "Actions done on time"
    link = f"{ACTIONS}?{urlencode({'view': 'everyone'})}"
    held = len(facts.meetings)
    # The card adds its period, once there is one: "..., last 4 meetings."
    meaning = "Actions done by their day, out of those done or past their day"
    if not held:
        return card(
            "actions_on_time",
            name,
            f"Actions from {meetings_words(4)} done by their day, out of those done or past their "
            "day",
            unit="count",
            value=None,
            value_text=NOT_ENOUGH,
            status=None,
            link=link,
        )
    period = meetings_period(held)
    on_time = sum(meeting.actions_on_time for meeting in facts.meetings)
    judged = sum(meeting.actions_judged for meeting in facts.meetings)
    if not judged:
        return card(
            "actions_on_time",
            name,
            meaning,
            unit="count",
            period=period,
            value=None,
            value_text="None due yet",
            status=None,
            note="An action counts once it is done or past its day.",
            link=link,
        )
    late = len(facts.late_actions)
    return card(
        "actions_on_time",
        name,
        meaning,
        unit="count",
        period=period,
        value=Decimal(on_time),
        value_text=count_text(on_time),
        target=Decimal(judged),
        target_line=f"All {judged} done on time",
        status=status_of(Decimal(on_time), Decimal(judged)),
        note=(
            f"{late} {plural(late, 'is', 'are')} open and past {plural(late, 'its', 'their')} day."
            if late
            else None
        ),
        link=link,
    )


def ready_card(facts: StrategyFacts) -> KpiOut:
    name = "Updates ready"
    # The card adds its period, once there is one: "..., meeting on 15 Dec."
    meaning = "Key projects whose update was ready at the start"
    link = f"{UPDATES}?{urlencode({'tab': 'team'})}"
    if not facts.meetings:
        return card(
            "updates_ready",
            name,
            "Key projects whose update was ready when the last meeting started",
            unit="count",
            value=None,
            value_text=NOT_ENOUGH,
            status=None,
            link=link,
        )
    last = facts.meetings[0]
    period = f"Meeting on {short_day(last.meeting_on)}"
    if not last.projects:
        return card(
            "updates_ready",
            name,
            meaning,
            unit="count",
            period=period,
            value=None,
            value_text="No key projects then",
            status=None,
            link=link,
        )
    return card(
        "updates_ready",
        name,
        meaning,
        unit="count",
        period=period,
        value=Decimal(last.ready),
        value_text=count_text(last.ready),
        target=Decimal(last.projects),
        target_line=f"All {last.projects} ready",
        status=status_of(Decimal(last.ready), Decimal(last.projects)),
        link=link,
    )


# --- The charts ----------------------------------------------------------------------------------


def sections_chart(facts: StrategyFacts) -> BarsChart:
    """Each section's total, in the list's order. A section with no project keeps its bar."""
    bars = [
        BarOut(
            key=section.key,
            label=SECTION_WORDS.get(section.key, section.name),
            value=dollars(section.total_cents),
            value_text=money_text(dollars(section.total_cents)),
            target=None,
            status=None,
            link=tab_link(tab="cr") if section.key.startswith("cr") else TAB,
        )
        for section in facts.sections
    ]
    return BarsChart(
        key=SECTIONS_KEY,
        title=SECTIONS_TITLE,
        how_to_read=SECTIONS_HOW,
        bars=bars,
        target=None,
        target_line=None,
        more=0,
    )


def slipped_chart(facts: StrategyFacts) -> BarsChart:
    """The projects whose date slipped since the last meeting, the most days first."""
    day = last_on(facts)
    found = slipped(facts)
    bars = [
        BarOut(
            key=project.id,
            label=project.deal_name,
            value=Decimal(days_later(project)),
            value_text=f"{days_words(days_later(project))} later",
            target=None,
            status=None,
            link=project_link(project),
        )
        for project in found[:BARS_MAX]
    ]
    return BarsChart(
        key=SLIPPED_KEY,
        title=f"Dates slipped since {short_day(day)}" if day is not None else "Dates slipped",
        how_to_read=SLIPPED_HOW,
        bars=bars,
        target=None,
        target_line=None,
        more=max(len(found) - BARS_MAX, 0),
    )


# --- Do next -------------------------------------------------------------------------------------


def row(kind: RowKind, key: str, name: str, link: str, owner: str | None, line: str) -> RowOut:
    """A row whose name opens its page on the Strategy meeting tab (`company.link`). It has no
    button, as nothing is changed from Reporting."""
    return RowOut(
        key=f"{kind}:{key}",
        kind=kind,
        company=CompanyRef(hubspot_id="", name=name, hubspot_url=None, link=link),
        owner_id=None,
        owner=owner,
        line=line,
        at=None,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[],
    )


def slipped_row(project: KeyProjectFact) -> RowOut:
    then = project.slipped_from
    now = project.date_on
    moved = (
        f"Date moved from {short_day(then)} to {short_day(now)}"
        if then is not None and now is not None
        else "Date moved"
    )
    left = " It left this quarter." if project.left_quarter else ""
    return row(
        "slipped_project",
        project.id,
        project.deal_name,
        project_link(project),
        project.owner_name,
        f"{moved}: {days_words(days_later(project))} later.{left}",
    )


def late_row(action: LateActionFact, today: date) -> RowOut:
    late = max((today - action.due_on).days, 0)
    return row(
        "late_action",
        action.id,
        action.deal_name or "An action with no project",
        f"{ACTIONS}?{urlencode({'view': 'everyone'})}",
        action.owner_name,
        f"Agreed {short_day(action.meeting_on)}, due {short_day(action.due_on)}. "
        f"{days_words(late)} late.",
    )


def do_next(facts: StrategyFacts) -> list[RowOut]:
    """At most 8 rows, one from each list in turn (see the module text)."""
    lists = [
        [slipped_row(project) for project in slipped(facts)],
        [late_row(action, facts.today) for action in facts.late_actions],
    ]
    return in_turn(lists, DO_NEXT_MAX, same=lambda found: found.key)


# --- Who gets the links --------------------------------------------------------------------------


def opens_tab(link: str | None) -> bool:
    """This address opens a page of the Strategy meeting tab."""
    return link is not None and (
        link == TAB or link.startswith(f"{TAB}?") or link.startswith(f"{TAB}/")
    )


def _plain_row(found: RowOut) -> RowOut:
    """A row whose name opens nothing."""
    if not opens_tab(found.company.link):
        return found
    return found.model_copy(update={"company": found.company.model_copy(update={"link": None})})


def _plain_chart(chart: Chart) -> Chart:
    """A chart of this report whose bars open nothing, read without its "Click ..." sentence."""
    if not isinstance(chart, BarsChart) or chart.key not in READ_ONLY_HOW:
        return chart
    bars = [bar.model_copy(update={"link": None}) for bar in chart.bars]
    return chart.model_copy(update={"bars": bars, "how_to_read": READ_ONLY_HOW[chart.key]})


def for_reader(dashboard: DashboardOut, *, opens: bool) -> DashboardOut:
    """The report as this reader gets it. `opens`: they can open the Strategy meeting tab (either
    of its ticks, or sign-in is off), so everything stays. Anyone else gets the same numbers with
    nothing that opens the tab (see the module text). It fits the Overview too, which shows this
    report's headline card and first row. A report with no way into the tab comes back as it
    is."""
    if opens:
        return dashboard
    return dashboard.model_copy(
        update={
            "kpis": [
                found.model_copy(update={"link": None}) if opens_tab(found.link) else found
                for found in dashboard.kpis
            ],
            # Only this report's own charts: another report's chart may share a key.
            "charts": (
                [_plain_chart(chart) for chart in dashboard.charts]
                if dashboard.key == "strategy"
                else dashboard.charts
            ),
            "do_next": [_plain_row(found) for found in dashboard.do_next],
        }
    )


# --- The answer, the notices, and the whole report ----------------------------------------------


def total_sentence(facts: StrategyFacts) -> str:
    """ "This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec." """
    if facts.quarter_count == 0:
        return "No key projects this quarter."
    words = f"This quarter's key projects add up to {money_text(dollars(facts.quarter_cents))}"
    day = last_on(facts)
    change = facts.quarter_change_cents
    if day is None or change is None:
        return f"{words}."
    if change == 0:
        return f"{words}, the same as on {short_day(day)}."
    direction = "up" if change > 0 else "down"
    return f"{words}, {direction} {money_text(dollars(abs(change)))} since {short_day(day)}."


def answer(facts: StrategyFacts, cards: list[KpiOut]) -> AnswerOut:
    """ "Not yet. This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec. 1 date
    slipped since 15 Dec. ..." """
    day = last_on(facts)
    if day is None:
        return AnswerOut(verdict=None, line=f"{NOT_ENOUGH}. {total_sentence(facts)}")
    found = slipped(facts)
    left = sum(1 for project in found if project.left_quarter)
    if found:
        out = f", {left} out of this quarter" if left else ""
        dates = f"{len(found)} {plural(len(found), 'date', 'dates')} slipped since {short_day(day)}"
        slipped_words = f"{dates}{out}."
    else:
        slipped_words = f"No date slipped since {short_day(day)}."
    held = len(facts.meetings)
    on_time = sum(meeting.actions_on_time for meeting in facts.meetings)
    judged = sum(meeting.actions_judged for meeting in facts.meetings)
    last = facts.meetings[0]
    return answer_of(
        verdict_of(worst(cards)),
        [
            total_sentence(facts),
            slipped_words,
            (
                f"{on_time} of {judged} {plural(judged, 'action', 'actions')} from "
                f"{meetings_words(held)} {plural(judged, 'was', 'were')} done on time."
                if judged
                else None
            ),
            (
                f"{last.ready} of {last.projects} "
                f"{plural(last.projects, 'update was', 'updates were')} ready at the last meeting."
                if last.projects
                else None
            ),
        ],
    )


def notices(facts: StrategyFacts) -> list[str]:
    """What the numbers can't say: a total with no change, as the last meeting was in another
    quarter."""
    if facts.meetings and facts.quarter_change_cents is None:
        return [OTHER_QUARTER]
    return []


def build(facts: StrategyFacts | None, scope: Scope, now: datetime) -> DashboardOut:
    """The Strategy meeting report, counted from the facts as of `now`. Pure: it runs in a
    thread. `facts` is None when no loaded project keeps key projects."""
    known = facts if facts is not None else empty(now)
    cards = [total_card(known), slipped_card(known), actions_card(known), ready_card(known)]
    status = worst(cards)
    return DashboardOut(
        key="strategy",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(known, cards),
        status=status,
        status_word=STATUS_WORDS[status] if status is not None else None,
        amber=sum(1 for found in cards if found.amber),
        kpis=light(cards),
        charts=[sections_chart(known), slipped_chart(known)],
        do_next=do_next(known),
        notices=[NO_READER] if facts is None else notices(known),
        counted_at=now,
    )


def empty(now: datetime) -> StrategyFacts:
    """No key projects and no meetings: for a backend with no project that keeps them."""
    return StrategyFacts(
        today=melbourne_day(now),
        quarter_words="",
        quarter_count=0,
        quarter_cents=0,
        quarter_no_value=0,
        quarter_change_cents=None,
    )
