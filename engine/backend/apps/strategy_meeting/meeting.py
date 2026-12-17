"""Start meeting (PLAN-V38 T4-1, choices 7, 23 and 24): the chair runs the meeting one project at
a time, on a shared screen.

- **Start** (`start`): the Run tick only. One meeting is open at a time: a second Start while
  one is open is refused (409 `meeting_open`, with the open meeting's id), and the database's
  own rule stops two Starts at once. A second chair's browser opens the same meeting
  (`GET /meetings/current`), and both see what the other did.
- **The copy:** Start copies the list as it stands into `meeting_projects`: each project's
  section, its place, its value, dates, rating, status, next action, reps, flags and whether it
  was ready. The meeting runs on that copy, and End keeps it: the minutes show the list as it
  stood that day, whatever changes after.
- **The order** (`meeting_order.py`): step 0 is "Last meeting's actions" ("Agreed on Tue 9 Dec ·
  5 of 7 done", each ticked as Contour HQ has it from HubSpot), then "Talk about these first",
  then each section.
- **Next** marks the project on screen discussed. **Nothing to discuss** moves on without the
  mark. Back moves back. Each click says which step to show, so two clicks on Next land on one
  step.
- **On screen:** the step ("2 of 19"), when it started ("Started 9:00 am"), "4 of 18 discussed ·
  3 actions", and "So far": the actions and HubSpot changes agreed, and this quarter's totals
  now and at the start.
- **Who came** starts as the chair and the people on the team (`team`: either tick, and not a
  Viewer) who own a project on the list; the chair changes it on the minutes (`PUT /came`), by
  the same rule.

Start and the screen read Contour HQ's own tables and its copy of HubSpot: no AI, no HubSpot.
"""

import logging
import uuid
from collections.abc import Mapping, Sequence
from datetime import date
from decimal import Decimal
from typing import Final, Literal

from sqlalchemy.exc import IntegrityError

from apps.strategy_meeting import (
    agreed_store,
    fields,
    meeting_store,
    note_store,
    project_list,
    project_store,
    team_store,
    update_store,
    win_plan,
    written_store,
)
from apps.strategy_meeting import news as written_news
from apps.strategy_meeting.agreements import change_out, effective_values, gone_keys
from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.meeting_context import (
    Ask,
    came_ids,
    get_meeting,
    get_open,
    not_on_meeting,
    not_on_team,
    people,
    team,
)
from apps.strategy_meeting.meeting_order import (
    GROUP_TITLES,
    LAST_TITLE,
    Candidate,
    Valued,
    place,
    plural,
    short_day,
    totals,
)
from apps.strategy_meeting.meeting_words import clock_words, done_words, read_day
from apps.strategy_meeting.notes import ai_on, note_out
from apps.strategy_meeting.rules import Change, changes_of, is_ready, owners, value_change
from apps.strategy_meeting.schemas import (
    StrategyActionStatus,
    StrategyCameIn,
    StrategyLastActionsOut,
    StrategyMeetingActionOut,
    StrategyMeetingGroupOut,
    StrategyMeetingItemOut,
    StrategyMeetingOut,
    StrategyNewsOut,
    StrategyPersonOut,
    StrategySection,
    StrategySoFarOut,
    StrategyStepIn,
    StrategyWinPlanOut,
)
from apps.strategy_meeting.tables import CENTS_MAX, Action, Meeting, MeetingProject, Update
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotDeal

log = logging.getLogger(__name__)

HUBSPOT_WORDS: Final = "Nothing goes to HubSpot until you check the minutes and send."
NO_LAST_WORDS: Final = "No actions from the last meeting."


# --- Problems, in plain words ------------------------------------------------------------------


def already_open(meeting: Meeting, chair: str | None) -> Problem:
    started = clock_words(meeting.started_at.astimezone(MELBOURNE).time())
    who = f" by {chair}" if chair else ""
    return Problem(
        409,
        "A meeting is already open",
        f"A meeting started at {started} on {short_day(meeting.meeting_on)}{who}. Open it, or "
        "end it first.",
        code="meeting_open",
        meeting_id=str(meeting.id),
    )


def bad_step(steps: int) -> Problem:
    return Problem(
        422,
        "That step isn't in the meeting",
        f"The meeting has {plural(steps, 'step')}. Go to one of them.",
        code="meeting_step_invalid",
    )


# --- Start ------------------------------------------------------------------------------------


def _cents(amount: Decimal | None) -> int | None:
    if amount is None or amount < 0:
        return None
    return min(int((amount * 100).to_integral_value()), CENTS_MAX)


def _rating(value: str | None) -> int | None:
    if value is None:
        return None
    text = value.strip().split(".")[0]
    return int(text) if text.isascii() and text.isdigit() and 1 <= int(text) <= 5 else None


def _first_by_name(
    accounts: Mapping[uuid.UUID, team_store.Account], ids: frozenset[uuid.UUID]
) -> team_store.Account | None:
    """One of these accounts: the first by name."""
    found = sorted(
        (accounts[i] for i in ids if i in accounts), key=lambda a: (a.name.lower(), str(a.id))
    )
    return found[0] if found else None


def _owner_id(value: str | None, by_name: Mapping[str, str]) -> str | None:
    """A Client relations rep as the copy has it: HubSpot's owner id, or the owner's name."""
    if not value:
        return None
    text = value.strip()
    if text.isascii() and text.isdigit():
        return text
    return by_name.get(text.lower())


def _put_first(talk_first_on: date | None, today: date, last: Meeting | None) -> bool:
    """ "Put it first next week" chose this meeting: its day has come, and no meeting was held on
    it or after it yet."""
    if talk_first_on is None or talk_first_on > today:
        return False
    return last is None or talk_first_on > last.meeting_on


def _status(settings: Settings, deal: HubSpotDeal | None, update: Update | None) -> str | None:
    if update is not None and update.saved_text:
        return update.saved_text
    return fields.value(settings, "status", deal, None)


def _next_action(settings: Settings, deal: HubSpotDeal | None, update: Update | None) -> str | None:
    if update is not None and update.saved_next_action:
        return update.saved_next_action
    return fields.value(settings, "next_action", deal, None)


async def start(ask: Ask) -> Meeting:
    """Starts the meeting, with its copy of the list (see the module text). Raises 409
    `meeting_open` while one is open."""
    session, settings, now, today = ask.session, ask.settings, ask.now, ask.today
    opened = await meeting_store.open_meeting(session)
    if opened is not None:
        chair = (
            (await people(session, [opened.chair_id])).get(opened.chair_id)
            if opened.chair_id
            else None
        )
        raise already_open(opened, chair.name if chair is not None else None)
    listed = await project_store.on_list(session)
    ids = [item.project.id for item in listed]
    last = await meeting_store.last_ended(session)
    updates = await update_store.latest_saved(session, ids)
    late = await agreed_store.late_since(session, ids, today)
    linked = await team_store.linked(session)
    with_hubspot = {account for accounts in linked.values() for account in accounts}
    cr_field = fields.place(settings, "cr_rep").hubspot
    by_name = await team_store.owner_ids_by_name(session) if cr_field else {}
    cr_said = {
        item.project.id: fields.copy_value(item.deal, cr_field)
        for item in listed
        if cr_field is not None and item.deal is not None
    }
    cr_owner = {project_id: _owner_id(said, by_name) for project_id, said in cr_said.items()}
    names = await meeting_store.owner_names(
        session,
        [*(item.deal.owner_id for item in listed if item.deal is not None), *cr_owner.values()],
    )
    kept_reps = {item.project.cr_rep_id for item in listed if item.project.cr_rep_id is not None}
    accounts = {a.id: a for a in await team_store.by_ids(session, with_hubspot | kept_reps)}

    copies: dict[str, MeetingProject] = {}
    candidates: list[Candidate] = []
    came: set[uuid.UUID] = set()
    for item in listed:
        project, deal = item.project, item.deal
        update = updates.get(project.id)
        deal_owner = deal.owner_id if deal is not None else None
        rep_owner = cr_owner.get(project.id)
        bd_rep = _first_by_name(accounts, linked.get(deal_owner or "", frozenset()))
        if cr_field is None:
            cr_rep = accounts.get(project.cr_rep_id) if project.cr_rep_id else None
        else:
            cr_rep = _first_by_name(accounts, linked.get(rep_owner or "", frozenset()))
        cr_name = (
            cr_rep.name
            if cr_rep is not None
            else names.get(rep_owner or "") or (cr_said.get(project.id) if not rep_owner else None)
        )
        came |= owners(
            deal_owner,
            rep_owner,
            project.cr_rep_id if cr_field is None else None,
            linked,
            with_hubspot,
        )
        kept_day = project.strategy_on.isoformat() if project.strategy_on else None
        strategy_on = read_day(fields.value(settings, "strategy_date", deal, kept_day))
        kept_rating = str(project.rating) if project.rating else None
        close_on = deal.close_date if deal is not None else None
        copy = MeetingProject(
            project_id=project.id,
            hubspot_deal_id=project.hubspot_deal_id,
            deal_name=(deal.name if deal is not None else project.deal_name)[:300],
            company_name=project.company_name,
            amount_cents=_cents(deal.amount_aud if deal is not None else None),
            close_on=close_on,
            strategy_on=strategy_on,
            rating=_rating(fields.value(settings, "rating", deal, kept_rating)),
            status_text=_status(settings, deal, update),
            next_action=_next_action(settings, deal, update),
            next_action_on=update.saved_next_action_on if update is not None else None,
            owner_id=bd_rep.id if bd_rep is not None else None,
            owner_name=(
                names.get(deal_owner or "")
                or (deal.owner if deal is not None else None)
                or (bd_rep.name if bd_rep is not None else None)
            ),
            cr_rep_id=cr_rep.id if cr_rep is not None else None,
            cr_rep_name=cr_name[:200] if cr_name else None,
            ready=is_ready(
                saved_at=update.saved_at if update is not None else None,
                last_meeting_at=last.ended_at if last is not None else None,
                new_at=deal.last_activity if deal is not None else None,
            ),
            created_at=now,
        )
        copies[str(project.id)] = copy
        candidates.append(
            Candidate(
                key=str(project.id),
                name=copy.deal_name,
                group=project.group_key,
                focus=project.focus,
                amount_cents=copy.amount_cents,
                close_on=close_on,
                strategy_on=strategy_on,
                put_first=_put_first(project.talk_first_on, today, last),
                late_since=late.get(project.id),
                last_activity=deal.last_activity if deal is not None else None,
            )
        )
    placed = place(
        candidates,
        today,
        now,
        first_cards=settings.strategy_meeting_first_cards,
        quiet_weeks=settings.strategy_meeting_quiet_weeks,
    )
    chair_ids = [ask.user_id] if ask.user_id is not None else []
    on_team = {member.id for member in await team(session)}  # as Who came allows (`set_came`)
    came_first = [*chair_ids, *sorted(came & on_team, key=str)]
    meeting = Meeting(
        id=uuid.uuid4(),
        meeting_on=today,
        chair_id=ask.user_id,
        state="open",
        started_at=now,
        came=[str(person) for person in dict.fromkeys(came_first)],
        created_at=now,
        updated_at=now,
    )
    session.add(meeting)
    try:
        await session.flush()
    except IntegrityError:  # another Start won the race: one open meeting at a time
        await session.rollback()
        opened = await meeting_store.open_meeting(session)
        if opened is None:  # pragma: no cover - it ended in between
            raise
        raise already_open(opened, None) from None
    for spot in placed:
        copy = copies[spot.key]
        copy.meeting_id = meeting.id
        copy.section = spot.section
        copy.position = spot.step
        copy.flags = list(spot.flags)
        session.add(copy)
    await session.commit()
    log.info(
        "strategy_meeting_started", extra={"meeting_id": str(meeting.id), "projects": len(placed)}
    )
    return meeting


# --- The screen -------------------------------------------------------------------------------


def _status_of(value: str) -> StrategyActionStatus:
    return "done" if value == "done" else "closed" if value == "closed" else "open"


def section_of(value: str) -> StrategySection:
    match value:
        case "bd_next" | "bd_focus" | "cr_now" | "cr_next":
            return value
        case _:
            return "bd_now"


def action_out(
    action: Action,
    *,
    persons: Mapping[uuid.UUID, StrategyPersonOut],
    names: Mapping[str, str],
    replaces: Mapping[uuid.UUID, Action],
    gone: set[str],
    today: date,
    meeting_id: uuid.UUID,
) -> StrategyMeetingActionOut:
    """An action as the screens show it. `names`: the deals' names by HubSpot's id. `replaces`:
    the older action each newer one replaces. `meeting_id`: the meeting on screen, whose own
    actions may be taken back until they are sent."""
    older = replaces.get(action.id)
    sent = action.hubspot_task_id is not None or f"task:{action.id}" in gone
    return StrategyMeetingActionOut(
        id=action.id,
        meeting_id=action.meeting_id,
        project_id=action.project_id,
        deal_name=names.get(action.hubspot_deal_id or ""),
        what=action.what,
        owner=persons.get(action.owner_id) if action.owner_id is not None else None,
        due_on=action.due_on,
        status=_status_of(action.status),
        late=action.status == "open" and action.due_on < today,
        in_hubspot=action.hubspot_task_id is not None,
        replaces=older.id if older is not None else None,
        can_remove=action.meeting_id == meeting_id and not sent,
    )


async def last_meeting(
    ask: Ask, meeting: Meeting
) -> tuple[Meeting | None, list[Action], list[MeetingProject]]:
    """The meeting before this one, its actions and its copy of the list."""
    last = await meeting_store.last_ended(ask.session, before=meeting.started_at)
    if last is None:
        return None, [], []
    actions = await agreed_store.of_meeting(ask.session, last.id)
    return last, actions, await meeting_store.items(ask.session, last.id)


def changes_since(
    copy: MeetingProject, last: Meeting | None, then: Mapping[str, MeetingProject]
) -> tuple[Change, ...]:
    """What changed on a project between the meeting before this one and this meeting's copy,
    by Key projects' own rule (`rules.changes_of`). None before: no changes to show."""
    if last is None:
        return ()
    before = then.get(copy.hubspot_deal_id)
    return changes_of(
        project_list.copy_of(before) if before is not None else None, project_list.copy_of(copy)
    )


def last_out(
    last: Meeting | None, actions: Sequence[StrategyMeetingActionOut]
) -> StrategyLastActionsOut:
    """Step 0: what the meeting before this one agreed, and how much of it is done."""
    if last is None or not actions:
        return StrategyLastActionsOut(
            meeting_on=last.meeting_on if last is not None else None,
            words=NO_LAST_WORDS,
            done=0,
            total=0,
            actions=[],
        )
    done = sum(1 for action in actions if action.status == "done")
    return StrategyLastActionsOut(
        meeting_on=last.meeting_on,
        words=f"Agreed on {short_day(last.meeting_on)} · {done_words(done, len(actions))}",
        done=done,
        total=len(actions),
        actions=list(actions),
    )


def item_group(copy: MeetingProject) -> str:
    """Where a project is shown: first when code flagged it, else its own section."""
    return "first" if copy.flags else copy.section


def item_out(
    copy: MeetingProject,
    *,
    persons: Mapping[uuid.UUID, StrategyPersonOut],
    open_actions: Sequence[StrategyMeetingActionOut],
    today: date,
    location: str | None,
    news: bool,
    changes: Sequence[Change],
    plan: StrategyWinPlanOut | None = None,
    news_found: StrategyNewsOut | None = None,
) -> StrategyMeetingItemOut:
    """One project on screen. `location` and `news` are Key projects' own, as they are now;
    `changes`: since the meeting before this one (`changes_since`). `plan` and `news_found`: its
    win plan and its news that matters, as they were written ahead (Part 6)."""
    section = section_of(copy.section)
    return StrategyMeetingItemOut(
        project_id=copy.project_id,
        step=max(copy.position, 1),
        group="first" if copy.flags else section,
        section=section,
        deal_name=copy.deal_name,
        company_name=copy.company_name,
        hubspot_deal_id=copy.hubspot_deal_id,
        location=location,
        amount_cents=copy.amount_cents,
        close_on=copy.close_on,
        strategy_on=copy.strategy_on,
        rating=copy.rating,
        status_text=copy.status_text,
        next_action=copy.next_action,
        next_action_on=copy.next_action_on,
        next_action_late=copy.next_action_on is not None and copy.next_action_on < today,
        owner=persons.get(copy.owner_id) if copy.owner_id is not None else None,
        owner_name=copy.owner_name,
        cr_rep_name=copy.cr_rep_name,
        flags=[str(flag) for flag in copy.flags or []],
        ready=copy.ready,
        discussed=copy.discussed_at is not None,
        nothing_to_discuss=copy.nothing_to_discuss,
        open_actions=list(open_actions),
        in_the_news=news,
        new=any(change.kind == "new" for change in changes),
        value_change_cents=value_change(changes),
        changes=[project_list.change_out(change) for change in changes],
        win_plan=plan,
        news=news_found,
    )


def groups_of(
    items: Sequence[StrategyMeetingItemOut], last_total: int
) -> list[StrategyMeetingGroupOut]:
    """The headings, each with its first step and how many it holds."""
    groups = [StrategyMeetingGroupOut(key="last", title=LAST_TITLE, first_step=0, count=last_total)]
    for item in items:
        if groups[-1].key == item.group:
            groups[-1] = groups[-1].model_copy(update={"count": groups[-1].count + 1})
        else:
            groups.append(
                StrategyMeetingGroupOut(
                    key=item.group, title=GROUP_TITLES[item.group], first_step=item.step, count=1
                )
            )
    return groups


async def meeting_out(ask: Ask, meeting: Meeting) -> StrategyMeetingOut:
    """The meeting, as its screen shows it."""
    session, today = ask.session, ask.today
    copies = await meeting_store.items(session, meeting.id)
    actions = await agreed_store.of_meeting(session, meeting.id)
    changes = await agreed_store.changes_of(session, meeting.id)
    notes = await note_store.of_meeting(session, meeting.id)
    gone = await gone_keys(ask, meeting.id)
    last, last_actions, then_rows = await last_meeting(ask, meeting)
    last_names = {row.hubspot_deal_id: row.deal_name for row in then_rows}
    then_by_deal = {row.hubspot_deal_id: row for row in then_rows}
    project_ids = [copy.project_id for copy in copies if copy.project_id is not None]
    located = await project_store.listed_by_ids(session, project_ids)
    # News that matters shows only while AI's news is on, as on Key projects (Part 6).
    news = (
        await written_store.ready_projects(session, project_list.NEWS, project_ids)
        if ask.settings.ai_strategy_news_enabled
        else frozenset()
    )
    field_map = load_field_map()
    open_before = await agreed_store.open_on(session, project_ids, before=meeting.id)
    plans = await win_plan.for_meeting(session, ask.settings, project_ids)
    found_news = await written_news.for_projects(session, ask.settings, project_ids)
    earlier = [action for found in open_before.values() for action in found]
    replaces = await agreed_store.replaced(session, [action.id for action in actions])
    related = await agreed_store.actions_by_id(
        session, [change.action_id for change in changes if change.action_id is not None]
    )
    members = await team(session)
    attended = came_ids(meeting)
    persons = await people(
        session,
        [
            meeting.chair_id,
            *attended,
            *(copy.owner_id for copy in copies),
            *(action.owner_id for action in [*actions, *last_actions, *earlier]),
            *(note.author_id for note in notes),
        ],
    )
    for member in members:
        persons.setdefault(member.id, member)
    names = {**last_names, **{copy.hubspot_deal_id: copy.deal_name for copy in copies}}

    def out(action: Action) -> StrategyMeetingActionOut:
        return action_out(
            action,
            persons=persons,
            names=names,
            replaces=replaces,
            gone=gone,
            today=today,
            meeting_id=meeting.id,
        )

    last_block = last_out(last, [out(action) for action in last_actions])
    items = [
        item_out(
            copy,
            persons=persons,
            open_actions=[out(a) for a in open_before.get(copy.project_id, [])]
            if copy.project_id is not None
            else [],
            today=today,
            location=(
                project_list.location_of(ask.settings, located[copy.project_id], field_map)
                if copy.project_id in located
                else None
            ),
            news=copy.project_id in news,
            changes=changes_since(copy, last, then_by_deal),
            plan=plans.get(copy.project_id) if copy.project_id is not None else None,
            news_found=found_news.get(copy.project_id) if copy.project_id is not None else None,
        )
        for copy in copies
    ]
    steps = 1 + len(copies)
    at_step = min(meeting.at_step, steps - 1)
    discussed = sum(1 for copy in copies if copy.discussed_at is not None)
    start_totals = totals(
        (
            Valued(
                "cr" if copy.section.startswith("cr") else "bd",
                copy.amount_cents,
                copy.close_on,
                copy.strategy_on,
            )
            for copy in copies
        ),
        today,
    )
    now_totals = totals(effective_values(copies, changes), today)
    return StrategyMeetingOut(
        id=meeting.id,
        meeting_on=meeting.meeting_on,
        state="open" if meeting.state == "open" else "ended",
        chair=persons.get(meeting.chair_id) if meeting.chair_id is not None else None,
        started_at=meeting.started_at,
        ended_at=meeting.ended_at,
        started_words=f"Started {clock_words(meeting.started_at.astimezone(MELBOURNE).time())}",
        at_step=at_step,
        steps=steps,
        step_words=f"{at_step + 1} of {steps}",
        version=meeting.version,
        can_run=ask.runs,
        ai_on=ai_on(ask),
        voice_tool=ask.settings.voice_tool,
        came=[persons[person] for person in attended if person in persons],
        team=members,
        last=last_block,
        groups=groups_of(items, last_block.total),
        items=items,
        notes=[note_out(note, persons, ask.now) for note in notes],
        actions=[out(action) for action in actions],
        changes=[
            change_out(change, names=names, actions=related, gone=gone, settings=ask.settings)
            for change in changes
        ],
        so_far=StrategySoFarOut(
            projects=len(copies),
            discussed=discussed,
            nothing_to_discuss=sum(1 for copy in copies if copy.nothing_to_discuss),
            actions=len(actions),
            changes=len(changes),
            words=f"{discussed} of {len(copies)} discussed · {plural(len(actions), 'action')}",
            bd_now_cents=now_totals["bd"],
            bd_now_start_cents=start_totals["bd"],
            cr_now_cents=now_totals["cr"],
            cr_now_start_cents=start_totals["cr"],
            hubspot_words=HUBSPOT_WORDS,
        ),
    )


# --- The steps and who came -------------------------------------------------------------------


async def step(ask: Ask, meeting_id: uuid.UUID, body: StrategyStepIn) -> Meeting:
    """Shows a step, and marks a project discussed, or with nothing to discuss, or takes its mark
    back. Each click says the step to show, so two clicks land on one step."""
    meeting = await get_open(ask, meeting_id)
    copies = await meeting_store.items(ask.session, meeting.id)
    steps = 1 + len(copies)
    if body.at_step >= steps:
        raise bad_step(steps)
    if (body.project_id is None) != (body.mark is None):
        raise not_on_meeting()
    if body.project_id is not None and body.mark is not None:
        copy = next((c for c in copies if c.project_id == body.project_id), None)
        if copy is None:
            raise not_on_meeting()
        mark(copy, body.mark, ask)
    meeting.at_step = body.at_step
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()
    return meeting


def mark(
    copy: MeetingProject, how: Literal["discussed", "nothing_to_discuss", "not_yet"], ask: Ask
) -> None:
    if how == "discussed":
        copy.nothing_to_discuss = False
        copy.discussed_at = copy.discussed_at or ask.now
    elif how == "nothing_to_discuss":
        copy.discussed_at = None
        copy.nothing_to_discuss = True
    else:
        copy.discussed_at = None
        copy.nothing_to_discuss = False


async def set_came(ask: Ask, meeting_id: uuid.UUID, body: StrategyCameIn) -> Meeting:
    """Who came, by account: each one on the team, or the chair."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    allowed = {member.id for member in await team(ask.session)}
    if meeting.chair_id is not None:
        allowed.add(meeting.chair_id)
    wanted = list(dict.fromkeys(body.came))
    if any(person not in allowed for person in wanted):
        raise not_on_team()
    meeting.came = [str(person) for person in wanted]
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()
    return meeting
