"""Key projects' page and panel (PLAN-V38 T2-1, choices 8 to 16): the list as it stands now, from
Contour HQ's own tables and its copy of HubSpot. It never writes, and asks neither AI nor HubSpot:
the question on a card is read as `flags.py` wrote it ahead.

For each project on the list:

- **Its fields, by the field map** (`fields.py`, choice 5): the group, Focus follow-up, the
  rating and the strategy date are Contour HQ's own until the Platform admin maps them; then they
  are read from the copy. The value and "Contract by" are always the deal's amount and close
  date. The location is the mapped field, else the company's city (TBC).
- **Its section and marks** (`rules.place`, choice 11), and how often its date moved over the
  meetings of the last 13 weeks (TBC).
- **Its status** is the last saved update's (Part 3), or the mapped field. **Its next action** is
  an open action from a meeting (the one due first, Part 5), else the last update's next action,
  else the deal's next step in HubSpot.
- **Who owns it** and **whether it is ready** are Part 1's (`now.read_standing`).
- **What changed** is against the last meeting's copy of the list (choice 13).

Then the sections and their totals (each the sum of its rows), this quarter and next, the "Talk
about these first" cards (choice 14), how fresh the copy is, and how many deals the copy left out
because they have no company in HubSpot (choice 10).

Part 6 adds two reads, each of saved rows and the list, never of AI: the monthly check's tile for
the Run tick (what is still to do from the newest check, `check_rules.counts`), and, while AI task
10 is switched on, this quarter's likely range with its "Why?" (`total_rules.py`: worked out from
the last meetings' copies each time, so it sits beside its own total; AI's lines from `total.py`
while they were written for these facts, else code's).
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    action_store,
    check_rules,
    fields,
    flags,
    meeting_store,
    project_store,
    team_store,
    total,
    total_rules,
    update_store,
    written_store,
)
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.fields import TabField
from apps.strategy_meeting.now import Week, read_standing, read_week
from apps.strategy_meeting.rules import (
    GROUP_NAMES,
    GROUP_SECTIONS,
    SECTION_NAMES,
    SECTION_QUARTER,
    Candidate,
    Change,
    Copy,
    GroupKey,
    Placed,
    Quarters,
    Reason,
    SectionKey,
    Signals,
    Total,
    Where,
    cents_of,
    change_words,
    changes_of,
    count_changes,
    date_moves,
    day_in,
    flag_in,
    group_in,
    pick_cards,
    place,
    rating_in,
    reasons_of,
    total_of,
    value_change,
)
from apps.strategy_meeting.schemas import (
    StrategyAtRiskOut,
    StrategyCardOut,
    StrategyChangeOut,
    StrategyChangesOut,
    StrategyDroppedOut,
    StrategyFact,
    StrategyGroupOut,
    StrategyHistoryOut,
    StrategyListCheckTileOut,
    StrategyNextActionOut,
    StrategyNotShownOut,
    StrategyPersonOut,
    StrategyProjectOut,
    StrategyProjectPanelOut,
    StrategyProjectsOut,
    StrategyQuarterOut,
    StrategyRealisticTotalOut,
    StrategyReasonOut,
    StrategyRepOut,
    StrategySectionOut,
    StrategySourceOut,
)
from apps.strategy_meeting.tables import SECTIONS, Action, MeetingProject, Project, Update
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import FieldMap, counted, load_field_map
from core.hubspot.models import HubSpotDeal
from core.hubspot.sync import last_good
from core.quarters import quarter_start

MOVES_WEEKS: Final = 13  # a date's moves count over the meetings of the last 13 weeks (TBC)
HISTORY_MOST: Final = 20
NEWS: Final = "news"  # the written-ahead kind Part 6 writes


@dataclass(frozen=True)
class Person:
    """Who is looking. `runs`: the Run tick, and not a Viewer (sign-in off: yes)."""

    user_id: uuid.UUID | None
    runs: bool
    read_only: bool  # a Viewer: changes nothing


NOBODY: Final = Person(None, False, True)  # a job: nothing is anybody's


def project_not_found() -> Problem:
    return Problem(
        404,
        "Project not found",
        "That project isn't on the key projects list. It may have been taken off.",
        code="project_not_found",
    )


def project_off_list() -> Problem:
    """A project's panel once it was taken off the list (K-REVIEW finding 13): not "not found",
    so the website can say so and offer the way back."""
    return Problem(
        404,
        "Not on the list now",
        "This project was taken off the key projects list, so its panel isn't open any more.",
        code="project_off_list",
    )


@dataclass(frozen=True)
class Listing:
    """The list as it stands: the page, each row and card by project, and the cards' facts for
    the question writer."""

    page: StrategyProjectsOut
    rows: Mapping[uuid.UUID, StrategyProjectOut]
    cards: Mapping[uuid.UUID, StrategyCardOut]
    questions: tuple[flags.CardFacts, ...]
    descriptions: Mapping[uuid.UUID, str | None]  # the mapped description field
    week: Week
    # Part 6: the realistic total's facts for its writer (`synced.py`). None: AI task 10 is off,
    # or there is no range to explain.
    total_facts: total.TotalFacts | None = None


# --- The people on the list ----------------------------------------------------------------------


@dataclass(frozen=True)
class _People:
    owner_names: Mapping[str, str]  # HubSpot owner id → name
    linked: Mapping[str, frozenset[uuid.UUID]]  # HubSpot owner id → accounts
    by_name: Mapping[str, str]  # a HubSpot owner's name in lower case → their id
    accounts: Mapping[uuid.UUID, str]  # account → name

    def of_owner(self, owner_id: str | None, name: str | None) -> StrategyRepOut | None:
        shown = (name or "").strip() or (self.owner_names.get(owner_id) if owner_id else None)
        if not shown:
            return None
        accounts = sorted(self.linked.get(owner_id, ()), key=str) if owner_id else []
        return StrategyRepOut(account_id=accounts[0] if accounts else None, name=shown)

    def of_account(self, account_id: uuid.UUID | None) -> StrategyRepOut | None:
        name = self.accounts.get(account_id) if account_id is not None else None
        return StrategyRepOut(account_id=account_id, name=name) if name else None

    def of_text(self, value: str | None) -> StrategyRepOut | None:
        """A rep as a mapped field gives them: HubSpot's owner id, or the owner's name."""
        text = (value or "").strip()
        if not text:
            return None
        if text.isascii() and text.isdigit():
            return self.of_owner(text, None)
        owner_id = self.by_name.get(text.lower())
        return (
            self.of_owner(owner_id, text)
            if owner_id
            else StrategyRepOut(account_id=None, name=text)
        )


async def _people(
    session: AsyncSession,
    listed: Sequence[project_store.Listed],
    saved: Mapping[uuid.UUID, Update],
    actions: Mapping[uuid.UUID, Action],
) -> _People:
    accounts = {item.project.cr_rep_id for item in listed}
    accounts |= {action.owner_id for action in actions.values()}
    accounts |= {update.saved_next_action_owner_id for update in saved.values()}
    found = await team_store.by_ids(session, [account for account in accounts if account])
    return _People(
        owner_names=await team_store.owner_names(session),
        linked=await team_store.linked(session),
        by_name=await team_store.owner_ids_by_name(session),
        accounts={account.id: account.name for account in found},
    )


# --- One project ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Item:
    """One project worked out, before the cards are picked."""

    project: Project
    deal: HubSpotDeal | None
    company_name: str | None
    deal_name: str
    location: str | None
    group: GroupKey
    focus: bool
    rating: int | None
    strategy_on: date | None
    close_on: date | None
    cents: int | None
    placed: Placed
    history: tuple[date, ...]
    moves: int
    status: str | None
    status_on: date | None
    next_action: StrategyNextActionOut | None
    bd_rep: StrategyRepOut | None
    cr_rep: StrategyRepOut | None
    last_activity: date | None
    description: str | None
    reasons: tuple[Reason, ...]
    changes: tuple[Change, ...]


def _mapped(
    settings: Settings, field: TabField, deal: HubSpotDeal | None, field_map: FieldMap
) -> tuple[bool, str | None]:
    """(whether the field is mapped to HubSpot, its value in the copy)."""
    spot = fields.place(settings, field)
    if spot.hubspot is None:
        return False, None
    return True, fields.copy_value(deal, spot.hubspot, field_map) if deal is not None else None


def _group(value: str) -> GroupKey:
    return "cr" if value == "cr" else "bd"


_SECTION_KEYS: Final[Mapping[str, SectionKey]] = {key: key for key in SECTION_NAMES}
_GROUPS: Final[tuple[GroupKey, ...]] = ("bd", "cr")
ActionSource = Literal["action", "update", "hubspot"]


def _section(value: str | None) -> SectionKey | None:
    return _SECTION_KEYS.get(value) if value is not None else None


def _this_quarter(value: str) -> bool:
    key = _section(value)
    return key is not None and SECTION_QUARTER[key] == "this"


@dataclass(frozen=True)
class Spot:
    """Where a project sits on the list, by the field map (choice 5): its group, Focus
    follow-up, rating, dates and value, and the section they put it in (`rules.place`)."""

    group: GroupKey
    focus: bool
    rating: int | None
    strategy_on: date | None
    strategy_mapped: bool  # the strategy date is HubSpot's field
    close_on: date | None
    cents: int | None
    placed: Placed


def spot_of(
    project: Project,
    deal: HubSpotDeal | None,
    *,
    settings: Settings,
    field_map: FieldMap,
    quarters: Quarters,
) -> Spot:
    """Where the project sits, as the grid shows it. The grid and Status updates' cards both
    read it from here, so a card's section is always the grid's."""
    mapped, text = _mapped(settings, "group", deal, field_map)
    group = (group_in(text) if mapped else None) or _group(project.group_key)
    mapped, text = _mapped(settings, "focus", deal, field_map)
    focus = group == "bd" and bool(flag_in(text) if mapped else project.focus)
    mapped, text = _mapped(settings, "rating", deal, field_map)
    rating = rating_in(text) if mapped else project.rating
    strategy_mapped, text = _mapped(settings, "strategy_date", deal, field_map)
    strategy_on = day_in(text) if strategy_mapped else project.strategy_on
    close_on = deal.close_date if deal is not None else None
    cents = cents_of(deal.amount_aud) if deal is not None else None
    return Spot(
        group=group,
        focus=focus,
        rating=rating,
        strategy_on=strategy_on,
        strategy_mapped=strategy_mapped,
        close_on=close_on,
        cents=cents,
        placed=place(group, focus, strategy_on, close_on, quarters),
    )


def sections_of(
    settings: Settings, today: date, items: Iterable[project_store.OnList]
) -> dict[uuid.UUID, SectionKey]:
    """Each project's section on the grid, by project, for a `today` (a Melbourne day)."""
    field_map = load_field_map()
    quarters = Quarters.of(today)
    return {
        item.project.id: spot_of(
            item.project, item.deal, settings=settings, field_map=field_map, quarters=quarters
        ).placed.section
        for item in items
    }


def location_of(settings: Settings, item: project_store.Listed, field_map: FieldMap) -> str | None:
    """Where the project is: the mapped location field, else the company's city (TBC)."""
    mapped, location = _mapped(settings, "location", item.deal, field_map)
    return (location if mapped else None) or item.city


def copy_of(copy: MeetingProject) -> Copy:
    """A meeting's copy of a project, as the list's changes compare it."""
    return Copy(
        copy.hubspot_deal_id, copy.section, copy.amount_cents, copy.strategy_on, copy.close_on
    )


def _next_action(
    settings: Settings,
    deal: HubSpotDeal | None,
    action: Action | None,
    latest: Update | None,
    people: _People,
    today: date,
    field_map: FieldMap,
) -> tuple[StrategyNextActionOut | None, Where]:
    """The next action and where it is kept (see the module text)."""

    def out(
        what: str, due: date | None, owner: StrategyRepOut | None, source: ActionSource
    ) -> StrategyNextActionOut:
        return StrategyNextActionOut(
            what=what, due_on=due, owner=owner, late=due is not None and due < today, source=source
        )

    if action is not None:
        return out(action.what, action.due_on, people.of_account(action.owner_id), "action"), (
            "Contour HQ"
        )
    mapped, text = _mapped(settings, "next_action", deal, field_map)
    if mapped and text:
        return out(text, None, None, "update"), "HubSpot"
    if not mapped and latest is not None and latest.saved_next_action:
        owner = people.of_account(latest.saved_next_action_owner_id)
        return out(latest.saved_next_action, latest.saved_next_action_on, owner, "update"), (
            "Contour HQ"
        )
    if deal is not None and deal.next_step and deal.next_step.strip():
        return out(deal.next_step.strip(), None, None, "hubspot"), "HubSpot"
    return None, "Contour HQ"


def _item(
    item: project_store.Listed,
    *,
    settings: Settings,
    field_map: FieldMap,
    quarters: Quarters,
    week: Week,
    saved: Mapping[uuid.UUID, Update],
    actions: Mapping[uuid.UUID, Action],
    copies: Sequence[MeetingProject],
    then: MeetingProject | None,
    people: _People,
) -> _Item:
    project, deal = item.project, item.deal
    today = quarters.today
    spot = spot_of(project, deal, settings=settings, field_map=field_map, quarters=quarters)
    strategy_on, close_on, cents, placed = spot.strategy_on, spot.close_on, spot.cents, spot.placed
    history = tuple(
        found
        for found in (
            copy.strategy_on if placed.kind == "strategy" else copy.close_on for copy in copies
        )
        if found is not None
    )
    latest = saved.get(project.id)
    mapped, status = _mapped(settings, "status", deal, field_map)
    if not mapped:
        status = latest.saved_text if latest is not None else None
    next_action, action_from = _next_action(
        settings, deal, actions.get(project.id), latest, people, today, field_map
    )
    mapped, rep = _mapped(settings, "cr_rep", deal, field_map)
    cr_rep = people.of_text(rep) if mapped else people.of_account(project.cr_rep_id)
    _, description = _mapped(settings, "description", deal, field_map)
    last_activity = (
        today_of(deal.last_activity) if deal is not None and deal.last_activity else None
    )
    last_held = week.facts.last_held_on
    talk_first = project.talk_first_on
    signals = Signals(
        put_first=talk_first is not None and (last_held is None or talk_first > last_held),
        date_kind=placed.kind,
        day=placed.day,
        day_from="HubSpot" if placed.kind == "close" or spot.strategy_mapped else "Contour HQ",
        history=history,
        last_activity=last_activity,
        created_on=deal.created_in_hubspot if deal is not None else None,
        has_next_action=next_action is not None,
        next_action_on=next_action.due_on if next_action is not None else None,
        next_action_from=action_from,
    )
    now_copy = Copy(project.hubspot_deal_id, placed.section, cents, strategy_on, close_on)
    then_copy = copy_of(then) if then is not None else None
    return _Item(
        project=project,
        deal=deal,
        company_name=(item.company_name or "").strip() or project.company_name,
        deal_name=deal.name if deal is not None and deal.name.strip() else project.deal_name,
        location=location_of(settings, item, field_map),
        group=spot.group,
        focus=spot.focus,
        rating=spot.rating,
        strategy_on=strategy_on,
        close_on=close_on,
        cents=cents,
        placed=placed,
        history=history,
        moves=date_moves([*history, placed.day]),
        status=status,
        status_on=today_of(latest.saved_at) if latest is not None and latest.saved_at else None,
        next_action=next_action,
        bd_rep=people.of_owner(deal.owner_id, deal.owner) if deal is not None else None,
        cr_rep=cr_rep,
        last_activity=last_activity,
        description=description,
        reasons=reasons_of(
            signals,
            today,
            quiet_weeks=settings.strategy_meeting_quiet_weeks,
            moved_times=settings.strategy_meeting_moved_times,
        ),
        changes=changes_of(then_copy, now_copy) if week.last is not None else (),
    )


def change_out(change: Change) -> StrategyChangeOut:
    """One change since the last meeting, as the grid and the meeting screen show it."""
    return StrategyChangeOut(
        kind=change.kind,
        from_cents=change.from_cents,
        to_cents=change.to_cents,
        from_on=change.from_on,
        to_on=change.to_on,
        from_section=_section(change.from_section),
        to_section=_section(change.to_section),
    )


def _row(
    item: _Item,
    *,
    person: Person,
    owners: frozenset[uuid.UUID],
    ready: bool,
    waiting: frozenset[uuid.UUID],
    talk_first: bool,
    news: bool,
    moved_times: int,
) -> StrategyProjectOut:
    project, deal, placed = item.project, item.deal, item.placed
    mine = person.user_id is not None and person.user_id in owners
    return StrategyProjectOut(
        id=project.id,
        hubspot_deal_id=project.hubspot_deal_id,
        deal_name=item.deal_name,
        company_name=item.company_name,
        location=item.location,
        stage=deal.stage if deal is not None else None,
        group=item.group,
        section=placed.section,
        focus=item.focus,
        amount_cents=item.cents,
        strategy_on=item.strategy_on,
        close_on=item.close_on,
        date_kind=placed.kind,
        date_on=placed.day,
        date_passed=placed.date_passed,
        date_moves=item.moves,
        date_moved=placed.day is not None and item.moves >= moved_times,
        after_next_quarter=placed.after_next,
        rating=item.rating,
        status=item.status,
        status_on=item.status_on,
        my_draft=person.user_id is not None and person.user_id in waiting,
        ready=ready,
        bd_rep=item.bd_rep,
        cr_rep=item.cr_rep,
        mine=mine,
        can_change=person.runs or (mine and not person.read_only),
        next_action=item.next_action,
        new=any(change.kind == "new" for change in item.changes),
        talk_first=talk_first,
        value_change_cents=value_change(item.changes),
        changes=[change_out(change) for change in item.changes],
        in_the_news=news,
        in_copy=deal is not None,
        hubspot_url=deal.hubspot_url if deal is not None else None,
        version=project.version,
    )


def _question_view(item: _Item) -> flags.QuestionView:
    return flags.QuestionView(
        project_id=item.project.id,
        group=item.group,
        section=item.placed.section,
        reasons=item.reasons,
        date_kind=item.placed.kind,
        day=item.placed.day,
        history=item.history,
        strategy_on=item.strategy_on,
        close_on=item.close_on,
        cents=item.cents,
        rating=item.rating,
        last_activity=item.last_activity,
        has_next_action=item.next_action is not None,
        next_action_on=item.next_action.due_on if item.next_action is not None else None,
        company_name=item.company_name,
        deal_name=item.deal_name,
        status=item.status,
        next_action=item.next_action.what if item.next_action is not None else None,
    )


def _order(row: StrategyProjectOut) -> tuple[bool, date, int, str, str]:
    """Within a section: by date, the soonest first, then the biggest value, then by name."""
    return (
        row.date_on is None,
        row.date_on or date.max,
        -(row.amount_cents or 0),
        (row.company_name or "").lower(),
        row.deal_name.lower(),
    )


def _groups(rows: Iterable[StrategyProjectOut]) -> tuple[list[StrategyGroupOut], dict[str, Total]]:
    by_section: dict[str, list[StrategyProjectOut]] = {key: [] for key in SECTIONS}
    for row in rows:
        by_section[row.section].append(row)
    totals: dict[str, Total] = {}
    groups: list[StrategyGroupOut] = []
    for group in _GROUPS:
        sections: list[StrategySectionOut] = []
        group_total = Total()
        for key in GROUP_SECTIONS[group]:
            projects = sorted(by_section[key], key=_order)
            total = total_of(row.amount_cents for row in projects)
            totals[key] = total
            group_total = group_total.plus(total)
            sections.append(
                StrategySectionOut(
                    key=key,
                    name=SECTION_NAMES[key],
                    quarter=SECTION_QUARTER[key],
                    count=total.count,
                    total_cents=total.cents,
                    no_value=total.no_value,
                    projects=projects,
                )
            )
        groups.append(
            StrategyGroupOut(
                key=group,
                name=GROUP_NAMES[group],
                count=group_total.count,
                total_cents=group_total.cents,
                no_value=group_total.no_value,
                sections=sections,
            )
        )
    return groups, totals


def _quarter(
    first: date, last: date, words: str, total: Total, change: int | None
) -> StrategyQuarterOut:
    return StrategyQuarterOut(
        first_day=first,
        last_day=last,
        words=words,
        count=total.count,
        total_cents=total.cents,
        no_value=total.no_value,
        change_cents=change,
    )


# --- Part 6: the monthly check's tile and the realistic total ------------------------------------


async def _check_tile(
    session: AsyncSession, on_list: Iterable[str]
) -> StrategyListCheckTileOut | None:
    """What is still to do from the newest monthly check. None: no check yet."""
    row = await written_store.newest_ready(session, check_rules.KIND)
    saved = check_rules.saved_of(row.extra if row is not None else None)
    if saved is None:
        return None
    found = check_rules.counts(saved, on_list)
    return StrategyListCheckTileOut(
        checked_on=saved.checked_on,
        to_add=found.to_add,
        to_drop=found.to_drop,
        words=found.words,
        ai=saved.ai,
    )


async def _realistic(
    session: AsyncSession,
    settings: Settings,
    week: Week,
    quarters: Quarters,
    items: Sequence[_Item],
    rows: Mapping[uuid.UUID, StrategyProjectOut],
) -> tuple[StrategyRealisticTotalOut | None, total.TotalFacts | None]:
    """This quarter's likely range and its Why?, while AI task 10 is on (see the module text)."""
    if not settings.ai_strategy_total_enabled:
        return None, None
    copied = await meeting_store.recent_copies(session, total_rules.MEETINGS_READ)
    slips = total_rules.slips_of(
        [
            total_rules.Held(
                on,
                tuple(
                    total_rules.seen_of(line.deal_id, line.section, line.strategy_on, line.close_on)
                    for line in lines
                ),
            )
            for on, lines in copied
        ]
    )
    in_quarter = [row for row in rows.values() if row.section in total_rules.NOW_SECTIONS]
    left = total_rules.meetings_left(week.schedule, week.meeting_on, quarters.this_last)
    found = total_rules.likely((row.amount_cents for row in in_quarter), slips, left)
    if found is None:
        return (
            StrategyRealisticTotalOut(
                meetings=slips.meetings,
                meetings_needed=total_rules.MEETINGS_NEEDED,
                low_cents=None,
                high_cents=None,
                why=[],
                ai_written=False,
                at_risk=[],
            ),
            None,
        )
    active = {item.project.id: item.last_activity for item in items}
    today = quarters.today
    views = [
        total_rules.AtRiskView(
            project_id=row.id,
            company_name=row.company_name,
            deal_name=row.deal_name,
            cents=row.amount_cents,
            date_kind=row.date_kind,
            day=row.date_on,
            passed=row.date_passed,
            moves=row.date_moves,
            quiet_days=(today - last).days if (last := active.get(row.id)) is not None else None,
        )
        for row in in_quarter
    ]
    risks = total_rules.at_risk(views, today, quiet_days=settings.strategy_meeting_quiet_weeks * 7)
    view = total.TotalView(
        first_day=quarters.this_first, today=today, likely=found, slips=slips, risks=tuple(risks)
    )
    facts = total.facts_for(view, names_ok=settings.hubspot_names_to_claude_ok)
    lines, by_ai = total.shown(
        await written_store.by_subject(session, total.KIND, facts.subject), facts
    )
    return (
        StrategyRealisticTotalOut(
            meetings=slips.meetings,
            meetings_needed=total_rules.MEETINGS_NEEDED,
            low_cents=found.low_cents,
            high_cents=found.high_cents,
            why=lines,
            ai_written=by_ai,
            at_risk=[
                StrategyAtRiskOut(
                    project_id=risk.view.project_id,
                    company_name=risk.view.company_name,
                    deal_name=risk.view.deal_name,
                    words=risk.words,
                )
                for risk in risks
            ],
        ),
        facts,
    )


async def read_list(
    session: AsyncSession, settings: Settings, now: datetime, person: Person
) -> Listing:
    """The list as `person` sees it (see the module text)."""
    week = await read_week(session, settings, now)
    quarters = Quarters.of(week.today)
    field_map = load_field_map()
    listed = await project_store.listed(session)
    ids = [item.project.id for item in listed]
    standing = {item.project_id: item for item in await read_standing(session, settings, week)}
    saved = await update_store.latest_saved(session, ids)
    waiting = await update_store.waiting_owners(session, ids, week.meeting_on)
    actions = await action_store.first_open(session, ids)
    then_rows = await meeting_store.items(session, week.last.id) if week.last else []
    since = week.today - timedelta(weeks=MOVES_WEEKS)
    copies = await meeting_store.copies_since(session, ids, since)
    # News that matters shows only while AI's news is on (Part 6): it is searched each week then.
    on = settings.ai_strategy_news_enabled
    news = await written_store.ready_projects(session, NEWS, ids) if on else frozenset()
    written = await written_store.by_projects(session, flags.KIND, ids)
    people = await _people(session, listed, saved, actions)
    then_by_deal = {row.hubspot_deal_id: row for row in then_rows}

    items = [
        _item(
            entry,
            settings=settings,
            field_map=field_map,
            quarters=quarters,
            week=week,
            saved=saved,
            actions=actions,
            copies=copies.get(entry.project.id, []),
            then=then_by_deal.get(entry.project.hubspot_deal_id),
            people=people,
        )
        for entry in listed
    ]
    by_id = {item.project.id: item for item in items}

    picked = pick_cards(
        (
            Candidate(
                item.project.id,
                item.reasons,
                item.cents,
                f"{item.company_name or ''} {item.deal_name}",
            )
            for item in items
        ),
        settings.strategy_meeting_first_cards,
    )
    cards: dict[uuid.UUID, StrategyCardOut] = {}
    questions: list[flags.CardFacts] = []
    for candidate in picked:
        item = by_id[candidate.project_id]
        facts = flags.facts_for(_question_view(item), names_ok=settings.hubspot_names_to_claude_ok)
        questions.append(facts)
        cards[item.project.id] = StrategyCardOut(
            project_id=item.project.id,
            company_name=item.company_name,
            deal_name=item.deal_name,
            group=item.group,
            section=item.placed.section,
            reasons=[
                StrategyReasonOut(kind=reason.kind, words=reason.words, source=reason.source)
                for reason in item.reasons
            ],
            ask=(item.cr_rep or item.bd_rep) if item.group == "cr" else item.bd_rep,
            question=flags.shown_question(
                written.get(item.project.id),
                facts,
                on=settings.ai_strategy_question_enabled,
            ),
            company_key=(item.deal.hubspot_company_id or None) if item.deal is not None else None,
        )

    rows: dict[uuid.UUID, StrategyProjectOut] = {}
    for item in items:
        stand = standing.get(item.project.id)
        rows[item.project.id] = _row(
            item,
            person=person,
            owners=stand.owners if stand is not None else frozenset(),
            ready=stand.ready if stand is not None else False,
            waiting=waiting.get(item.project.id, frozenset()),
            talk_first=item.project.id in cards,
            news=item.project.id in news,
            moved_times=settings.strategy_meeting_moved_times,
        )

    groups, totals = _groups(rows.values())
    this_total = totals["bd_now"].plus(totals["cr_now"])
    next_total = totals["bd_next"].plus(totals["cr_next"])
    change: int | None = None
    if week.last is not None and quarter_start(week.last.meeting_on) == quarters.this_first:
        then_total = total_of(row.amount_cents for row in then_rows if _this_quarter(row.section))
        change = this_total.cents - then_total.cents

    on_list = {item.project.hubspot_deal_id for item in items}
    dropped = [row for row in then_rows if row.hubspot_deal_id not in on_list]
    changes: StrategyChangesOut | None = None
    if week.last is not None:
        counts = count_changes([item.changes for item in items], taken_off=len(dropped))
        changes = StrategyChangesOut(
            since_on=week.last.meeting_on,
            projects=counts.projects,
            new=counts.new,
            taken_off=counts.taken_off,
            values_up=counts.values_up,
            values_down=counts.values_down,
            dates_moved=counts.dates_moved,
            sections_moved=counts.sections_moved,
            words=change_words(counts),
            dropped=[
                StrategyDroppedOut(
                    hubspot_deal_id=row.hubspot_deal_id,
                    deal_name=row.deal_name,
                    company_name=row.company_name,
                    section=_section(row.section) or "bd_next",
                    amount_cents=row.amount_cents,
                )
                for row in dropped
            ],
        )

    check_tile = await _check_tile(session, on_list) if person.runs else None
    realistic, total_facts = await _realistic(session, settings, week, quarters, items, rows)

    copied = await last_good(session)
    full = await last_good(session, "full")
    page = StrategyProjectsOut(
        today=week.today,
        meeting_on=week.meeting_on,
        meeting_at=week.meeting_at,
        this_quarter=_quarter(
            quarters.this_first, quarters.this_last, quarters.this_words, this_total, change
        ),
        next_quarter=_quarter(
            quarters.next_first, quarters.next_last, quarters.next_words, next_total, None
        ),
        groups=groups,
        cards=list(cards.values()),
        changes=changes,
        count=len(items),
        copied_at=copied.started_at if copied is not None else None,
        not_shown=(
            StrategyNotShownOut(
                count=counted(full.warnings or [], "no_company"), as_of=full.started_at
            )
            if full is not None
            else None
        ),
        can_run=person.runs,
        moved_times=settings.strategy_meeting_moved_times,
        list_check=check_tile,
        realistic_total=realistic,
    )
    return Listing(
        page=page,
        rows=rows,
        cards=cards,
        questions=tuple(questions),
        descriptions={item.project.id: item.description for item in items},
        week=week,
        total_facts=total_facts,
    )


# --- The panel -----------------------------------------------------------------------------------

# The panel's facts, and the tab field each follows (None: always the deal's own in HubSpot).
_FACTS: Final[tuple[tuple[StrategyFact, TabField | None, str], ...]] = (
    ("value", None, "Amount"),
    ("close_on", None, "Close Date"),
    ("strategy_on", "strategy_date", ""),
    ("rating", "rating", ""),
    ("group", "group", ""),
    ("focus", "focus", ""),
    ("status", "status", ""),
    ("next_action", "next_action", ""),
    ("bd_rep", None, "Deal Owner"),
    ("cr_rep", "cr_rep", ""),
    ("location", "location", ""),
    ("description", "description", ""),
)


def sources(settings: Settings) -> list[StrategySourceOut]:
    """Where each of the panel's facts is from, in words."""
    found: list[StrategySourceOut] = []
    for fact, field, own in _FACTS:
        if field is None:
            found.append(
                StrategySourceOut(fact=fact, where="hubspot", words=f"From HubSpot's {own}.")
            )
            continue
        spot = fields.place(settings, field)
        if spot.hubspot is not None:
            words = f"From HubSpot's {fields.field_words(spot.hubspot)}."
            found.append(StrategySourceOut(fact=fact, where="hubspot", words=words))
        elif fact == "location":
            words = "From the company's city in HubSpot."
            found.append(StrategySourceOut(fact=fact, where="hubspot", words=words))
        elif fact == "next_action":
            words = (
                "From an open action from a meeting, else the last status update, else "
                "HubSpot's next step."
            )
            found.append(StrategySourceOut(fact=fact, where="contour", words=words))
        elif spot.where == "nowhere":
            words = "Shows once it is mapped to a HubSpot field."
            found.append(StrategySourceOut(fact=fact, where="nowhere", words=words))
        else:
            found.append(StrategySourceOut(fact=fact, where="contour", words="Kept in Contour HQ."))
    return found


async def panel(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    person: Person,
    project_id: uuid.UUID,
) -> StrategyProjectPanelOut:
    """One project's panel. 404 `project_off_list` once it was taken off the list, and
    `project_not_found` when it never was a project."""
    listing = await read_list(session, settings, now, person)
    row = listing.rows.get(project_id)
    if row is None:
        project = await project_store.by_id(session, project_id)
        if project is not None and project.removed_at is not None:
            raise project_off_list()
        raise project_not_found()
    lines = await project_store.history(session, project_id, most=HISTORY_MOST)
    accounts = await team_store.by_ids(
        session, [line.changed_by for line in lines if line.changed_by]
    )
    names = {account.id: account.name for account in accounts}
    week = listing.week
    return StrategyProjectPanelOut(
        project=row,
        group_name=GROUP_NAMES[row.group],
        section_name=SECTION_NAMES[row.section],
        card=listing.cards.get(project_id),
        since_on=week.last.meeting_on if week.last is not None else None,
        description=listing.descriptions.get(project_id),
        sources=sources(settings),
        history=[
            StrategyHistoryOut(
                at=line.changed_at,
                field=line.field,
                from_value=line.from_value,
                to_value=line.to_value,
                via=line.via,
                by=(
                    StrategyPersonOut(id=line.changed_by, name=names[line.changed_by])
                    if line.changed_by is not None and line.changed_by in names
                    else None
                ),
            )
            for line in lines
        ],
    )
