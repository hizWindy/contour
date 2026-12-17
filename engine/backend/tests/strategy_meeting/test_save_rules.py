"""What saving a status update keeps and changes (`updates.pending`, PLAN-V38 choice 20, T3-5),
without a database. "Keep the old one" keeps the status words and the next action as they stand.
The rep's own Edit changes to the deal, and AI's fills they didn't skip, still save. With nothing
else to save, nothing is written: the save only confirms.

Made-up names only (Northwind, Jo Sample).
"""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest

from apps.strategy_meeting.cycle import MeetingFacts, schedule_of, starts_at
from apps.strategy_meeting.now import Standing, Week
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.tables import Project, Update, UpdateField
from apps.strategy_meeting.updates import Board, pending
from core.config import Settings
from core.hubspot.models import HubSpotDeal

KEPT_HERE = Settings(_env_file=None)  # no field map: the status stays in Contour HQ
IN_HUBSPOT = Settings(_env_file=None, strategy_meeting_field_status="sales_meeting_notes")
MEETING = date(2026, 12, 15)
JO = uuid.uuid4()
OLD = "Pricing sent."
OLD_ACTION = "Send the test fit"
DRAFT = "Lee Sample confirmed the budget of A$2.5M."
DRAFT_ACTION = "Book the board's sign-off"

type Shown = tuple[str, str, str | None, str | None, bool]  # field, where, before, after, fill


def a_field(field: str, source: str = "rep", *, fill: bool = True, **value: Any) -> UpdateField:
    """A rep's own change to one of the deal's fields, or AI's fill (`source` ai)."""
    return UpdateField(id=uuid.uuid4(), field=field, source=source, fill=fill, why=None, **value)


def a_board(row: Update, kept: list[UpdateField]) -> tuple[Board, uuid.UUID]:
    """Northwind's project (BD, no rating or strategy date), its deal with a value and a contract
    date, and its last update, saved on 5 Dec."""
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
    )
    last = Update(
        id=uuid.uuid4(),
        project_id=project.id,
        saved_text=OLD,
        saved_at=datetime(2026, 12, 5, 2, 0, tzinfo=UTC),
        saved_next_action=OLD_ACTION,
        saved_next_action_on=None,
        saved_next_action_owner_id=JO,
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
    )
    return board, project.id


def an_update(choice: str, *, own_text: str | None = None, action: str | None = None) -> Update:
    """This meeting's update: AI's draft, and the rep's choice, own words and next action."""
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
        next_action_on=None,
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
