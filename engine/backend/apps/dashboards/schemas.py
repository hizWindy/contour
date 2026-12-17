"""What the Dashboards' routes take and give (PLAN-V30 T3-1, choice 19). Every answer field is
always sent (`OutModel`), so the website reads each answer as complete.

Numbers are exact decimals, sent as strings like "12" or "1500000.00" (money is never a float):
`value`, `target`, `pace`, `change` and each trend point. Each number also comes in words, ready
to show (`value_text`, `target_line`, `change_line` ...), so the website formats nothing.

The Sales pipeline (T4-2) and the Overview (T4-3) only added: two chart kinds (`pace` and
`stages`), four buttons, six row kinds, the `ratio` unit, a row's `deal` and `module`, and a KPI's
`module` and `why`. Core Signal's big moves on the Overview (choice 15) only added the row kind
`big_move` and a company's `link`. The fields added to a model the website already had (`RowOut`,
`KpiOut`, `CompanyRef`) are always sent, and the website's types leave them optional
(`optional_in_types`), so its test data written before still type-checks.

PLAN-V31 T3-2, T4-3 and T4-4 only added a module's headline (`headline_name`,
`headline_value`), a card's value at risk (`risk_value`, `risk_line`), the funnel's `note`, and a
card's nudges (`lit`, `to_go_line`, `target_hit`), in the same way.

PLAN-V35 T2-5 (Claims) only added, in the same way: the module `claims`, the row kind `claim`
with a row's `person_id`, a card's and a bar's `link` (the page of this app that lists what the
number counts), a bar's `previous` and `previous_text` (the same bar one period before), and a
bars chart's `value_label` and `previous_label`.

PLAN-V35 T4-4 (the Ops report) only added: the module `ops`, a KPI's and a bar's `link` (the
list in Ops that the number counts, with the same filter), three row kinds (`handover_due`,
`late_job` and `variation_waiting`), and one chart kind (`progress`: budget used against work
done, for each job). Hand over to Ops now opens the deal's job in Ops, so it has no `reminder`.

PLAN-V35 T5-4 (What changed) only added a dashboard's `note`, in the same way.

PLAN-V38 T7-1 (the Strategy meeting report) only added: the module `strategy` and two row kinds
(`slipped_project` and `late_action`). Its cards', bars' and rows' links open the Strategy
meeting tab, and only for a reader who can open it.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from core.api.models import OutModel, no_default_in_types, optional_in_types

# The built modules (PLAN-V30 choice 2). Claims and Ops joined with PLAN-V35's Parts 2 and 4; Card
# coding joins with its Part 3; the Strategy meeting with PLAN-V38's Part 7.
ModuleKey = Literal["overview", "bd", "sales", "claims", "card_coding", "ops", "strategy"]
# Whole team, or just me (choice 23).
Scope = Literal["team", "me"]
# A KPI's status (choice 4). Amber only for behind and needs_you.
Status = Literal["on_track", "watch", "behind", "needs_you"]
# ratio: Sales' pipeline cover, like "1.2x" (T4-2).
Unit = Literal["count", "percent", "aud", "ratio"]
# The BD funnel's steps (choice 24), in order.
StepKey = Literal["new", "called", "meeting", "pre_read", "deal"]
# What a row's buttons do (choices 24 and 25). The website maps each to a flow it has; nothing is
# sent on its own.
ActionKey = Literal[
    "draft_follow_up",
    "draft_pre_read",
    "open_deal",
    "call_now",
    "set_reminder",
    "draft_nudge",
    "send_proposal",
    "move_date",
    "hand_over",
]
# Why a row is on a list. BD's are about companies; Sales' (from late_deal on) about deals;
# big_move is Core Signal's "Jump on this now" on the Overview (choice 15); claim is a claim to
# approve, on Claims (PLAN-V35 T2-5); card_month is a card statement month that isn't closed, on
# Card coding (T3-5); the last three are the Ops report's, about jobs (T4-4).
RowKind = Literal[
    "call",
    "follow_up",
    "pre_read",
    "meeting",
    "open_deal",
    "late_deal",
    "quiet_deal",
    "proposal",
    "deal_follow_up",
    "won_deal",
    "deal",
    "met",
    "big_move",
    "claim",
    "card_month",
    "handover_due",
    "late_job",
    "variation_waiting",
    "slipped_project",
    "late_action",
]
TaskKind = Literal["call", "email", "todo"]
# The Sales pipeline's open deals, by how far on their stage is (T4-2, `stages.py`).
StageGroup = Literal["early", "proposal", "negotiation", "on_hold"]

STATUS_HELP = (
    "on_track, watch, behind or needs_you. Empty: no status, like a KPI whose target is blank. "
    "Amber only for behind and needs_you"
)


class ModuleOut(OutModel):
    """One module on the switcher, and on Home's Reporting card."""

    # Added in PLAN-V31 T3-2: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("headline_name", "headline_value"),
    )

    key: ModuleKey
    title: str = Field(examples=["BD pipeline"])
    question: str = Field(
        examples=["Are we booking enough first meetings, and where do leads stall?"]
    )
    status: Status | None = Field(description=f"The module's headline KPI's status. {STATUS_HELP}")
    status_word: str | None = Field(
        description="The status in words: On track, Watch, Behind or Needs you", examples=["Behind"]
    )
    amber: int = Field(description="How many of its KPIs are Behind or Needs you", examples=[2])
    starred: bool = Field(description="This person starred it, so it opens first")
    headline_name: str | None = Field(
        description=(
            "Its headline KPI's name, for Home's Reporting card (PLAN-V31 choice 25). On the "
            "Overview: the headline of the module to look at first. Empty: it couldn't be "
            "counted just now, it has no KPI, or it has no such scope"
        ),
        examples=["First meetings booked"],
    )
    headline_value: str | None = Field(
        description=(
            "That KPI's value as its card shows it (its `value_text`), ready to show. Empty "
            "when `headline_name` is"
        ),
        examples=["12"],
    )


class DashboardsOut(OutModel):
    """The modules this person may see, and which opens first."""

    modules: list[ModuleOut] = Field(
        description=(
            "Overview first, then BD pipeline, Sales pipeline and Ops: only the built ones this "
            "person has the tick for. One: no switcher. Two or more: a switcher. None: nothing "
            "is open to this person yet"
        )
    )
    opens: ModuleKey | None = Field(
        description="The module the tab opens on: the star if it is in the list, else the first"
    )
    star: ModuleKey | None = Field(
        description="The module this person starred, while it is in the list. Empty: none"
    )
    can_star: bool = Field(
        description="A star can be kept: someone is signed in. False while sign-in is off"
    )
    scope: Scope = Field(description="The scope the statuses above were worked out for")
    just_me: bool = Field(
        description=(
            "Just me can be used: this person's account is linked to a HubSpot user. Until "
            "Levi says who sees what (TBC, L3), anyone with a module's tick sees both scopes"
        )
    )
    just_me_note: str | None = Field(
        description="Why Just me can't be used, in plain words. Empty when it can"
    )


class TrendPoint(OutModel):
    """One week of a KPI's 8-week trend: its value as it stood at the end of that day."""

    day: date = Field(description="The week's last day, in Melbourne")
    value: Decimal | None = Field(description="Empty: it couldn't be worked out then")


class KpiOut(OutModel):
    """One KPI card (choice 4)."""

    # Added in PLAN-V30 T4-3 (`module`, `why`), PLAN-V31 T4-3 (`risk_value`, `risk_line`) and
    # PLAN-V31 T4-4 (`lit`, `to_go_line`, `target_hit`): the API always sends them, and the
    # website's types leave them optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "module", "why", "risk_value", "risk_line", "lit", "to_go_line", "target_hit", "link"
        ),
    )

    key: str = Field(examples=["first_meetings"])
    name: str = Field(examples=["First meetings booked"])
    meaning: str = Field(
        description="The one line under the name", examples=["First meetings with new leads"]
    )
    period: str | None = Field(
        description="The period it counts, in words. Empty: it is how things stand now",
        examples=["Last 30 days"],
    )
    unit: Unit = Field(description="count, percent (0 to 100) or aud (Australian dollars)")
    value: Decimal | None = Field(description="Empty: there is nothing to count yet")
    value_text: str = Field(examples=["12"])
    target: Decimal | None = Field(description="Where it should be by the period's end")
    target_line: str | None = Field(
        description="The target in words. Empty: no target, so no line",
        examples=["Target 16: 4 a rep, 4 reps"],
    )
    pace: Decimal | None = Field(
        description="Where it should be today, when time matters (like a quarter)"
    )
    pace_line: str | None = Field(examples=["Where we should be today: 10"])
    change: Decimal | None = Field(
        description="The change since the period before. Empty: nothing to compare with"
    )
    change_line: str | None = Field(examples=["Up 2 on the 30 days before"])
    trend: list[TrendPoint] = Field(description="8 weeks, oldest first: the last is today's")
    status: Status | None = Field(description=STATUS_HELP)
    status_word: str | None = Field(examples=["Behind"])
    amber: bool = Field(description="Behind or Needs you")
    note: str | None = Field(
        description="One more line when it matters, like where the calls were counted from"
    )
    headline: bool = Field(description="The KPI the answer line rests on")
    module: ModuleKey | None = Field(
        default=None,
        description=(
            "On the Overview: the module this card is the headline KPI of, to open it. Empty on "
            "the module's own page"
        ),
    )
    why: str | None = Field(
        default=None,
        description=(
            "On the Overview: the module's answer line, its one line of why. Empty on the "
            "module's own page"
        ),
        examples=["Not yet. 12 of 16 first meetings booked. Leads stall after the first call."],
    )
    risk_value: Decimal | None = Field(
        default=None,
        description=(
            "Deals gone quiet only (PLAN-V31 choice 30, TBC): the A$ in open deals that have gone "
            "quiet or are past their close date, each deal once. Empty on every other card, and "
            "while the Sales setting for it is off"
        ),
        examples=["240000.00"],
    )
    risk_line: str | None = Field(
        default=None,
        description=(
            "The card's main line in place of its count, with `value_text` kept beside it. Empty: "
            "no deal is at risk, it isn't Deals gone quiet, or its setting is off"
        ),
        examples=["A$240K at risk in 2 quiet deals"],
    )
    lit: bool = Field(
        default=False,
        description=(
            "PLAN-V31 choice 31: the one number shown in the accent, the KPI furthest behind its "
            "pace or target, as a share of it. At most one on a page (the Overview's too); none "
            "when every KPI with a target is on track, or none has a target. A count with no "
            "target (like Deals gone quiet) is never lit: its Needs you mark shows it. False "
            "when left out"
        ),
        json_schema_extra=no_default_in_types,
    )
    to_go_line: str | None = Field(
        default=None,
        description=(
            "What is left to reach the period's target, for a count or money: '4 to go' or "
            "'A$120K to go'. Empty: no target, the target is hit, or a rate or a ratio (a share "
            "doesn't add up toward its target)"
        ),
        examples=["4 to go"],
    )
    target_hit: bool = Field(
        default=False,
        description=(
            "A count or money has reached the period's target itself, not just its pace, and is "
            "On track: the card says 'Target hit' once, in place of `to_go_line`. False when "
            "left out"
        ),
        json_schema_extra=no_default_in_types,
    )
    link: str | None = Field(
        default=None,
        description=(
            "The page of this app that lists what the number counts, with the same filter, like "
            "Finance's list of claims not paid yet or the Jobs list's late jobs (the Claims and "
            "Ops reports, PLAN-V35 T2-5 and T4-4). A click on the number opens it. Empty: no "
            "list, or it is the Jobs list and this reader can't open it (no Ops tick)"
        ),
        examples=["/finance/approve?status=sent&status=approved"],
    )


class ReminderOut(OutModel):
    """What a reminder (a HubSpot task) would say, for the task card to start from. Nothing is
    sent until the person confirms it there."""

    subject: str = Field(examples=["Follow up with Northwind"])
    due: date = Field(description="The next working day, in Melbourne")
    kind: TaskKind


class ActionOut(OutModel):
    """One button on a row. The first is the main one."""

    action: ActionKey = Field(
        description=(
            "draft_follow_up: an Assistant card for a follow-up (on a deal's row, about the "
            "deal, `deal`). draft_pre_read: the meeting's pre-read (`meeting_id`). open_deal: "
            "the company in HubSpot, to open a deal there. call_now: call prep. set_reminder: a "
            "HubSpot task (`reminder`). draft_nudge: an Assistant card for a nudge about a deal "
            "that has gone quiet or is late. send_proposal: an Assistant card to send the "
            "proposal the client asked for. move_date: the deal's page on the Deals tab, where "
            "its close date can be moved in HubSpot. hand_over: the won deal's job in Ops: "
            "POST /ops/jobs/from-deal/{deal_id} finds it or makes it, then its page opens "
            "(/ops/jobs?job=<id>). Only on a won Sales Pipeline deal, for someone with the Ops "
            "tick who isn't a Viewer. Nothing goes to HubSpot"
        )
    )
    label: str = Field(examples=["Draft a follow-up"])
    reminder: ReminderOut | None = Field(description="Only for set_reminder")


class CompanyRef(OutModel):
    """A HubSpot company, from our copy. On a big move (the Overview's `big_move` row), it may be
    a company not in HubSpot yet, like a lead the Lead Finder found: then `link` opens it."""

    # Added in PLAN-V30 (choice 15): the API always sends it, and the website's types leave it
    # optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("link"),
    )

    hubspot_id: str = Field(
        examples=["301"],
        description="Its HubSpot id. Empty for a company not in HubSpot yet (then `link` is set)",
    )
    name: str = Field(examples=["Northwind"])
    hubspot_url: str | None = Field(description="Its page in HubSpot")
    link: str | None = Field(
        default=None,
        description=(
            "Its own page in Contour when it isn't in HubSpot yet, like /leads/<id> for a lead the "
            "Lead Finder found: the row's name opens it. On the Ops report's rows: the job's own "
            "page, /ops/jobs?job=<id>, for a reader who can open Jobs (anyone else gets no "
            "`link` and no `hubspot_id`: the name opens nothing). Empty for a HubSpot company "
            "on any other row"
        ),
        examples=["/leads/3f2b9c1d-0000-4000-8000-000000000000"],
    )


class DealRef(OutModel):
    """A HubSpot deal, from our copy (the Sales pipeline's rows)."""

    hubspot_deal_id: str = Field(
        examples=["501"], description="Its page on the Deals tab, and Move the date's"
    )
    name: str = Field(examples=["Northwind - Fitout"])
    pipeline: str | None = Field(examples=["Sales Pipeline"])
    stage: str | None = Field(description="HubSpot's stage", examples=["Qualified Deal"])
    amount: Decimal | None = Field(description="A$. Empty: HubSpot has no amount")
    amount_text: str | None = Field(examples=["A$450K"])
    close_date: date | None
    counts: Decimal = Field(
        description=(
            "What it counts toward this quarter's forecast now: its stage's share of its amount "
            "when it is open and due to close by the quarter's end, else 0"
        )
    )
    hubspot_url: str | None = Field(description="Its page in HubSpot")


class RowOut(OutModel):
    """One company or deal on a list (a click list or Do next), with its buttons."""

    # Added in PLAN-V30 T4-2 and T4-3: the API always sends them, and the website's types leave
    # them optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("deal", "module", "person_id"),
    )

    key: str = Field(description="Unique on the page", examples=["follow_up:301"])
    kind: RowKind = Field(
        description=(
            "call: a new lead not called yet. follow_up: called, no meeting since. pre_read: a "
            "first meeting coming with no pre-read sent. meeting: a first meeting coming, its "
            "pre-read sent (nothing to do yet). open_deal: met, no deal yet. The Sales "
            "pipeline's deals: late_deal: open, its close date passed. quiet_deal: open, no "
            "contact for the quiet days. proposal: the client asked for a proposal. "
            "deal_follow_up: a proposal is in, no contact for a week. won_deal: won this "
            "quarter (Hand over to Ops while won in the last 7 days). deal: an open deal with "
            "nothing to do yet. met: a first meeting held, a deal opened since (a bar's click "
            "list on BD; nothing to do). big_move: on the Overview's Needs you today, the newest "
            "big move Core Signal saw at a company I may see in the last 31 days (a headcount "
            "jump, a new senior leader, a new office or a capital raise): Jump on this now. Call "
            "now on a HubSpot company; a company not in HubSpot opens its own page (`link`). The "
            "Ops report's jobs, each opening the job's own page (`company.link`), with no "
            "button: handover_due: an open job's handover is in the next 7 days. late_job: an "
            "open job that is late. variation_waiting: a variation still waits for the client. "
            "card_month: on Card coding, a card statement month that isn't fully exported; "
            "`company` holds its name and, as `link`, Finance's Card coding page on that month. "
            "No button, and only for someone with Finance's Code the card statement tick. The "
            "Strategy meeting report's rows (PLAN-V38 T7-1), each with no button: "
            "slipped_project: a key project whose date moved later since the last meeting "
            "(`company` holds the project's name and, as `link`, its panel on Key projects). "
            "late_action: an action from one of the last 4 meetings, open and past its day "
            "(`company` holds its project's name and, as `link`, everyone's Actions)"
        )
    )
    company: CompanyRef
    owner_id: str | None = Field(description="Its HubSpot owner's id")
    owner: str | None = Field(description="Its HubSpot owner's name", examples=["Jo Sample"])
    line: str = Field(examples=["Called 9 days ago. No meeting since."])
    at: datetime | None = Field(
        description="The moment the line is about: the call, the meeting, or when it came in"
    )
    meeting_id: str | None = Field(description="HubSpot's meeting, for a pre-read")
    contact_id: str | None = Field(description="HubSpot's contact last called, when known")
    deal_id: str | None = Field(description="HubSpot's deal, when the row is about one")
    form_id: str | None = Field(description="The meeting's pre-read draft, when there is one")
    actions: list[ActionOut] = Field(
        description="Its buttons, the main one first. Only the ones this person may use"
    )
    deal: DealRef | None = Field(
        default=None, description="The deal, on the Sales pipeline's rows. Empty on BD's"
    )
    module: ModuleKey | None = Field(
        default=None,
        description=(
            "On the Overview's Needs you today: the module the row comes from, to open it. "
            "Empty on the module's own page"
        ),
    )
    person_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "On a claim's row (Claims, PLAN-V35 T2-5): the account the claim is for. The row's "
            "`company` then holds that person's name and, as `link`, Finance's page for the "
            "claim. Only someone who may approve it gets the row: never its own person. Empty "
            "on every other row"
        ),
    )


class BulkActionOut(OutModel):
    """One button for a whole list, like "Draft all 4"."""

    action: ActionKey
    label: str = Field(examples=["Draft all 4"])
    count: int


class FunnelStep(OutModel):
    """One step of the funnel."""

    key: StepKey
    label: str = Field(examples=["Called"])
    count: int = Field(description="How many of the new leads got this far")
    went_on: Decimal | None = Field(
        description="The share (0 to 100) that got to the next step. Empty for the last step"
    )
    went_on_line: str | None = Field(examples=["40% went on"])
    stopped: int = Field(description="How many stopped here: got this far, and no further")
    biggest_drop: bool = Field(description="The step where most leads stopped")
    rows: list[RowOut] = Field(description="Who stopped here, at most 25, the most urgent first")
    rows_total: int = Field(description="How many stopped here in all")


class FunnelChart(OutModel):
    """A funnel: each step's count, the share that went on, and who stopped there."""

    # Added in PLAN-V31 T4-3: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("note"),
    )

    kind: Literal["funnel"] = "funnel"
    key: str = Field(examples=["funnel"])
    title: str
    how_to_read: str
    steps: list[FunnelStep]
    biggest_drop: StepKey | None = Field(description="Empty when nobody stopped")
    draft_all: BulkActionOut | None = Field(
        description="Draft all for the biggest drop, when its button drafts something"
    )
    note: str | None = Field(
        description=(
            "One line under the funnel (PLAN-V31 choice 30, TBC): the median days from a lead's "
            "first call to its first meeting, over the first meetings of the last 90 days. Empty "
            "with fewer than 5 leads, or while the BD setting for it is off"
        ),
        examples=["9 days from first call to first meeting, the median of the last 90 days."],
    )


class BarOut(OutModel):
    """One bar, and the list behind it."""

    # Added in PLAN-V30 T4-1 (asked by the website): the API always sends them, and the website's
    # types leave them optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "you", "rows", "rows_total", "link", "previous", "previous_text"
        ),
    )

    key: str = Field(
        description="A HubSpot owner's id, a week's last day, a job stage's key, a key projects "
        "section's key, or a key project's id"
    )
    label: str = Field(examples=["Jo Sample"])
    value: Decimal
    value_text: str
    target: Decimal | None
    status: Status | None
    you: bool = Field(
        default=False,
        description=(
            "This person's own bar: the rep their account is linked to in HubSpot, on the whole "
            "team's chart. False on every other bar, and while nobody is signed in"
        ),
        json_schema_extra=no_default_in_types,
    )
    rows: list[RowOut] = Field(
        default_factory=list,
        description=(
            "The click list: the first meetings this bar counts, at most 25, those with no deal "
            "yet first, the oldest first"
        ),
        json_schema_extra=no_default_in_types,
    )
    rows_total: int = Field(
        default=0,
        description=(
            "How many first meetings it counts in all. On Claims' bars: how many claims the bar "
            "counts (it has no click list: `link` opens them)"
        ),
        json_schema_extra=no_default_in_types,
    )
    link: str | None = Field(
        default=None,
        description=(
            "The page of this app that lists what the bar counts, with the same filter, like the "
            "Jobs list at that stage (the Claims and Ops reports, PLAN-V35 T2-5 and T4-4). A "
            "click on the bar opens it, and it has no `rows`. Empty: the bar's own click list, "
            "or none, or it is the Jobs list and this reader can't open it (no Ops tick)"
        ),
        examples=["/finance/approve?status=sent&status=approved&age=8%2B"],
    )
    previous: Decimal | None = Field(
        default=None,
        description=(
            "The same bar one period before, like a category's spend last month beside this "
            "month's (Claims). Empty: the chart compares nothing"
        ),
    )
    previous_text: str | None = Field(default=None, examples=["A$310"])


class BarsChart(OutModel):
    """Bars against a target line. Claims' charts (PLAN-V35 T2-5) have no target line: each bar
    is money, with a `link`, and Spend by category has each bar's value one period before."""

    # Added in PLAN-V35 T2-5: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("value_label", "previous_label"),
    )

    kind: Literal["bars"] = "bars"
    key: str = Field(examples=["first_meetings_by_rep"])
    title: str
    how_to_read: str
    bars: list[BarOut]
    target: Decimal | None = Field(description="Each bar's target. Empty: no line")
    target_line: str | None
    more: int = Field(description="Bars left out, past the first 25")
    value_label: str | None = Field(
        default=None,
        description="What each bar's value is, when the chart compares two, like 'December'",
        examples=["December"],
    )
    previous_label: str | None = Field(
        default=None,
        description="What each bar's `previous` is, like 'November'. Empty: nothing compared",
        examples=["November"],
    )


class PacePoint(OutModel):
    """One day of the quarter so far."""

    day: date
    won: Decimal = Field(description="A$ won from the quarter's first day to this day's end")


class PaceChart(OutModel):
    """The Sales pipeline's main chart (T4-2): the money won so far against the target's pace,
    from the quarter's first day, with a Today line and the forecast to the quarter's end. The
    pace is a straight line from 0 on `starts` to `target` on `ends`; the forecast line goes from
    `won` on `today` to `forecast` on `ends`."""

    kind: Literal["pace"] = "pace"
    key: str = Field(examples=["won_against_pace"])
    title: str
    how_to_read: str
    starts: date = Field(description="The quarter's first day")
    ends: date = Field(description="The quarter's last day")
    today: date = Field(description="Where the Today line goes")
    days_gone: int = Field(description="Whole days gone before today", examples=[62])
    days: int = Field(description="Days in the quarter", examples=[92])
    points: list[PacePoint] = Field(description="Each day from the first to today, in order")
    won: Decimal = Field(description="A$ won so far this quarter")
    won_text: str = Field(examples=["A$900K"])
    target: Decimal | None = Field(description="The quarter's target. Empty: no target line")
    target_line: str | None = Field(examples=["Target A$1.5M by 31 Dec"])
    pace: Decimal | None = Field(description="Where we should be today. Empty with no target")
    pace_line: str | None = Field(examples=["Where we should be today: A$1.01M"])
    forecast: Decimal = Field(
        description="Won so far, plus the weighted open deals due to close by the quarter's end"
    )
    forecast_text: str = Field(examples=["A$1.6M"])
    forecast_line: str = Field(
        examples=["Forecast by 31 Dec: A$1.6M, won plus the weighted open deals due by then"]
    )
    rows: list[RowOut] = Field(
        description="The click list: the deals won this quarter, the newest first, at most 25"
    )
    rows_total: int = Field(description="How many deals were won this quarter in all")


class StageSlice(OutModel):
    """One HubSpot stage inside a bar."""

    pipeline: str | None = Field(examples=["Sales Pipeline"])
    stage: str = Field(examples=["Proposal Submitted - 50%"])
    deals: int
    value: Decimal = Field(description="A$ of its open deals")
    value_text: str


class StageBar(OutModel):
    """One group of stages: its open deals, in dollars, and what they count in the forecast."""

    key: StageGroup
    label: str = Field(examples=["Proposal"])
    weight: Decimal = Field(description="The share of a deal's amount that counts, 0 to 100")
    weight_line: str = Field(examples=["Counts 50% of a deal due by 31 Dec"])
    deals: int = Field(description="How many open deals are at these stages")
    value: Decimal = Field(description="A$ of those deals (one with no amount adds nothing)")
    value_text: str = Field(examples=["A$2.1M"])
    counts: Decimal = Field(
        description="A$ they count in this quarter's forecast: the weight of those due by its end"
    )
    counts_text: str = Field(examples=["A$600K"])
    quiet: int = Field(description="How many of them have gone quiet")
    stages: list[StageSlice] = Field(description="The HubSpot stages in this group, in order")
    rows: list[RowOut] = Field(
        description="The click list: its deals, the quiet ones first, then the biggest, at most 25"
    )
    rows_total: int


class StagesChart(OutModel):
    """The Sales pipeline's side chart (T4-2): open deals by stage, in dollars, and how much each
    counts in the forecast."""

    kind: Literal["stages"] = "stages"
    key: str = Field(examples=["open_by_stage"])
    title: str
    how_to_read: str
    bars: list[StageBar] = Field(
        description="Early stages, Proposal, Negotiation and On hold, always in this order"
    )
    value: Decimal = Field(description="A$ of every open deal")
    value_text: str
    counts: Decimal = Field(description="A$ they count in this quarter's forecast")
    counts_text: str


class ProgressBar(OutModel):
    """One job on the progress chart: the share of its budget spent beside the share of the work
    done."""

    key: str = Field(description="The job's id")
    label: str = Field(description="The job's client", examples=["Northwind"])
    detail: str | None = Field(
        description="The job's site. Empty: none typed",
        examples=["Level 3, 1 Sample Street, Melbourne"],
    )
    spent_share: Decimal = Field(
        description=(
            "Spent as a share of the budget with the approved variations, 0 and up, to one "
            "place: past 100 is over budget"
        ),
        examples=["54.2"],
    )
    spent_text: str = Field(examples=["A$650K of A$1.2M"])
    percent_done: int = Field(description="The share of the work done, 0 to 100")
    gap: Decimal = Field(
        description=(
            "`spent_share` less `percent_done`, in points. Above zero: the money is going "
            "faster than the work"
        ),
        examples=["-5.8"],
    )
    ahead: bool = Field(description="The money is going faster than the work (`gap` above 0)")
    over_budget: bool = Field(description="Spent is more than the budget with variations")
    line: str = Field(
        description="The bar in words, ready to show",
        examples=["54% of the budget spent, 60% of the work done"],
    )
    link: str | None = Field(
        description="The job's own page. Empty for a reader who can't open Jobs (no Ops tick)",
        examples=["/ops/jobs?job=3f2b9c1d"],
    )


class ProgressChart(OutModel):
    """The Ops report's side chart (PLAN-V35 T4-4): budget used against work done, for each open
    job that has a budget. The jobs whose money runs furthest ahead of the work come first."""

    kind: Literal["progress"] = "progress"
    key: str = Field(examples=["budget_against_work"])
    title: str
    how_to_read: str
    bars: list[ProgressBar] = Field(description="At most 25 jobs, the widest gap first")
    more: int = Field(description="Jobs left out, past the first 25")


Chart = Annotated[
    FunnelChart | BarsChart | PaceChart | StagesChart | ProgressChart, Field(discriminator="kind")
]


class AnswerOut(OutModel):
    """Today's answer to the dashboard's question, written by code (choice 4)."""

    verdict: str | None = Field(
        description="Not yet, Probably, Mostly or On track. Empty when there is no target",
        examples=["Not yet"],
    )
    line: str = Field(
        examples=["Not yet. 12 of 16 first meetings booked. Leads stall after the first call."]
    )


class ReportNoteLine(OutModel):
    """One line of a report's note."""

    text: str = Field(examples=["First meetings booked rose from 10 to 12 since last week."])
    module: ModuleKey | None = Field(
        description="On the Overview: the report the line is about, to open it. Empty on a "
        "report's own page"
    )


class ReportNoteAction(OutModel):
    """The note's one thing to do: a button a Do next row of this page already has."""

    action: ActionKey
    label: str = Field(examples=["Draft a follow-up"])
    row_key: str = Field(
        description="The `key` of the Do next row whose button it is: the note's button does "
        "what that row's button does",
        examples=["follow_up:301"],
    )
    module: ModuleKey | None = Field(
        description="On the Overview: the report the row comes from. Empty on its own page"
    )


class ReportNoteOut(OutModel):
    """What changed (PLAN-V35 T5-4): the lines under a report's answer line, written ahead each
    Monday and saved. Reading it never asks Claude."""

    kind: Literal["what_changed"]
    title: str = Field(examples=["What changed"])
    week_start: date = Field(description="The Monday of the week it was written for (Melbourne)")
    lines: list[ReportNoteLine] = Field(
        description="1 to 3 lines: what moved since last week, why, and what to look at. On the "
        "Overview: one line for each report I may see that has a note. Every number in a line "
        "was given by code and checked"
    )
    ai_written: bool = Field(
        description="True: the lines are Claude's, so the page marks them 'Written by AI'. "
        "False: they are code's own count, with no mark"
    )
    reason: str | None = Field(
        description="When the lines are code's own: why, in one plain sentence, like the helper "
        "being switched off. Empty when AI wrote them"
    )
    action: ReportNoteAction | None = Field(
        description="One thing to do: a button one of this page's Do next rows has for me now. "
        "Empty: no row has it for me, or the note suggests none"
    )
    made_at: datetime = Field(description="When the note was written")


class DashboardOut(OutModel):
    """One dashboard: the question, today's answer, the KPIs, the charts and Do next."""

    # Added in PLAN-V35 T5-4: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("note"),
    )

    key: ModuleKey
    title: str
    question: str
    scope: Scope
    scopes: list[Scope] = Field(description="The scopes this module offers")
    answer: AnswerOut
    status: Status | None = Field(description=f"The headline KPI's status. {STATUS_HELP}")
    status_word: str | None
    amber: int = Field(description="How many KPIs are Behind or Needs you")
    kpis: list[KpiOut] = Field(
        description=(
            "Its KPI cards, the headline first. On the Overview: each module's headline KPI, the "
            "module to look at first first, each with its `module` and `why`"
        )
    )
    charts: list[Chart] = Field(
        description=(
            "The main chart first, then the side chart. None on the Overview. The Ops report's "
            "are `bars` (open jobs by stage) and `progress` (budget used against work done)"
        )
    )
    do_next: list[RowOut] = Field(
        description=(
            "At most 8 rows, the most urgent first. On the Overview it is Needs you today: the "
            "most urgent row of each module, with its `module`, then the newest big move Core "
            "Signal saw at a company I may see (`big_move`, no `module`), when there is one"
        )
    )
    notices: list[str] = Field(
        description="Plain sentences about how the numbers were counted, when it matters"
    )
    counted_at: datetime = Field(
        description=(
            "When these numbers were counted. A module is kept for 5 minutes. The Overview's is "
            "the oldest of the modules it gathers, which may each have been kept for 5 minutes "
            "already, so it can be up to 10 minutes back"
        )
    )
    note: ReportNoteOut | None = Field(
        default=None,
        description=(
            "What changed (PLAN-V35 T5-4): this week's lines under the answer line, for the "
            "whole team. Empty: none was written this week, the scope is Just me, or the report "
            "has no note (Claims and Ops). The answer line above it is always code's"
        ),
    )


class StarIn(BaseModel):
    """The module that opens first for me."""

    model_config = ConfigDict(extra="forbid")

    module: ModuleKey | None = Field(
        description="Empty: no star, so the first module opens", examples=["bd"]
    )


class StarOut(OutModel):
    star: ModuleKey | None
    opens: ModuleKey | None
