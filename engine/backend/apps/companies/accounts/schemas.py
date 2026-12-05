"""What My accounts' routes answer (PLAN-V29 T4-1, for T4-2's screens)."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import ConfigDict, Field

from apps.companies.assistant_schemas import TodayContext
from apps.companies.schemas import Out
from core.api.models import no_default_in_types, optional_in_types

AccountReasonKind = Literal["lease_end", "report_sign", "growth", "leader", "merger", "office"]
AccountScanStatus = Literal["running", "done", "stopped", "failed"]
AccountNewsState = Literal["checked", "names_off", "cap", "daily_limit", "claude_off"]


class AccountReason(Out):
    """One reason a company is worth a call."""

    kind: AccountReasonKind = Field(
        description="lease_end: the property tools' lease end, 1 to 3 years away. report_sign: a "
        "sign in the company's fresh research report. growth, leader, merger, office: the news "
        "check's growth sign, new top leader, merger or office news, from the last 30 days. A "
        "growth reason whose source is Core Signal is its saved numbers (PLAN-V30): read in the "
        "last 92 days, they met the rules' growth marks"
    )
    text: str = Field(
        description="The reason in plain words",
        examples=["Property Daily: the lease ends March 2028."],
    )
    day: date | None = Field(
        description="When it happened, or when the record says so. None: no day"
    )
    source: str = Field(
        description="Where it is from: Property Daily, Arealytics, Research, Core Signal, or the "
        "news page's site",
        examples=["news.example.com"],
    )
    url: str | None = Field(
        description="Its page: the news page, the tool's record, the sign's page, or "
        "/research/<id> for a report's sign without a page of its own"
    )
    jump: bool = Field(description="This reason makes the company Jump on this now")


class AccountPickOut(Out):
    """One company worth a call this month."""

    # Added in PLAN-V33 T4-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("context"))

    rank: int = Field(description="1 is the most worth a call", examples=[1])
    hubspot_id: str = Field(description="The HubSpot company: its key on the Companies page")
    company: str = Field(
        description="Its name in our HubSpot copy now, or as it was at the scan if it has left"
    )
    city: str | None
    domain: str | None
    staff: int | None = Field(description="HubSpot's number of employees")
    last_activity: date | None = Field(
        description="The newest of HubSpot's last activity and last contacted, Melbourne time"
    )
    score: int = Field(description="Its score: the best reason's points, and a little more")
    jump: bool = Field(
        description="Jump on this now: a new top leader, or a strong growth sign or merger, "
        "from the last 14 days. These come first"
    )
    reasons: list[AccountReason] = Field(
        description="Why it is worth a call: Jump first, then the strongest"
    )
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its context for Today's Next up, as Today's items have it: "
        "when anyone last talked to it, its newest call's note on one line (email addresses and "
        "phone numbers left out), and its active deal, mine first. One read for the whole page. "
        "null: the company has left our HubSpot copy, or the context couldn't be read",
        json_schema_extra=no_default_in_types,
    )


class AccountScanOut(Out):
    """The month's scan, as the list says it."""

    id: uuid.UUID
    month: date = Field(description="The month's first day")
    status: AccountScanStatus = Field(
        description="running, done, stopped (the backend stopped; its next start carries on) or "
        "failed"
    )
    news: AccountNewsState | None = Field(
        description="How far its news checks got: checked (it went through every company it "
        "meant to; one Claude couldn't answer waits for the next start), names_off (none: HubSpot "
        "names may not go to Claude), cap (stopped at the month's limit), daily_limit, or "
        "claude_off. None while it runs"
    )
    words: str | None = Field(
        description="What the list should say about it, in plain words, when anything: why the "
        "news was not checked, why the scan stopped, or that some companies' news couldn't be "
        "read (their answer didn't fit, twice), so the next start asks again"
    )
    finished_at: datetime | None = Field(description="When it ended. None while it runs")


class AccountPicksPage(Out):
    """My companies most worth a call this month, best first."""

    month: date | None = Field(description="The month the list is for. None: no list yet")
    scan: AccountScanOut | None = Field(description="That month's scan")
    scan_on: bool = Field(description="The monthly scan is switched on")
    next_scan_on: date | None = Field(
        description="When the next scan runs, Melbourne time. None while the scan is off"
    )
    total: int = Field(description="How many picks the month has")
    items: list[AccountPickOut]
    empty_reason: str | None = Field(
        description="Why there are none, in plain words: no sign-in, no HubSpot user, the scan "
        "is off or hasn't run yet, it is running, or no company showed a change"
    )
