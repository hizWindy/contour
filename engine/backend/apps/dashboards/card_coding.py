"""Card coding (PLAN-V35 T3-5): "Is this month's card statement coded and ready to close?" For
whoever codes the company card statement, and for Levi.

It counts from what Finance says about its card lines (`core/dashboard_facts.py`, `CardFacts`:
counts, whole cents, and an account's code and name; never a line's words, a card holder or a
receipt). Reporting never imports Finance. Nothing here writes or asks Claude: every number, bar
and row is a link into Finance's Card coding page with the same filter, and the work is done
there.

- **The month** is the newest month that has a statement loaded: "this month's statement". An
  older month that still has lines not exported gets a Do next row and a notice.
- **The due day** is the export's due day: a working day of the month after (a setting,
  `card_export_working_day`, the 5th to start), by the same rule Finance's page uses
  (`core/working_days.py`).
- **The four KPIs:**
  - **Lines left to code**, the headline: the month's lines that are still To code. None left is
    On track. With lines left it is On track before the due day, Watch on the due day and Behind
    after it.
  Every card has a target line ("None left by Mon 7 Dec", "All exported by Mon 7 Dec",
  "Target: none", "Every line exported by Mon 7 Dec"), so "ask your numbers" can say what a
  status is measured against.
  - **Ready to export**: the lines that are Coded and not exported yet. A plain count, with no
    status, until nothing is left to code: then it is Needs you, because the month only closes
    with an export.
  - **Missing receipts**: the month's spends with no receipt attached (a refund needs none).
    None is On track; one or more is Needs you.
  - **Export due**: the due day, with how far off it is. On track once every line is exported;
    Watch on the due day and Behind after it while lines aren't exported; no status before.
- **Each card's `link`** opens the Card coding page on the month, with the filter the number
  counts.
- **No 8-week trend:** Finance keeps how a line stands now, not how it stood each week, so the
  cards have no change line and no trend.
- **The main chart** (`lines_by_status`): the month's lines that are To code, Coded and Exported.
  A click on a bar opens those lines.
- **The side chart** (`spend_by_account`): for each account, what the month's coded lines add up
  to (spends less refunds) beside the month before. A line still To code has no account yet, so
  it isn't on the chart. At most 25 accounts.
- **Do next** (at most 8): one row for each month that isn't fully exported, the oldest first,
  with what is left and its due day. It opens that month in Finance. Only someone with Finance's
  "Code the card statement" tick gets the row (`actions.for_person`): the page behind it needs
  that tick.
- **Who gets the links** (`for_reader`): a card's link, a bar's link and a chart's "Click a bar
  ..." sentence open Finance's Card coding page, which needs the same tick. Someone with only
  Reporting's tick gets the same numbers with nothing that opens the page, on the Overview's
  Card coding card too.
- **The answer line**: the verdict from Lines left to code (Mostly when it is on track and
  another card needs you), then "November 2026: 37 of 120 lines are left to code. 83 are ready
  to export. 5 receipts are missing. It is due Mon 7 Dec."
- **Whole team only**: a card line has no HubSpot owner, so there is no Just me.

Pure code: it runs in a thread.
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import date, datetime
from decimal import Decimal
from typing import Final
from urllib.parse import urlencode

from apps.dashboards.metrics import AMBER, STATUS_WORDS, answer_of, light, status_of, verdict_of
from apps.dashboards.schemas import (
    AnswerOut,
    BarOut,
    BarsChart,
    Chart,
    CompanyRef,
    DashboardOut,
    KpiOut,
    RowOut,
    Scope,
    Status,
)
from apps.dashboards.words import count_text, melbourne_day, money_text, plural, short_day
from core.config import Settings
from core.dashboard_facts import CardFacts, CardMonthFact
from core.working_days import previous_month, statement_due

TITLE: Final = "Card coding"
QUESTION: Final = "Is this month's card statement coded and ready to close?"
SCOPES: Final[tuple[Scope, ...]] = ("team",)

DO_NEXT_MAX: Final = 8
BARS_MAX: Final = 25
CENTS: Final = Decimal(100)

# Finance's Card coding page (`apps/finance/links.py` makes the same addresses; a test checks
# the two agree). Its query is the line list's own filters.
CARD_PAGE: Final = "/finance/card"

CODE_TICK: Final = "finance.card_coding"  # who can open Finance's page, and so gets the links
STATUS_KEY: Final = "lines_by_status"
SPEND_KEY: Final = "spend_by_account"
OPEN_HINT: Final = "Click a bar to open its lines in Finance."

STATUS_TITLE: Final = "Lines by step"
STATUS_READ: Final = (
    "Each bar is the month's card lines at that step. A month is closed when every line is "
    "exported."
)
STATUS_HOW: Final = f"{STATUS_READ} {OPEN_HINT}"
SPEND_TITLE: Final = "Spend by account"
SPEND_READ: Final = (
    "Each bar is what the month's coded lines add up to for an account, spends less refunds, "
    "beside the month before. A line that isn't coded yet has no account, so it isn't here."
)
SPEND_HOW: Final = f"{SPEND_READ} {OPEN_HINT}"
# How a chart reads for someone who can't open Finance's page: the same, with no "Click ...".
READ_ONLY_HOW: Final = {STATUS_KEY: STATUS_READ, SPEND_KEY: SPEND_READ}
NO_READER: Final = "Card coding isn't switched on here, so there is nothing to count."
NO_STATEMENT: Final = "No card statement is loaded yet. Load one in Finance, under Card coding."
NO_STATEMENT_VALUE: Final = "No statement"
NO_PROBLEMS_TARGET: Final = "Target: none"  # the words every problem count uses (`metrics.py`)
# The steps, in order: the line list's `status` filter, and its words on screen.
STEPS: Final[tuple[tuple[str, str], ...]] = (
    ("to_code", "To code"),
    ("coded", "Coded"),
    ("exported", "Exported"),
)


def card_link(month: date | None = None, **filters: str) -> str:
    """The Card coding page on this statement month, with these filters of the line list."""
    query = ({"month": f"{month:%Y-%m}"} if month is not None else {}) | filters
    return f"{CARD_PAGE}?{urlencode(query)}" if query else CARD_PAGE


def dollars(cents: int) -> Decimal:
    return Decimal(cents) / CENTS


def month_label(month: date) -> str:
    """ "November 2026" """
    return f"{month:%B %Y}"


def week_day(day: date) -> str:
    """ "Mon 7 Dec" """
    return f"{day:%a} {short_day(day)}"


def lines_words(count: int) -> str:
    return f"{count_text(count)} {plural(count, 'line', 'lines')}"


def due_day(month: date, settings: Settings) -> date:
    """The day this month's export is due."""
    return statement_due(month, settings.card_export_working_day)


def is_done(month: CardMonthFact) -> bool:
    """Every line is exported. A month with no line is nothing, not done."""
    return month.lines > 0 and month.exported == month.lines


def this_month(facts: CardFacts) -> CardMonthFact | None:
    """The newest month with a statement: the one the report is about."""
    return max(facts.months, key=lambda month: month.month, default=None)


def open_months(facts: CardFacts) -> list[CardMonthFact]:
    """The months with lines not exported yet, the oldest first."""
    found = [month for month in facts.months if month.lines > month.exported]
    return sorted(found, key=lambda month: month.month)


def how_far(due: date, today: date) -> str:
    """How far off the due day is, in whole days."""
    days = (due - today).days
    if days == 0:
        return "Due today."
    if days > 0:
        return f"Due in {days} {plural(days, 'day', 'days')}."
    return f"{-days} {plural(-days, 'day', 'days')} late."


def late_status(due: date, today: date) -> Status:
    """With work left: On track before the due day, Watch on it, Behind after it."""
    if today < due:
        return "on_track"
    return "watch" if today == due else "behind"


# --- The cards -----------------------------------------------------------------------------------


def card(
    key: str,
    name: str,
    meaning: str,
    *,
    value: Decimal | None,
    value_text: str,
    status: Status | None,
    link: str,
    period: str | None,
    target: Decimal | None = None,
    target_line: str | None = None,
    note: str | None = None,
    headline: bool = False,
) -> KpiOut:
    """One card. Finance keeps no weekly history, so a card has no change line and no trend."""
    return KpiOut(
        key=key,
        name=name,
        meaning=meaning,
        period=period,
        unit="count",
        value=value,
        value_text=value_text,
        target=target,
        target_line=target_line,
        pace=None,
        pace_line=None,
        change=None,
        change_line=None,
        trend=[],
        status=status,
        status_word=STATUS_WORDS[status] if status is not None else None,
        amber=status in AMBER,
        note=note,
        headline=headline,
        link=link,
    )


def left_card(month: CardMonthFact | None, today: date, settings: Settings) -> KpiOut:
    name, meaning = "Lines left to code", "Card lines of the month with no account yet"
    if month is None:
        return card(
            "lines_to_code",
            name,
            meaning,
            value=None,
            value_text=NO_STATEMENT_VALUE,
            status=None,
            link=card_link(),
            period=None,
            headline=True,
        )
    due = due_day(month.month, settings)
    left = month.to_code
    return card(
        "lines_to_code",
        name,
        meaning,
        value=Decimal(left),
        value_text=f"{count_text(left)} of {count_text(month.lines)}",
        target=Decimal(0),
        target_line=f"None left by {week_day(due)}",
        status="on_track" if left == 0 else late_status(due, today),
        note=None if left else "Every line is coded.",
        link=card_link(month.month, status="to_code"),
        period=month_label(month.month),
        headline=True,
    )


def ready_card(month: CardMonthFact | None, settings: Settings) -> KpiOut:
    name, meaning = "Ready to export", "Coded, and not exported yet"
    if month is None:
        return card(
            "lines_to_export",
            name,
            meaning,
            value=None,
            value_text=NO_STATEMENT_VALUE,
            status=None,
            link=card_link(),
            period=None,
        )
    all_coded = month.to_code == 0 and month.coded > 0
    return card(
        "lines_to_export",
        name,
        meaning,
        value=Decimal(month.coded),
        value_text=count_text(month.coded),
        target_line=f"All exported by {week_day(due_day(month.month, settings))}",
        status="needs_you" if all_coded else None,
        note="Every line is coded. Export them to close the month." if all_coded else None,
        link=card_link(month.month, status="coded"),
        period=month_label(month.month),
    )


def receipts_card(month: CardMonthFact | None) -> KpiOut:
    name, meaning = "Missing receipts", "Spends of the month with no receipt attached"
    if month is None:
        return card(
            "missing_receipts",
            name,
            meaning,
            value=None,
            value_text=NO_STATEMENT_VALUE,
            status=None,
            link=card_link(),
            period=None,
        )
    missing = Decimal(month.missing_receipts)
    return card(
        "missing_receipts",
        name,
        meaning,
        value=missing,
        value_text=count_text(missing),
        target=Decimal(0),
        target_line=NO_PROBLEMS_TARGET,
        status=status_of(missing, None, rule="problems"),
        link=card_link(month.month, receipt="missing"),
        period=month_label(month.month),
    )


def due_card(month: CardMonthFact | None, today: date, settings: Settings) -> KpiOut:
    name, meaning = "Export due", "The day the month's export is due, and how far off it is"
    if month is None:
        return card(
            "export_due",
            name,
            meaning,
            value=None,
            value_text=NO_STATEMENT_VALUE,
            status=None,
            link=card_link(),
            period=None,
        )
    due = due_day(month.month, settings)
    if is_done(month):
        status: Status | None = "on_track"
        note = "Every line is exported."
    else:
        status = None if today < due else late_status(due, today)
        note = how_far(due, today)
    return card(
        "export_due",
        name,
        meaning,
        value=None if is_done(month) else Decimal((due - today).days),
        value_text=week_day(due),
        target_line=f"Every line exported by {week_day(due)}",
        status=status,
        note=note,
        link=card_link(month.month),
        period=month_label(month.month),
    )


# --- The charts ----------------------------------------------------------------------------------


def status_chart(month: CardMonthFact | None) -> BarsChart:
    """The month's lines at each step, in the steps' order. A step with no line keeps its bar."""
    counts: Mapping[str, int] = (
        {"to_code": month.to_code, "coded": month.coded, "exported": month.exported}
        if month is not None
        else {}
    )
    bars = [
        BarOut(
            key=key,
            label=label,
            value=Decimal(counts.get(key, 0)),
            value_text=count_text(counts.get(key, 0)),
            target=None,
            status=None,
            rows_total=counts.get(key, 0),
            link=card_link(month.month if month is not None else None, status=key),
        )
        for key, label in STEPS
    ]
    return BarsChart(
        key=STATUS_KEY,
        title=STATUS_TITLE,
        how_to_read=STATUS_HOW,
        bars=bars,
        target=None,
        target_line=None,
        more=0,
    )


def spend_chart(facts: CardFacts, month: CardMonthFact | None) -> BarsChart:
    """What each account's coded lines add up to this month beside the month before."""
    now_cents: dict[str, int] = defaultdict(int)
    then_cents: dict[str, int] = defaultdict(int)
    counts: dict[str, int] = defaultdict(int)
    names: dict[str, str] = {}
    current = month.month if month is not None else None
    before = previous_month(current) if current is not None else None
    for spend in facts.spend:
        if spend.month == current:
            now_cents[spend.account_code] += spend.amount_cents
            counts[spend.account_code] += spend.lines
        elif spend.month == before:
            then_cents[spend.account_code] += spend.amount_cents
        else:
            continue
        names[spend.account_code] = spend.account_name
    codes = sorted(
        names, key=lambda code: (-now_cents[code], -then_cents[code], names[code].lower(), code)
    )
    bars = [
        BarOut(
            key=code,
            label=f"{names[code]} ({code})",
            value=dollars(now_cents[code]),
            value_text=money_text(dollars(now_cents[code])),
            target=None,
            status=None,
            rows_total=counts[code],
            link=card_link(current, account=code),
            previous=dollars(then_cents[code]),
            previous_text=money_text(dollars(then_cents[code])),
        )
        for code in codes
    ]
    return BarsChart(
        key=SPEND_KEY,
        title=SPEND_TITLE,
        how_to_read=SPEND_HOW,
        bars=bars[:BARS_MAX],
        target=None,
        target_line=None,
        more=max(len(bars) - BARS_MAX, 0),
        value_label=f"{current:%B}" if current is not None else None,
        previous_label=f"{before:%B}" if before is not None else None,
    )


# --- Do next -------------------------------------------------------------------------------------


def left_words(month: CardMonthFact) -> str:
    """What a month still needs, like "37 lines to code, 83 ready to export, 5 receipts missing"."""
    parts = [
        f"{lines_words(month.to_code)} to code" if month.to_code else None,
        f"{count_text(month.coded)} ready to export" if month.coded else None,
        (
            f"{count_text(month.missing_receipts)} "
            f"{plural(month.missing_receipts, 'receipt', 'receipts')} missing"
            if month.missing_receipts
            else None
        ),
    ]
    return ", ".join(part for part in parts if part)


def month_row(month: CardMonthFact, today: date, settings: Settings) -> RowOut:
    """One month that isn't closed: what is left, and its due day. It opens the month in
    Finance; Reporting changes nothing."""
    due = due_day(month.month, settings)
    when = f"Due {week_day(due)}." if today <= due else f"Was due {week_day(due)}."
    return RowOut(
        key=f"card_month:{month.month:%Y-%m}",
        kind="card_month",
        company=CompanyRef(
            hubspot_id="",
            name=f"{month_label(month.month)} card statement",
            hubspot_url=None,
            link=card_link(month.month),
        ),
        owner_id=None,
        owner=None,
        line=f"{left_words(month)}. {when}",
        at=None,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[],
    )


def do_next(facts: CardFacts, settings: Settings) -> list[RowOut]:
    """The months that aren't closed, the oldest first, 8 at most."""
    return [month_row(month, facts.today, settings) for month in open_months(facts)[:DO_NEXT_MAX]]


# --- Who gets the links --------------------------------------------------------------------------


def opens_card(link: str | None) -> bool:
    """This address opens Finance's Card coding page."""
    return link is not None and (link == CARD_PAGE or link.startswith(f"{CARD_PAGE}?"))


def _plain_row(found: RowOut) -> RowOut:
    """A month's row whose name opens nothing."""
    if not opens_card(found.company.link):
        return found
    return found.model_copy(update={"company": found.company.model_copy(update={"link": None})})


def _plain_chart(chart: Chart) -> Chart:
    """A Card coding chart whose bars open nothing, read without its "Click ..." sentence."""
    if not isinstance(chart, BarsChart) or chart.key not in READ_ONLY_HOW:
        return chart
    bars = [bar.model_copy(update={"link": None}) for bar in chart.bars]
    return chart.model_copy(update={"bars": bars, "how_to_read": READ_ONLY_HOW[chart.key]})


def for_reader(dashboard: DashboardOut, *, opens: bool) -> DashboardOut:
    """The report as this reader gets it. `opens`: they can open Finance's Card coding page (the
    `finance.card_coding` tick, or sign-in is off), so everything stays. Anyone else gets the
    same numbers with nothing that opens the page (see the module text). It fits the Overview
    too, which shows the Card coding report's headline card. A report with no way into the page
    comes back as it is."""
    if opens:
        return dashboard
    return dashboard.model_copy(
        update={
            "kpis": [
                card.model_copy(update={"link": None}) if opens_card(card.link) else card
                for card in dashboard.kpis
            ],
            "charts": [_plain_chart(chart) for chart in dashboard.charts],
            "do_next": [_plain_row(found) for found in dashboard.do_next],
        }
    )


# --- The answer, the notices, and the whole report ----------------------------------------------


def answer(
    month: CardMonthFact | None, cards: Sequence[KpiOut], today: date, settings: Settings
) -> AnswerOut:
    """ "On track. November 2026: 37 of 120 lines are left to code. 83 are ready to export. 5
    receipts are missing. It is due Mon 7 Dec." """
    if month is None:
        return AnswerOut(verdict=None, line=NO_STATEMENT)
    headline, others = cards[0], cards[1:]
    verdict = verdict_of(headline.status, others_amber=any(other.amber for other in others))
    label = month_label(month.month)
    missing = month.missing_receipts
    receipts = (
        f"{count_text(missing)} {plural(missing, 'receipt is', 'receipts are')} missing."
        if missing
        else None
    )
    if is_done(month):
        return answer_of(verdict, [f"{label}: every line is exported.", receipts])
    due = due_day(month.month, settings)
    left = (
        f"{label}: {count_text(month.to_code)} of {lines_words(month.lines)} "
        f"{plural(month.to_code, 'is', 'are')} left to code."
        if month.to_code
        else f"{label}: every line is coded."
    )
    ready = (
        f"{count_text(month.coded)} {plural(month.coded, 'is', 'are')} ready to export."
        if month.coded
        else None
    )
    when = f"It is due {week_day(due)}." if today <= due else f"It was due {week_day(due)}."
    return answer_of(verdict, [left, ready, receipts, when])


def notices(facts: CardFacts, month: CardMonthFact | None) -> list[str]:
    """What the cards don't say: the earlier months that still have lines not exported."""
    if month is None:
        return []
    earlier = [found for found in open_months(facts) if found.month < month.month]
    if not earlier:
        return []
    names = ", ".join(month_label(found.month) for found in earlier)
    count = len(earlier)
    return [
        f"{count} earlier {plural(count, 'month still has', 'months still have')} lines that "
        f"aren't exported: {names}."
    ]


def build(facts: CardFacts | None, scope: Scope, settings: Settings, now: datetime) -> DashboardOut:
    """The Card coding report, counted from the facts as of `now`. Pure: it runs in a thread.
    `facts` is None when no loaded project codes a card statement."""
    known = facts if facts is not None else CardFacts(today=melbourne_day(now))
    month = this_month(known)
    cards = [
        left_card(month, known.today, settings),
        ready_card(month, settings),
        receipts_card(month),
        due_card(month, known.today, settings),
    ]
    headline = cards[0]
    return DashboardOut(
        key="card_coding",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(month, cards, known.today, settings),
        status=headline.status,
        status_word=headline.status_word,
        amber=sum(1 for found in cards if found.amber),
        kpis=light(cards),
        charts=[status_chart(month), spend_chart(known, month)],
        do_next=do_next(known, settings),
        notices=[NO_READER] if facts is None else notices(known, month),
        counted_at=now,
    )
