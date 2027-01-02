"""What a project tells the Dashboards about its own records (PLAN-V30 T3-1, choice 1).

The Dashboards (`apps/dashboards`) count from our HubSpot copy (`core.hubspot_*`), which they read
themselves, and from the records other projects keep in their own tables. A project gives those
through an `AppSpec` hook, `dashboard_facts`, so the Dashboards never import a project, and a
project added later joins with no change to them. This is the same pattern as
`core/company_leads.py`.

Four readers, each optional. Each is called with (session, since, until) and gives the records
in that window, oldest first. The window is `(since, until]`: after `since`, up to and including
`until`, the way the Dashboards count every window (`since < at <= until`, like our HubSpot
copy's calls), so a record on an edge falls in one window only, and a call made at `now` counts:

- `calls`: the calls a rep logged in Contour (`LoggedCall`), by when the call was. Each says which
  HubSpot call it became once that step landed (`hubspot_call_id`). Contour puts a call it sends
  into our HubSpot copy at once, so the Dashboards count that call once, from the copy. A
  meeting's notes logged as a call (Log meeting) say so (`meeting_notes`): they are not a call
  made, and neither is the HubSpot call they became.
- `pre_reads`: the pre-reads for client meetings (`PreRead`), by the meeting's start, and when
  each was sent (none while it is a draft).
- `sent_leads`: the companies the project sent to HubSpot (`SentLead`), by when the send
  finished.
- `claims` (PLAN-V35 T2-5): the claims for Reporting's Claims module (`ClaimFact`). Every claim
  not paid yet (sent or approved), whatever its age, since money that waits is counted however old
  it is; and every other claim that was sent, paid or spent in the window (`(since, until]` by
  its sent time or its paid time, or the day of the spend from `since`'s Melbourne day). Withdrawn
  and deleted claims are left out. A category is its key and its name, which is not private.

Every record holds ids, times, states and amounts only: never a person's name, a note's text,
what a claim was for, a receipt, an email address or a phone number. The Dashboards take names
from our HubSpot copy, and a person's from `core.users`.

One more reader, `jobs` (PLAN-V35 T4-4), is for a project that keeps jobs (Ops). It is called
with (session, now) and gives how the jobs stand today (`JobFacts`): every open job, and the Done
jobs Reporting still counts. Each job comes with what the project's own rules say about it (late,
over budget, its handover day), so Reporting never works those out a second way and its numbers
match the project's own list. A job is the one record here that carries names: its client and
site, and its project manager's name, because a job's client can be typed by hand and so isn't
always in our HubSpot copy. Never an email address, a phone number or a note's text.

One more reader, `card` (PLAN-V35 T3-5), is for the project that codes the card statement
(Finance). It is called with (session, now) and gives how the card lines stand today
(`CardFacts`): each statement month's lines counted by step, with its missing receipts, and the
spend by account for the newest month and the one before. Counts and whole cents only, and an
account's code and name, which are not private: never a line's description, a card holder, a note
or a receipt.

Another reader, with words (PLAN-V35 T5-2): `weekly_reports` gives everyone's weekly reports by
week, for the past weeks under BD pipeline. A weekly report is written to be read by the team, so
this one record carries its writer's name (staff, never a client), code's four numbers and, once
it is sent, the three answers. A report that isn't sent yet has no answers here.
With each week comes the total's change from the week before (PLAN-V41 T3-2): counts only. And when
its reports are due, because one may be there from the Monday on (PLAN-V41 T3-6). And the team's
summary, which AI wrote from the sent reports only (PLAN-V41 T3-7): each of its lines carries the
ids of the reports it comes from. A line may name a client, as the reports do, so it goes to the
people who may read the reports and nobody else.

And one for Leads that worked (PLAN-V35 T5-6, choice 37): `found_leads` gives each lead a project
sent to HubSpot in the window (`(since, until]`, by when its send finished), with what found it:
its source, its sign and its industry, each as the project's own id and the words for it. The
project gives the words, so Reporting never reads another project's rules. A lead nothing found (a
typed name, the watchlist) has a source of its own in words and no sign. Ids, times and those
words only: never a company's name.

And one for the Strategy meeting report (PLAN-V38 T7-1, choice 40): `strategy` is called with
(session, settings, now) and gives how the key projects and their meetings stand today
(`StrategyFacts`): this quarter's total as Key projects totals it, each section's total, each
project on the list with what the project's own rules say about it (its section, the date that
places it, whether that date slipped since the last meeting), and the last 4 meetings that ended,
each with how many of its projects were ready and how many of its actions were done on time. Like
a job, a key project carries names: its deal's and company's, as Key projects shows them, and who
updates it (staff). A late action carries its project's and its owner's names, never its own
words. Never an email address, a phone number or a status update's text.
"""

import uuid
from collections.abc import Awaitable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings


@dataclass(frozen=True)
class LoggedCall:
    """A call a rep logged in Contour."""

    id: str  # the project's own id for it, like a call note's
    made_by: uuid.UUID | None  # the account that logged it; none while sign-in is off
    hubspot_company_id: str | None  # none: a lead not in HubSpot yet, or a call that needs one
    called_at: datetime
    contact_id: str | None  # HubSpot's contact, when the rep picked one
    hubspot_call_id: str | None  # the HubSpot call it became, once that step landed
    meeting_notes: bool = False  # a meeting's notes logged as a call: not a call made


@dataclass(frozen=True)
class PreRead:
    """A pre-read for a client meeting."""

    id: str
    meeting_id: str | None  # HubSpot's meeting; none for a meeting typed in
    hubspot_company_id: str | None  # none for a company not in HubSpot yet
    starts_at: datetime  # the meeting's start
    sent_at: datetime | None  # none while it is drafting, a draft or failed


@dataclass(frozen=True)
class SentLead:
    """A company a project sent to HubSpot."""

    id: str  # the project's own id for it, like the lead's
    hubspot_company_id: str
    sent_at: datetime


@dataclass(frozen=True)
class FoundLead:
    """A lead a project sent to HubSpot, with what found it (PLAN-V35 T5-6)."""

    id: str  # the project's own id for it
    hubspot_company_id: str
    sent_at: datetime  # when its send to HubSpot finished
    source: str  # what brought it in, like "web" or "property_daily"
    source_label: str  # in words, like "Web search" or "Property Daily"
    sign: str | None = None  # the sign it was found by, like "fast_growth"; none: not known
    sign_label: str | None = None  # like "Fast growth"
    industry: str | None = None  # the industry's id, for an industry's search only
    industry_label: str | None = None  # like "Energy transition"


@dataclass(frozen=True)
class ClaimFact:
    """A claim, as Reporting counts it (PLAN-V35 T2-5). Money is whole cents."""

    id: str  # Finance's own id for it
    person_id: uuid.UUID  # the account it is for
    status: str  # sent, approved, paid or sent_back
    spent_on: date  # the day of the spend
    category: str  # the category's key, like "travel"
    category_name: str  # its name, like "Travel and parking"
    amount_cents: int  # what was paid, GST included
    sent_at: datetime  # when it was last sent
    paid_on: date | None  # the pay date, a Melbourne day; none while it isn't paid
    has_receipt: bool


class FactsReader[T](Protocol):
    """(session, since, until): the records after `since`, up to and including `until`, oldest
    first (`(since, until]`, see the module text). It only reads."""

    def __call__(
        self, session: AsyncSession, since: datetime, until: datetime, /
    ) -> Awaitable[Sequence[T]]: ...


@dataclass(frozen=True)
class WaitingVariation:
    """A change to a job that still waits for the client's yes or no."""

    id: str
    amount_cents: int  # below zero: a credit
    sent_on: date


@dataclass(frozen=True)
class JobFact:
    """A job as it stands today, with what its project's own rules say about it."""

    id: str
    client_name: str
    site_address: str
    hubspot_company_id: str | None  # none: the client was typed by hand
    manager_id: uuid.UUID | None  # the project manager's account; none: nobody yet
    manager_name: str | None
    stage: str
    stage_label: str  # the stage in the words on screen
    open: bool  # not Done
    agreed_handover: date | None
    handover_day: date | None  # the day handed over, else expected, else agreed; none: no date
    handed_over_on: date | None  # the day it moved to Done, kept with the stage history
    late: bool  # by the project's rule; an open job only
    days_late: int
    budget_cents: int | None  # with the approved variations; none: no budget yet
    spent_cents: int
    percent_done: int  # 0 to 100
    over_budget: bool  # by the project's rule
    waiting: tuple[WaitingVariation, ...] = ()  # the oldest sent first


@dataclass(frozen=True)
class JobFacts:
    """How a project's jobs stand on `today` (a Melbourne day)."""

    today: date
    # The stages an open job moves through, in order: each one's key and its words on screen.
    stages: tuple[tuple[str, str], ...] = ()
    # Every open job, and each Done job handed over in the last 3 months or with a variation
    # still waiting. Never a deleted one.
    jobs: tuple[JobFact, ...] = ()


class JobsReader(Protocol):
    """(session, now): how the jobs stand today. It only reads."""

    def __call__(self, session: AsyncSession, now: datetime, /) -> Awaitable[JobFacts]: ...


@dataclass(frozen=True)
class CardMonthFact:
    """A statement month's card lines, counted (PLAN-V35 T3-5)."""

    month: date  # the statement month, as its first day
    lines: int
    to_code: int
    coded: int  # coded and not exported yet: ready to export
    exported: int
    missing_receipts: int  # spends with no receipt attached; a refund needs none


@dataclass(frozen=True)
class CardSpendFact:
    """What a statement month's coded lines add up to for one account: spends less refunds."""

    month: date
    account_code: str
    account_name: str
    amount_cents: int
    lines: int


@dataclass(frozen=True)
class CardFacts:
    """How the card lines stand on `today` (a Melbourne day)."""

    today: date
    # The newest month with a statement, the month before it when it has one, and every older
    # month that still has a line not exported. The newest first.
    months: tuple[CardMonthFact, ...] = ()
    # By account, for the newest month and the calendar month before it: lines with an account
    # (Coded or Exported) only.
    spend: tuple[CardSpendFact, ...] = ()


class CardReader(Protocol):
    """(session, now): how the card lines stand today. It only reads."""

    def __call__(self, session: AsyncSession, now: datetime, /) -> Awaitable[CardFacts]: ...


@dataclass(frozen=True)
class WeeklyAnswer:
    """One answer of a sent weekly report."""

    key: str  # wins, help or focus
    question: str
    text: str


@dataclass(frozen=True)
class WeeklyReportRecord:
    """One person's weekly report for one week (see the module text)."""

    id: str
    person: str  # the writer's own name
    week_start: date  # the week's Monday, Melbourne time
    sent_at: datetime | None  # none: not sent yet
    calls: int
    first_meetings: int
    pre_reads_sent: int
    deals_moved: int
    answers: tuple[WeeklyAnswer, ...] = ()  # empty until it is sent


@dataclass(frozen=True)
class WeeklyTeamChange:
    """A week's total against the week before, of the people with a report that week (PLAN-V41
    T3-2): 8 is 8 more, and -3 is 3 fewer. Counts only, and nobody is named."""

    calls: int
    first_meetings: int
    pre_reads_sent: int
    until: datetime | None  # both weeks up to this moment of theirs. None: two whole weeks


@dataclass(frozen=True)
class WeeklySummaryLine:
    """One line of the team's summary, and where it comes from."""

    text: str
    reports: tuple[str, ...]  # the ids of the sent reports that say it: one or more


@dataclass(frozen=True)
class WeeklyTeamSummary:
    """What AI wrote about a week from the reports people sent (PLAN-V41 T3-7)."""

    wins: tuple[WeeklySummaryLine, ...]
    help: tuple[WeeklySummaryLine, ...]  # where people need help
    focus: tuple[WeeklySummaryLine, ...]  # for the week that follows
    from_reports: int  # how many sent reports it read
    of_reports: int  # how many people were due one
    written_at: datetime | None  # none: nothing is written yet
    writing: bool  # it is being written now: the lines are the ones from before
    note: str | None  # one plain line: why there is none, or why it isn't up to date


@dataclass(frozen=True)
class WeeklyReportWeeks:
    """A page of weeks that have a weekly report, the newest first."""

    weeks: Sequence[date]  # this page's weeks, by their Monday
    reports: Sequence[WeeklyReportRecord]  # every report of those weeks: by week, then by name
    total: int  # how many weeks have a report
    changes: Mapping[date, WeeklyTeamChange] = field(default_factory=dict)  # by week, when fair
    due: Mapping[date, datetime] = field(default_factory=dict)  # by week: when its reports are due
    # By week, when it has one. Empty while the helper that writes them is switched off.
    summaries: Mapping[date, WeeklyTeamSummary] = field(default_factory=dict)


class WeeklyReportsReader(Protocol):
    """(session, now, limit, offset): the weeks with a report up to this week, the newest first,
    `limit` weeks from `offset`. It only reads."""

    def __call__(
        self, session: AsyncSession, now: datetime, limit: int, offset: int, /
    ) -> Awaitable[WeeklyReportWeeks]: ...


@dataclass(frozen=True)
class KeyProjectFact:
    """A project on the Key projects list now, with what its project's own rules say about it
    (PLAN-V38 T7-1)."""

    id: str  # the project's own id
    deal_name: str
    company_name: str | None
    section: str  # bd_now, bd_next, bd_focus, cr_now or cr_next
    amount_cents: int | None  # none: no value, or one that can't be read
    date_on: date | None  # the date that places it: BD's strategy date, else the close date
    slipped_from: date | None  # that date on the last meeting's list, when it is later now
    left_quarter: bool  # it was in this quarter on the last meeting's list, and isn't now
    owner_name: str | None  # who to ask: the BD rep, or for CR the Client relations rep


@dataclass(frozen=True)
class KeySectionFact:
    """A section of the list now, with its total: the sum of its projects."""

    key: str  # bd_now, bd_next, bd_focus, cr_now or cr_next
    name: str  # its words on screen, like "To contract this quarter"
    count: int
    total_cents: int
    no_value: int  # projects with no value, left out of the total


@dataclass(frozen=True)
class StrategyMeetingFact:
    """A strategy meeting that ended: its copy of the list, and the actions agreed at it."""

    id: str
    meeting_on: date
    projects: int  # on its copy of the list
    ready: int  # of those, the ones ready when it started
    actions_judged: int  # done, or open and past their day (the Actions page's own rule)
    actions_on_time: int  # of those, done by their day


@dataclass(frozen=True)
class LateActionFact:
    """An action agreed at one of those meetings, open and past its day."""

    id: str
    meeting_on: date
    due_on: date
    deal_name: str | None  # its project's, when it has one
    company_name: str | None
    owner_name: str | None


@dataclass(frozen=True)
class StrategyFacts:
    """How the key projects and their meetings stand on `today` (a Melbourne day)."""

    today: date
    quarter_words: str  # this quarter by its months, like "Oct to Dec 2026"
    quarter_count: int  # this quarter's projects, BD and Client relations together
    quarter_cents: int  # their total, as Key projects totals it
    quarter_no_value: int  # of those, the ones with no value, left out of the total
    quarter_change_cents: int | None  # since the last meeting; none: none yet, or another quarter
    sections: tuple[KeySectionFact, ...] = ()  # in the list's order
    projects: tuple[KeyProjectFact, ...] = ()
    meetings: tuple[StrategyMeetingFact, ...] = ()  # the last 4 that ended, the newest first
    late_actions: tuple[LateActionFact, ...] = ()  # from those meetings, the latest first


class StrategyReader(Protocol):
    """(session, settings, now): how the key projects and their meetings stand today. It only
    reads, and asks neither AI nor HubSpot."""

    def __call__(
        self, session: AsyncSession, settings: Settings, now: datetime, /
    ) -> Awaitable[StrategyFacts]: ...


@dataclass(frozen=True)
class DashboardFacts:
    """The hook (see the module text). `app` is the project that gives these records."""

    app: str
    calls: FactsReader[LoggedCall] | None = None
    pre_reads: FactsReader[PreRead] | None = None
    sent_leads: FactsReader[SentLead] | None = None
    jobs: JobsReader | None = None
    claims: FactsReader[ClaimFact] | None = None
    card: CardReader | None = None  # PLAN-V35 T3-5
    weekly_reports: WeeklyReportsReader | None = None  # PLAN-V35 T5-2
    found_leads: FactsReader[FoundLead] | None = None  # PLAN-V35 T5-6
    strategy: StrategyReader | None = None  # PLAN-V38 T7-1
