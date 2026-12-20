"""Status updates' reads (PLAN-V38 T3-2, choices 3, 20 and 21): the cards, the team and the tiles.

- **The cards** (`page`): one for each of the person's projects on the list (choice 3: they own
  it as its deal's HubSpot owner or its Client relations rep). Each has the draft (AI's, else
  code's own: a project with no draft saved yet shows code's, worked out now and not saved), the
  status as it stands, the fills and the rep's changes, what a save keeps, and where each part
  goes (`pending`). Another person's cards are open to the Run tick only.
- **The team** (`team`): a row for each person who owns a project on the list, with their role,
  "2 of 4 ready", a mark (Ready, In progress or Not started), when their projects were last
  saved, whether they were reminded today, and their projects.
- **The tiles**: the projects ready, who else hasn't started (with Remind), and mine that are
  up to date already.
- **Where each part goes** (`pending`, choice 5): a field the field map names goes to HubSpot
  through the replace writer; one it doesn't is kept in Contour HQ. The close date and the amount
  are HubSpot's own, so they always go to HubSpot. The list's place (group, Focus follow-up, Take
  it off the list) is kept in Contour HQ; while the field map names a HubSpot field for the list,
  a move is refused in plain words, as its values wait for S2.
- **"Keep the old one"** (choice 20, PLAN-V38 T3-5) keeps the status words and the next action
  as they stand. The rep's own Edit changes to the deal (strategy by, contract by, the amount,
  the rating, the place on the list and Take it off the list) still save, and so do AI's fills
  they didn't skip ("Don't fill"). With nothing else to save, nothing is written: the save only
  confirms the update. Example: Rating 4 in Edit, then "Keep the old one", saves the rating and
  leaves the status as it is.
- **The next action** a save keeps (T3-5): the rep's own, else the draft's, else the one there
  now (`action_now`, in parts: its day and owner are the last save's). The card's `now.action`
  gives those parts, so sending them back keeps the action as it is, and one the same as the one
  there now isn't a change. "No next action" in Edit (`no_action`) keeps none and never takes
  the draft's: one there now is emptied in Contour HQ, and refused in plain words for a HubSpot
  field, which can't be emptied from here.
- **A save of named fields** (PLAN-V40 T6-5, choice 46; `pending` with `only`): a card on Key
  projects saves just its date (Strategy by or Contract by) or just its next action. The plan
  then holds those fields' changes and nothing else: never the status words, whatever the
  choice. A named field is the rep's own, as the update has it: never the draft's next action
  or AI's fill, which the person on Key projects hasn't seen. A named next action is none when
  they chose "No next action".

Reads only: no AI and no HubSpot request.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final, cast

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    deal_values,
    drafts,
    fields,
    project_edit,
    project_list,
    project_store,
    reminder_store,
    team_store,
    update_store,
)
from apps.strategy_meeting.deal_values import short_day
from apps.strategy_meeting.now import Standing, Week, read_standing, read_week, to_check_of
from apps.strategy_meeting.project_edit import Move, MoveField
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.rules import READY_WORDS, GroupKey, SectionKey
from apps.strategy_meeting.schemas import (
    DealFieldName,
    OnlyField,
    PlaceField,
    ReadyReason,
    SavedWhere,
    SaveFieldName,
    StrategyNotStartedOut,
    StrategyPersonOut,
    StrategyTeamOut,
    StrategyTeamProjectOut,
    StrategyTeamRowOut,
    StrategyUpdateCountOut,
    StrategyUpdateDraftOut,
    StrategyUpdateFieldOut,
    StrategyUpdateNextActionOut,
    StrategyUpdateNowOut,
    StrategyUpdateOut,
    StrategyUpdatePlaceOut,
    StrategyUpdatesOut,
    StrategyUpdateTilesOut,
    StrategyUpToDateOut,
    TeamMark,
    TeamProjectState,
    UpdateChoice,
    UpdateState,
)
from apps.strategy_meeting.tables import ACTION_MAX, Update, UpdateField
from apps.strategy_meeting.update_store import Value
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.check import DEALS_WRITE_SCOPE
from core.hubspot.connection import hubspot_set_up, known_write_scope
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotDeal

# The tab's words for each field a save changes.
LABELS: Final[dict[SaveFieldName, str]] = {
    "status": "Status update",
    "next_action": "Next action",
    "close_date": "Contract by",
    "strategy_on": "Strategy by",
    "amount": "Amount",
    "rating": "Rating",
    "group": "Place on the list",
    "focus": "Focus follow-up",
    "take_off": "Take it off the list",
}
# The field map's name for the fields that have one (`fields.TabField`).
MAPPED: Final[dict[str, fields.TabField]] = {
    "status": "status",
    "next_action": "next_action",
    "strategy_on": "strategy_date",
    "rating": "rating",
}
# The list's place in HubSpot: its group and Focus follow-up, when the field map names them. The
# deal's "Strategy meeting" field isn't one: Key projects doesn't follow it yet (choice 8, TBC).
LIST_FIELDS: Final[tuple[fields.TabField, ...]] = ("group", "focus")

# Plain words (PLAN-V15 "Words for errors").
LIST_IN_HUBSPOT: Final = (
    "The list follows a HubSpot field now, so this move can't be saved here yet. Change it in "
    "HubSpot."
)
CANT_EMPTY: Final = (
    "{label} is a HubSpot field, which can't be emptied from here. Change it in HubSpot."
)


def not_yours() -> Problem:
    return Problem(
        403,
        "Not your project",
        "Only its owners, and people with the Run tick, can change or save its update.",
        code="update_not_yours",
    )


def others_not_open() -> Problem:
    return Problem(
        403,
        "Not open to you",
        "Only people with the Run tick can see someone else's drafts.",
        code="updates_not_open",
    )


# --- The board: the week, the list and its updates -----------------------------------------------


@dataclass(frozen=True)
class Board:
    """Everything the page reads for the next meeting, read once."""

    week: Week
    standing: dict[uuid.UUID, Standing]  # by project, in the list's order
    listed: dict[uuid.UUID, OnList]
    rows: dict[uuid.UUID, Update]  # this meeting's updates, by project
    fields: dict[uuid.UUID, list[UpdateField]]  # by update
    latest: dict[uuid.UUID, Update]  # each project's last saved update
    linked: dict[str, frozenset[uuid.UUID]]
    names: dict[uuid.UUID, str]  # accounts by id: owners, savers, next actions' owners
    sections: dict[uuid.UUID, SectionKey]  # by project: its section on the grid

    def person(self, account: uuid.UUID | None) -> StrategyPersonOut | None:
        if account is None or account not in self.names:
            return None
        return StrategyPersonOut(id=account, name=self.names[account])

    def field_rows(self, project_id: uuid.UUID) -> list[UpdateField]:
        row = self.rows.get(project_id)
        return self.fields.get(row.id, []) if row is not None else []


async def read_board(session: AsyncSession, settings: Settings, now: datetime) -> Board:
    week = await read_week(session, settings, now)
    standing = {item.project_id: item for item in await read_standing(session, settings, week)}
    listed = {item.project.id: item for item in await project_store.on_list(session)}
    ids = list(standing)
    rows = await update_store.of_meeting(session, ids, week.meeting_on)
    field_rows = await update_store.fields_of(session, [row.id for row in rows.values()])
    latest = await update_store.latest_saved(session, ids)
    people: set[uuid.UUID] = {person for item in standing.values() for person in item.owners}
    for row in [*rows.values(), *latest.values()]:
        people.update(
            account
            for account in (row.saved_by, row.owner_id, row.next_action_owner_id)
            if account is not None
        )
        if row.saved_next_action_owner_id is not None:
            people.add(row.saved_next_action_owner_id)
    accounts = await team_store.by_ids(session, people)
    return Board(
        week=week,
        standing=standing,
        listed=listed,
        rows=rows,
        fields=field_rows,
        latest=latest,
        linked=await team_store.linked(session),
        names={account.id: account.name for account in accounts},
        sections=project_list.sections_of(settings, week.today, listed.values()),
    )


def ready_reason(board: Board, project_id: uuid.UUID) -> ReadyReason | None:
    """Why a ready project is ready: saved since the last meeting, or nothing new since."""
    if not board.standing[project_id].ready:
        return None
    last = board.latest.get(project_id)
    ended = board.week.last.ended_at if board.week.last is not None else None
    if last is not None and last.saved_at is not None and (ended is None or last.saved_at >= ended):
        return "updated"
    return "nothing_new"


def may_change(
    board: Board, project_id: uuid.UUID, *, user_id: uuid.UUID | None, runs: bool
) -> bool:
    """Whether this person may change or save the project's update (choice 3)."""
    if runs:
        return True
    return user_id is not None and user_id in board.standing[project_id].owners


def hubspot_ready(app: FastAPI, settings: Settings) -> bool:
    """HubSpot is set up, writing is on, and the key isn't known to lack the deals write scope.
    Asks HubSpot nothing."""
    return (
        hubspot_set_up(app)
        and settings.hubspot_write_enabled
        and known_write_scope(app, DEALS_WRITE_SCOPE) != "no"
    )


# --- What a save would change --------------------------------------------------------------------


@dataclass(frozen=True)
class NextAction:
    what: str
    due_on: date | None
    owner_id: uuid.UUID | None


@dataclass(frozen=True)
class Change:
    """One thing a save changes. A HubSpot change has HubSpot's field name and value; a change
    kept in Contour HQ has its typed value."""

    field: SaveFieldName
    where: SavedWhere
    before: str | None  # in HubSpot's own form: a day as YYYY-MM-DD, an amount in dollars
    after: str | None
    fill: bool = False
    hubspot: str | None = None
    value: Value | None = None

    @property
    def label(self) -> str:
        return LABELS[self.field]


@dataclass(frozen=True)
class Pending:
    """What saving an update now would keep and change, and where each part goes."""

    status: str  # the status words a save keeps
    next_action: NextAction | None  # the next action a save keeps
    changes: tuple[Change, ...]
    refused: str | None  # why it can't be saved now, in plain words

    @property
    def to_hubspot(self) -> list[Change]:
        return [change for change in self.changes if change.where == "hubspot"]


def _iso(day: date | None) -> str | None:
    return day.isoformat() if day is not None else None


def dollars(cents: int | None) -> str | None:
    """Cents as HubSpot's amount: 250000000 is "2500000", 150 is "1.50"."""
    if cents is None:
        return None
    whole, part = divmod(cents, 100)
    return str(whole) if part == 0 else f"{whole}.{part:02d}"


def action_words(action: NextAction, names: Mapping[uuid.UUID, str]) -> str:
    """A next action in one line, as a HubSpot field keeps it: "Send the test fit (Jo Sample, by
    18 Dec 2026)"."""
    parts: list[str] = []
    if action.owner_id is not None and action.owner_id in names:
        parts.append(names[action.owner_id])
    if action.due_on is not None:
        parts.append(f"by {short_day(action.due_on)} {action.due_on.year}")
    return f"{action.what} ({', '.join(parts)})" if parts else action.what


def draft_action(row: Update | None) -> NextAction | None:
    """AI's next action, when it wrote one."""
    if row is None or not row.ai_next_action:
        return None
    return NextAction(row.ai_next_action, row.ai_next_action_on, row.owner_id)


NO_ACTION: Final = ""  # the rep's next action column when they chose none in Edit


def no_action(row: Update | None) -> bool:
    """Whether the rep chose no next action in Edit, so a save keeps none, never the draft's."""
    return row is not None and row.next_action == NO_ACTION


def own_action(row: Update | None) -> NextAction | None:
    if row is None or not row.next_action:  # the draft's, or none (`no_action`)
        return None
    return NextAction(row.next_action, row.next_action_on, row.next_action_owner_id)


def last_action(last: Update | None) -> NextAction | None:
    if last is None or not last.saved_next_action:
        return None
    return NextAction(
        last.saved_next_action, last.saved_next_action_on, last.saved_next_action_owner_id
    )


def action_now(
    settings: Settings,
    deal: HubSpotDeal | None,
    last: Update | None,
    names: Mapping[uuid.UUID, str],
) -> NextAction | None:
    """The next action as it stands (`deal_values.next_action_now`), in parts. Its day and owner
    are the last save's while its words are that save's. One changed in HubSpot since has its
    words only, and one too long to keep here is None: HubSpot keeps it as it is."""
    words = deal_values.next_action_now(settings, deal, last)
    if not words:
        return None
    saved = last_action(last)
    if saved is not None and words in (saved.what, action_words(saved, names)):
        return saved
    return NextAction(words, None, None) if len(words) <= ACTION_MAX else None


def draft_text(row: Update | None, live: str) -> str:
    """The draft's words: AI's, else code's own (`live` when no draft is saved yet)."""
    if row is not None and row.ai_text:
        return row.ai_text
    if row is not None and row.code_text:
        return row.code_text
    return live


def _mapped(settings: Settings, field: SaveFieldName) -> str | None:
    tab = MAPPED.get(field)
    return fields.place(settings, tab).hubspot if tab is not None else None


def _list_mapped(settings: Settings) -> bool:
    return any(fields.place(settings, field).hubspot is not None for field in LIST_FIELDS)


def pending(
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    *,
    live: str,
    only: frozenset[OnlyField] | None = None,
) -> Pending:
    """What saving the project's update now would keep and change (see the module text). `live`:
    code's draft, for a project with no draft saved yet. `only`: a save of these fields and
    nothing else (PLAN-V40 T6-5); `live` isn't read then."""
    item = board.listed[project_id]
    project, deal = item.project, item.deal
    row = board.rows.get(project_id)
    last = board.latest.get(project_id)
    current = deal_values.status_now(settings, deal, last)
    there_now = action_now(settings, deal, last, board.names)
    choice = row.choice if row is not None else "draft"
    changes: list[Change] = []
    refused: str | None = None
    # The status words stay for "Keep the old one", and for a save of named fields.
    keeps_words = choice == "keep_old" or only is not None
    # The next action stays with them, unless a save of named fields names it.
    keeps_action = keeps_words if only is None else "next_action" not in only
    text = current or ""
    action = there_now
    if not keeps_words:
        text = (
            row.own_text
            if row is not None and choice == "own" and row.own_text
            else (draft_text(row, live))
        )
        status_field = _mapped(settings, "status")
        changes.append(
            Change(
                "status",
                "hubspot" if status_field else "contour",
                current,
                text,
                hubspot=status_field,
            )
        )
    if not keeps_action:
        action_field = _mapped(settings, "next_action")
        words_now = deal_values.next_action_now(settings, deal, last)
        drafted = draft_action(row) if only is None else None  # named: the rep's own, or none
        new_action = None if no_action(row) else (own_action(row) or drafted)
        if new_action is not None and new_action != there_now:  # the same isn't a change
            changes.append(
                Change(
                    "next_action",
                    "hubspot" if action_field else "contour",
                    words_now,
                    action_words(new_action, board.names),
                    hubspot=action_field,
                )
            )
        elif no_action(row) and words_now:  # "No next action": the one there now is emptied
            if action_field:
                refused = CANT_EMPTY.format(label=LABELS["next_action"])
            else:
                changes.append(Change("next_action", "contour", words_now, None))
        action = None if no_action(row) else (new_action or there_now)
    map_of = load_field_map().deals
    for kept in board.field_rows(project_id):
        if kept.source == "ai" and not kept.fill:
            continue  # "Don't fill"
        name = cast(DealFieldName, kept.field)  # the table's own check keeps it one of these
        if only is not None and (name not in only or kept.source == "ai"):
            continue  # a save of named fields: the rep's own, and the others stay as they are
        value = Value.of(kept)
        fill = kept.source == "ai"
        if name == "close_date":
            if fill and deal is not None and deal.close_date is not None:
                continue  # a fill only fills an empty field
            if value.on is None:
                refused = CANT_EMPTY.format(label=LABELS[name])
                continue
            changes.append(
                Change(
                    name,
                    "hubspot",
                    _iso(deal.close_date if deal is not None else None),
                    value.on.isoformat(),
                    fill=fill,
                    hubspot=map_of["close_date"],
                    value=value,
                )
            )
        elif name == "amount":
            before = deal_values.cents_of(deal.amount_aud) if deal is not None else None
            if fill and before is not None:
                continue
            if value.cents is None:
                refused = CANT_EMPTY.format(label=LABELS[name])
                continue
            changes.append(
                Change(
                    name,
                    "hubspot",
                    dollars(before),
                    dollars(value.cents),
                    fill=fill,
                    hubspot=map_of["amount_aud"],
                    value=value,
                )
            )
        elif name in ("strategy_on", "rating"):
            mapped = _mapped(settings, name)
            if name == "strategy_on":
                had = deal_values.strategy_on(settings, project, deal)
                before_text, after_text = _iso(had), _iso(value.on)
                if fill and had is not None:
                    continue
            else:
                rated = deal_values.rating(settings, project, deal)
                before_text = str(rated) if rated is not None else None
                after_text = str(value.number) if value.number is not None else None
            if mapped and after_text is None:
                refused = CANT_EMPTY.format(label=LABELS[name])
                continue
            if not mapped and after_text == before_text:
                continue  # kept in Contour HQ already
            changes.append(
                Change(
                    name,
                    "hubspot" if mapped else "contour",
                    before_text,
                    after_text,
                    fill=fill,
                    hubspot=mapped,
                    value=value,
                )
            )
        else:  # group, focus, take_off: the list's place
            if _list_mapped(settings):
                refused = LIST_IN_HUBSPOT
                continue
            before_list = {
                "group": project.group_key,
                "focus": "true" if project.focus else "false",
                "take_off": "false",
            }[name]
            after_list = value.text if name == "group" else ("true" if value.flag else "false")
            if after_list == before_list:
                continue
            changes.append(Change(name, "contour", before_list, after_list, value=value))
    if refused is None:
        try:  # Key projects' own rules, before anything is written (`project_edit.apply`)
            project_edit.check(settings, project, list_move(changes))
        except Problem as problem:
            refused = problem.detail or problem.title
    return Pending(text, action, tuple(changes), refused)


def list_move(changes: Iterable[Change]) -> Move:
    """A save's changes kept in Contour HQ (the list's place, the strategy date and the rating),
    as a move on Key projects' own path."""
    given: set[MoveField] = set()
    group: GroupKey | None = None
    focus: bool | None = None
    rating: int | None = None
    strategy_on: date | None = None
    take_off = False
    for change in changes:
        value = change.value
        if change.where != "contour" or value is None:
            continue
        if change.field == "strategy_on":
            given.add("strategy_on")
            strategy_on = value.on
        elif change.field == "rating":
            given.add("rating")
            rating = value.number
        elif change.field == "group" and value.text in ("bd", "cr"):
            given.add("group")
            group = "cr" if value.text == "cr" else "bd"
        elif change.field == "focus" and value.flag is not None:
            given.add("focus")
            focus = value.flag
        elif change.field == "take_off" and value.flag:
            take_off = True
    return Move(
        given=frozenset(given),
        group=group,
        focus=focus,
        rating=rating,
        strategy_on=strategy_on,
        take_off=take_off,
    )


# --- The cards -----------------------------------------------------------------------------------


def _action_out(board: Board, action: NextAction | None) -> StrategyUpdateNextActionOut | None:
    if action is None:
        return None
    return StrategyUpdateNextActionOut(
        what=action.what, due_on=action.due_on, owner=board.person(action.owner_id)
    )


def _field_where(settings: Settings, name: DealFieldName) -> SavedWhere:
    if name in ("close_date", "amount"):
        return "hubspot"
    if name in ("strategy_on", "rating"):
        return "hubspot" if _mapped(settings, name) else "contour"
    return "contour"


def _field_out(settings: Settings, kept: UpdateField) -> StrategyUpdateFieldOut:
    name = cast(DealFieldName, kept.field)  # the table's own check keeps it one of these
    value = Value.of(kept)
    return StrategyUpdateFieldOut(
        field=name,
        label=LABELS[name],
        source="ai" if kept.source == "ai" else "rep",
        value_on=value.on,
        value_cents=value.cents,
        value_int=value.number,
        value_text=value.text,
        value_flag=value.flag,
        clears=kept.source == "rep" and value.empty,
        why=kept.why,
        fill=kept.fill,
        where=_field_where(settings, name),
    )


async def live_draft(
    session: AsyncSession, settings: Settings, board: Board, project_id: uuid.UUID, now: datetime
) -> str:
    """Code's own draft, worked out now, for a project with no draft saved yet."""
    if project_id in board.rows and board.rows[project_id].code_text:
        return board.rows[project_id].code_text
    gathered = await drafts.gather(
        session, settings, board.listed[project_id], board.latest.get(project_id), now
    )
    return drafts.code_draft(gathered)


async def card(
    session: AsyncSession,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    *,
    user_id: uuid.UUID | None,
    runs: bool,
    can_write: bool,
    now: datetime,
) -> StrategyUpdateOut:
    """One card (see the module text)."""
    item = board.listed[project_id]
    project, deal = item.project, item.deal
    row = board.rows.get(project_id)
    last = board.latest.get(project_id)
    live = await live_draft(session, settings, board, project_id, now)
    plan = pending(settings, board, project_id, live=live)
    by_ai = row is not None and bool(row.ai_text)
    sources = row.ai_sources if row is not None and by_ai else []
    status_field = _mapped(settings, "status")
    return StrategyUpdateOut(
        project_id=project_id,
        update_id=row.id if row is not None else None,
        version=row.version if row is not None else 0,
        deal_id=project.hubspot_deal_id,
        deal_name=project.deal_name,
        company_name=project.company_name,
        hubspot_url=deal.hubspot_url if deal is not None else None,
        group="cr" if project.group_key == "cr" else "bd",
        section=board.sections[project_id],
        focus=project.focus,
        amount_cents=deal_values.cents_of(deal.amount_aud) if deal is not None else None,
        close_on=deal.close_date if deal is not None else None,
        strategy_on=deal_values.strategy_on(settings, project, deal),
        rating=deal_values.rating(settings, project, deal),
        owners=[
            person
            for person in (
                board.person(owner) for owner in sorted(board.standing[project_id].owners)
            )
            if person is not None
        ],
        ready=board.standing[project_id].ready,
        ready_reason=ready_reason(board, project_id),
        state=_state(row),
        error=row.error if row is not None else None,
        choice=_choice(row),
        draft=StrategyUpdateDraftOut(
            text=draft_text(row, live),
            by="ai" if by_ai else "code",
            source=str(sources[0].get("label")) if sources and sources[0].get("label") else None,
            next_action=_action_out(board, draft_action(row)),
            note=row.ai_note if row is not None and not by_ai else None,
            made_at=row.ai_made_at if by_ai and row is not None else None,
        ),
        own_text=row.own_text if row is not None else None,
        next_action=_action_out(board, own_action(row)),
        no_next_action=no_action(row),
        now=StrategyUpdateNowOut(
            text=deal_values.status_now(settings, deal, last),
            next_action=deal_values.next_action_now(settings, deal, last),
            action=_action_out(board, action_now(settings, deal, last, board.names)),
            saved_at=last.saved_at if last is not None else None,
            where="hubspot" if status_field else "contour",
        ),
        fields=[_field_out(settings, kept) for kept in board.field_rows(project_id)],
        will_save=plan.status,
        goes_to_hubspot=bool(plan.to_hubspot),
        saved_at=row.saved_at if row is not None else None,
        saved_by=board.person(row.saved_by) if row is not None else None,
        can_edit=can_write and may_change(board, project_id, user_id=user_id, runs=runs),
    )


def _state(row: Update | None) -> UpdateState:
    if row is None:
        return "draft"
    if row.state == "saving":
        return "saving"
    if row.state == "saved":
        return "saved"
    if row.state == "not_saved":
        return "not_saved"
    return "draft"


def _choice(row: Update | None) -> UpdateChoice:
    if row is None or row.choice == "draft":
        return "draft"
    return "own" if row.choice == "own" else "keep_old"


def _place(
    settings: Settings, field: PlaceField, tab: fields.TabField, label: str
) -> StrategyUpdatePlaceOut:
    name = fields.place(settings, tab).hubspot
    return StrategyUpdatePlaceOut(
        field=field,
        label=label,
        where="hubspot" if name else "contour",
        hubspot_field=fields.field_words(name) if name else None,
    )


def places(settings: Settings) -> list[StrategyUpdatePlaceOut]:
    """Where saving writes each of a card's fields."""
    listed = next(
        (name for tab in LIST_FIELDS if (name := fields.place(settings, tab).hubspot)), None
    )
    return [
        _place(settings, "status", "status", LABELS["status"]),
        _place(settings, "next_action", "next_action", LABELS["next_action"]),
        _place(settings, "strategy_on", "strategy_date", LABELS["strategy_on"]),
        _place(settings, "rating", "rating", LABELS["rating"]),
        StrategyUpdatePlaceOut(
            field="close_date",
            label=LABELS["close_date"],
            where="hubspot",
            hubspot_field="Close date",
        ),
        StrategyUpdatePlaceOut(
            field="amount", label=LABELS["amount"], where="hubspot", hubspot_field="Amount"
        ),
        StrategyUpdatePlaceOut(
            field="list",
            label=LABELS["group"],
            where="hubspot" if listed else "contour",
            hubspot_field=fields.field_words(listed) if listed else None,
        ),
    ]


# --- The team ------------------------------------------------------------------------------------


def _role(board: Board, person: uuid.UUID, projects: Sequence[uuid.UUID]) -> str:
    """BD rep (the deal's owner), CR rep (its Client relations rep), or both."""
    kinds: set[str] = set()
    for project_id in projects:
        deal = board.listed[project_id].deal
        owner_id = deal.owner_id if deal is not None else None
        kinds.add("bd" if person in board.linked.get(owner_id or "", frozenset()) else "cr")
    if kinds == {"bd"}:
        return "BD rep"
    if kinds == {"cr"}:
        return "CR rep"
    return "BD and CR rep"


def _mark(board: Board, projects: Sequence[uuid.UUID]) -> TeamMark:
    ready = sum(board.standing[project_id].ready for project_id in projects)
    if ready == len(projects):
        return "ready"
    started = any(
        project_id in board.rows
        and drafts.touched(board.rows[project_id], board.field_rows(project_id))
        for project_id in projects
    )
    return "in_progress" if ready or started else "not_started"


def _team_state(board: Board, project_id: uuid.UUID) -> TeamProjectState:
    row = board.rows.get(project_id)
    if row is not None and row.state == "not_saved":
        return "not_saved"
    return "up_to_date" if board.standing[project_id].ready else "draft_waiting"


def by_person(board: Board) -> dict[uuid.UUID, list[uuid.UUID]]:
    """Each owner's projects, in the list's order. An owner whose account is gone is left out."""
    found: dict[uuid.UUID, list[uuid.UUID]] = {}
    for project_id, item in board.standing.items():
        for person in sorted(item.owners):
            if person in board.names:
                found.setdefault(person, []).append(project_id)
    return found


def team_rows(
    settings: Settings,
    board: Board,
    *,
    user_id: uuid.UUID | None,
    reminded: set[uuid.UUID],
    can_write: bool,
) -> list[StrategyTeamRowOut]:
    rows: list[StrategyTeamRowOut] = []
    for person, projects in by_person(board).items():
        ready = sum(board.standing[project_id].ready for project_id in projects)
        saved = [
            board.latest[project_id].saved_at
            for project_id in projects
            if project_id in board.latest and board.latest[project_id].saved_at is not None
        ]
        is_me = person == user_id
        rows.append(
            StrategyTeamRowOut(
                person=StrategyPersonOut(id=person, name=board.names[person]),
                role=_role(board, person, projects),
                total=len(projects),
                ready=ready,
                mark=_mark(board, projects),
                last_saved_at=max((moment for moment in saved if moment is not None), default=None),
                reminded_today=person in reminded,
                is_me=is_me,
                can_remind=can_write
                and not is_me
                and ready < len(projects)
                and person not in reminded,
                projects=[
                    StrategyTeamProjectOut(
                        project_id=project_id,
                        deal_name=board.listed[project_id].project.deal_name,
                        company_name=board.listed[project_id].project.company_name,
                        group="cr" if board.listed[project_id].project.group_key == "cr" else "bd",
                        section=board.sections[project_id],
                        focus=board.listed[project_id].project.focus,
                        status=deal_values.status_now(
                            settings, board.listed[project_id].deal, board.latest.get(project_id)
                        ),
                        saved_at=(
                            board.latest[project_id].saved_at
                            if project_id in board.latest
                            else None
                        ),
                        ready=board.standing[project_id].ready,
                        ready_reason=ready_reason(board, project_id),
                        state=_team_state(board, project_id),
                    )
                    for project_id in projects
                ],
            )
        )
    return sorted(rows, key=lambda row: (row.person.name.casefold(), str(row.person.id)))


async def team(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    *,
    user_id: uuid.UUID | None,
    can_write: bool,
) -> StrategyTeamOut:
    board = await read_board(session, settings, now)
    reminded = await reminder_store.reminded_on(session, list(board.names), board.week.today)
    return StrategyTeamOut(
        meeting_on=board.week.meeting_on,
        rows=team_rows(settings, board, user_id=user_id, reminded=reminded, can_write=can_write),
    )


# --- The page ------------------------------------------------------------------------------------


def tiles(
    board: Board, rows: Iterable[StrategyTeamRowOut], mine: Sequence[uuid.UUID]
) -> StrategyUpdateTilesOut:
    def drafted(person: uuid.UUID) -> int:
        return sum(
            1
            for project_id in by_person(board).get(person, [])
            if not board.standing[project_id].ready
            and project_id in board.rows
            and board.rows[project_id].ai_text
        )

    up_to_date: list[StrategyUpToDateOut] = []
    for project_id in mine:
        reason = ready_reason(board, project_id)
        if reason is None:
            continue
        last = board.latest.get(project_id)
        project = board.listed[project_id].project
        up_to_date.append(
            StrategyUpToDateOut(
                project_id=project_id,
                deal_name=project.deal_name,
                company_name=project.company_name,
                reason=reason,
                saved_at=last.saved_at if last is not None else None,
            )
        )
    return StrategyUpdateTilesOut(
        projects=len(board.standing),
        ready=sum(item.ready for item in board.standing.values()),
        not_started=[
            StrategyNotStartedOut(
                person=row.person,
                total=row.total,
                drafted=drafted(row.person.id),
                reminded_today=row.reminded_today,
            )
            for row in rows
            if row.mark == "not_started" and not row.is_me
        ],
        mine_up_to_date=up_to_date,
    )


async def page(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    *,
    app: FastAPI,
    user_id: uuid.UUID | None,
    person_id: uuid.UUID | None,
    runs: bool,
    can_write: bool,
) -> StrategyUpdatesOut:
    """One person's cards for the next meeting, and the tiles. `person_id`: someone else's,
    for the Run tick only. With sign-in off there is nobody, so it is everyone's."""
    if person_id is not None and person_id != user_id and not runs:
        raise others_not_open()
    whose = person_id or user_id
    board = await read_board(session, settings, now)
    mine = [
        project_id
        for project_id, item in board.standing.items()
        if whose is None or whose in item.owners
    ]
    reminded = await reminder_store.reminded_on(session, list(board.names), board.week.today)
    rows = team_rows(settings, board, user_id=user_id, reminded=reminded, can_write=can_write)
    person = None
    if whose is not None:
        person = board.person(whose)
        if person is None:
            accounts = await team_store.by_ids(session, [whose])
            person = StrategyPersonOut(id=whose, name=accounts[0].name) if accounts else None
    cards = [
        await card(
            session,
            settings,
            board,
            project_id,
            user_id=user_id,
            runs=runs,
            can_write=can_write,
            now=now,
        )
        for project_id in mine
    ]
    return StrategyUpdatesOut(
        meeting_on=board.week.meeting_on,
        meeting_at=board.week.meeting_at,
        person=person,
        is_me=whose is not None and whose == user_id,
        can_save=can_write and (runs or (whose is not None and whose == user_id)),
        ai_on=settings.ai_strategy_drafts_enabled,
        hubspot_ready=hubspot_ready(app, settings),
        ready_words=READY_WORDS,
        places=places(settings),
        tiles=tiles(board, rows, [project_id for project_id in mine if whose is not None]),
        items=cards,
    )


# --- The side menu's count -----------------------------------------------------------------------


async def count_for(
    session: AsyncSession, settings: Settings, now: datetime, *, user_id: uuid.UUID | None
) -> StrategyUpdateCountOut:
    """How many of my updates for the next meeting wait for me (choice 1): the side menu's count.
    The same rule as the Now tile's (`now.to_check_of`), so the two always agree."""
    week = await read_week(session, settings, now)
    standing = await read_standing(session, settings, week)
    mine = [item for item in standing if user_id is not None and user_id in item.owners]
    return StrategyUpdateCountOut(
        meeting_on=week.meeting_on, to_check=await to_check_of(session, mine, week.meeting_on)
    )
