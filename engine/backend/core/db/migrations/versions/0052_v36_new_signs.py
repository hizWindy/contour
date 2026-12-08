"""PLAN-V36 T2-6: an index for the Companies list's new signs (choice 9, T2-4).

The Companies list joins each HubSpot company to its newest new sign: a source note in
`core.memory` with the company's id under `meta->>'new_sign_for'`, from the last 30 days. Without
an index that is a full read of the memory table on every page of the list.

`ix_memory_new_sign_for` is a partial index on `(meta->>'new_sign_for', created_at DESC)`, only
for the rows that have the key (`WHERE meta ? 'new_sign_for'`), so it holds the new signs and
nothing else, in the order the list reads them. The list's query writes the key inline, as the
index does, so the index fits every plan.

Built plain, not `CONCURRENTLY` (no migration here has done that yet): building it reads the whole
memory table once and blocks writes to it (reads go on) until it is done. On 8 Dec 2026, in the
cloud session's database with the table in memory, it took 0.04 s for 100,000 notes (195 MB)
and 0.07 s for 200,000 (391 MB). On the live database the table may have to come from disk
first, so allow a few seconds (TBC). It also waits for any write to the table that is open when
it starts; a run's notes are saved in short writes. Going down drops the index only; no data is
lost.

Revision ID: 0052_v36_new_signs
Revises: 0051_v35_calendar
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0052_v36_new_signs"
down_revision: str | Sequence[str] | None = "0051_v35_calendar"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "ix_memory_new_sign_for"


def upgrade() -> None:
    op.create_index(
        INDEX,
        "memory",
        [sa.text("(meta ->> 'new_sign_for')"), sa.text("created_at DESC")],
        schema="core",
        postgresql_where=sa.text("meta ? 'new_sign_for'"),
    )


def downgrade() -> None:
    op.drop_index(INDEX, table_name="memory", schema="core")
