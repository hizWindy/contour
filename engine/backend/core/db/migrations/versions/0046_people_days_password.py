"""People tab, 7 Dec 2026: how long an account lasts, and the password the Platform admin can show.

- `core.users.expires_at` (timestamptz, empty): from this moment the account can't sign in and its
  sessions end, as if switched off. Empty, as every account starts: no end.
- `core.users.shown_password` (text, empty): the password the Platform admin made or typed on the
  People tab, encrypted with Fernet (`core.auth.shown`), never the plain text. Any other change of
  password clears it. Empty for every account to start: the tab says to make a new password.

The older code ignores both columns. Going down drops them: the end dates and the copies to show
are lost, and every account lasts with no end.

Revision ID: 0046_people_days_password
Revises: 0045_v34_abn
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0046_people_days_password"
down_revision: str | Sequence[str] | None = "0045_v34_abn"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
TABLE = "users"


def upgrade() -> None:
    op.add_column(
        TABLE, sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True), schema=CORE
    )
    op.add_column(TABLE, sa.Column("shown_password", sa.Text(), nullable=True), schema=CORE)


def downgrade() -> None:
    op.drop_column(TABLE, "shown_password", schema=CORE)
    op.drop_column(TABLE, "expires_at", schema=CORE)
