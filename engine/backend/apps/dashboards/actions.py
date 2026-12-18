"""The buttons on a dashboard's rows (PLAN-V30 choices 5, 24 and 25): their words, and who may use
them.

Each button opens a flow the website already has, with the ids it needs on the row. Nothing is
sent on its own: a draft opens in the Assistant or the pre-read form, and a reminder opens the
task card, for the person to check and confirm.

- `draft_follow_up`: an Assistant card for a follow-up (a company's, or a deal's on the Sales
  pipeline). The Assistant's tick: Call logs or Meetings.
- `set_reminder`: a HubSpot task for the person themselves, through the Assistant's task card
  (`reminder` says what it would be). Call logs or Meetings, as the task route.
- `draft_pre_read`: the meeting's pre-read. Meetings, as the pre-read route.
- `call_now`: call prep, which starts a prep. The Call prep tick.
- `open_deal`: the company in HubSpot, where a deal is opened. No tick: it is HubSpot's own page.
- `draft_nudge` and `send_proposal` (Sales): an Assistant card for a nudge about a deal, or for
  the proposal the client asked for. As a follow-up: Call logs or Meetings.
- `move_date` (Sales): the deal's page on the Deals tab, where its close date is moved in
  HubSpot. The Deals tick.
- `hand_over` (Sales): the won deal's job in Ops, found or made (PLAN-V35 T4-4: `POST
  /ops/jobs/from-deal/{deal_id}`), then the job opens. The Ops tick ("See and update jobs"), as
  that route. Nothing goes to HubSpot.

**A Viewer gets no button.** Each one leads to a write: a task, a pre-read, a prep, a deal or a
date in HubSpot, or a job in Ops. The routes behind them refuse a Viewer (`viewer_read_only`),
so a button would only lead to a refusal, and the project gives Viewers no start buttons
elsewhere either (deal lines are never for a Viewer; Research has no start button for one).

**An account marked "No HubSpot user"** (PLAN-V23) gets no "Open a deal" and no "Set a reminder",
as Today hides its tasks and deals for it: it has no HubSpot user to open a deal as, and a
reminder for itself is refused (409 `no_hubspot_user`). The other task cards (a follow-up, a
nudge, the proposal) ask it for a teammate, as the Assistant's card does.

A dashboard is counted once for everyone in a scope (the 5-minute memory), then each person gets
only the buttons they may use (`for_person`): a row keeps its place with fewer buttons.

**A hidden project's buttons go for everyone** (PLAN-V39 T4-3). The demo site can hide a project
of the menu, for the Platform admin too. Each button opens a page of one project (`Need.project`):
the Assistant's cards and the pre-read, call prep and the Deals tab in Companies, a job in Ops.
While that project is hidden its page isn't there, so the button would do nothing or lead to "not
here": `for_person` drops it, whatever the ticks say. "Open a deal" stays: it is HubSpot's own
page. On live nothing is ever hidden.

**A claim's row** (Claims' Do next, PLAN-V35 T2-5) has no button: it opens the claim in Finance,
and Reporting changes nothing. It is one person's name and amount, so only someone who may
approve that claim gets the row: the Approve claims tick, not a Viewer, and never the claim's own
person (`may_approve`). Anyone else's Do next is without it, on Claims and on the Overview.

**A card statement month's row** (Card coding's Do next, PLAN-V35 T3-5) has no button either: it
opens that month on Finance's Card coding page, which needs Finance's "Code the card statement"
tick. So only someone with that tick gets the row (`may_code`): for anyone else it would only
lead to a refusal. A Viewer with the tick keeps it, as the page lets them look.
"""

from dataclasses import dataclass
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
from core.hubspot.owners import hubspot_user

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
APPROVE_CLAIMS: Final[Feature] = "finance.approve"
CLAIM: Final = "claim"  # a row about a claim to approve (Claims, PLAN-V35 T2-5)
CODE_CARD: Final[Feature] = "finance.card_coding"
CARD_MONTH: Final = "card_month"  # a row about a month's card statement (Card coding, T3-5)


@dataclass(frozen=True)
class Need:
    """What a button needs (see the module text): any of `ticks` (none: anyone with the
    dashboard), never a Viewer while it leads to a write (`write`), the person's own HubSpot
    user (`own_hubspot`: not for an account marked "No HubSpot user"), and the project of the
    menu whose page it opens (`project`, an id of `core.demo.PROJECTS`; None: no page of ours)."""

    ticks: tuple[Feature, ...] = ()
    write: bool = True
    own_hubspot: bool = False
    project: str | None = None


NEEDS: Final[dict[ActionKey, Need]] = {
    "draft_follow_up": Need(ASSISTANT, project="assistant"),
    "set_reminder": Need(ASSISTANT, own_hubspot=True, project="assistant"),
    "draft_pre_read": Need(("companies.meetings",), project="assistant"),
    "call_now": Need(("companies.call_prep",), project="companies"),
    "open_deal": Need(own_hubspot=True),
    "draft_nudge": Need(ASSISTANT, project="assistant"),
    "send_proposal": Need(ASSISTANT, project="assistant"),
    "move_date": Need(("companies.deals",), project="companies"),
    "hand_over": Need(("ops.jobs",), project="ops"),
}
NOTHING_HIDDEN: Final[frozenset[str]] = frozenset()


def action(key: ActionKey, reminder: ReminderOut | None = None) -> ActionOut:
    return ActionOut(action=key, label=LABELS[key], reminder=reminder)


def may_use(auth: AuthContext | None, key: ActionKey) -> bool:
    """This person may use the button. Everyone may while sign-in is off."""
    if auth is None:
        return True
    need = NEEDS[key]
    if need.write and is_viewer(auth.user.role):
        return False
    if need.own_hubspot and hubspot_user(auth.user) == "none":
        return False
    return not need.ticks or any(can_feature(auth, feature) for feature in need.ticks)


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


def may_approve(auth: AuthContext | None, row: RowOut) -> bool:
    """This person may approve the claim a row is about (PLAN-V35 T2-5): the Approve claims
    tick, not a Viewer, and never the claim's own person. Everyone may while sign-in is off."""
    if auth is None:
        return True
    if is_viewer(auth.user.role) or not can_feature(auth, APPROVE_CLAIMS):
        return False
    return row.person_id != auth.user.id


def may_code(auth: AuthContext | None) -> bool:
    """This person may open Finance's Card coding page (PLAN-V35 T3-5): the Code the card
    statement tick. Everyone may while sign-in is off."""
    return can_feature(auth, CODE_CARD)


def _mine(rows: list[RowOut], auth: AuthContext | None) -> list[RowOut]:
    """The rows without the claims this person can't approve, and without the card statement
    months when they can't open Card coding."""
    return [
        row
        for row in rows
        if (row.kind != CLAIM or may_approve(auth, row))
        and (row.kind != CARD_MONTH or may_code(auth))
    ]


def for_person(
    dashboard: DashboardOut,
    auth: AuthContext | None,
    hidden: frozenset[str] = NOTHING_HIDDEN,
) -> DashboardOut:
    """The dashboard with only the buttons this person may use, and only the claims they may
    approve (see the module text). `hidden`: the projects the demo site hides now
    (`core.demo.hidden_now`), whose buttons go for everyone. None on live."""
    do_next = _mine(dashboard.do_next, auth)
    if len(do_next) != len(dashboard.do_next):
        dashboard = dashboard.model_copy(update={"do_next": do_next})
    allowed = frozenset(
        key for key, need in NEEDS.items() if need.project not in hidden and may_use(auth, key)
    )
    if allowed == frozenset(NEEDS):
        return dashboard
    charts = [_chart_kept(chart, allowed) for chart in dashboard.charts]
    return dashboard.model_copy(
        update={
            "charts": charts,
            "do_next": [_kept(row, allowed) for row in dashboard.do_next],
        }
    )
