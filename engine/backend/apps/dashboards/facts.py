"""The facts a dashboard counts from, as plain data (PLAN-V30 T3-2, T4-1, T4-2). No database here.

`store.py` reads them from our HubSpot copy and `gather.py` adds what other projects give through
core's hook. Then the counting (`metrics.py`, `bd.py`) is pure code: the same facts always give
the same numbers, and the tests give fixed sample facts.

- **Calls** are HubSpot's (our copy) and Contour's own call logs, each counted once: a call
  Contour sent to HubSpot is in our copy at once, so its call log is left out (`gather.py`).
- **Who**: whose numbers these are. The whole team is the BD reps (the owners in HubSpot's BD
  team, by its name in Admin settings, TBC). When that team isn't set or isn't found, it is
  everyone, and the reps are the owners who made a call or booked a meeting in the last 30 days.
  "Just me" is the person's own HubSpot owner (PLAN-V23's link).
- **A lead** (for BD) is a company with no deal opened before the day in question: a customer's
  catch-up is not a first meeting, and a company with a deal is Sales' work.
- **A first meeting** is a company's first meeting in our copy that wasn't cancelled. Our copy
  keeps meetings from 90 days back, so a company last met before that counts again (TBC, T4-4).
- **Booked by a day**: our copy doesn't keep when a meeting was booked, only when it is. So a
  meeting counts as booked by a day when it starts no later than `BOOKED_AHEAD` (60 days, our
  copy's own reach) after it. Today that is every meeting we have; an older week of a trend may
  count a meeting booked after it (TBC).

**The Sales pipeline** (T4-2) counts the deals of the Sales and Whales Pipelines (`SalesDeal`,
`stages.py` says how each stage counts):
- **Its whole team** is every owner's deals: HubSpot has no Sales team set for it (TBC with Levi,
  L3). "Just me" is the person's own deals.
- **The day a deal was won or lost** is its close date, as HubSpot's own reports count it, else
  the day it entered its stage (TBC, T4-4). A won deal with neither falls in no quarter: the
  facts keep it, so the notices and the laptop's check can count it.
- **Due this quarter**: an open deal whose close date is by the quarter's last day, a passed one
  too. Only those count toward the quarter's forecast and its pipeline cover; one with no close
  date doesn't (TBC with Levi, L2).
- **Quiet**: an open deal whose company nobody has talked to for `today_quiet_days` (14) days or
  more, or ever, counted as Today and the Deals tab count it: the newest of the deal's last
  contacted, and its company's last contacted and last activity (`store.py`).
- **Only today is known** for pipeline cover and quiet deals: our copy keeps a deal's stage and
  last contact as they are now, not as they were, so their older trend points are empty.
"""

import bisect
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal, Protocol

from apps.dashboards.quarters import quarter_end
from apps.dashboards.stages import OPEN_BUCKETS, Bucket, proposal_requested, weight_of
from apps.dashboards.words import melbourne_day
from core.config import Settings

Source = Literal["hubspot", "contour"]
Basis = Literal["team", "everyone", "me"]
LeadVia = Literal["hubspot", "lead_finder"]

BOOKED_AHEAD: Final = timedelta(days=60)
ACTIVE_DAYS: Final = 30  # an owner with a call or a meeting in this many days counts as a rep


@dataclass(frozen=True)
class Call:
    """One call, HubSpot's or Contour's, counted once."""

    key: str  # "hubspot:<id>" or "contour:<id>"
    company_id: str | None
    owner_id: str | None  # who made it, as a HubSpot owner (a call log: its maker's link)
    at: datetime
    contact_id: str | None
    source: Source


@dataclass(frozen=True)
class Meeting:
    """One HubSpot meeting from our copy."""

    id: str
    company_id: str | None
    owner_id: str | None
    starts_at: datetime
    cancelled: bool


@dataclass(frozen=True)
class Company:
    """A HubSpot company from our copy: what a row shows."""

    id: str
    name: str
    owner_id: str | None
    hubspot_url: str | None


@dataclass(frozen=True)
class NewLead:
    """A company that became a lead: it entered HubSpot with an owner, or the Lead Finder sent it
    there (TBC, T4-4 checks this on real data)."""

    company_id: str
    since: datetime
    via: LeadVia


@dataclass(frozen=True)
class PreReadFact:
    """A pre-read for a meeting."""

    form_id: str
    meeting_id: str | None
    company_id: str | None
    sent_at: datetime | None


@dataclass(frozen=True)
class Deal:
    """A HubSpot deal: its company and the day it was opened."""

    id: str
    company_id: str
    opened: date | None


class Named(Protocol):
    """Facts that can name a row's company and owner: the BD's and the Sales'."""

    @property
    def companies(self) -> Mapping[str, Company]: ...

    @property
    def owner_names(self) -> Mapping[str, str]: ...


@dataclass(frozen=True)
class BdFacts:
    """Everything the BD pipeline counts from, as of `now`."""

    now: datetime
    calls: tuple[Call, ...] = ()
    meetings: tuple[Meeting, ...] = ()
    companies: Mapping[str, Company] = field(default_factory=dict)
    new_leads: tuple[NewLead, ...] = ()
    pre_reads: tuple[PreReadFact, ...] = ()
    deals: tuple[Deal, ...] = ()
    owner_names: Mapping[str, str] = field(default_factory=dict)
    # The BD team: its name as set (None: not set), and its owners when HubSpot has it.
    team_name: str | None = None
    team_owners: frozenset[str] | None = None
    # Our HubSpot copy has no call of its own in the last 30 days (only Contour's, or none): the
    # contacts scope may be missing (PLAN-V29), so "Calls made" says it counts Contour's only.
    calls_thin: bool = False


@dataclass(frozen=True)
class Who:
    """Whose numbers: the whole team (the BD reps, or everyone) or one person."""

    basis: Basis
    owners: frozenset[str] | None  # None: everyone
    reps: int  # how many reps a per-rep target counts

    def has(self, owner_id: str | None) -> bool:
        """This owner's calls and meetings count here."""
        return self.owners is None or (owner_id is not None and owner_id in self.owners)


def active_owners(facts: BdFacts) -> frozenset[str]:
    """The owners who made a call or owned a meeting in the last 30 days (up to now)."""
    since = facts.now - timedelta(days=ACTIVE_DAYS)
    found = {c.owner_id for c in facts.calls if since < c.at <= facts.now}
    found |= {
        m.owner_id for m in facts.meetings if not m.cancelled and since < m.starts_at <= facts.now
    }
    return frozenset(owner for owner in found if owner)


def team_who(facts: BdFacts) -> Who:
    """The whole team: the BD team's owners when HubSpot has the team, else everyone, with the
    active owners as the reps."""
    if facts.team_owners:
        return Who("team", facts.team_owners, len(facts.team_owners))
    return Who("everyone", None, len(active_owners(facts)))


def me_who(owner_id: str) -> Who:
    return Who("me", frozenset({owner_id}), 1)


def whole_team() -> Who:
    """The Sales pipeline's whole team: every owner's deals (see the module text)."""
    return Who("team", None, 0)


class BdIndex:
    """The facts sorted and grouped once, so each count is quick at any day of the trend."""

    def __init__(self, facts: BdFacts) -> None:
        self.facts = facts
        self.now = facts.now
        self.calls = sorted(facts.calls, key=lambda call: (call.at, call.key))
        self.call_times = [call.at for call in self.calls]
        self.calls_by_company: dict[str, list[Call]] = defaultdict(list)
        for call in self.calls:
            if call.company_id:
                self.calls_by_company[call.company_id].append(call)
        self._call_times = {
            company: [call.at for call in calls] for company, calls in self.calls_by_company.items()
        }
        held = sorted(
            (m for m in facts.meetings if not m.cancelled),
            key=lambda meeting: (meeting.starts_at, meeting.id),
        )
        self.meetings_by_company: dict[str, list[Meeting]] = defaultdict(list)
        for meeting in held:
            if meeting.company_id:
                self.meetings_by_company[meeting.company_id].append(meeting)
        self._meeting_times = {
            company: [m.starts_at for m in meetings]
            for company, meetings in self.meetings_by_company.items()
        }
        # Each company's first meeting in our copy: the only one that can be a first meeting.
        self.first_meetings = sorted(
            (meetings[0] for meetings in self.meetings_by_company.values()),
            key=lambda meeting: (meeting.starts_at, meeting.id),
        )
        self.deals_by_company: dict[str, list[Deal]] = defaultdict(list)
        for deal in facts.deals:
            self.deals_by_company[deal.company_id].append(deal)
        self.first_deal_day: dict[str, date] = {}
        for company, deals in self.deals_by_company.items():
            days = [deal.opened for deal in deals if deal.opened is not None]
            if days:
                self.first_deal_day[company] = min(days)
        self.pre_reads_by_meeting: dict[str, list[PreReadFact]] = defaultdict(list)
        self.pre_reads_by_company: dict[str, list[PreReadFact]] = defaultdict(list)
        for form in facts.pre_reads:
            if form.meeting_id:
                self.pre_reads_by_meeting[form.meeting_id].append(form)
            if form.company_id:
                self.pre_reads_by_company[form.company_id].append(form)

    # --- What a company had by a moment ---------------------------------------------------

    def is_lead(self, company_id: str, day: date) -> bool:
        """No deal was opened with it before that day."""
        first = self.first_deal_day.get(company_id)
        return first is None or first >= day

    def deal_by(self, company_id: str, day: date) -> bool:
        """A deal was opened with it on or before that day."""
        first = self.first_deal_day.get(company_id)
        return first is not None and first <= day

    def deal_since(self, company_id: str, day: date) -> Deal | None:
        """The first deal opened with it on or after that day, if any."""
        found = [
            deal
            for deal in self.deals_by_company.get(company_id, ())
            if deal.opened is not None and deal.opened >= day
        ]
        return min(found, key=lambda deal: (deal.opened or day, deal.id)) if found else None

    def met_before(self, company_id: str, moment: datetime) -> bool:
        """It had a meeting (not cancelled) that started before `moment`."""
        times = self._meeting_times.get(company_id)
        return times is not None and bool(times) and times[0] < moment

    def meeting_after(self, company_id: str, moment: datetime, as_of: datetime) -> Meeting | None:
        """Its first meeting starting at or after `moment`, booked by `as_of` (see the module
        text), or None."""
        times = self._meeting_times.get(company_id)
        if not times:
            return None
        place = bisect.bisect_left(times, moment)
        if place >= len(times):
            return None
        meeting = self.meetings_by_company[company_id][place]
        return meeting if meeting.starts_at <= as_of + BOOKED_AHEAD else None

    def last_call(self, company_id: str, as_of: datetime) -> Call | None:
        """Its last call made by `as_of`, by anyone."""
        times = self._call_times.get(company_id)
        if not times:
            return None
        place = bisect.bisect_right(times, as_of)
        return self.calls_by_company[company_id][place - 1] if place else None

    def first_call_since(self, company_id: str, moment: datetime, as_of: datetime) -> Call | None:
        """Its first call made at or after `moment`, by `as_of`."""
        times = self._call_times.get(company_id)
        if not times:
            return None
        place = bisect.bisect_left(times, moment)
        if place >= len(times) or times[place] > as_of:
            return None
        return self.calls_by_company[company_id][place]

    def sent_pre_read(self, meeting: Meeting, as_of: datetime) -> PreReadFact | None:
        """The meeting's pre-read, sent by `as_of`."""
        for form in self.pre_reads_by_meeting.get(meeting.id, ()):
            if form.sent_at is not None and form.sent_at <= as_of:
                return form
        return None

    def draft_pre_read(self, meeting: Meeting) -> PreReadFact | None:
        """The meeting's pre-read that wasn't sent yet, if there is one."""
        for form in self.pre_reads_by_meeting.get(meeting.id, ()):
            if form.sent_at is None:
                return form
        return None

    def company_pre_read_since(self, company_id: str, moment: datetime) -> PreReadFact | None:
        """A pre-read for the company sent at or after `moment`, for any of its meetings (one
        typed in too)."""
        sent = [
            form
            for form in self.pre_reads_by_company.get(company_id, ())
            if form.sent_at is not None and moment <= form.sent_at <= self.now
        ]
        return min(sent, key=lambda form: (form.sent_at or moment, form.form_id)) if sent else None


# --- The Sales pipeline's facts (T4-2) ---------------------------------------------------------

CENT: Final = Decimal("0.01")


@dataclass(frozen=True)
class SalesDeal:
    """A deal in the Sales or Whales Pipeline, from our copy."""

    id: str
    name: str
    company_id: str
    pipeline: str | None
    stage: str | None
    stage_order: int | None  # its place in its pipeline, while our copy knows the stage
    bucket: Bucket
    amount: Decimal | None
    close_date: date | None
    created: date | None
    stage_entered: datetime | None
    owner_id: str | None
    last_contact: date | None  # the newest of the deal's and its company's last contact
    hubspot_url: str | None

    @property
    def is_open(self) -> bool:
        return self.bucket in OPEN_BUCKETS

    @property
    def closed_on(self) -> date | None:
        """The day it was won or lost (see the module text), or None when neither is known."""
        if self.close_date is not None:
            return self.close_date
        return melbourne_day(self.stage_entered) if self.stage_entered is not None else None


@dataclass(frozen=True)
class SalesFacts:
    """Everything the Sales pipeline counts from, as of `now`."""

    now: datetime
    deals: tuple[SalesDeal, ...] = ()
    companies: Mapping[str, Company] = field(default_factory=dict)
    owner_names: Mapping[str, str] = field(default_factory=dict)
    # Our copy knows the pipelines' stages (a sync saved them). Without them no deal is open.
    stages_known: bool = True


@dataclass(frozen=True)
class BigMove:
    """The newest big move Core Signal saw at a company this person may see (PLAN-V30 choice 15):
    "Jump on this now", for the Overview's Needs you today. Read free from our own table
    (`core/coresignal/changes.py`), never from Core Signal."""

    id: int  # the change's own id
    found_at: datetime  # when the tracking read it, or the change alert came
    words: str  # its most telling move, like "Jump on this now: a new COO"
    name: str  # the company's name: our HubSpot copy's, else its project's
    hubspot_id: str | None = None  # None: a company not in HubSpot yet, like a lead
    hubspot_url: str | None = None
    owner_id: str | None = None  # its HubSpot owner
    owner: str | None = None
    link: str | None = None  # its page in Contour when it isn't in HubSpot, like /leads/<id>


def amount_of(deals: Iterable[SalesDeal]) -> Decimal:
    """Their amounts added up; a deal with no amount adds nothing."""
    return sum((deal.amount for deal in deals if deal.amount is not None), Decimal(0))


class SalesIndex:
    """The Sales facts sorted once, with the settings they are counted by: the forecast's
    weights, the quarter's target and the quiet days."""

    def __init__(self, facts: SalesFacts, settings: Settings) -> None:
        self.facts = facts
        self.now = facts.now
        self.today = melbourne_day(facts.now)
        self.quarter_end = quarter_end(self.today)
        self.quiet_days = settings.today_quiet_days
        self.target = settings.sales_target_quarter_aud
        self.weights: dict[str, Decimal] = {
            bucket: weight_of(bucket, settings) for bucket in OPEN_BUCKETS
        }
        self.by_id = {deal.id: deal for deal in facts.deals}
        self.open = [deal for deal in facts.deals if deal.is_open]
        closed = [
            (day, deal)
            for deal in facts.deals
            if deal.bucket in ("won", "lost") and (day := deal.closed_on) is not None
        ]
        closed.sort(key=lambda pair: (pair[0], pair[1].id))
        self.closed = [deal for _, deal in closed]
        self.closed_days = [day for day, _ in closed]

    def closed_between(
        self, bucket: Literal["won", "lost"], who: "Who", first: date, last: date
    ) -> list[SalesDeal]:
        """Its won (or lost) deals of someone counted here, from day `first` to day `last`, both
        kept, the oldest first."""
        start = bisect.bisect_left(self.closed_days, first)
        end = bisect.bisect_right(self.closed_days, last)
        return [
            deal
            for deal in self.closed[start:end]
            if deal.bucket == bucket and who.has(deal.owner_id)
        ]

    def open_for(self, who: "Who") -> list[SalesDeal]:
        return [deal for deal in self.open if who.has(deal.owner_id)]

    def weight(self, deal: SalesDeal) -> Decimal:
        """The share of its amount that counts toward the forecast, 0 to 100."""
        return self.weights.get(deal.bucket, Decimal(0))

    def due(self, deal: SalesDeal) -> bool:
        """Open and due to close by the quarter's end, a passed close date too."""
        return deal.is_open and deal.close_date is not None and deal.close_date <= self.quarter_end

    def counts(self, deal: SalesDeal) -> Decimal:
        """What it counts toward this quarter's forecast: its stage's share of its amount, when it
        is due by the quarter's end. Else nothing."""
        if not self.due(deal) or deal.amount is None:
            return Decimal(0)
        return (deal.amount * self.weight(deal) / 100).quantize(CENT, rounding=ROUND_HALF_UP)

    def quiet_for(self, deal: SalesDeal) -> int | None:
        """Whole days since anyone last talked to its company; None: never, on record."""
        if deal.last_contact is None:
            return None
        return (self.today - deal.last_contact).days

    def is_quiet(self, deal: SalesDeal) -> bool:
        """Open, with no contact for the quiet days or more, or ever (as Today counts it)."""
        if not deal.is_open:
            return False
        days = self.quiet_for(deal)
        return days is None or days >= self.quiet_days

    def is_late(self, deal: SalesDeal) -> bool:
        """Open, and its close date has passed."""
        return deal.is_open and deal.close_date is not None and deal.close_date < self.today

    def wants_proposal(self, deal: SalesDeal) -> bool:
        """Open, at a stage where the client asked for a proposal."""
        return deal.is_open and proposal_requested(deal.stage)
