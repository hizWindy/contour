"""The buttons on a dashboard's rows (PLAN-V30 choices 5, 24 and 25): their words, and who may use
them.

Each button opens a flow the website already has, with the ids it needs on the row. Nothing is
sent on its own: a draft opens in the Assistant or the pre-read form, and a reminder opens the
task card, for the person to check and confirm.

- `draft_follow_up`: an Assistant card for a follow-up (a company's, or a deal's on the Sales
  pipeline). The Assistant's tick: Call logs or Meetings, never a Viewer.
- `set_reminder`: a HubSpot task, through the Assistant's task card (`reminder` says what it
  would be). Call logs or Meetings, never a Viewer, as the task route.
- `draft_pre_read`: the meeting's pre-read. Meetings, never a Viewer, as the pre-read route.
- `call_now`: call prep. The Call prep tick.
- `open_deal`: the company in HubSpot, where a deal is opened. No tick: it is HubSpot's own page.
- `draft_nudge` and `send_proposal` (Sales): an Assistant card for a nudge about a deal, or for
  the proposal the client asked for. As a follow-up: Call logs or Meetings, never a Viewer.
- `move_date` (Sales): the deal's page on the Deals tab, where its close date is moved in
  HubSpot. The Deals tick; a Viewer may open the page.
- `hand_over` (Sales): a HubSpot task to hand a won deal over to Ops, through the task card
  (`reminder`). As a reminder: Call logs or Meetings, never a Viewer.

A dashboard is counted once for everyone in a scope (the 5-minute memory), then each person gets
only the buttons they may use (`for_person`): a row keeps its place with fewer buttons.
"""

from typing import Final

from apps.dashboards.schemas import (
    ActionKey,
    ActionOut,
    BarsChart,
    Chart,
    DashboardOut,
    FunnelChart,
    PaceChart,
    ReminderOut,
    RowOut,
    StagesChart,
)
from core.api.access import can_feature
from core.auth.features import Feature, is_viewer
from core.auth.sessions import AuthContext

LABELS: Final[dict[ActionKey, str]] = {
    "draft_follow_up": "Draft a follow-up",
    "draft_pre_read": "Draft the pre-read",
    "open_deal": "Open a deal",
    "call_now": "Call now",
    "set_reminder": "Set a reminder",
    "draft_nudge": "Draft a nudge",
    "send_proposal": "Send the proposal",
    "move_date": "Move the date",
    "hand_over": "Hand over to Ops",
}

ASSISTANT: Final[tuple[Feature, ...]] = ("companies.call_logs", "companies.meetings")

# (any of these ticks, and never a Viewer). No tick: anyone with the dashboard.
NEEDS: Final[dict[ActionKey, tuple[tuple[Feature, ...], bool]]] = {
    "draft_follow_up": (ASSISTANT, True),
    "set_reminder": (ASSISTANT, True),
    "draft_pre_read": (("companies.meetings",), True),
    "call_now": (("companies.call_prep",), False),
    "open_deal": ((), False),
    "draft_nudge": (ASSISTANT, True),
    "send_proposal": (ASSISTANT, True),
    "move_date": (("companies.deals",), False),
    "hand_over": (ASSISTANT, True),
}


def action(key: ActionKey, reminder: ReminderOut | None = None) -> ActionOut:
    return ActionOut(action=key, label=LABELS[key], reminder=reminder)


def may_use(auth: AuthContext | None, key: ActionKey) -> bool:
    """This person may use the button. Everyone may while sign-in is off."""
    if auth is None:
        return True
    features, write = NEEDS[key]
    if write and is_viewer(auth.user.role):
        return False
    return not features or any(can_feature(auth, feature) for feature in features)


def _kept(row: RowOut, allowed: frozenset[ActionKey]) -> RowOut:
    actions = [item for item in row.actions if item.action in allowed]
    return row if len(actions) == len(row.actions) else row.model_copy(update={"actions": actions})


def _chart_kept(chart: Chart, allowed: frozenset[ActionKey]) -> Chart:
    """A chart whose click lists keep only the buttons allowed."""
    if isinstance(chart, FunnelChart):
        steps = [
            step.model_copy(update={"rows": [_kept(row, allowed) for row in step.rows]})
            for step in chart.steps
        ]
        draft_all = chart.draft_all
        if draft_all is not None and draft_all.action not in allowed:
            draft_all = None
        return chart.model_copy(update={"steps": steps, "draft_all": draft_all})
    if isinstance(chart, PaceChart):
        return chart.model_copy(update={"rows": [_kept(row, allowed) for row in chart.rows]})
    if isinstance(chart, BarsChart):
        kept_bars = [
            bar.model_copy(update={"rows": [_kept(row, allowed) for row in bar.rows]})
            for bar in chart.bars
        ]
        return chart.model_copy(update={"bars": kept_bars})
    if isinstance(chart, StagesChart):
        bars = [
            bar.model_copy(update={"rows": [_kept(row, allowed) for row in bar.rows]})
            for bar in chart.bars
        ]
        return chart.model_copy(update={"bars": bars})
    return chart


def for_person(dashboard: DashboardOut, auth: AuthContext | None) -> DashboardOut:
    """The dashboard with only the buttons this person may use (see the module text)."""
    allowed = frozenset(key for key in NEEDS if may_use(auth, key))
    if allowed == frozenset(NEEDS):
        return dashboard
    charts = [_chart_kept(chart, allowed) for chart in dashboard.charts]
    return dashboard.model_copy(
        update={
            "charts": charts,
            "do_next": [_kept(row, allowed) for row in dashboard.do_next],
        }
    )
