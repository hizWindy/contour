"""A person's department on `core.users` (1 Jan 2027, Al-khair's ask).

`department` holds a name from `core.auth.departments`, like `finance`. Empty for everyone to
start: nobody's ticks change until the Platform admin picks one on the People tab.

Small and quick: one empty column, so no row is written and the lock is short. The older code never
reads it, so it can run on this database. There is no check on the value: the list isn't final, so
a new department needs no migration.

Going down drops the column, and with it who is in which department. Their ticks stay.

Revision ID: 0057_user_department
Revises: 0056_v40_card_history
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0057_user_department"
down_revision: str | Sequence[str] | None = "0056_v40_card_history"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "core"
TABLE = "users"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("department", sa.String(32), nullable=True), schema=SCHEMA)


def downgrade() -> None:
    op.drop_column(TABLE, "department", schema=SCHEMA)
