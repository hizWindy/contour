"""PLAN-V34 T1-1: Reset and Delete (choices 1 and 8).

Seven new columns, all empty by default, so the rows already there don't change:
- `lead_finder.leads.reset_at`: when a Reset made the lead a test lead. Restore brings back
  exactly the leads a reset marked, and empties it.
- `lead_finder.leads.deleted_at` and `deleted_by`: the recycle bin (a soft delete). A deleted lead
  is hidden from every list, but the rules still read it. `deleted_by` is the person who deleted
  it: empty with sign-in off, or once that account is removed.
- `core.runs.reset_at` and `reset_by`: the run's Reset label ("Reset 6 Dec by Jo Sample") and its
  Restore button. A reset run's cost counts as test spend.
- `core.runs.deleted_at` and `deleted_by`: a deleted run, hidden from Runs. Its cost stays in
  every total.

The three `_by` columns point at `core.users`, like `core.runs.started_by`, and empty themselves
when the account is removed.

New columns with no default don't rewrite a table, and each new foreign key checks only empty
values, so the locks last a moment. The older code ignores the new columns. Going down drops them
with what they held: deleted leads and runs show again, and reset leads stay test leads, hidden as
before.

Revision ID: 0041_v34_reset_delete
Revises: 0040_v31_stages
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_v34_reset_delete"
down_revision: str | Sequence[str] | None = "0040_v31_stages"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
LEAD_FINDER = "lead_finder"

# (schema, table, column) for each new person column, and its foreign key's name
PEOPLE = (
    (LEAD_FINDER, "leads", "deleted_by", "fk_leads_deleted_by_users"),
    (CORE, "runs", "reset_by", "fk_runs_reset_by_users"),
    (CORE, "runs", "deleted_by", "fk_runs_deleted_by_users"),
)


def _moment(name: str) -> sa.Column[sa.DateTime]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def upgrade() -> None:
    op.add_column("leads", _moment("reset_at"), schema=LEAD_FINDER)
    op.add_column("leads", _moment("deleted_at"), schema=LEAD_FINDER)
    op.add_column("leads", sa.Column("deleted_by", sa.Uuid(), nullable=True), schema=LEAD_FINDER)
    op.add_column("runs", _moment("reset_at"), schema=CORE)
    op.add_column("runs", sa.Column("reset_by", sa.Uuid(), nullable=True), schema=CORE)
    op.add_column("runs", _moment("deleted_at"), schema=CORE)
    op.add_column("runs", sa.Column("deleted_by", sa.Uuid(), nullable=True), schema=CORE)
    for schema, table, column, name in PEOPLE:
        op.create_foreign_key(
            op.f(name),
            table,
            "users",
            [column],
            ["id"],
            source_schema=schema,
            referent_schema=CORE,
            ondelete="SET NULL",
        )


def downgrade() -> None:
    for schema, table, _column, name in reversed(PEOPLE):
        op.drop_constraint(op.f(name), table, schema=schema, type_="foreignkey")
    op.drop_column("runs", "deleted_by", schema=CORE)
    op.drop_column("runs", "deleted_at", schema=CORE)
    op.drop_column("runs", "reset_by", schema=CORE)
    op.drop_column("runs", "reset_at", schema=CORE)
    op.drop_column("leads", "deleted_by", schema=LEAD_FINDER)
    op.drop_column("leads", "deleted_at", schema=LEAD_FINDER)
    op.drop_column("leads", "reset_at", schema=LEAD_FINDER)
