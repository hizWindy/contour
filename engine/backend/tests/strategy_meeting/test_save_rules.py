"""What saving a status update keeps and changes (`updates.pending`, PLAN-V38 choice 20, T3-5),
without a database. "Keep the old one" keeps the status words and the next action as they stand.
The rep's own Edit changes to the deal, and AI's fills they didn't skip, still save. With nothing
else to save, nothing is written: the save only confirms.

The next action as it stands comes in parts (`action_now`), so sending it back keeps its day and
owner, and is no change. "No next action" keeps none and never takes the draft's: one there now
is emptied in Contour HQ, and refused for a HubSpot field.

Made-up names only (Northwind, Jo Sample).
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest

from apps.strategy_meeting.cycle import MeetingFacts, schedule_of, starts_at
from apps.strategy_meeting.now import Standing, Week
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.tables import Project, Update, UpdateField
from apps.strategy_meeting.updates import NO_ACTION, Board, NextAction, action_now, pending
from core.config import Settings
from core.hubspot.models import HubSpotDeal

KEPT_HERE = Settings(_env_file=None)  # no field map: the status stays in Contour HQ
IN_HUBSPOT = Settings(_env_file=None, strategy_meeting_field_status="sales_meeting_notes")
# The next action in a HubSpot field the copy reads (as one of Contour's own fields).
NEXT_IN_HUBSPOT = Settings(_env_file=None, strategy_meeting_field_next_action="risks___challenges")
MEETING = date(2026, 12, 15)
JO = uuid.uuid4()
OLD = "Pricing sent."
OLD_ACTION = "Send the test fit"
DRAFT = "Lee Sample confirmed the budget of A$2.5M."
DRAFT_ACTION = "Book the board's sign-off"
SAVED_AT = datetime(2026, 12, 5, 2, 0, tzinfo=UTC)
BY = date(2027, 1, 12)
CANT_EMPTY_IT = (
    "Next action is a HubSpot field, which can't be emptied from here. Change it in HubSpot."
)

type Shown = tuple[str, str, str | None, str | None, bool]  # field, where, before, after, fill


def a_field(field: str, source: str = "rep", *, fill: bool = True, **value: Any) -> UpdateField:
    """A rep's own change to one of the deal's fields, or AI's fill (`source` ai)."""
    return UpdateField(id=uuid.uuid4(), field=field, source=source, fill=fill, why=None, **value)


def a_board(
    row: Update,
    kept: list[UpdateField],
    *,
    last_action: str | None = OLD_ACTION,
    last_action_on: date | None = None,
    in_hubspot: str | None = None,
    changed_in_hubspot: datetime | None = None,
) -> tuple[Board, uuid.UUID]:
    """Northwind's project (BD, no rating or strategy date), its deal with a value and a contract
    date, and its last update, saved on 5 Dec. `in_hubspot`: the next action's HubSpot field in
    the copy, and `changed_in_hubspot` when HubSpot last changed the deal."""
    project = Project(
        id=uuid.uuid4(),
        hubspot_deal_id="10",
        deal_name="Northwind level 3",
        company_name="Northwind",
        group_key="bd",
        focus=False,
        strategy_on=None,
        rating=None,
    )
    deal = HubSpotDeal(
        hubspot_deal_id="10",
        hubspot_company_id="102",
        name="Northwind level 3",
        amount_aud=Decimal("2500000"),
        close_date=date(2027, 3, 31),
        owner_id="301",
        custom_fields={"risks_and_challenges": in_hubspot} if in_hubspot else {},
        hubspot_updated_at=changed_in_hubspot,
    )
    last = Update(
        id=uuid.uuid4(),
        project_id=project.id,
        saved_text=OLD,
        saved_at=SAVED_AT,
        saved_next_action=last_action,
        saved_next_action_on=last_action_on,
        saved_next_action_owner_id=JO if last_action else None,
    )
    row.project_id = project.id
    schedule = schedule_of(KEPT_HERE)
    week = Week(
        schedule=schedule,
        today=date(2026, 12, 14),
        facts=MeetingFacts(last_held_on=date(2026, 12, 8)),
        meeting_on=MEETING,
        meeting_at=starts_at(schedule, MEETING),
        open=None,
        last=None,
    )
    board = Board(
        week=week,
        standing={project.id: Standing(project.id, frozenset({JO}), ready=False)},
        listed={project.id: OnList(project, deal)},
        rows={project.id: row},
        fields={row.id: kept},
        latest={project.id: last},
        linked={"301": frozenset({JO})},
        names={JO: "Jo Sample"},
        sections={project.id: "bd_now"},
    )
    return board, project.id


def an_update(
    choice: str,
    *,
    own_text: str | None = None,
    action: str | None = None,
    action_on: date | None = None,
) -> Update:
    """This meeting's update: AI's draft, and the rep's choice, own words and next action
    (`NO_ACTION`: "No next action")."""
    return Update(
        id=uuid.uuid4(),
        meeting_on=MEETING,
        owner_id=JO,
        state="draft",
        choice=choice,
        ai_text=DRAFT,
        ai_next_action=DRAFT_ACTION,
        ai_next_action_on=date(2027, 1, 12),
        code_text="Pricing sent. Since 5 Dec: a call on 12 Dec.",
        own_text=own_text,
        next_action=action,
        next_action_on=action_on,
        next_action_owner_id=JO if action else None,
    )


RATING_4: Shown = ("rating", "contour", None, "4", False)
SENT_ACTION = f"{DRAFT_ACTION} (Jo Sample, by 12 Jan 2027)"


@pytest.mark.parametrize(
    ("settings", "row", "kept", "changes", "status", "action"),
    [
        pytest.param(KEPT_HERE, an_update("keep_old"), [], [], OLD, OLD_ACTION, id="kept-alone"),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old"),
            [a_field("rating", value_int=4)],
            [RATING_4],
            OLD,
            OLD_ACTION,
            id="kept-with-a-rating",
        ),
        pytest.param(
            IN_HUBSPOT,
            an_update("keep_old"),
            [a_field("close_date", value_on=date(2027, 6, 30))],
            [("close_date", "hubspot", "2027-03-31", "2027-06-30", False)],
            OLD,
            OLD_ACTION,
            id="kept-with-a-contract-date",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old"),
            [a_field("group", value_text="cr")],
            [("group", "contour", "bd", "cr", False)],
            OLD,
            OLD_ACTION,
            id="kept-and-moved",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old"),
            [a_field("take_off", value_flag=True)],
            [("take_off", "contour", "false", "true", False)],
            OLD,
            OLD_ACTION,
            id="kept-and-taken-off",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old"),
            [a_field("strategy_on", "ai", value_on=date(2027, 2, 26))],
            [("strategy_on", "contour", None, "2027-02-26", True)],
            OLD,
            OLD_ACTION,
            id="kept-with-ais-fill",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old"),
            [a_field("strategy_on", "ai", fill=False, value_on=date(2027, 2, 26))],
            [],
            OLD,
            OLD_ACTION,
            id="kept-and-dont-fill",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("keep_old", own_text="Our own words.", action="Call the CFO"),
            [],
            [],
            OLD,
            OLD_ACTION,
            id="kept-over-own-words-and-action",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("draft"),
            [a_field("rating", value_int=4)],
            [
                ("status", "contour", OLD, DRAFT, False),
                ("next_action", "contour", OLD_ACTION, SENT_ACTION, False),
                RATING_4,
            ],
            DRAFT,
            DRAFT_ACTION,
            id="the-draft",
        ),
    ],
)
def test_keeping_the_old_one_keeps_the_words_and_saves_the_other_changes(
    settings: Settings,
    row: Update,
    kept: list[UpdateField],
    changes: list[Shown],
    status: str,
    action: str,
) -> None:
    board, project_id = a_board(row, kept)
    plan = pending(settings, board, project_id, live="code's draft")
    assert [
        (change.field, change.where, change.before, change.after, change.fill)
        for change in plan.changes
    ] == changes
    assert (plan.status, plan.next_action.what if plan.next_action else None) == (status, action)
    assert plan.refused is None
    # The status never goes to HubSpot on a kept card: only a deal field the rep changed does.
    assert [change.field for change in plan.to_hubspot] == [
        field for field, where, *_ in changes if where == "hubspot"
    ]


AS_SAVED = NextAction(OLD_ACTION, BY, JO)
LATER = SAVED_AT + timedelta(days=1)  # HubSpot changed the deal after the last save


@pytest.mark.parametrize(
    ("settings", "board", "parts"),
    [
        pytest.param(KEPT_HERE, {"last_action_on": BY}, AS_SAVED, id="saved-in-contour-hq"),
        pytest.param(
            NEXT_IN_HUBSPOT,
            {
                "last_action_on": BY,
                "in_hubspot": f"{OLD_ACTION} (Jo Sample, by 12 Jan 2027)",
                "changed_in_hubspot": LATER,
            },
            AS_SAVED,
            id="in-hubspot-as-the-last-save-wrote-it",
        ),
        pytest.param(
            NEXT_IN_HUBSPOT,
            {"last_action_on": BY, "in_hubspot": "Call their CFO", "changed_in_hubspot": LATER},
            NextAction("Call their CFO", None, None),
            id="changed-in-hubspot-since",
        ),
        pytest.param(
            NEXT_IN_HUBSPOT,
            {"in_hubspot": "Call. " * 100, "changed_in_hubspot": LATER},
            None,
            id="too-long-to-keep-here",
        ),
        pytest.param(KEPT_HERE, {"last_action": None}, None, id="none"),
    ],
)
def test_the_next_action_there_now_comes_in_parts(
    settings: Settings, board: dict[str, Any], parts: NextAction | None
) -> None:
    built, project_id = a_board(an_update("draft"), [], **board)
    deal, last = built.listed[project_id].deal, built.latest[project_id]
    assert action_now(settings, deal, last, built.names) == parts


@pytest.mark.parametrize(
    ("settings", "row", "board", "changes", "action", "refused"),
    [
        pytest.param(
            KEPT_HERE,
            an_update("own", own_text="Our own words.", action=OLD_ACTION, action_on=BY),
            {"last_action_on": BY},
            [("status", "contour", OLD, "Our own words.", False)],
            AS_SAVED,
            None,
            id="sent-back-as-it-is-isnt-a-change",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("own", own_text="Our own words.", action=NO_ACTION),
            {"last_action": None},
            [("status", "contour", OLD, "Our own words.", False)],
            None,
            None,
            id="no-next-action-and-none-now",
        ),
        pytest.param(
            KEPT_HERE,
            an_update("own", own_text="Our own words.", action=NO_ACTION),
            {},
            [
                ("status", "contour", OLD, "Our own words.", False),
                ("next_action", "contour", OLD_ACTION, None, False),
            ],
            None,
            None,
            id="no-next-action-empties-the-one-there-now",
        ),
        pytest.param(
            NEXT_IN_HUBSPOT,
            an_update("draft", action=NO_ACTION),
            {"in_hubspot": "Call their CFO", "changed_in_hubspot": LATER},
            [("status", "contour", OLD, DRAFT, False)],
            None,
            CANT_EMPTY_IT,
            id="no-next-action-in-a-hubspot-field",
        ),
        pytest.param(
            NEXT_IN_HUBSPOT,
            an_update("keep_old", action=NO_ACTION),
            {"in_hubspot": "Call their CFO", "changed_in_hubspot": LATER},
            [],
            NextAction("Call their CFO", None, None),
            None,
            id="kept-keeps-hubspots-own-words",
        ),
    ],
)
def test_the_next_action_a_save_keeps(
    settings: Settings,
    row: Update,
    board: dict[str, Any],
    changes: list[Shown],
    action: NextAction | None,
    refused: str | None,
) -> None:
    """AI's draft has a next action in every case: only "Use the draft" with nothing of the rep's
    own would take it."""
    built, project_id = a_board(row, [], **board)
    plan = pending(settings, built, project_id, live="code's draft")
    assert [
        (change.field, change.where, change.before, change.after, change.fill)
        for change in plan.changes
    ] == changes
    assert (plan.next_action, plan.refused) == (action, refused)
