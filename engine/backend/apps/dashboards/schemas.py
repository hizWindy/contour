"""What the Dashboards' routes take and give (PLAN-V30 T3-1, choice 19). Every answer field is
always sent (`OutModel`), so the website reads each answer as complete.

Numbers are exact decimals, sent as strings like "12" or "1500000.00" (money is never a float):
`value`, `target`, `pace`, `change` and each trend point. Each number also comes in words, ready
to show (`value_text`, `target_line`, `change_line` ...), so the website formats nothing.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from core.api.models import OutModel

# The modules with a tick now (PLAN-V30 choice 2). Claims, Card coding and Ops join with Parts 5
# and 6.
ModuleKey = Literal["overview", "bd", "sales"]
# Whole team, or just me (choice 23).
Scope = Literal["team", "me"]
# A KPI's status (choice 4). Amber only for behind and needs_you.
Status = Literal["on_track", "watch", "behind", "needs_you"]
Unit = Literal["count", "percent", "aud"]
# The BD funnel's steps (choice 24), in order.
StepKey = Literal["new", "called", "meeting", "pre_read", "deal"]
# What a row's buttons do (choice 24). The website maps each to a flow it has; nothing is sent on
# its own.
ActionKey = Literal["draft_follow_up", "draft_pre_read", "open_deal", "call_now", "set_reminder"]
# Why a row is on a list.
RowKind = Literal["call", "follow_up", "pre_read", "meeting", "open_deal"]
TaskKind = Literal["call", "email", "todo"]

STATUS_HELP = (
    "on_track, watch, behind or needs_you. Empty: no status, like a KPI whose target is blank. "
    "Amber only for behind and needs_you"
)


class ModuleOut(OutModel):
    """One module on the switcher."""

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


class DashboardsOut(OutModel):
    """The modules this person may see, and which opens first."""

    modules: list[ModuleOut] = Field(
        description=(
            "Overview first, then BD pipeline, then Sales pipeline: only the built ones this "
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
            "draft_follow_up: an Assistant card for a follow-up. draft_pre_read: the meeting's "
            "pre-read (`meeting_id`). open_deal: the company in HubSpot, to open a deal there. "
            "call_now: call prep. set_reminder: a HubSpot task (`reminder`)"
        )
    )
    label: str = Field(examples=["Draft a follow-up"])
    reminder: ReminderOut | None = Field(description="Only for set_reminder")


class CompanyRef(OutModel):
    """A HubSpot company, from our copy."""

    hubspot_id: str = Field(examples=["301"])
    name: str = Field(examples=["Northwind"])
    hubspot_url: str | None = Field(description="Its page in HubSpot")


class RowOut(OutModel):
    """One company on a list (a step's click list or Do next), with its buttons."""

    key: str = Field(description="Unique on the page", examples=["follow_up:301"])
    kind: RowKind = Field(
        description=(
            "call: a new lead not called yet. follow_up: called, no meeting since. pre_read: a "
            "first meeting coming with no pre-read sent. meeting: a first meeting coming, its "
            "pre-read sent (nothing to do yet). open_deal: met, no deal yet"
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

    kind: Literal["funnel"] = "funnel"
    key: str = Field(examples=["funnel"])
    title: str
    how_to_read: str
    steps: list[FunnelStep]
    biggest_drop: StepKey | None = Field(description="Empty when nobody stopped")
    draft_all: BulkActionOut | None = Field(
        description="Draft all for the biggest drop, when its button drafts something"
    )


class BarOut(OutModel):
    """One bar."""

    key: str = Field(description="A HubSpot owner's id, or a week's last day")
    label: str = Field(examples=["Jo Sample"])
    value: Decimal
    value_text: str
    target: Decimal | None
    status: Status | None


class BarsChart(OutModel):
    """Bars against a target line."""

    kind: Literal["bars"] = "bars"
    key: str = Field(examples=["first_meetings_by_rep"])
    title: str
    how_to_read: str
    bars: list[BarOut]
    target: Decimal | None = Field(description="Each bar's target. Empty: no line")
    target_line: str | None
    more: int = Field(description="Bars left out, past the first 25")


Chart = Annotated[FunnelChart | BarsChart, Field(discriminator="kind")]


class AnswerOut(OutModel):
    """Today's answer to the dashboard's question, written by code (choice 4)."""

    verdict: str | None = Field(
        description="Not yet, Probably, Mostly or On track. Empty when there is no target",
        examples=["Not yet"],
    )
    line: str = Field(
        examples=["Not yet. 12 of 16 first meetings booked. Leads stall after the first call."]
    )


class DashboardOut(OutModel):
    """One dashboard: the question, today's answer, the KPIs, the charts and Do next."""

    key: ModuleKey
    title: str
    question: str
    scope: Scope
    scopes: list[Scope] = Field(description="The scopes this module offers")
    answer: AnswerOut
    status: Status | None = Field(description=f"The headline KPI's status. {STATUS_HELP}")
    status_word: str | None
    amber: int = Field(description="How many KPIs are Behind or Needs you")
    kpis: list[KpiOut]
    charts: list[Chart] = Field(description="The main chart first, then the side chart")
    do_next: list[RowOut] = Field(description="At most 8 rows, the most urgent first")
    notices: list[str] = Field(
        description="Plain sentences about how the numbers were counted, when it matters"
    )
    counted_at: datetime = Field(description="When these numbers were counted (5 minutes at most)")


class StarIn(BaseModel):
    """The module that opens first for me."""

    model_config = ConfigDict(extra="forbid")

    module: ModuleKey | None = Field(
        description="Empty: no star, so the first module opens", examples=["bd"]
    )


class StarOut(OutModel):
    star: ModuleKey | None
    opens: ModuleKey | None
