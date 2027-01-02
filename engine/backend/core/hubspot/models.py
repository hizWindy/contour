"""The local copy of HubSpot data, and the logs of what we read from and wrote to HubSpot.

Contacts are never stored here, and neither is an owner's email.

- `hubspot_companies`, `hubspot_offices`, `hubspot_deals`: our copy. An export upload fills
  them with `source` "export"; the sync (sync.py) with "api". A company from either is replaced
  by the next one with the same `hubspot_id`. Offices are company fields in HubSpot, one group
  per city, so an office has no id of its own and is replaced with its company.
- `hubspot_deal_stages`: every stage of every deal pipeline, with HubSpot's own closed flag
  (PLAN-V29 T5-1). The sync replaces them all each time. A deal is active when its stage isn't
  closed (`core.hubspot.deals`).
- `hubspot_deal_contacts`: which contacts are on each deal, ids only (PLAN-V29 T5-1), saved once
  the key may read contacts.
- `hubspot_owners`: who owns records, so a company shows a name instead of an owner id.
- `hubspot_owner_teams`: the HubSpot team each owner is in (PLAN-V18 T1-3), for Meetings' "My
  team". Ids and the team's name only. The sync replaces them all each time.
- `hubspot_syncs`: one row per sync, with its counts and any error (PLAN-V5 B4).
- `hubspot_writes`: one row per write a person asked for, from preview to result (B5).
- `hubspot_meetings`: our copy of HubSpot's meetings, people as ids only (PLAN-V17 T1-8), and
  `hubspot_meeting_reads`: one row per read of them, so the 15-minute rule and the status
  (`meetings.status`) work from the database.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from core.db.base import CORE_SCHEMA, Base

SOURCES = ("export", "api")
SYNC_MODES = ("full", "changes")
SYNC_TRIGGERS = ("command", "website", "startup", "schedule")
# running: reading or saving now. interrupted: the backend stopped while it ran. cancelled: a
# person pressed Stop (PLAN-V15 T1-3).
SYNC_STATUSES = ("running", "done", "failed", "interrupted", "cancelled")
# What a running sync is doing: reading HubSpot, saving to our copy (one transaction), copying
# contacts and calls, or rebuilding the company profiles.
SYNC_PHASES = ("reading", "saving", "people", "profiles")
# previewed: shown to a person, nothing written. writing: being written now. done: every step
# landed. partial: some steps landed and some failed. failed: nothing landed. uncertain: a step
# may or may not have landed (HubSpot didn't answer), so nothing more is sent until it is checked.
WRITE_STATUSES = ("previewed", "writing", "done", "partial", "failed", "uncertain")
# A meeting's place (PLAN-V17 T1-8): a video call, an address, or neither (a phone call too).
MEETING_WHERE = ("online", "in_person", "unknown")
# full: every meeting in the window, and our copy replaced (the daily sync). changes: the meetings
# changed since the last good read (`meetings.refresh`).
MEETING_READ_KINDS = ("full", "changes")
# done: read and saved. waiting: HubSpot said the key lacks a permission. failed: another problem,
# and our copy stayed as it was.
MEETING_READ_STATES = ("done", "waiting", "failed")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _zero() -> Any:
    return mapped_column(Integer, default=0, server_default=text("0"))


class HubSpotCompany(Base):
    __tablename__ = "hubspot_companies"
    __table_args__ = (
        CheckConstraint(_in_list("source", SOURCES), name="source"),
        {"schema": CORE_SCHEMA},
    )

    hubspot_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    website: Mapped[str | None] = mapped_column(String(300))
    domain: Mapped[str | None] = mapped_column(String(255), index=True)
    phone: Mapped[str | None] = mapped_column(String(64))
    street: Mapped[str | None] = mapped_column(String(300))
    city: Mapped[str | None] = mapped_column(String(120))
    state: Mapped[str | None] = mapped_column(String(3))  # VIC, SA, WA, ...
    state_raw: Mapped[str | None] = mapped_column(String(64))  # as typed in HubSpot
    postal_code: Mapped[str | None] = mapped_column(String(16))
    country: Mapped[str | None] = mapped_column(String(80))
    industry: Mapped[str | None] = mapped_column(String(120))  # the label, like "Computer Software"
    employees: Mapped[int | None] = mapped_column(Integer)
    linkedin_staff_au: Mapped[int | None] = mapped_column(Integer)
    offices_on_record: Mapped[str | None] = mapped_column(Text)
    lifecycle_stage: Mapped[str | None] = mapped_column(String(64))  # the label, like "Lead"
    owner: Mapped[str | None] = mapped_column(String(120))  # the owner's name
    owner_id: Mapped[str | None] = mapped_column(String(32))  # api rows: core.hubspot_owners
    created_in_hubspot: Mapped[date | None] = mapped_column(Date)
    last_contacted: Mapped[date | None] = mapped_column(Date)
    contacts_count: Mapped[int | None] = mapped_column(Integer)
    description: Mapped[str | None] = mapped_column(Text)
    linkedin_url: Mapped[str | None] = mapped_column(Text)
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    hubspot_updated_at: Mapped[datetime | None] = mapped_column(  # last changed in HubSpot
        DateTime(timezone=True)
    )
    # HubSpot's "Last activity date" (PLAN-V18 T1-3): the newest call, email, meeting, note or
    # task. API rows only. A save never moves it back (`service.upsert_company_rows`), and a
    # call that lands in HubSpot moves it at once (`activities`).
    last_activity: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(String(16))  # "export" or "api"
    imported_at: Mapped[datetime] = mapped_column(  # when our copy of it was saved
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotOffice(Base):
    __tablename__ = "hubspot_offices"
    __table_args__ = ({"schema": CORE_SCHEMA},)

    id: Mapped[int] = mapped_column(Integer, Identity(always=False), primary_key=True)
    hubspot_company_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey(f"{CORE_SCHEMA}.hubspot_companies.hubspot_id", ondelete="CASCADE"),
        index=True,
    )
    label: Mapped[str] = mapped_column(String(64))  # the office's name in HubSpot, like "Perth"
    level: Mapped[str | None] = mapped_column(String(64))
    street: Mapped[str | None] = mapped_column(String(300))
    city: Mapped[str | None] = mapped_column(String(120))
    postal_code: Mapped[str | None] = mapped_column(String(16))
    phone: Mapped[str | None] = mapped_column(String(64))
    last_moved: Mapped[date | None] = mapped_column(Date)
    lease_expiry: Mapped[date | None] = mapped_column(Date)
    linkedin_staff: Mapped[int | None] = mapped_column(Integer)
    # From the API only (the export has none of these). Not used by any rule yet.
    office_m2: Mapped[Decimal | None] = mapped_column(Numeric(10, 1))  # "Office Space Size"
    size_bracket: Mapped[str | None] = mapped_column(String(32))  # like "500-750 sqm"
    quality: Mapped[str | None] = mapped_column(String(32))  # like "Needs an Upgrade"
    staff_count_text: Mapped[str | None] = mapped_column(String(64))  # "Number of Staff", as typed


class HubSpotDeal(Base):
    __tablename__ = "hubspot_deals"
    __table_args__ = (
        CheckConstraint(_in_list("source", SOURCES), name="source"),
        {"schema": CORE_SCHEMA},
    )

    hubspot_deal_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    hubspot_company_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey(f"{CORE_SCHEMA}.hubspot_companies.hubspot_id", ondelete="CASCADE"),
        index=True,
    )
    name: Mapped[str] = mapped_column(String(300))
    # The stage's label, like "Dissolved". It always comes from the pipeline's own list, never
    # from the id: some ids reuse HubSpot's built-in names for other stages (contractsent is
    # Contour's "Dissolved").
    stage: Mapped[str | None] = mapped_column(String(64))
    stage_id: Mapped[str | None] = mapped_column(String(64))  # api rows only
    pipeline: Mapped[str | None] = mapped_column(String(120))  # its label, like "Sales Pipeline"
    amount_aud: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    close_date: Mapped[date | None] = mapped_column(Date)
    owner: Mapped[str | None] = mapped_column(String(120))
    # The Deals tab lists one owner's deals (PLAN-V29 choice 29).
    owner_id: Mapped[str | None] = mapped_column(String(32), index=True)
    created_in_hubspot: Mapped[date | None] = mapped_column(Date)
    last_contacted: Mapped[date | None] = mapped_column(Date)
    next_step: Mapped[str | None] = mapped_column(Text)
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    hubspot_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(String(16), server_default="export")
    imported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    # PLAN-V29 T5-1, for the Deals tab's checks. API rows only: an export has none of these.
    # The pipeline's id, which with `stage_id` finds the stage's closed flag (hubspot_deal_stages).
    pipeline_id: Mapped[str | None] = mapped_column(String(64))
    # When it entered the stage it is in (HubSpot's hs_v2_date_entered_current_stage).
    stage_entered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # HubSpot's "Last activity date" and "Next activity date" on the deal.
    last_activity: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_activity_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    contacts_count: Mapped[int | None] = mapped_column(Integer)  # HubSpot's own count
    # Contour's own deal fields (fields.yaml `deal_custom`), by our name for each, as HubSpot's
    # screen shows them: {"decision_maker_tagged": "Yes", "deal_overview": "..."}. A text has its
    # emails and phone numbers left out. An empty field isn't listed.
    custom_fields: Mapped[dict[str, str]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    # PLAN-V40 T1-1 (choice 5): when HubSpot last changed the next step, the overview, the amount
    # and the close date, by our name for each, as UTC times in ISO text:
    # {"next_step": "2026-10-12T03:15:00+00:00"}. From HubSpot's field history, read by the sync
    # for the active deals it reads. A field never set isn't listed, and `{}` also means the
    # history wasn't read yet (a deal from an export, or one not read since the update). The
    # sync writes it (`service.save_deal_field_ages`), a write through Contour stamps the fields
    # it wrote (`mapping.stamp_field_ages`, T1-5), and `mapping.read_field_ages` reads it. One
    # more key, "owed_since" (`mapping.AGES_OWED`, T1-5), is a mark and not a field's date: the
    # sync asked HubSpot for this deal's history and got no answer, so the next sync asks again.
    field_changed_at: Mapped[dict[str, str]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )


class HubSpotDealStage(Base):
    """A stage of a deal pipeline, as HubSpot lists it (PLAN-V29 T5-1): its labels, its place in
    the pipeline, and whether HubSpot marks it closed (won or lost). The sync replaces every row
    each time, so a stage HubSpot renames or closes is right after the next sync. A deal finds its
    stage by `pipeline_id` and `stage_id`, with no foreign key: a stage HubSpot removes must not
    stop a sync."""

    __tablename__ = "hubspot_deal_stages"
    __table_args__ = ({"schema": CORE_SCHEMA},)

    pipeline_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    stage_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    pipeline: Mapped[str] = mapped_column(String(120))  # the pipeline's label
    label: Mapped[str] = mapped_column(String(120))  # the stage's label, like "Qualified Deal"
    display_order: Mapped[int] = _zero()
    closed: Mapped[bool] = mapped_column(Boolean)  # HubSpot's own flag (metadata.isClosed)
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotDealContact(Base):
    """A contact on a deal (PLAN-V29 T5-1), as HubSpot links them: two ids, nothing else. It
    goes with its deal. The contact is a soft link: our copy of contacts is replaced at each
    sync, and is empty until the key may read contacts."""

    __tablename__ = "hubspot_deal_contacts"
    __table_args__ = ({"schema": CORE_SCHEMA},)

    hubspot_deal_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey(f"{CORE_SCHEMA}.hubspot_deals.hubspot_deal_id", ondelete="CASCADE"),
        primary_key=True,
    )
    hubspot_contact_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotOwner(Base):
    """A HubSpot user who can own records. The name only: never an email."""

    __tablename__ = "hubspot_owners"
    __table_args__ = ({"schema": CORE_SCHEMA},)

    owner_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str | None] = mapped_column(String(200))
    archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotOwnerTeam(Base):
    """A HubSpot team an owner is in (PLAN-V18 T1-3), as HubSpot's owners list gives it: the
    team's id and name, and whether it is the owner's main team. Never an email. The sync
    replaces every row each time. `owner_id` is a soft link, like the other owner ids."""

    __tablename__ = "hubspot_owner_teams"
    __table_args__ = (
        Index("ix_hubspot_owner_teams_team", "team_id"),  # the owners in my teams
        {"schema": CORE_SCHEMA},
    )

    owner_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    team_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    team_name: Mapped[str | None] = mapped_column(String(200))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotSync(Base):
    """One sync: what it read, what it saved, and how it ended."""

    __tablename__ = "hubspot_syncs"
    __table_args__ = (
        CheckConstraint(_in_list("mode", SYNC_MODES), name="mode"),
        CheckConstraint(_in_list("trigger", SYNC_TRIGGERS), name="trigger"),
        CheckConstraint(_in_list("status", SYNC_STATUSES), name="status"),
        CheckConstraint(f"phase IS NULL OR {_in_list('phase', SYNC_PHASES)}", name="phase"),
        CheckConstraint("(status = 'running') = (finished_at IS NULL)", name="finished"),
        Index("ix_hubspot_syncs_started_at", text("started_at DESC")),
        # Only one sync runs at a time, whoever starts it (the website, the command, start-up).
        Index(
            "uq_hubspot_syncs_running",
            "status",
            unique=True,
            postgresql_where=text("status = 'running'"),
        ),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=False), primary_key=True)
    mode: Mapped[str] = mapped_column(String(16))  # full or changes
    trigger: Mapped[str] = mapped_column(String(16))  # command, website, startup or schedule
    status: Mapped[str] = mapped_column(String(16), server_default="running")
    # For a changes sync: records changed in HubSpot at or after this time were read.
    changed_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    companies_read: Mapped[int] = _zero()
    deals_read: Mapped[int] = _zero()
    owners_read: Mapped[int] = _zero()
    companies_saved: Mapped[int] = _zero()
    offices_saved: Mapped[int] = _zero()
    deals_saved: Mapped[int] = _zero()
    deals_skipped: Mapped[int] = _zero()  # no company, or a company not in our copy
    companies_removed: Mapped[int] = _zero()  # gone from HubSpot (a full sync finds these)
    deals_removed: Mapped[int] = _zero()
    profiles_rebuilt: Mapped[int] = _zero()
    error: Mapped[str | None] = mapped_column(Text)  # plain words only, never a raw exception
    warnings: Mapped[list[str]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # PLAN-V15 T1-3. A running sync writes `heartbeat_at` every few seconds; a running row with
    # an old (or no) heartbeat is left over from a stopped backend.
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    phase: Mapped[str | None] = mapped_column(String(16))  # SYNC_PHASES, None once finished
    people_saved: Mapped[int] = _zero()  # contacts and calls saved
    profiles_done: Mapped[int] = _zero()
    profiles_total: Mapped[int] = _zero()
    # Saved companies, but didn't rebuild their profiles (stopped, or the rebuild failed): the
    # next sync rebuilds them all.
    profiles_skipped: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )


class HubSpotWrite(Base):
    """One write to HubSpot that a project asked for: the plan a person saw, and what happened.

    The row's id is the write's key: applying the same id again returns the first result and
    never writes twice (PLAN-V5 rule 4).
    """

    __tablename__ = "hubspot_writes"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITE_STATUSES), name="status"),
        Index("ix_hubspot_writes_app_subject", "app", "subject"),
        Index("ix_hubspot_writes_created_at", text("created_at DESC")),
        # One write at a time for the same thing (like one lead), so two clicks can't both write.
        Index(
            "uq_hubspot_writes_writing",
            "app",
            "subject",
            unique=True,
            postgresql_where=text("status = 'writing'"),
        ),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    app: Mapped[str] = mapped_column(String(64))  # the project, like "lead_finder"
    subject: Mapped[str] = mapped_column(String(120))  # what it is about, like "lead:<id>"
    status: Mapped[str] = mapped_column(String(16), server_default="previewed")
    plan: Mapped[dict[str, Any]] = mapped_column(JSONB)  # the steps, as the preview showed them
    result: Mapped[dict[str, Any]] = mapped_column(  # each step's outcome
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)  # plain words only
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class HubSpotContact(Base):
    """A person at a company, copied from HubSpot (PLAN-V10 C1). Needs HubSpot's contacts scope.

    The email stays in our copy for the team: it is never sent to Claude. A contact belongs to its
    primary company; `hubspot_company_id` may name a company our copy doesn't have, so it is not a
    foreign key.
    """

    __tablename__ = "hubspot_contacts"
    __table_args__ = (
        Index("ix_hubspot_contacts_company", "hubspot_company_id"),
        Index("ix_hubspot_contacts_name", text("lower(name)")),
        {"schema": CORE_SCHEMA},
    )

    hubspot_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))
    first_name: Mapped[str | None] = mapped_column(String(120))
    last_name: Mapped[str | None] = mapped_column(String(120))
    name: Mapped[str] = mapped_column(String(240))  # what the page shows, like "Jason Reeds"
    job_title: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(64))
    mobile: Mapped[str | None] = mapped_column(String(64))
    email: Mapped[str | None] = mapped_column(String(254))  # never sent to Claude
    last_activity: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    hubspot_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    imported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotCall(Base):
    """A logged call, copied from HubSpot (PLAN-V10 C1): who, when, how long, how it went, and the
    note. The last 2 years only (TBC). Needs HubSpot's calls scope."""

    __tablename__ = "hubspot_calls"
    __table_args__ = (
        Index("ix_hubspot_calls_company_called_at", "hubspot_company_id", text("called_at DESC")),
        # One person's calls, the newest first (PLAN-V41 T3-1: Try again reads by owner).
        Index("ix_hubspot_calls_owner_called_at", "owner_id", text("called_at DESC")),
        Index("ix_hubspot_calls_contact", "hubspot_contact_id"),
        {"schema": CORE_SCHEMA},
    )

    hubspot_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_contact_id: Mapped[str | None] = mapped_column(String(32))
    called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    outcome: Mapped[str | None] = mapped_column(String(64))  # like "Connected"
    title: Mapped[str | None] = mapped_column(String(300))
    note: Mapped[str | None] = mapped_column(Text)  # the call note, as written in HubSpot
    owner: Mapped[str | None] = mapped_column(String(120))  # who made the call
    owner_id: Mapped[str | None] = mapped_column(String(32))
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    imported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


def _ids_column() -> Any:
    return mapped_column(ARRAY(String(32)), default=list, server_default=text("'{}'::varchar[]"))


class HubSpotMeeting(Base):
    """A meeting, copied from HubSpot (PLAN-V17 T1-8): the ones from 90 days back to 60 days ahead
    (TBC). The people on it are ids only (HubSpot's contacts and owners), never an address, and
    any email or phone number in its text is blanked before it is saved. `hubspot_company_id` may
    name a company our copy doesn't have, so it is not a foreign key."""

    __tablename__ = "hubspot_meetings"
    __table_args__ = (
        # "where" is a word SQL keeps for itself, so the check quotes it.
        CheckConstraint(_in_list('"where"', MEETING_WHERE), name="where"),
        Index("ix_hubspot_meetings_starts_at", "starts_at"),
        Index("ix_hubspot_meetings_company_starts_at", "hubspot_company_id", "starts_at"),
        {"schema": CORE_SCHEMA},
    )

    hubspot_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    hubspot_company_id: Mapped[str | None] = mapped_column(String(32))  # the first one linked
    more_companies: Mapped[bool] = mapped_column(  # linked to more than one company
        Boolean, default=False, server_default=text("false")
    )
    contact_ids: Mapped[list[str]] = _ids_column()  # HubSpot's contacts on it
    owner_id: Mapped[str | None] = mapped_column(String(32))
    attendee_owner_ids: Mapped[list[str]] = _ids_column()  # Contour's other people on it
    title: Mapped[str] = mapped_column(String(300))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    where: Mapped[str] = mapped_column(String(16), server_default="unknown")  # MEETING_WHERE
    location: Mapped[str | None] = mapped_column(Text)
    outcome: Mapped[str | None] = mapped_column(String(32))  # HubSpot's, like "CANCELED"
    notes: Mapped[str | None] = mapped_column(Text)  # HubSpot's internal notes, as plain text
    hubspot_url: Mapped[str | None] = mapped_column(Text)
    hubspot_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    imported_at: Mapped[datetime] = mapped_column(  # when our copy of it last changed
        DateTime(timezone=True), server_default=text("now()")
    )


class HubSpotMeetingRead(Base):
    """One read of HubSpot's meetings (PLAN-V17 T1-8): what kind, how it ended, and how many
    meetings changed in our copy. The 15-minute rule and the meetings' status read these."""

    __tablename__ = "hubspot_meeting_reads"
    __table_args__ = (
        CheckConstraint(_in_list("kind", MEETING_READ_KINDS), name="kind"),
        CheckConstraint(_in_list("state", MEETING_READ_STATES), name="state"),
        Index("ix_hubspot_meeting_reads_started_at", text("started_at DESC")),
        {"schema": CORE_SCHEMA},
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=False), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))  # MEETING_READ_KINDS
    state: Mapped[str] = mapped_column(String(16))  # MEETING_READ_STATES
    sentence: Mapped[str | None] = mapped_column(Text)  # plain words when not done
    changed: Mapped[int] = _zero()  # meetings added, changed or removed in our copy
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
