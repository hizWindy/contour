"""What a project tells the Dashboards about its own records (PLAN-V30 T3-1, choice 1).

The Dashboards (`apps/dashboards`) count from our HubSpot copy (`core.hubspot_*`), which they read
themselves, and from the records other projects keep in their own tables. A project gives those
through an `AppSpec` hook, `dashboard_facts`, so the Dashboards never import a project, and a
project added later joins with no change to them. This is the same pattern as
`core/company_leads.py`.

Three readers, each optional. Each is called with (session, since, until) and gives the records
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

Every record holds ids, times and states only: never a name, a note's text, an email address or
a phone number. The Dashboards take names from our HubSpot copy.

One more reader, with words (PLAN-V35 T5-2): `weekly_reports` gives everyone's weekly reports by
week, for the past weeks under BD pipeline. A weekly report is written to be read by the team, so
this one record carries its writer's name (staff, never a client), code's four numbers and, once
it is sent, the three answers. A report that isn't sent yet has no answers here.
"""

import uuid
from collections.abc import Awaitable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession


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


class FactsReader[T](Protocol):
    """(session, since, until): the records after `since`, up to and including `until`, oldest
    first (`(since, until]`, see the module text). It only reads."""

    def __call__(
        self, session: AsyncSession, since: datetime, until: datetime, /
    ) -> Awaitable[Sequence[T]]: ...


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
class WeeklyReportWeeks:
    """A page of weeks that have a weekly report, the newest first."""

    weeks: Sequence[date]  # this page's weeks, by their Monday
    reports: Sequence[WeeklyReportRecord]  # every report of those weeks: by week, then by name
    total: int  # how many weeks have a report


class WeeklyReportsReader(Protocol):
    """(session, now, limit, offset): the weeks with a report up to this week, the newest first,
    `limit` weeks from `offset`. It only reads."""

    def __call__(
        self, session: AsyncSession, now: datetime, limit: int, offset: int, /
    ) -> Awaitable[WeeklyReportWeeks]: ...


@dataclass(frozen=True)
class DashboardFacts:
    """The hook (see the module text). `app` is the project that gives these records."""

    app: str
    calls: FactsReader[LoggedCall] | None = None
    pre_reads: FactsReader[PreRead] | None = None
    sent_leads: FactsReader[SentLead] | None = None
    weekly_reports: WeeklyReportsReader | None = None  # PLAN-V35 T5-2
