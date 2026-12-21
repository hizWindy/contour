"""PLAN-V40 T6-7 (finding 10): the key projects list's history names who saved a card's date or
next action.

A "Talk about these first" card on Key projects saves one field: Strategy by, Contract by or the
next action. Strategy by already had its line in the list's history
(`strategy_meeting.project_changes`). This lets the other two have theirs, with who, when, from
and to: the check on `field` gains `close_date` (Contract by, HubSpot's close date) and
`next_action`.

Small and quick: only a check changes, on a table of a few hundred rows, so the lock is short. No
column is added, and the older code never writes the new names, so it can run on this database.

Going down removes the lines with the two names (the older check can't hold them), then puts the
older check back.

At the join: PLAN-V40's lane D adds `0055_v40_deal_field_ages` after the same parent. Point this
file's `down_revision` at it, so there is one chain, then draw the schema map again.

Revision ID: 0056_v40_card_history
Revises: 0054_v38_strategy_meeting
Create Date: 2026-12-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0056_v40_card_history"
down_revision: str | Sequence[str] | None = "0054_v38_strategy_meeting"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "strategy_meeting"
TABLE = "project_changes"

# Frozen copies of the list, so this migration never changes when the models do.
FIELDS_BEFORE = (
    "added",
    "taken_off",
    "group",
    "focus",
    "rating",
    "strategy_on",
    "cr_rep",
    "talk_first",
)
NEW_FIELDS = ("close_date", "next_action")
FIELDS_AFTER = (*FIELDS_BEFORE, *NEW_FIELDS)


def _fields(values: tuple[str, ...]) -> str:
    return f"field IN ({', '.join(repr(value) for value in values)})"


def upgrade() -> None:
    op.drop_constraint(op.f(f"ck_{TABLE}_field"), TABLE, type_="check", schema=SCHEMA)
    op.create_check_constraint(
        op.f(f"ck_{TABLE}_field"), TABLE, _fields(FIELDS_AFTER), schema=SCHEMA
    )


def downgrade() -> None:
    new = ", ".join(repr(field) for field in NEW_FIELDS)
    op.execute(f"DELETE FROM {SCHEMA}.{TABLE} WHERE field IN ({new})")
    op.drop_constraint(op.f(f"ck_{TABLE}_field"), TABLE, type_="check", schema=SCHEMA)
    op.create_check_constraint(
        op.f(f"ck_{TABLE}_field"), TABLE, _fields(FIELDS_BEFORE), schema=SCHEMA
    )
