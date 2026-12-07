"""PLAN-V35 T6-1: Calendar's two tables, in a new `calendar` schema (choices 39, 40 and 43).

- `calendar.connections`: one row for each person who connects their own Outlook calendar. Who
  they are at Microsoft, their two tokens (locked with CALENDAR_TOKEN_KEY before they are saved),
  when the access token runs out, the status (connecting, connected, or reconnect), their time
  zone and the last error in plain words. A sign-in on its way keeps its state here as a hash,
  with the hash of its browser's cookie, the locked PKCE verifier and a 10-minute end. One
  partial unique index finds a sign-in by its state's hash. Deleting the account deletes the row.
- `calendar.bookings`: one row for each meeting booked here. Who booked it and from where
  (the Assistant, call prep, a call note, the Calendar tab), its send key (unique for a person,
  so a second click makes nothing), Outlook's event id, HubSpot's meeting id and the write that
  made it, HubSpot's company, deal and contact ids with two names to show, the start and end in
  UTC with the zone it was booked in, the place, the title, the status (sending, booked, moved,
  cancelled, failed), its copy in HubSpot (off, waiting, done, failed), the pre-read's id, the
  follow-up's state, and a move or cancel on its way. **Never the guest's email.** A removed
  account keeps its bookings, with no person.

Both tables start empty, so nothing is locked for long. The older code ignores the schema.
Going down drops both tables and the schema: every connection (people connect again) and every
booking's record here are lost; the events in Outlook and the meetings in HubSpot stay.

Revision ID: 0051_v35_calendar
Revises: 0046_people_days_password
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0051_v35_calendar"
# In lane C. The join points this at the lane before it (0050_v35_ai_helpers).
down_revision: str | Sequence[str] | None = "0046_people_days_password"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CALENDAR = "calendar"


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {CALENDAR}")
    op.create_table(
        "bookings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("source_ref", sa.String(length=80), nullable=True),
        sa.Column("send_key", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="sending", nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("place_kind", sa.String(length=16), nullable=False),
        sa.Column("place", sa.Text(), nullable=True),
        sa.Column("outlook_event_id", sa.Text(), nullable=True),
        sa.Column("outlook_link", sa.Text(), nullable=True),
        sa.Column("hubspot_company_id", sa.String(length=32), nullable=True),
        sa.Column("hubspot_deal_id", sa.String(length=32), nullable=True),
        sa.Column("hubspot_contact_id", sa.String(length=32), nullable=True),
        sa.Column("company_name", sa.String(length=300), nullable=True),
        sa.Column("contact_name", sa.String(length=240), nullable=True),
        sa.Column("hubspot_state", sa.String(length=16), server_default="off", nullable=False),
        sa.Column("hubspot_meeting_id", sa.String(length=32), nullable=True),
        sa.Column("hubspot_write_id", sa.Uuid(), nullable=True),
        sa.Column("meeting_form_id", sa.Uuid(), nullable=True),
        sa.Column("follow_up", sa.String(length=16), server_default="none", nullable=False),
        sa.Column("pending_change", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("last_change_key", sa.String(length=80), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "follow_up IN ('none', 'asked', 'done', 'skipped')", name=op.f("ck_bookings_follow_up")
        ),
        sa.CheckConstraint(
            "hubspot_state IN ('off', 'waiting', 'done', 'failed')",
            name=op.f("ck_bookings_hubspot_state"),
        ),
        sa.CheckConstraint(
            "place_kind IN ('their_office', 'our_office', 'online', 'other')",
            name=op.f("ck_bookings_place_kind"),
        ),
        sa.CheckConstraint(
            "source IN ('assistant', 'call_prep', 'call_note', 'calendar')",
            name=op.f("ck_bookings_source"),
        ),
        sa.CheckConstraint(
            "status IN ('sending', 'booked', 'moved', 'cancelled', 'failed')",
            name=op.f("ck_bookings_status"),
        ),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_bookings_ends_after_start")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["core.users.id"],
            name=op.f("fk_bookings_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_bookings")),
        schema=CALENDAR,
    )
    op.create_index(
        "ix_bookings_company_starts_at",
        "bookings",
        ["hubspot_company_id", "starts_at"],
        unique=False,
        schema=CALENDAR,
    )
    op.create_index(
        "ix_bookings_hubspot_meeting",
        "bookings",
        ["hubspot_meeting_id"],
        unique=False,
        schema=CALENDAR,
        postgresql_where=sa.text("hubspot_meeting_id IS NOT NULL"),
    )
    op.create_index(
        "ix_bookings_user_starts_at",
        "bookings",
        ["user_id", "starts_at"],
        unique=False,
        schema=CALENDAR,
    )
    op.create_index(
        "ux_bookings_user_send_key",
        "bookings",
        ["user_id", "send_key"],
        unique=True,
        schema=CALENDAR,
    )
    op.create_table(
        "connections",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="connecting", nullable=False),
        sa.Column("email", sa.String(length=254), nullable=True),
        sa.Column("microsoft_id", sa.String(length=64), nullable=True),
        sa.Column("access_token", sa.Text(), nullable=True),
        sa.Column("refresh_token", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "time_zone", sa.String(length=64), server_default="Australia/Melbourne", nullable=False
        ),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("last_error_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("state_hash", sa.String(length=64), nullable=True),
        sa.Column("state_browser_hash", sa.String(length=64), nullable=True),
        sa.Column("state_verifier", sa.Text(), nullable=True),
        sa.Column("state_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('connecting', 'connected', 'reconnect')", name=op.f("ck_connections_status")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["core.users.id"],
            name=op.f("fk_connections_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_connections")),
        schema=CALENDAR,
    )
    op.create_index(
        "ux_connections_state_hash",
        "connections",
        ["state_hash"],
        unique=True,
        schema=CALENDAR,
        postgresql_where=sa.text("state_hash IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index(
        "ux_connections_state_hash",
        table_name="connections",
        schema=CALENDAR,
        postgresql_where=sa.text("state_hash IS NOT NULL"),
    )
    op.drop_table("connections", schema=CALENDAR)
    op.drop_index("ux_bookings_user_send_key", table_name="bookings", schema=CALENDAR)
    op.drop_index("ix_bookings_user_starts_at", table_name="bookings", schema=CALENDAR)
    op.drop_index(
        "ix_bookings_hubspot_meeting",
        table_name="bookings",
        schema=CALENDAR,
        postgresql_where=sa.text("hubspot_meeting_id IS NOT NULL"),
    )
    op.drop_index("ix_bookings_company_starts_at", table_name="bookings", schema=CALENDAR)
    op.drop_table("bookings", schema=CALENDAR)
    op.execute(f"DROP SCHEMA IF EXISTS {CALENDAR}")
