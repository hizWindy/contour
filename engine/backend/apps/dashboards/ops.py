"""The Ops report (PLAN-V35 T4-4): "Are our jobs on time and on budget, and what needs us this
week?" For whoever runs the jobs, every Monday.

It counts from what Ops says about its own jobs (`core/dashboard_facts.py`, `JobFacts`): each job
comes with Ops' own word on whether it is late or over budget, so this report and the Jobs list
never disagree. Nothing here reads HubSpot or asks Claude, and nothing here writes: every number,
bar and row is a link into Ops, where the work is done.

- **A card's number is a number.** `value_text` is the number alone ("4", "A$12K"), as on every
  other report, so the website never splits words. "Out of how many" is the card's `target`
  (the card then shows "4 of 6" itself, as BD's first meetings does), and what else there is to
  say goes in its `target_line` or its `note`.
- **Jobs on time** (the headline): the open jobs that aren't late (`value`), out of all open
  jobs (`target`). Its target is all of them, so it is On track with none late, Watch while
  fewer than 15% are late, and Behind past that, by the rule every report uses
  (`metrics.status_of`). With no open job there is nothing to judge: no number and no target.
- **Jobs over budget**: the open jobs that have spent more than their budget with the approved
  variations. A problem count: none is On track, one or more is Needs you.
- **Variations waiting**: the dollars in variations sent to a client and not approved or
  declined yet (`value`), with how many and how long the oldest has waited in its `note`, as
  Claims' Money waiting does. Needs you once the oldest has waited the days set in Admin
  (`ops_variation_waiting_days`, 14), as Today says it; On track before that.
- **Handovers this month**: the jobs handed over this month (`value`: the day each moved to
  Done, kept with the stage history), out of those and the open jobs with a handover date this
  month still to come (`target`, with "5 this month: 2 done, 3 due" as its line). It has no
  status: part way through a month, some still to come is not behind (TBC).
- **Each card's `link`** opens the Jobs list with the same filter as the number.
- **Only someone who can open Jobs gets a way in** (`for_reader`): the report is counted once
  for everyone, then a reader without the Ops tick (`ops.jobs`) gets the same numbers with no
  `link` on a card, a bar, a job or a row, and without each chart's "Click ..." sentence. The
  Overview's Ops card and row are fitted the same way.
- **No 8-week trend:** Ops keeps how a job stands now, not how it stood each week, so the cards'
  trends are empty (TBC: a weekly count could be kept later).
- **The main chart** (`bars`): open jobs by stage, in the stages' order. A click on a bar opens
  the Jobs list at that stage (`link`).
- **The side chart** (`progress`): for each open job with a budget, the share of the budget
  spent beside the share of the work done, the job whose money runs furthest ahead of its work
  first. At most 25. A job with no budget yet isn't on it, and a notice says how many.
- **Do next** (at most 8, one from each list in turn): handovers due in the 7 days from today
  (the soonest first), late jobs (the most days late first; one due this week is in the first
  list already), and the variations waiting longest. Each row opens the job. No button.
- **The answer line**: the verdict from Jobs on time (Mostly when it is on track and another
  card needs you), then "8 of 9 open jobs are on time. 1 is over budget. 2 handovers are due
  this week."
- **Whole team only.** Just me would be "the jobs I manage", which goes by the account, not the
  HubSpot user Just me uses elsewhere (TBC with Levi).

Pure code: it runs in a thread.
"""

import calendar
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final
from urllib.parse import urlencode

from apps.dashboards.bd import in_turn
from apps.dashboards.metrics import AMBER, STATUS_WORDS, answer_of, light, status_of, verdict_of
from apps.dashboards.schemas import (
    AnswerOut,
    BarOut,
    BarsChart,
    Chart,
    CompanyRef,
    DashboardOut,
    KpiOut,
    ProgressBar,
    ProgressChart,
    RowKind,
    RowOut,
    Scope,
    Status,
    Unit,
)
from apps.dashboards.words import (
    count_text,
    melbourne_day,
    money_text,
    percent_text,
    plural,
    short_day,
)
from core.config import Settings
from core.dashboard_facts import JobFact, JobFacts, WaitingVariation

TITLE: Final = "Ops"
QUESTION: Final = "Are our jobs on time and on budget, and what needs us this week?"
SCOPES: Final[tuple[Scope, ...]] = ("team",)

WEEK_DAYS: Final = 7  # "this week": today and the 6 days after
ROWS_MAX: Final = 25  # the progress chart's jobs
DO_NEXT_MAX: Final = 8
ONE_PLACE: Final = Decimal("0.1")
CENTS: Final = Decimal(100)

JOBS: Final = "/ops/jobs"  # the Jobs list on the website: its filters are the list route's own
JOBS_TICK: Final = "ops.jobs"  # who can open the Jobs list, and so gets the links into it
STAGES_KEY: Final = "jobs_by_stage"
STAGES_TITLE: Final = "Open jobs by stage"
# How to read a chart, then how to open what it shows: the second is only for someone who can.
STAGES_READ: Final = "Each bar is the open jobs at that stage."
STAGES_HOW: Final = f"{STAGES_READ} Click a bar to see them in Ops."
PROGRESS_KEY: Final = "budget_against_work"
PROGRESS_TITLE: Final = "Budget used against work done"
PROGRESS_READ: Final = (
    "Each job has two bars: the share of its budget spent, and the share of the work done. "
    "Where the money runs ahead of the work, look at the job."
)
PROGRESS_HOW: Final = f"{PROGRESS_READ} Click a job to open it."
READ_ONLY_HOW: Final = {STAGES_KEY: STAGES_READ, PROGRESS_KEY: PROGRESS_READ}
NO_READER: Final = "Ops isn't switched on here, so there are no jobs to count."
NO_JOBS_LINE: Final = "No open jobs yet. A job comes from a won deal, or add one in Ops."


def jobs_link(**filters: str) -> str:
    """The Jobs list with these filters, named as the list route names them."""
    return f"{JOBS}?{urlencode(filters)}" if filters else JOBS


def job_link(job_id: str) -> str:
    """One job's own page."""
    return jobs_link(job=job_id)


def dollars(cents: int) -> Decimal:
    return Decimal(cents) / CENTS


def month_of(today: date) -> tuple[date, date]:
    """The first and the last day of today's month."""
    last = calendar.monthrange(today.year, today.month)[1]
    return today.replace(day=1), today.replace(day=last)


def week_day(day: date) -> str:
    """ "Thu 10 Dec" """
    return f"{day:%a} {short_day(day)}"


def days_words(count: int) -> str:
    return f"{count} {plural(count, 'day', 'days')}"


# --- What is counted -----------------------------------------------------------------------------


def open_jobs(facts: JobFacts) -> list[JobFact]:
    return [job for job in facts.jobs if job.open]


def waiting_of(facts: JobFacts) -> list[tuple[JobFact, WaitingVariation]]:
    """Every variation still waiting, the oldest sent first."""
    found = [(job, variation) for job in facts.jobs for variation in job.waiting]
    return sorted(
        found, key=lambda pair: (pair[1].sent_on, pair[0].client_name.lower(), pair[1].id)
    )


def due_between(facts: JobFacts, first: date, last: date) -> list[JobFact]:
    """The open jobs whose handover day is in these days, the soonest first."""
    found = [
        job
        for job in open_jobs(facts)
        if job.handover_day is not None and first <= job.handover_day <= last
    ]
    return sorted(
        found, key=lambda job: (job.handover_day or last, job.client_name.lower(), job.id)
    )


def handed_over_between(facts: JobFacts, first: date, last: date) -> list[JobFact]:
    """The Done jobs handed over in these days."""
    return [
        job
        for job in facts.jobs
        if not job.open and job.handed_over_on is not None and first <= job.handed_over_on <= last
    ]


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
    note: str | None = None,
    headline: bool = False,
) -> KpiOut:
    """One card. Ops keeps no weekly history, so a card has no change line and no trend."""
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


def on_time_card(facts: JobFacts) -> KpiOut:
    live = open_jobs(facts)
    late = sum(1 for job in live if job.late)
    on_time = len(live) - late
    value = Decimal(on_time) if live else None
    target = Decimal(len(live)) if live else None
    undated = sum(1 for job in live if job.agreed_handover is None)
    return card(
        "jobs_on_time",
        "Jobs on time",
        "Open jobs still expected by their agreed handover date",
        unit="count",
        value=value,
        value_text=count_text(on_time) if live else "No open jobs",
        target=target,
        target_line=(
            f"All {len(live)} open {plural(len(live), 'job', 'jobs')} on time" if live else None
        ),
        status=status_of(value, target),
        note=(
            f"{undated} {plural(undated, 'has', 'have')} no agreed handover date yet, so "
            f"{plural(undated, 'it counts', 'they count')} as on time."
            if undated
            else None
        ),
        link=jobs_link(open="true", late="false"),
        headline=True,
    )


def over_budget_card(facts: JobFacts) -> KpiOut:
    over = [job for job in open_jobs(facts) if job.over_budget]
    past = sum(job.spent_cents - (job.budget_cents or 0) for job in over)
    return card(
        "jobs_over_budget",
        "Jobs over budget",
        "Open jobs that have spent more than their budget with the approved variations",
        unit="count",
        value=Decimal(len(over)),
        value_text=count_text(len(over)),
        status=status_of(Decimal(len(over)), None, rule="problems"),
        note=f"{money_text(dollars(past))} over in all." if over else None,
        link=jobs_link(open="true", over_budget="true"),
    )


def variations_card(facts: JobFacts, settings: Settings) -> KpiOut:
    waiting = waiting_of(facts)
    total = sum(variation.amount_cents for _, variation in waiting)
    days = settings.ops_variation_waiting_days
    oldest = (facts.today - waiting[0][1].sent_on).days if waiting else 0
    status: Status = "needs_you" if waiting and oldest >= days else "on_track"
    count = len(waiting)
    return card(
        "variations_waiting",
        "Variations waiting",
        "Sent to the client, and not approved or declined yet",
        unit="aud",
        value=dollars(total),
        value_text=money_text(dollars(total)),
        status=status,
        note=(
            f"{count} {plural(count, 'variation', 'variations')}. The oldest has waited "
            f"{days_words(max(oldest, 0))}."
            if waiting
            else "No variation is waiting."
        ),
        link=jobs_link(variations_waiting="true"),
    )


def handovers_card(facts: JobFacts) -> KpiOut:
    first, last = month_of(facts.today)
    done = len(handed_over_between(facts, first, last))
    due = due_between(facts, first, last)
    overdue = sum(
        1 for job in due if job.handover_day is not None and job.handover_day < facts.today
    )
    every = done + len(due)
    if overdue:
        note: str | None = (
            f"{overdue} of those due {plural(overdue, 'is', 'are')} past "
            f"{plural(overdue, 'its', 'their')} date."
        )
    else:
        note = None if every else "No handover is done or due this month."
    return card(
        "handovers_month",
        "Handovers this month",
        "Jobs handed over this month, out of those and the open jobs due this month",
        unit="count",
        period=f"{first:%B %Y}",
        value=Decimal(done),
        value_text=count_text(done),
        target=Decimal(every) if every else None,
        target_line=f"{every} this month: {done} done, {len(due)} due" if every else None,
        status=None,
        note=note,
        link=jobs_link(handover_from=first.isoformat(), handover_to=last.isoformat()),
    )


# --- The charts ----------------------------------------------------------------------------------


def stages_chart(facts: JobFacts) -> BarsChart:
    """Open jobs by stage, in the stages' order. A stage with no job keeps its bar."""
    live = open_jobs(facts)
    bars = [
        BarOut(
            key=key,
            label=label,
            value=Decimal(count),
            value_text=count_text(count),
            target=None,
            status=None,
            link=jobs_link(stage=key),
        )
        for key, label in facts.stages
        for count in [sum(1 for job in live if job.stage == key)]
    ]
    return BarsChart(
        key=STAGES_KEY,
        title=STAGES_TITLE,
        how_to_read=STAGES_HOW,
        bars=bars,
        target=None,
        target_line=None,
        more=0,
    )


def spent_share(job: JobFact) -> Decimal | None:
    """Spent as a share of the budget with variations, to one place. None: no budget to hold it
    against (none yet, or one of zero)."""
    if job.budget_cents is None or job.budget_cents <= 0:
        return None
    share = Decimal(job.spent_cents) * 100 / Decimal(job.budget_cents)
    return share.quantize(ONE_PLACE, rounding=ROUND_HALF_UP)


def progress_chart(facts: JobFacts) -> ProgressChart:
    """Budget used against work done (see the module text)."""
    shares = [(job, share) for job in open_jobs(facts) if (share := spent_share(job)) is not None]
    shares.sort(key=lambda pair: (-(pair[1] - pair[0].percent_done), pair[0].client_name.lower()))
    bars = [
        ProgressBar(
            key=job.id,
            label=job.client_name,
            detail=job.site_address or None,
            spent_share=share,
            spent_text=(
                f"{money_text(dollars(job.spent_cents))} of "
                f"{money_text(dollars(job.budget_cents or 0))}"
            ),
            percent_done=job.percent_done,
            gap=share - job.percent_done,
            ahead=share > job.percent_done,
            over_budget=job.over_budget,
            line=(
                f"{percent_text(share)} of the budget spent, {job.percent_done}% of the work done"
            ),
            link=job_link(job.id),
        )
        for job, share in shares[:ROWS_MAX]
    ]
    return ProgressChart(
        key=PROGRESS_KEY,
        title=PROGRESS_TITLE,
        how_to_read=PROGRESS_HOW,
        bars=bars,
        more=max(len(shares) - ROWS_MAX, 0),
    )


# --- Do next -------------------------------------------------------------------------------------


def row(kind: RowKind, key: str, job: JobFact, line: str) -> RowOut:
    """A job's row. Its name opens the job in Ops (`company.link`); it has no button, as nothing
    is changed from Reporting."""
    return RowOut(
        key=f"{kind}:{key}",
        kind=kind,
        company=CompanyRef(
            hubspot_id=job.hubspot_company_id or "",
            name=job.client_name,
            hubspot_url=None,
            link=job_link(job.id),
        ),
        owner_id=None,
        owner=job.manager_name,
        line=line,
        at=None,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[],
    )


def handover_row(job: JobFact) -> RowOut:
    day = job.handover_day
    due = f"Handover due {week_day(day)}" if day is not None else "Handover due"
    late = f" {days_words(job.days_late)} late." if job.late else ""
    return row(
        "handover_due", job.id, job, f"{due}. {job.percent_done}% done, at {job.stage_label}.{late}"
    )


def late_row(job: JobFact) -> RowOut:
    agreed = f"Agreed {short_day(job.agreed_handover)}" if job.agreed_handover else "Agreed"
    moved = (
        job.handover_day is not None
        and job.agreed_handover is not None
        and job.handover_day > job.agreed_handover
    )
    then = (
        f"now expected {short_day(job.handover_day)}"
        if moved and job.handover_day is not None
        else "not handed over yet"
    )
    return row("late_job", job.id, job, f"{days_words(job.days_late)} late. {agreed}, {then}.")


def variation_row(job: JobFact, variation: WaitingVariation, today: date) -> RowOut:
    waited = max((today - variation.sent_on).days, 0)
    return row(
        "variation_waiting",
        variation.id,
        job,
        f"Variation waiting {days_words(waited)}. {money_text(dollars(variation.amount_cents))}.",
    )


def due_this_week(facts: JobFacts) -> list[JobFact]:
    return due_between(facts, facts.today, facts.today + timedelta(days=WEEK_DAYS - 1))


def do_next(facts: JobFacts) -> list[RowOut]:
    """At most 8 rows, one from each list in turn (see the module text)."""
    due = due_this_week(facts)
    soon = {job.id for job in due}
    late = sorted(
        (job for job in open_jobs(facts) if job.late and job.id not in soon),
        key=lambda job: (-job.days_late, job.client_name.lower(), job.id),
    )
    lists = [
        [handover_row(job) for job in due],
        [late_row(job) for job in late],
        [variation_row(job, variation, facts.today) for job, variation in waiting_of(facts)],
    ]
    return in_turn(lists, DO_NEXT_MAX, same=lambda found: found.key)


# --- Who gets the links --------------------------------------------------------------------------


def opens_jobs(link: str | None) -> bool:
    """This address opens the Jobs list or one job."""
    return link is not None and (link == JOBS or link.startswith(f"{JOBS}?"))


def _plain_row(found: RowOut) -> RowOut:
    """A job's row whose name opens nothing: neither the job nor its client's page."""
    if not opens_jobs(found.company.link):
        return found
    company = found.company.model_copy(update={"link": None, "hubspot_id": ""})
    return found.model_copy(update={"company": company})


def _plain_chart(chart: Chart) -> Chart:
    """An Ops chart whose bars open nothing, read without its "Click ..." sentence."""
    if not isinstance(chart, (BarsChart, ProgressChart)) or chart.key not in READ_ONLY_HOW:
        return chart
    bars = [bar.model_copy(update={"link": None}) for bar in chart.bars]
    return chart.model_copy(update={"bars": bars, "how_to_read": READ_ONLY_HOW[chart.key]})


def for_reader(dashboard: DashboardOut, *, opens: bool) -> DashboardOut:
    """The report as this reader gets it. `opens`: they can open Jobs (the `ops.jobs` tick, or
    sign-in is off), so everything stays. Anyone else gets the same numbers with nothing that
    opens Ops (see the module text). It fits the Overview too, which shows the Ops report's
    headline card and first row. A report with no way into Ops comes back as it is."""
    if opens:
        return dashboard
    return dashboard.model_copy(
        update={
            "kpis": [
                found.model_copy(update={"link": None}) if opens_jobs(found.link) else found
                for found in dashboard.kpis
            ],
            "charts": [_plain_chart(chart) for chart in dashboard.charts],
            "do_next": [_plain_row(found) for found in dashboard.do_next],
        }
    )


# --- The answer, the notices, and the whole report ----------------------------------------------


def answer(facts: JobFacts, cards: list[KpiOut], settings: Settings) -> AnswerOut:
    """ "Mostly. 8 of 9 open jobs are on time. 1 is over budget. 2 handovers are due this week." """
    headline, others = cards[0], cards[1:]
    live = len(open_jobs(facts))
    if not live:
        return AnswerOut(verdict=None, line=NO_JOBS_LINE)
    verdict = verdict_of(headline.status, others_amber=any(other.amber for other in others))
    on_time = int(headline.value or 0)
    over = int(cards[1].value or 0)
    due = len(due_this_week(facts))
    days = settings.ops_variation_waiting_days
    old = sum(
        1 for _, variation in waiting_of(facts) if (facts.today - variation.sent_on).days >= days
    )
    return answer_of(
        verdict,
        [
            f"{on_time} of {live} open {plural(live, 'job is', 'jobs are')} on time.",
            f"{over} {plural(over, 'is', 'are')} over budget." if over else "None is over budget.",
            f"{due} {plural(due, 'handover is', 'handovers are')} due this week." if due else None,
            (
                f"{old} {plural(old, 'variation has', 'variations have')} waited {days} days or "
                "more."
                if old
                else None
            ),
        ],
    )


def notices(facts: JobFacts) -> list[str]:
    """What the numbers can't say: the open jobs with no budget yet."""
    unbudgeted = sum(1 for job in open_jobs(facts) if spent_share(job) is None)
    if not unbudgeted:
        return []
    return [
        f"{unbudgeted} open {plural(unbudgeted, 'job has', 'jobs have')} no budget yet, so "
        f"{plural(unbudgeted, 'it', 'they')} can't be over budget and "
        f"{plural(unbudgeted, 'is', 'are')}n't on the budget chart. Add the budget in Ops."
    ]


def build(facts: JobFacts | None, scope: Scope, settings: Settings, now: datetime) -> DashboardOut:
    """The Ops report, counted from the facts as of `now`. Pure: it runs in a thread. `facts` is
    None when no loaded project keeps jobs."""
    known = facts if facts is not None else JobFacts(today=melbourne_day(now))
    cards = [
        on_time_card(known),
        over_budget_card(known),
        variations_card(known, settings),
        handovers_card(known),
    ]
    headline = cards[0]
    return DashboardOut(
        key="ops",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(known, cards, settings),
        status=headline.status,
        status_word=headline.status_word,
        amber=sum(1 for found in cards if found.amber),
        kpis=light(cards),
        charts=[stages_chart(known), progress_chart(known)],
        do_next=do_next(known),
        notices=[NO_READER] if facts is None else notices(known),
        counted_at=now,
    )
