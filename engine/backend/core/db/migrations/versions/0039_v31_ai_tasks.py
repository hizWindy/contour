"""PLAN-V31 T1-2: how long each Claude request took, and the effort it was sent at.

Two new columns on the request log, `core.searches`:
- `duration_ms`: the time from the request's first send to its answer, in milliseconds, paused
  turns and busy waits included, never the wait for a lane place;
- `effort`: low, medium, high, xhigh or max. No check: a new level from Anthropic must never stop
  a request from being logged.

Admin's AI tasks rows read their usual time and their failures from these (T1-5), and so does
Part 2's "Usually about 20 seconds" (`core/searches/service.py`). Both are empty for the requests
logged before this migration.

Both columns are nullable with no default, so Postgres rewrites nothing and holds the table's lock
only for a moment, and the old code still runs with them. Going down drops them, with what they
held.

Revision ID: 0039_v31_ai_tasks
Revises: 0038_v30_tracking
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0039_v31_ai_tasks"
down_revision: str | Sequence[str] | None = "0038_v30_tracking"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "core"
TABLE = "searches"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("duration_ms", sa.Integer(), nullable=True), schema=SCHEMA)
    op.add_column(TABLE, sa.Column("effort", sa.String(16), nullable=True), schema=SCHEMA)


def downgrade() -> None:
    op.drop_column(TABLE, "effort", schema=SCHEMA)
    op.drop_column(TABLE, "duration_ms", schema=SCHEMA)
