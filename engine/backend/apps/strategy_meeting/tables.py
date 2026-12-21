"""The Strategy meeting's own tables, in the strategy_meeting schema (PLAN-V38 T1-2, choice 4).

Part 1 makes every table the whole plan needs, so the lanes add no migration.

- `projects`: the key projects list (choice 8). One row for each HubSpot deal that was ever on
  it, by the deal's id: its group (`bd` or `cr`), Focus follow-up (BD only), the rating (1 to
  5), the strategy date, the Client relations rep while the field map keeps it in Contour HQ,
  and a day it is talked about first ("Put it first next week", choice 28). Taking a project off
  marks it (`removed_at`) and keeps the row, so its updates, copies and history stay, and adding
  it back brings the same row back. The deal's and company's names are saved as they were, so
  the row still reads right if HubSpot's copy changes.
- `project_changes`: the list's history (choice 8): added, taken off, moved (group or Focus
  follow-up), and the fields kept in Contour HQ, with who, when and from where (by hand, the
  first list, a status update, HubSpot, the monthly check or a meeting). A card's save on Key
  projects also writes Contract by and the next action here (PLAN-V40 T6-7).
- `updates`: one status update a project and meeting day (choices 19 and 20). AI's draft (the
  status, the next action and what it is from), code's own draft, the rep's choice (the draft,
  their own words, or "Keep the old one"), their next action, what was saved, by whom and when,
  its state, the HubSpot write it made, and the cost.
- `update_fields`: a draft's suggested fills (AI, with their source) and the rep's own changes
  to the deal's fields in Edit (choice 20). One row a field, each with its typed value, and
  whether it is filled ("Don't fill" turns it off).
- `reminders`: Remind, at most once a day for each person (choice 21).
- `meetings`: one meeting, from Start to End (choices 7 and 23 to 28): the chair, the times,
  the step on screen, who came, AI's summary and the edited one, where a transcript came from
  (never the transcript itself), and when the minutes and the summary were sent. At most one
  meeting is open at a time.
- `meeting_projects`: each meeting's copy of the list as it stood (choice 25): the section,
  the order, the value in whole cents, the dates, the rating, the status, the next action, the
  reps, the flags, whether it was ready, and whether it was discussed or had nothing to discuss.
- `notes`: what was said or typed in a meeting, each saved as it was made (choice 25). The
  browser's own key makes a note sent twice save once.
- `actions`: what a person agreed to do (choice 29): its owner, due date, deal and HubSpot task,
  done or closed (with Undo), the newer action that replaces it, and "Looks done" with its proof.
- `agreed_changes`: the HubSpot changes a meeting agreed (choice 26): a deal's field (from and
  to), a task's new due date, or an old task closed.
- `sends`: each part the minutes send (choice 27): a task, a task's change, a deal's change, a
  deal's note or an email, with its own key so a retry never sends a part twice, its state and
  the HubSpot write it made. An email names its person; the address is read when it is sent.
- `findings`: what AI found in the notes or a transcript (choice 28): what the live notes
  missed and its recommendations, each with a short quote, who said it and when. The transcript
  itself is never kept.
- `written_ahead`: the AI text a job writes ahead (choices 14 and 43, Part 6), one row a kind
  and subject: the question to ask, the win plan, the handover note, news, the monthly list
  check, an action's head start and the realistic total's "Why?". Claude's checked lines, code's
  own lines, the sources, the edited text, and the cost.

Money is in whole cents (A$2,000,000 is 200000000), as in Ops; AI's cost is an exact decimal.
Times are UTC with the zone, and days are Melbourne days. No table points at another project's
tables. A person is an account in core.users, kept as empty when the account is deleted. No
contact email or phone number is kept anywhere here.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

import core.auth.models  # a project points at core.users
import core.hubspot.models  # noqa: F401  (an update points at core.hubspot_writes)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "strategy_meeting"

# Business development and Client relations (choice 8).
GROUPS: Final = ("bd", "cr")
# The sheet's five lists (the plan's "Section"): BD this quarter, next quarter and Focus
# follow-up; CR this quarter and next quarter.
SECTIONS: Final = ("bd_now", "bd_next", "bd_focus", "cr_now", "cr_next")
# What the list's history keeps. A card's save on Key projects adds Contract by (`close_date`)
# and the next action (PLAN-V40 T6-7).
PROJECT_FIELDS: Final = (
    "added",
    "taken_off",
    "group",
    "focus",
    "rating",
    "strategy_on",
    "cr_rep",
    "talk_first",
    "close_date",
    "next_action",
)
# Where a change to the list was made.
CHANGE_VIA: Final = ("hand", "set_up", "update", "hubspot", "list_check", "meeting")
# An update: a draft, being saved, saved, or not saved (HubSpot failed: Try again).
UPDATE_STATES: Final = ("draft", "saving", "saved", "not_saved")
# What the rep picked: the draft (AI's, else code's), their own words, or "Keep the old one".
UPDATE_CHOICES: Final = ("draft", "own", "keep_old")
# The deal's fields a draft may fill (AI) or the rep may change in Edit (choice 20).
UPDATE_FIELDS: Final = (
    "close_date",
    "strategy_on",
    "amount",
    "rating",
    "group",
    "focus",
    "take_off",
)
FIELD_SOURCES: Final = ("ai", "rep")
MEETING_STATES: Final = ("open", "ended")
# Where a transcript came from (choice 28), or pasted text.
TRANSCRIPT_SOURCES: Final = ("teams", "zoom", "meet", "other", "pasted")
# A note's AI: waiting, read, kept as it is (the switch is off), or failed.
NOTE_AI_STATES: Final = ("waiting", "done", "kept", "failed")
# An action: open, done (its task is done), or closed (a newer action replaces it).
ACTION_STATUSES: Final = ("open", "done", "closed")
# What a meeting agreed to change in HubSpot: a deal's field, a task's due date, or a task closed.
CHANGE_KINDS: Final = ("deal", "task_due", "task_close")
# The parts the minutes send (choice 26).
SEND_KINDS: Final = ("task", "task_change", "deal_change", "deal_note", "email", "summary_email")
SEND_STATES: Final = ("waiting", "sending", "sent", "failed", "skipped")
FINDING_SOURCES: Final = ("notes", "transcript")
FINDING_KINDS: Final = ("missed", "recommend")
# A recommendation: an action, a HubSpot change, "Put it first next week", or another step.
RECOMMEND_KINDS: Final = ("action", "change", "talk_first", "other")
FINDING_STATES: Final = ("new", "added", "not_now")
# The AI text written ahead (Part 6 and choice 14).
WRITTEN_KINDS: Final = (
    "question",
    "win_plan",
    "handover",
    "news",
    "list_check",
    "head_start",
    "realistic_total",
)
WRITTEN_STATUSES: Final = ("drafting", "ready", "failed")

NAME_MAX: Final = 300
PERSON_NAME_MAX: Final = 200
TEXT_MAX: Final = 4_000
ACTION_MAX: Final = 500
QUOTE_MAX: Final = 300
# A$1 billion in cents, as in Ops: far above any project, and far inside a bigint.
CENTS_MAX: Final = 100_000_000_000

_USERS: Final = f"{CORE_SCHEMA}.users.id"
_WRITES: Final = f"{CORE_SCHEMA}.hubspot_writes.id"
_NOW: Final = text("now()")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _person() -> Mapped[uuid.UUID | None]:
    """An account, kept as empty when the account is deleted."""
    return mapped_column(Uuid, ForeignKey(_USERS, ondelete="SET NULL"))


def _own(table: str, *, cascade: bool) -> Mapped[Any]:
    """A row of this schema's own `table`: gone with it (cascade), or kept as empty."""
    return mapped_column(
        Uuid, ForeignKey(f"{SCHEMA}.{table}.id", ondelete="CASCADE" if cascade else "SET NULL")
    )


def _json_list() -> Mapped[list[Any]]:
    return mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))


def _json_dict() -> Mapped[dict[str, Any]]:
    return mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))


def _cost() -> Mapped[Decimal]:
    return mapped_column(Numeric(12, 6), default=Decimal(0), server_default=text("0"))


def _version() -> Mapped[int]:
    return mapped_column(Integer, default=1, server_default=text("1"))


def _flag() -> Mapped[bool]:
    return mapped_column(Boolean, default=False, server_default=text("false"))


def _created() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=_NOW)


class Project(Base):
    """A HubSpot deal on the key projects list, or once on it (see the module text)."""

    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint(_in_list("group_key", GROUPS), name="group_key"),
        CheckConstraint("NOT focus OR group_key = 'bd'", name="focus_bd"),
        CheckConstraint("rating IS NULL OR rating BETWEEN 1 AND 5", name="rating"),
        CheckConstraint(
            f"deal_name = btrim(deal_name) AND char_length(deal_name) BETWEEN 1 AND {NAME_MAX}",
            name="deal_name",
        ),
        CheckConstraint("removed_by IS NULL OR removed_at IS NOT NULL", name="removed"),
        CheckConstraint("version >= 1", name="version"),
        # One row for each deal, on the list or once on it: adding it back brings it back.
        Index("uq_projects_hubspot_deal_id", "hubspot_deal_id", unique=True),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # HubSpot's deal id as our copy keeps it. No foreign key: the list outlives the copy.
    hubspot_deal_id: Mapped[str] = mapped_column(String(32))
    deal_name: Mapped[str] = mapped_column(String(NAME_MAX))  # as it was when last seen
    company_name: Mapped[str | None] = mapped_column(String(NAME_MAX))
    group_key: Mapped[str] = mapped_column(String(8))
    focus: Mapped[bool] = _flag()  # Focus follow-up: BD only
    rating: Mapped[int | None] = mapped_column(SmallInteger)  # 1 to 5, kept in Contour HQ
    strategy_on: Mapped[date | None] = mapped_column(Date)  # the strategy date
    # The Client relations rep, while the field map keeps it in Contour HQ (choice 5).
    cr_rep_id: Mapped[uuid.UUID | None] = _person()
    # "Put it first next week" (choice 28): first on that meeting day's cards.
    talk_first_on: Mapped[date | None] = mapped_column(Date)
    added_by: Mapped[uuid.UUID | None] = _person()  # None: HubSpot's field, or sign-in is off
    added_at: Mapped[datetime] = _created()
    removed_by: Mapped[uuid.UUID | None] = _person()
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = _version()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class Update(Base):
    """One project's status update for one meeting day (see the module text)."""

    __tablename__ = "updates"
    __table_args__ = (
        CheckConstraint(_in_list("state", UPDATE_STATES), name="state"),
        CheckConstraint(_in_list("choice", UPDATE_CHOICES), name="choice"),
        CheckConstraint("choice <> 'own' OR own_text IS NOT NULL", name="own_text_given"),
        CheckConstraint("state <> 'saved' OR saved_at IS NOT NULL", name="saved"),
        CheckConstraint("state <> 'not_saved' OR error IS NOT NULL", name="error"),
        CheckConstraint(
            f"char_length(code_text) <= {TEXT_MAX} AND char_length(ai_text) <= {TEXT_MAX} AND "
            f"char_length(own_text) <= {TEXT_MAX} AND char_length(saved_text) <= {TEXT_MAX}",
            name="text_length",
        ),
        CheckConstraint(
            f"char_length(ai_next_action) <= {ACTION_MAX} AND "
            f"char_length(next_action) <= {ACTION_MAX} AND "
            f"char_length(saved_next_action) <= {ACTION_MAX}",
            name="next_action_length",
        ),
        CheckConstraint("cost_usd >= 0", name="cost"),
        CheckConstraint("version >= 1", name="version"),
        # One update a project and meeting day.
        Index("uq_updates_project_id_meeting_on", "project_id", "meeting_on", unique=True),
        Index("ix_updates_owner_id_meeting_on", "owner_id", "meeting_on"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = _own("projects", cascade=True)
    meeting_on: Mapped[date] = mapped_column(Date)  # the meeting day it is for
    owner_id: Mapped[uuid.UUID | None] = _person()  # whose update it is (choice 3)
    state: Mapped[str] = mapped_column(String(16), default="draft", server_default="draft")
    choice: Mapped[str] = mapped_column(String(16), default="draft", server_default="draft")
    # AI's draft (task 1): the status, the next action and what it is from. None: no draft.
    ai_text: Mapped[str | None] = mapped_column(Text)
    ai_next_action: Mapped[str | None] = mapped_column(Text)
    ai_next_action_on: Mapped[date | None] = mapped_column(Date)
    ai_sources: Mapped[list[Any]] = _json_list()  # [{kind, id, on, label}], ids and days only
    ai_note: Mapped[str | None] = mapped_column(Text)  # why AI's draft isn't there, in words
    # When AI's draft was written. While `ai_text` is empty: when a start claimed it, to ask AI
    # once (`drafts.py`).
    ai_made_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Code's own draft: last update and what changed since. Shown when AI's isn't there.
    code_text: Mapped[str] = mapped_column(Text, default="", server_default=text("''"))
    own_text: Mapped[str | None] = mapped_column(Text)  # the rep's own words, from Edit
    # The rep's next action. None: the draft's. Empty: none, never the draft's (T3-5,
    # `updates.no_action`).
    next_action: Mapped[str | None] = mapped_column(Text)
    next_action_on: Mapped[date | None] = mapped_column(Date)
    next_action_owner_id: Mapped[uuid.UUID | None] = _person()
    # What was saved, the last time it was.
    saved_text: Mapped[str | None] = mapped_column(Text)
    saved_next_action: Mapped[str | None] = mapped_column(Text)
    saved_next_action_on: Mapped[date | None] = mapped_column(Date)
    saved_next_action_owner_id: Mapped[uuid.UUID | None] = _person()
    saved_by: Mapped[uuid.UUID | None] = _person()
    saved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hubspot_write_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(_WRITES, ondelete="SET NULL")
    )
    error: Mapped[str | None] = mapped_column(Text)  # plain words, when not saved
    cost_usd: Mapped[Decimal] = _cost()
    version: Mapped[int] = _version()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class UpdateField(Base):
    """A suggested fill, or the rep's own change to one of the deal's fields (choice 20)."""

    __tablename__ = "update_fields"
    __table_args__ = (
        CheckConstraint(_in_list("field", UPDATE_FIELDS), name="field"),
        CheckConstraint(_in_list("source", FIELD_SOURCES), name="source"),
        # Each value in its own typed column, and only its field's.
        CheckConstraint(
            "value_on IS NULL OR field IN ('close_date', 'strategy_on')", name="value_on"
        ),
        CheckConstraint(
            f"value_cents IS NULL OR (field = 'amount' AND value_cents BETWEEN 0 AND {CENTS_MAX})",
            name="value_cents",
        ),
        CheckConstraint(
            "value_int IS NULL OR (field = 'rating' AND value_int BETWEEN 1 AND 5)",
            name="value_int",
        ),
        CheckConstraint(
            "value_text IS NULL OR (field = 'group' AND " + _in_list("value_text", GROUPS) + ")",
            name="value_text",
        ),
        CheckConstraint("value_flag IS NULL OR field IN ('focus', 'take_off')", name="value_flag"),
        # AI only fills: a suggestion always has its value. A rep's row with none clears it.
        CheckConstraint(
            "num_nonnulls(value_on, value_cents, value_int, value_text, value_flag) <= 1 AND "
            "(source <> 'ai' OR "
            "num_nonnulls(value_on, value_cents, value_int, value_text, value_flag) = 1)",
            name="one_value",
        ),
        Index("uq_update_fields_update_id_field", "update_id", "field", unique=True),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    update_id: Mapped[uuid.UUID] = _own("updates", cascade=True)
    field: Mapped[str] = mapped_column(String(16))
    source: Mapped[str] = mapped_column(String(8))
    value_on: Mapped[date | None] = mapped_column(Date)
    value_cents: Mapped[int | None] = mapped_column(BigInteger)
    value_int: Mapped[int | None] = mapped_column(SmallInteger)
    value_text: Mapped[str | None] = mapped_column(String(8))
    value_flag: Mapped[bool | None] = mapped_column(Boolean)
    old_text: Mapped[str | None] = mapped_column(Text)  # what it was, as the card shows it
    why: Mapped[str | None] = mapped_column(Text)  # its source: "from the 9 Dec meeting notes"
    fill: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class Reminder(Base):
    """One Remind email (choice 21): at most one a person and Melbourne day."""

    __tablename__ = "reminders"
    __table_args__ = (
        Index("uq_reminders_person_id_sent_on", "person_id", "sent_on", unique=True),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    person_id: Mapped[uuid.UUID | None] = _person()  # who was reminded
    sent_by: Mapped[uuid.UUID | None] = _person()
    sent_on: Mapped[date] = mapped_column(Date)  # the Melbourne day
    meeting_on: Mapped[date] = mapped_column(Date)  # the meeting it was for
    sent_at: Mapped[datetime] = _created()


class Meeting(Base):
    """One strategy meeting, from Start meeting to the minutes (see the module text)."""

    __tablename__ = "meetings"
    __table_args__ = (
        CheckConstraint(_in_list("state", MEETING_STATES), name="state"),
        CheckConstraint("(state = 'ended') = (ended_at IS NOT NULL)", name="ended"),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ended_after_start"),
        CheckConstraint("at_step >= 0", name="at_step"),
        CheckConstraint(
            "transcript_source IS NULL OR " + _in_list("transcript_source", TRANSCRIPT_SOURCES),
            name="transcript_source",
        ),
        CheckConstraint(
            "(transcript_source IS NULL) = (transcript_read_at IS NULL)", name="transcript"
        ),
        CheckConstraint(
            f"char_length(ai_summary) <= {TEXT_MAX * 2} AND char_length(summary) <= {TEXT_MAX * 2}",
            name="summary_length",
        ),
        CheckConstraint("cost_usd >= 0", name="cost"),
        CheckConstraint("version >= 1", name="version"),
        # One open meeting at a time (T4-1).
        Index(
            "uq_meetings_open",
            "state",
            unique=True,
            postgresql_where=text("state = 'open'"),
        ),
        Index("ix_meetings_meeting_on", "meeting_on"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_on: Mapped[date] = mapped_column(Date)  # the Melbourne day it was held
    chair_id: Mapped[uuid.UUID | None] = _person()  # who pressed Start meeting
    state: Mapped[str] = mapped_column(String(8), default="open", server_default="open")
    started_at: Mapped[datetime] = _created()
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    at_step: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    came: Mapped[list[Any]] = _json_list()  # who came: account ids
    ai_summary: Mapped[str | None] = mapped_column(Text)  # one point a line
    summary: Mapped[str | None] = mapped_column(Text)  # the edited one. None: AI's
    summary_edited_by: Mapped[uuid.UUID | None] = _person()
    summary_edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ai_note: Mapped[str | None] = mapped_column(Text)  # why AI's summary isn't there, in words
    transcript_source: Mapped[str | None] = mapped_column(String(16))  # never the transcript
    transcript_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    minutes_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    summary_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cost_usd: Mapped[Decimal] = _cost()
    version: Mapped[int] = _version()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class MeetingProject(Base):
    """A meeting's copy of one project, as the list stood that day (choice 25)."""

    __tablename__ = "meeting_projects"
    __table_args__ = (
        CheckConstraint(_in_list("section", SECTIONS), name="section"),
        CheckConstraint("position >= 0", name="position"),
        CheckConstraint(
            f"amount_cents IS NULL OR amount_cents BETWEEN 0 AND {CENTS_MAX}",
            name="amount_cents",
        ),
        CheckConstraint("rating IS NULL OR rating BETWEEN 1 AND 5", name="rating"),
        CheckConstraint(
            "NOT (nothing_to_discuss AND discussed_at IS NOT NULL)", name="discussed_or_not"
        ),
        Index(
            "uq_meeting_projects_meeting_id_hubspot_deal_id",
            "meeting_id",
            "hubspot_deal_id",
            unique=True,
        ),
        Index("ix_meeting_projects_project_id", "project_id"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    hubspot_deal_id: Mapped[str] = mapped_column(String(32))
    deal_name: Mapped[str] = mapped_column(String(NAME_MAX))
    company_name: Mapped[str | None] = mapped_column(String(NAME_MAX))
    section: Mapped[str] = mapped_column(String(16))
    position: Mapped[int] = mapped_column(Integer)  # its place in the meeting's order
    amount_cents: Mapped[int | None] = mapped_column(BigInteger)
    close_on: Mapped[date | None] = mapped_column(Date)  # "Contract by"
    strategy_on: Mapped[date | None] = mapped_column(Date)
    rating: Mapped[int | None] = mapped_column(SmallInteger)
    status_text: Mapped[str | None] = mapped_column(Text)
    next_action: Mapped[str | None] = mapped_column(Text)
    next_action_on: Mapped[date | None] = mapped_column(Date)
    owner_id: Mapped[uuid.UUID | None] = _person()  # the BD rep, where they have an account
    owner_name: Mapped[str | None] = mapped_column(String(PERSON_NAME_MAX))
    cr_rep_id: Mapped[uuid.UUID | None] = _person()
    cr_rep_name: Mapped[str | None] = mapped_column(String(PERSON_NAME_MAX))
    flags: Mapped[list[Any]] = _json_list()  # "Talk about it first" reasons, as code wrote them
    ready: Mapped[bool] = _flag()  # ready when the meeting started (choice 19)
    discussed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    nothing_to_discuss: Mapped[bool] = _flag()
    created_at: Mapped[datetime] = _created()


class Note(Base):
    """What was said or typed in a meeting, saved as it was made (choice 25)."""

    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint(_in_list("ai_state", NOTE_AI_STATES), name="ai_state"),
        CheckConstraint(
            f"btrim(body) <> '' AND char_length(body) <= {TEXT_MAX}", name="body_length"
        ),
        CheckConstraint("char_length(client_key) BETWEEN 1 AND 64", name="client_key"),
        CheckConstraint("ai_state <> 'failed' OR ai_note IS NOT NULL", name="failed"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # The browser's key: a note sent twice saves once.
        Index("uq_notes_meeting_id_client_key", "meeting_id", "client_key", unique=True),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    author_id: Mapped[uuid.UUID | None] = _person()
    client_key: Mapped[str] = mapped_column(String(64))
    body: Mapped[str] = mapped_column(Text)  # emails and phone numbers cut out before saving
    ai_state: Mapped[str] = mapped_column(String(16), default="waiting", server_default="waiting")
    ai_result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # actions and changes
    ai_note: Mapped[str | None] = mapped_column(Text)  # why AI didn't read it, in words
    cost_usd: Mapped[Decimal] = _cost()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class Action(Base):
    """Something a person agreed to do in a meeting (choice 29)."""

    __tablename__ = "actions"
    __table_args__ = (
        CheckConstraint(_in_list("status", ACTION_STATUSES), name="status"),
        CheckConstraint(
            f"what = btrim(what) AND char_length(what) BETWEEN 1 AND {ACTION_MAX}", name="what"
        ),
        CheckConstraint("(status = 'open') = (done_at IS NULL)", name="done"),
        CheckConstraint("replaced_by_id IS NULL OR replaced_by_id <> id", name="not_itself"),
        CheckConstraint(
            f"looks_done IS NULL OR (looks_done_at IS NOT NULL AND "
            f"char_length(looks_done) <= {ACTION_MAX})",
            name="looks_done",
        ),
        CheckConstraint("version >= 1", name="version"),
        Index("ix_actions_owner_id_status_due_on", "owner_id", "status", "due_on"),
        Index("ix_actions_meeting_id", "meeting_id"),
        Index("ix_actions_project_id", "project_id"),
        Index(
            "uq_actions_hubspot_task_id",
            "hubspot_task_id",
            unique=True,
            postgresql_where=text("hubspot_task_id IS NOT NULL"),
        ),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    note_id: Mapped[uuid.UUID | None] = _own("notes", cascade=False)
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(32))
    what: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[uuid.UUID | None] = _person()  # a person on the team (choice 25)
    due_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(8), default="open", server_default="open")
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done_by: Mapped[uuid.UUID | None] = _person()
    replaced_by_id: Mapped[uuid.UUID | None] = _own("actions", cascade=False)
    hubspot_task_id: Mapped[str | None] = mapped_column(String(32))  # once its task is sent
    task_gone_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "Looks done" (AI task 5): its proof, when it was found, and "Not yet".
    looks_done: Mapped[str | None] = mapped_column(Text)
    looks_done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    looks_done_dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = _person()
    version: Mapped[int] = _version()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class AgreedChange(Base):
    """A HubSpot change a meeting agreed (choice 26): a deal's field, a task's date or close."""

    __tablename__ = "agreed_changes"
    __table_args__ = (
        CheckConstraint(_in_list("kind", CHANGE_KINDS), name="kind"),
        CheckConstraint(
            "kind <> 'deal' OR (field IS NOT NULL AND hubspot_deal_id IS NOT NULL)",
            name="deal_field",
        ),
        Index("ix_agreed_changes_meeting_id", "meeting_id"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    note_id: Mapped[uuid.UUID | None] = _own("notes", cascade=False)
    action_id: Mapped[uuid.UUID | None] = _own("actions", cascade=False)  # a task's change
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(16))
    field: Mapped[str | None] = mapped_column(String(32))  # the tab's field, like close_date
    from_value: Mapped[str | None] = mapped_column(Text)  # as the card shows it
    to_value: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = _person()
    created_at: Mapped[datetime] = _created()


class Send(Base):
    """One part the minutes send, kept so a retry never sends it twice (choice 27)."""

    __tablename__ = "sends"
    __table_args__ = (
        CheckConstraint(_in_list("kind", SEND_KINDS), name="kind"),
        CheckConstraint(_in_list("state", SEND_STATES), name="state"),
        CheckConstraint("char_length(key) BETWEEN 1 AND 120", name="key"),
        CheckConstraint("state <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("(state = 'sent') = (sent_at IS NOT NULL)", name="sent"),
        CheckConstraint("tries >= 0", name="tries"),
        Index("uq_sends_meeting_id_key", "meeting_id", "key", unique=True),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    kind: Mapped[str] = mapped_column(String(16))
    key: Mapped[str] = mapped_column(String(120))  # the part's own key, like "task:<action id>"
    action_id: Mapped[uuid.UUID | None] = _own("actions", cascade=False)
    change_id: Mapped[uuid.UUID | None] = _own("agreed_changes", cascade=False)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    person_id: Mapped[uuid.UUID | None] = _person()  # an email's person: never the address
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(32))
    state: Mapped[str] = mapped_column(String(16), default="waiting", server_default="waiting")
    hubspot_write_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(_WRITES, ondelete="SET NULL")
    )
    error: Mapped[str | None] = mapped_column(Text)  # plain words, for a failed part
    tries: Mapped[int] = mapped_column(SmallInteger, default=0, server_default=text("0"))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class Finding(Base):
    """What AI found in a meeting's notes or transcript (choice 28). Never the transcript."""

    __tablename__ = "findings"
    __table_args__ = (
        CheckConstraint(_in_list("source", FINDING_SOURCES), name="source"),
        CheckConstraint(_in_list("kind", FINDING_KINDS), name="kind"),
        CheckConstraint(_in_list("state", FINDING_STATES), name="state"),
        CheckConstraint(
            "(kind = 'recommend') = (recommend_kind IS NOT NULL) AND (recommend_kind IS NULL OR "
            + _in_list("recommend_kind", RECOMMEND_KINDS)
            + ")",
            name="recommend_kind",
        ),
        CheckConstraint(
            "btrim(what) <> '' AND char_length(what) <= 1000 AND char_length(why) <= 1000",
            name="what_length",
        ),
        CheckConstraint(f"char_length(quote) <= {QUOTE_MAX}", name="quote_length"),
        CheckConstraint("said_at_seconds IS NULL OR said_at_seconds >= 0", name="said_at_seconds"),
        Index("ix_findings_meeting_id", "meeting_id"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[uuid.UUID] = _own("meetings", cascade=True)
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=False)
    source: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))
    recommend_kind: Mapped[str | None] = mapped_column(String(16))
    what: Mapped[str] = mapped_column(Text)  # what it found or recommends
    why: Mapped[str | None] = mapped_column(Text)
    quote: Mapped[str | None] = mapped_column(Text)  # the words it heard, short
    said_by: Mapped[str | None] = mapped_column(String(PERSON_NAME_MAX))  # as the file names them
    said_at_seconds: Mapped[int | None] = mapped_column(Integer)  # from the meeting's start
    state: Mapped[str] = mapped_column(String(16), default="new", server_default="new")
    action_id: Mapped[uuid.UUID | None] = _own("actions", cascade=False)  # the action it became
    decided_by: Mapped[uuid.UUID | None] = _person()
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class WrittenAhead(Base):
    """AI text a job writes ahead and a page only reads (see the module text)."""

    __tablename__ = "written_ahead"
    __table_args__ = (
        CheckConstraint(_in_list("kind", WRITTEN_KINDS), name="kind"),
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint("btrim(subject) <> ''", name="subject"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("edited_by IS NULL OR edited_at IS NOT NULL", name="edited"),
        CheckConstraint(f"char_length(edited_text) <= {TEXT_MAX * 2}", name="edited_length"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One text a kind and subject: a second job, or a second click, writes over it.
        Index("uq_written_ahead_kind_subject", "kind", "subject", unique=True),
        Index("ix_written_ahead_project_id", "project_id"),
        Index("ix_written_ahead_action_id", "action_id"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(String(24))
    # What it is about: a project's or an action's id, or a period like "2027-Q1".
    subject: Mapped[str] = mapped_column(String(80))
    project_id: Mapped[uuid.UUID | None] = _own("projects", cascade=True)
    action_id: Mapped[uuid.UUID | None] = _own("actions", cascade=True)
    status: Mapped[str] = mapped_column(String(16), default="drafting", server_default="drafting")
    facts: Mapped[dict[str, Any]] = _json_dict()  # what Claude was given: ids and numbers
    facts_key: Mapped[str | None] = mapped_column(String(64))  # their hash: unchanged, not again
    lines: Mapped[list[Any] | None] = mapped_column(JSONB)  # Claude's lines, after the check
    code_lines: Mapped[list[Any]] = _json_list()  # code's own lines: the fallback
    sources: Mapped[list[Any]] = _json_list()  # what each line is from, with its link
    extra: Mapped[dict[str, Any]] = _json_dict()  # the kind's own data
    ai_written: Mapped[bool] = _flag()
    edited_text: Mapped[str | None] = mapped_column(Text)
    edited_by: Mapped[uuid.UUID | None] = _person()
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)  # plain words, for the failed state
    cost_usd: Mapped[Decimal] = _cost()
    made_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _created()


class ProjectChange(Base):
    """One change to the list (choice 8), with who, when and where it was made."""

    __tablename__ = "project_changes"
    __table_args__ = (
        CheckConstraint(_in_list("field", PROJECT_FIELDS), name="field"),
        CheckConstraint(_in_list("via", CHANGE_VIA), name="via"),
        Index("ix_project_changes_project_id_changed_at", "project_id", "changed_at"),
        {"schema": SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = _own("projects", cascade=True)
    changed_by: Mapped[uuid.UUID | None] = _person()  # None: HubSpot, a job, or sign-in is off
    changed_at: Mapped[datetime] = _created()
    field: Mapped[str] = mapped_column(String(16))
    from_value: Mapped[str | None] = mapped_column(Text)  # the value before, as text
    to_value: Mapped[str | None] = mapped_column(Text)  # the value after, as text
    via: Mapped[str] = mapped_column(String(16))
    update_id: Mapped[uuid.UUID | None] = _own("updates", cascade=False)  # saved with an update
    meeting_id: Mapped[uuid.UUID | None] = _own("meetings", cascade=False)  # from a meeting
