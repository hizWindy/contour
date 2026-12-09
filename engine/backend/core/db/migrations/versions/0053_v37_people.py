"""PLAN-V37 (choice 25): invites and Delete for people, the plan's one migration.

On `core.users`, every new column empty (or false) to start, so nothing changes for anyone:

- **The invite** (Part 1, choice 2): `invite_hash`, the SHA-256 of the link's code in hex (the
  lookup, like a session's token: a check refuses anything else, and it is unique);
  `invite_sealed`, the code encrypted (`core.auth.shown`), so "Copy invite link" gives the same
  link again; `invite_sent_at`, when it was last sent; `invite_ends_at`, when it stops working (a
  code always has an end: a check keeps the two together); and `invite_send_failed`, the last
  email with the link didn't go.
- **Delete** (Part 2, choice 9): `deleted_at` and `deleted_by` (who did it: a person, emptied if
  that account is ever removed), like a run's recycle bin.

The sign-in log's fixed list of events gains four (choice 7): `invite_sent`, `invite_used`,
`account_deleted` and `account_restored`.

Small and quick: each column is nullable or has a constant default, so adding it doesn't rewrite
the table; the unique index on `invite_hash` is built over a table of a few dozen rows. The older
code ignores every new column, so it can run on this database (PLAN-V37 M2).

Going down removes the four events' rows from the log (the older list can't hold them), then the
columns: open invites stop and deleted people come back as they were (still switched off).

Revision ID: 0053_v37_people
Revises: 0052_v36_new_signs
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053_v37_people"
down_revision: str | Sequence[str] | None = "0052_v36_new_signs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
USERS = "users"
LOG = "audit_log"
TOKEN_HASH_PATTERN = "^[0-9a-f]{64}$"

# Frozen copies of the list, so this migration never changes when the models do.
EVENTS_BEFORE = (
    "sign_in",
    "sign_in_failed",
    "account_locked",
    "sign_out",
    "sign_out_everywhere",
    "password_changed",
    "account_created",
    "account_changed",
)
NEW_EVENTS = ("invite_sent", "invite_used", "account_deleted", "account_restored")
EVENTS_AFTER = (*EVENTS_BEFORE, *NEW_EVENTS)


def _events(values: tuple[str, ...]) -> str:
    return f"event IN ({', '.join(repr(value) for value in values)})"


def upgrade() -> None:
    op.add_column(USERS, sa.Column("invite_hash", sa.String(64), nullable=True), schema=CORE)
    op.add_column(USERS, sa.Column("invite_sealed", sa.Text(), nullable=True), schema=CORE)
    op.add_column(
        USERS, sa.Column("invite_sent_at", sa.DateTime(timezone=True), nullable=True), schema=CORE
    )
    op.add_column(
        USERS, sa.Column("invite_ends_at", sa.DateTime(timezone=True), nullable=True), schema=CORE
    )
    op.add_column(
        USERS,
        sa.Column(
            "invite_send_failed", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        schema=CORE,
    )
    op.add_column(
        USERS, sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True), schema=CORE
    )
    op.add_column(USERS, sa.Column("deleted_by", sa.Uuid(), nullable=True), schema=CORE)
    op.create_unique_constraint(op.f("uq_users_invite_hash"), USERS, ["invite_hash"], schema=CORE)
    op.create_check_constraint(
        op.f("ck_users_invite_hash"),
        USERS,
        f"invite_hash IS NULL OR invite_hash ~ '{TOKEN_HASH_PATTERN}'",
        schema=CORE,
    )
    op.create_check_constraint(
        op.f("ck_users_invite_ends"),
        USERS,
        "(invite_hash IS NULL) = (invite_ends_at IS NULL)",
        schema=CORE,
    )
    op.create_foreign_key(
        op.f("fk_users_deleted_by_users"),
        USERS,
        USERS,
        ["deleted_by"],
        ["id"],
        source_schema=CORE,
        referent_schema=CORE,
        ondelete="SET NULL",
    )

    op.drop_constraint(op.f("ck_audit_log_event"), LOG, type_="check", schema=CORE)
    op.create_check_constraint(op.f("ck_audit_log_event"), LOG, _events(EVENTS_AFTER), schema=CORE)


def downgrade() -> None:
    new = ", ".join(repr(event) for event in NEW_EVENTS)
    op.execute(f"DELETE FROM {CORE}.{LOG} WHERE event IN ({new})")
    op.drop_constraint(op.f("ck_audit_log_event"), LOG, type_="check", schema=CORE)
    op.create_check_constraint(op.f("ck_audit_log_event"), LOG, _events(EVENTS_BEFORE), schema=CORE)

    op.drop_constraint(op.f("fk_users_deleted_by_users"), USERS, type_="foreignkey", schema=CORE)
    op.drop_constraint(op.f("ck_users_invite_ends"), USERS, type_="check", schema=CORE)
    op.drop_constraint(op.f("ck_users_invite_hash"), USERS, type_="check", schema=CORE)
    op.drop_constraint(op.f("uq_users_invite_hash"), USERS, type_="unique", schema=CORE)
    for column in (
        "deleted_by",
        "deleted_at",
        "invite_send_failed",
        "invite_ends_at",
        "invite_sent_at",
        "invite_sealed",
        "invite_hash",
    ):
        op.drop_column(USERS, column, schema=CORE)
