"""PLAN-V38 T1-2: the Strategy meeting's tables (choice 4).

A new schema, `strategy_meeting`, with every table the whole plan needs, so its lanes add no
migration. All start empty.

- `projects`: the key projects list. One row for each HubSpot deal ever on it (its id, unique),
  with its names as they were, the group (bd or cr), Focus follow-up (BD only), the rating (1 to
  5), the strategy date, the Client relations rep kept here, a day to talk about it first, who
  added it and when, and a taking off that keeps the row.
- `project_changes`: the list's history: added, taken off, moved and the fields kept here, with
  who, when and where (by hand, the first list, an update, HubSpot, the monthly check, a meeting).
- `updates`: one status update a project and meeting day: AI's draft and what it is from, code's
  draft, the rep's choice (the draft, their own words or "Keep the old one"), their next action,
  what was saved, by whom and when, its state, the HubSpot write it made, and the cost.
- `update_fields`: a draft's suggested fills and the rep's changes to the deal's fields, one a
  field, each value in its own typed column, with its source and whether it is filled.
- `reminders`: Remind, at most once a person and Melbourne day (a unique index).
- `meetings`: Start to the minutes: the chair, the times, the step on screen, who came, AI's
  summary and the edited one, where a transcript came from (never the transcript), and when the
  minutes and the summary were sent. At most one is open (a unique index on the open state).
- `meeting_projects`: each meeting's copy of the list: the section, the order, the value in
  whole cents, the dates, the rating, the status, the next action, the reps, the flags, ready,
  and discussed or "nothing to discuss".
- `notes`: what was said or typed, each saved as it was made. The browser's key is unique in a
  meeting, so a note sent twice saves once.
- `actions`: the owner, the due date, the deal, the HubSpot task (unique when set), done or
  closed, the newer action that replaces it, and "Looks done" with its proof.
- `agreed_changes`: a deal's field (from and to), a task's new due date, or a task closed.
- `sends`: each part the minutes send, with a key unique in its meeting so a retry never sends
  it twice, its state, its tries and the HubSpot write it made. An email names its person, never
  an address.
- `findings`: what AI found in the notes or a transcript, with a short quote, who said it and
  when. Never the transcript itself.
- `written_ahead`: AI text a job writes ahead, one a kind and subject: Claude's checked lines,
  code's own, the sources, the edited text and the cost.

The checks keep impossible rows out: a value off its list, a rating outside 1 to 5, money below
zero or past A$1 billion, Focus follow-up on a CR project, a suggested fill with no value or a
value in the wrong column, a saved update with no time, a failed one with no words, an ended
meeting with no end, an open action with a done time, and an action that replaces itself.

No table points at another project's tables. A person is an account in `core.users`, kept as
empty when the account is deleted. An update and a sent part point at `core.hubspot_writes`. No
contact email or phone number is kept.

Going down drops the 13 tables and the schema, with every row in them.

Revision ID: 0054_v38_strategy_meeting
Revises: 0053_v37_people
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0054_v38_strategy_meeting"
down_revision: str | Sequence[str] | None = "0053_v37_people"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SM = "strategy_meeting"
USERS = "core.users.id"
WRITES = "core.hubspot_writes.id"
# The lists and limits, frozen here as they are on 17 Dec (apps.strategy_meeting.tables).
GROUPS = ("bd", "cr")
SECTIONS = ("bd_now", "bd_next", "bd_focus", "cr_now", "cr_next")
PROJECT_FIELDS = (
    "added",
    "taken_off",
    "group",
    "focus",
    "rating",
    "strategy_on",
    "cr_rep",
    "talk_first",
)
CHANGE_VIA = ("hand", "set_up", "update", "hubspot", "list_check", "meeting")
UPDATE_STATES = ("draft", "saving", "saved", "not_saved")
UPDATE_CHOICES = ("draft", "own", "keep_old")
UPDATE_FIELDS = ("close_date", "strategy_on", "amount", "rating", "group", "focus", "take_off")
FIELD_SOURCES = ("ai", "rep")
MEETING_STATES = ("open", "ended")
TRANSCRIPT_SOURCES = ("teams", "zoom", "meet", "other", "pasted")
NOTE_AI_STATES = ("waiting", "done", "kept", "failed")
ACTION_STATUSES = ("open", "done", "closed")
CHANGE_KINDS = ("deal", "task_due", "task_close")
SEND_KINDS = ("task", "task_change", "deal_change", "deal_note", "email", "summary_email")
SEND_STATES = ("waiting", "sending", "sent", "failed", "skipped")
FINDING_SOURCES = ("notes", "transcript")
FINDING_KINDS = ("missed", "recommend")
RECOMMEND_KINDS = ("action", "change", "talk_first", "other")
FINDING_STATES = ("new", "added", "not_now")
WRITTEN_KINDS = (
    "question",
    "win_plan",
    "handover",
    "news",
    "list_check",
    "head_start",
    "realistic_total",
)
WRITTEN_STATUSES = ("drafting", "ready", "failed")
CENTS_MAX = 100_000_000_000
TEXT_MAX = 4_000
ACTION_MAX = 500
VALUES = "value_on, value_cents, value_int, value_text, value_flag"


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _check(table: str, name: str, rule: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(rule, name=op.f(f"ck_{table}_{name}"))


def _id() -> sa.Column[object]:
    return sa.Column("id", sa.Uuid(), nullable=False)


def _uuid(name: str, *, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(name, sa.Uuid(), nullable=nullable)


def _now(name: str) -> sa.Column[object]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _when(name: str) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def _text(name: str, *, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(name, sa.Text(), nullable=nullable)


def _string(name: str, length: int, *, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(name, sa.String(length=length), nullable=nullable)


def _state(name: str, length: int, start: str) -> sa.Column[object]:
    return sa.Column(name, sa.String(length=length), server_default=start, nullable=False)


def _flag(name: str, *, start: bool = False) -> sa.Column[object]:
    default = sa.text("true" if start else "false")
    return sa.Column(name, sa.Boolean(), server_default=default, nullable=False)


def _json(name: str, empty: str) -> sa.Column[object]:
    return sa.Column(
        name,
        postgresql.JSONB(astext_type=sa.Text()),
        server_default=sa.text(f"'{empty}'::jsonb"),
        nullable=False,
    )


def _cost() -> sa.Column[object]:
    return sa.Column(
        "cost_usd", sa.Numeric(precision=12, scale=6), server_default=sa.text("0"), nullable=False
    )


def _version() -> sa.Column[object]:
    return sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False)


def _person(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [USERS], name=op.f(f"fk_{table}_{column}_users"), ondelete="SET NULL"
    )


def _write(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["hubspot_write_id"],
        [WRITES],
        name=op.f(f"fk_{table}_hubspot_write_id_hubspot_writes"),
        ondelete="SET NULL",
    )


def _own(table: str, column: str, parent: str, *, cascade: bool) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column],
        [f"{SM}.{parent}.id"],
        name=op.f(f"fk_{table}_{column}_{parent}"),
        ondelete="CASCADE" if cascade else "SET NULL",
    )


def _pk(table: str) -> sa.PrimaryKeyConstraint:
    return sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}"))


def _index(name: str, table: str, columns: list[str], *, where: str | None = None) -> None:
    op.create_index(
        name,
        table,
        columns,
        unique=name.startswith("uq_"),
        schema=SM,
        postgresql_where=sa.text(where) if where else None,
    )


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {SM}")
    op.create_table(
        "meetings",
        _id(),
        sa.Column("meeting_on", sa.Date(), nullable=False),
        _uuid("chair_id"),
        _state("state", 8, "open"),
        _now("started_at"),
        _when("ended_at"),
        sa.Column("at_step", sa.Integer(), server_default=sa.text("0"), nullable=False),
        _json("came", "[]"),
        _text("ai_summary"),
        _text("summary"),
        _uuid("summary_edited_by"),
        _when("summary_edited_at"),
        _text("ai_note"),
        _string("transcript_source", 16),
        _when("transcript_read_at"),
        _when("minutes_sent_at"),
        _when("summary_sent_at"),
        _cost(),
        _version(),
        _now("created_at"),
        _now("updated_at"),
        _check("meetings", "state", _in_list("state", MEETING_STATES)),
        _check("meetings", "ended", "(state = 'ended') = (ended_at IS NOT NULL)"),
        _check("meetings", "ended_after_start", "ended_at IS NULL OR ended_at >= started_at"),
        _check("meetings", "at_step", "at_step >= 0"),
        _check(
            "meetings",
            "transcript_source",
            "transcript_source IS NULL OR " + _in_list("transcript_source", TRANSCRIPT_SOURCES),
        ),
        _check(
            "meetings", "transcript", "(transcript_source IS NULL) = (transcript_read_at IS NULL)"
        ),
        _check(
            "meetings",
            "summary_length",
            f"char_length(ai_summary) <= {TEXT_MAX * 2} AND char_length(summary) <= {TEXT_MAX * 2}",
        ),
        _check("meetings", "cost", "cost_usd >= 0"),
        _check("meetings", "version", "version >= 1"),
        _person("meetings", "chair_id"),
        _person("meetings", "summary_edited_by"),
        _pk("meetings"),
        schema=SM,
    )
    _index("uq_meetings_open", "meetings", ["state"], where="state = 'open'")
    _index("ix_meetings_meeting_on", "meetings", ["meeting_on"])

    op.create_table(
        "projects",
        _id(),
        _string("hubspot_deal_id", 32, nullable=False),
        _string("deal_name", 300, nullable=False),
        _string("company_name", 300),
        _string("group_key", 8, nullable=False),
        _flag("focus"),
        sa.Column("rating", sa.SmallInteger(), nullable=True),
        sa.Column("strategy_on", sa.Date(), nullable=True),
        _uuid("cr_rep_id"),
        sa.Column("talk_first_on", sa.Date(), nullable=True),
        _uuid("added_by"),
        _now("added_at"),
        _uuid("removed_by"),
        _when("removed_at"),
        _version(),
        _now("created_at"),
        _now("updated_at"),
        _check("projects", "group_key", _in_list("group_key", GROUPS)),
        _check("projects", "focus_bd", "NOT focus OR group_key = 'bd'"),
        _check("projects", "rating", "rating IS NULL OR rating BETWEEN 1 AND 5"),
        _check(
            "projects",
            "deal_name",
            "deal_name = btrim(deal_name) AND char_length(deal_name) BETWEEN 1 AND 300",
        ),
        _check("projects", "removed", "removed_by IS NULL OR removed_at IS NOT NULL"),
        _check("projects", "version", "version >= 1"),
        _person("projects", "cr_rep_id"),
        _person("projects", "added_by"),
        _person("projects", "removed_by"),
        _pk("projects"),
        schema=SM,
    )
    _index("uq_projects_hubspot_deal_id", "projects", ["hubspot_deal_id"])

    op.create_table(
        "reminders",
        _id(),
        _uuid("person_id"),
        _uuid("sent_by"),
        sa.Column("sent_on", sa.Date(), nullable=False),
        sa.Column("meeting_on", sa.Date(), nullable=False),
        _now("sent_at"),
        _person("reminders", "person_id"),
        _person("reminders", "sent_by"),
        _pk("reminders"),
        schema=SM,
    )
    _index("uq_reminders_person_id_sent_on", "reminders", ["person_id", "sent_on"])

    op.create_table(
        "meeting_projects",
        _id(),
        _uuid("meeting_id", nullable=False),
        _uuid("project_id"),
        _string("hubspot_deal_id", 32, nullable=False),
        _string("deal_name", 300, nullable=False),
        _string("company_name", 300),
        _string("section", 16, nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=True),
        sa.Column("close_on", sa.Date(), nullable=True),
        sa.Column("strategy_on", sa.Date(), nullable=True),
        sa.Column("rating", sa.SmallInteger(), nullable=True),
        _text("status_text"),
        _text("next_action"),
        sa.Column("next_action_on", sa.Date(), nullable=True),
        _uuid("owner_id"),
        _string("owner_name", 200),
        _uuid("cr_rep_id"),
        _string("cr_rep_name", 200),
        _json("flags", "[]"),
        _flag("ready"),
        _when("discussed_at"),
        _flag("nothing_to_discuss"),
        _now("created_at"),
        _check("meeting_projects", "section", _in_list("section", SECTIONS)),
        _check("meeting_projects", "position", "position >= 0"),
        _check(
            "meeting_projects",
            "amount_cents",
            f"amount_cents IS NULL OR amount_cents BETWEEN 0 AND {CENTS_MAX}",
        ),
        _check("meeting_projects", "rating", "rating IS NULL OR rating BETWEEN 1 AND 5"),
        _check(
            "meeting_projects",
            "discussed_or_not",
            "NOT (nothing_to_discuss AND discussed_at IS NOT NULL)",
        ),
        _own("meeting_projects", "meeting_id", "meetings", cascade=True),
        _own("meeting_projects", "project_id", "projects", cascade=False),
        _person("meeting_projects", "owner_id"),
        _person("meeting_projects", "cr_rep_id"),
        _pk("meeting_projects"),
        schema=SM,
    )
    _index(
        "uq_meeting_projects_meeting_id_hubspot_deal_id",
        "meeting_projects",
        ["meeting_id", "hubspot_deal_id"],
    )
    _index("ix_meeting_projects_project_id", "meeting_projects", ["project_id"])

    op.create_table(
        "notes",
        _id(),
        _uuid("meeting_id", nullable=False),
        _uuid("project_id"),
        _uuid("author_id"),
        _string("client_key", 64, nullable=False),
        _text("body", nullable=False),
        _state("ai_state", 16, "waiting"),
        sa.Column("ai_result", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        _text("ai_note"),
        _cost(),
        _now("created_at"),
        _now("updated_at"),
        _check("notes", "ai_state", _in_list("ai_state", NOTE_AI_STATES)),
        _check("notes", "body_length", f"btrim(body) <> '' AND char_length(body) <= {TEXT_MAX}"),
        _check("notes", "client_key", "char_length(client_key) BETWEEN 1 AND 64"),
        _check("notes", "failed", "ai_state <> 'failed' OR ai_note IS NOT NULL"),
        _check("notes", "cost", "cost_usd >= 0"),
        _own("notes", "meeting_id", "meetings", cascade=True),
        _own("notes", "project_id", "projects", cascade=False),
        _person("notes", "author_id"),
        _pk("notes"),
        schema=SM,
    )
    _index("uq_notes_meeting_id_client_key", "notes", ["meeting_id", "client_key"])

    op.create_table(
        "updates",
        _id(),
        _uuid("project_id", nullable=False),
        sa.Column("meeting_on", sa.Date(), nullable=False),
        _uuid("owner_id"),
        _state("state", 16, "draft"),
        _state("choice", 16, "draft"),
        _text("ai_text"),
        _text("ai_next_action"),
        sa.Column("ai_next_action_on", sa.Date(), nullable=True),
        _json("ai_sources", "[]"),
        _text("ai_note"),
        _when("ai_made_at"),
        sa.Column("code_text", sa.Text(), server_default=sa.text("''"), nullable=False),
        _text("own_text"),
        _text("next_action"),
        sa.Column("next_action_on", sa.Date(), nullable=True),
        _uuid("next_action_owner_id"),
        _text("saved_text"),
        _text("saved_next_action"),
        sa.Column("saved_next_action_on", sa.Date(), nullable=True),
        _uuid("saved_next_action_owner_id"),
        _uuid("saved_by"),
        _when("saved_at"),
        _uuid("hubspot_write_id"),
        _text("error"),
        _cost(),
        _version(),
        _now("created_at"),
        _now("updated_at"),
        _check("updates", "state", _in_list("state", UPDATE_STATES)),
        _check("updates", "choice", _in_list("choice", UPDATE_CHOICES)),
        _check("updates", "own_text_given", "choice <> 'own' OR own_text IS NOT NULL"),
        _check("updates", "saved", "state <> 'saved' OR saved_at IS NOT NULL"),
        _check("updates", "error", "state <> 'not_saved' OR error IS NOT NULL"),
        _check(
            "updates",
            "text_length",
            f"char_length(code_text) <= {TEXT_MAX} AND char_length(ai_text) <= {TEXT_MAX} AND "
            f"char_length(own_text) <= {TEXT_MAX} AND char_length(saved_text) <= {TEXT_MAX}",
        ),
        _check(
            "updates",
            "next_action_length",
            f"char_length(ai_next_action) <= {ACTION_MAX} AND "
            f"char_length(next_action) <= {ACTION_MAX} AND "
            f"char_length(saved_next_action) <= {ACTION_MAX}",
        ),
        _check("updates", "cost", "cost_usd >= 0"),
        _check("updates", "version", "version >= 1"),
        _own("updates", "project_id", "projects", cascade=True),
        _person("updates", "owner_id"),
        _person("updates", "next_action_owner_id"),
        _person("updates", "saved_next_action_owner_id"),
        _person("updates", "saved_by"),
        _write("updates"),
        _pk("updates"),
        schema=SM,
    )
    _index("uq_updates_project_id_meeting_on", "updates", ["project_id", "meeting_on"])
    _index("ix_updates_owner_id_meeting_on", "updates", ["owner_id", "meeting_on"])

    op.create_table(
        "actions",
        _id(),
        _uuid("meeting_id", nullable=False),
        _uuid("project_id"),
        _uuid("note_id"),
        _string("hubspot_deal_id", 32),
        _text("what", nullable=False),
        _uuid("owner_id"),
        sa.Column("due_on", sa.Date(), nullable=False),
        _state("status", 8, "open"),
        _when("done_at"),
        _uuid("done_by"),
        _uuid("replaced_by_id"),
        _string("hubspot_task_id", 32),
        _when("task_gone_at"),
        _text("looks_done"),
        _when("looks_done_at"),
        _when("looks_done_dismissed_at"),
        _uuid("created_by"),
        _version(),
        _now("created_at"),
        _now("updated_at"),
        _check("actions", "status", _in_list("status", ACTION_STATUSES)),
        _check(
            "actions",
            "what",
            f"what = btrim(what) AND char_length(what) BETWEEN 1 AND {ACTION_MAX}",
        ),
        _check("actions", "done", "(status = 'open') = (done_at IS NULL)"),
        _check("actions", "not_itself", "replaced_by_id IS NULL OR replaced_by_id <> id"),
        _check(
            "actions",
            "looks_done",
            f"looks_done IS NULL OR (looks_done_at IS NOT NULL AND "
            f"char_length(looks_done) <= {ACTION_MAX})",
        ),
        _check("actions", "version", "version >= 1"),
        _own("actions", "meeting_id", "meetings", cascade=True),
        _own("actions", "project_id", "projects", cascade=False),
        _own("actions", "note_id", "notes", cascade=False),
        _own("actions", "replaced_by_id", "actions", cascade=False),
        _person("actions", "owner_id"),
        _person("actions", "done_by"),
        _person("actions", "created_by"),
        _pk("actions"),
        schema=SM,
    )
    _index("ix_actions_owner_id_status_due_on", "actions", ["owner_id", "status", "due_on"])
    _index("ix_actions_meeting_id", "actions", ["meeting_id"])
    _index("ix_actions_project_id", "actions", ["project_id"])
    _index(
        "uq_actions_hubspot_task_id",
        "actions",
        ["hubspot_task_id"],
        where="hubspot_task_id IS NOT NULL",
    )

    op.create_table(
        "project_changes",
        _id(),
        _uuid("project_id", nullable=False),
        _uuid("changed_by"),
        _now("changed_at"),
        _string("field", 16, nullable=False),
        _text("from_value"),
        _text("to_value"),
        _string("via", 16, nullable=False),
        _uuid("update_id"),
        _uuid("meeting_id"),
        _check("project_changes", "field", _in_list("field", PROJECT_FIELDS)),
        _check("project_changes", "via", _in_list("via", CHANGE_VIA)),
        _own("project_changes", "project_id", "projects", cascade=True),
        _own("project_changes", "update_id", "updates", cascade=False),
        _own("project_changes", "meeting_id", "meetings", cascade=False),
        _person("project_changes", "changed_by"),
        _pk("project_changes"),
        schema=SM,
    )
    _index(
        "ix_project_changes_project_id_changed_at",
        "project_changes",
        ["project_id", "changed_at"],
    )

    op.create_table(
        "update_fields",
        _id(),
        _uuid("update_id", nullable=False),
        _string("field", 16, nullable=False),
        _string("source", 8, nullable=False),
        sa.Column("value_on", sa.Date(), nullable=True),
        sa.Column("value_cents", sa.BigInteger(), nullable=True),
        sa.Column("value_int", sa.SmallInteger(), nullable=True),
        _string("value_text", 8),
        sa.Column("value_flag", sa.Boolean(), nullable=True),
        _text("old_text"),
        _text("why"),
        _flag("fill", start=True),
        _now("created_at"),
        _now("updated_at"),
        _check("update_fields", "field", _in_list("field", UPDATE_FIELDS)),
        _check("update_fields", "source", _in_list("source", FIELD_SOURCES)),
        _check(
            "update_fields",
            "value_on",
            "value_on IS NULL OR field IN ('close_date', 'strategy_on')",
        ),
        _check(
            "update_fields",
            "value_cents",
            f"value_cents IS NULL OR (field = 'amount' AND value_cents BETWEEN 0 AND {CENTS_MAX})",
        ),
        _check(
            "update_fields",
            "value_int",
            "value_int IS NULL OR (field = 'rating' AND value_int BETWEEN 1 AND 5)",
        ),
        _check(
            "update_fields",
            "value_text",
            "value_text IS NULL OR (field = 'group' AND " + _in_list("value_text", GROUPS) + ")",
        ),
        _check(
            "update_fields", "value_flag", "value_flag IS NULL OR field IN ('focus', 'take_off')"
        ),
        _check(
            "update_fields",
            "one_value",
            f"num_nonnulls({VALUES}) <= 1 AND (source <> 'ai' OR num_nonnulls({VALUES}) = 1)",
        ),
        _own("update_fields", "update_id", "updates", cascade=True),
        _pk("update_fields"),
        schema=SM,
    )
    _index("uq_update_fields_update_id_field", "update_fields", ["update_id", "field"])

    op.create_table(
        "agreed_changes",
        _id(),
        _uuid("meeting_id", nullable=False),
        _uuid("project_id"),
        _uuid("note_id"),
        _uuid("action_id"),
        _string("hubspot_deal_id", 32),
        _string("kind", 16, nullable=False),
        _string("field", 32),
        _text("from_value"),
        _text("to_value"),
        _uuid("created_by"),
        _now("created_at"),
        _check("agreed_changes", "kind", _in_list("kind", CHANGE_KINDS)),
        _check(
            "agreed_changes",
            "deal_field",
            "kind <> 'deal' OR (field IS NOT NULL AND hubspot_deal_id IS NOT NULL)",
        ),
        _own("agreed_changes", "meeting_id", "meetings", cascade=True),
        _own("agreed_changes", "project_id", "projects", cascade=False),
        _own("agreed_changes", "note_id", "notes", cascade=False),
        _own("agreed_changes", "action_id", "actions", cascade=False),
        _person("agreed_changes", "created_by"),
        _pk("agreed_changes"),
        schema=SM,
    )
    _index("ix_agreed_changes_meeting_id", "agreed_changes", ["meeting_id"])

    op.create_table(
        "findings",
        _id(),
        _uuid("meeting_id", nullable=False),
        _uuid("project_id"),
        _string("source", 16, nullable=False),
        _string("kind", 16, nullable=False),
        _string("recommend_kind", 16),
        _text("what", nullable=False),
        _text("why"),
        _text("quote"),
        _string("said_by", 200),
        sa.Column("said_at_seconds", sa.Integer(), nullable=True),
        _state("state", 16, "new"),
        _uuid("action_id"),
        _uuid("decided_by"),
        _when("decided_at"),
        _now("created_at"),
        _now("updated_at"),
        _check("findings", "source", _in_list("source", FINDING_SOURCES)),
        _check("findings", "kind", _in_list("kind", FINDING_KINDS)),
        _check("findings", "state", _in_list("state", FINDING_STATES)),
        _check(
            "findings",
            "recommend_kind",
            "(kind = 'recommend') = (recommend_kind IS NOT NULL) AND (recommend_kind IS NULL OR "
            + _in_list("recommend_kind", RECOMMEND_KINDS)
            + ")",
        ),
        _check(
            "findings",
            "what_length",
            "btrim(what) <> '' AND char_length(what) <= 1000 AND char_length(why) <= 1000",
        ),
        _check("findings", "quote_length", "char_length(quote) <= 300"),
        _check("findings", "said_at_seconds", "said_at_seconds IS NULL OR said_at_seconds >= 0"),
        _own("findings", "meeting_id", "meetings", cascade=True),
        _own("findings", "project_id", "projects", cascade=False),
        _own("findings", "action_id", "actions", cascade=False),
        _person("findings", "decided_by"),
        _pk("findings"),
        schema=SM,
    )
    _index("ix_findings_meeting_id", "findings", ["meeting_id"])

    op.create_table(
        "written_ahead",
        _id(),
        _string("kind", 24, nullable=False),
        _string("subject", 80, nullable=False),
        _uuid("project_id"),
        _uuid("action_id"),
        _state("status", 16, "drafting"),
        _json("facts", "{}"),
        _string("facts_key", 64),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        _json("code_lines", "[]"),
        _json("sources", "[]"),
        _json("extra", "{}"),
        _flag("ai_written"),
        _text("edited_text"),
        _uuid("edited_by"),
        _when("edited_at"),
        _text("error"),
        _cost(),
        _when("made_at"),
        _now("created_at"),
        _now("updated_at"),
        _check("written_ahead", "kind", _in_list("kind", WRITTEN_KINDS)),
        _check("written_ahead", "status", _in_list("status", WRITTEN_STATUSES)),
        _check("written_ahead", "subject", "btrim(subject) <> ''"),
        _check("written_ahead", "error", "status <> 'failed' OR error IS NOT NULL"),
        _check("written_ahead", "edited", "edited_by IS NULL OR edited_at IS NOT NULL"),
        _check("written_ahead", "edited_length", f"char_length(edited_text) <= {TEXT_MAX * 2}"),
        _check("written_ahead", "cost", "cost_usd >= 0"),
        _own("written_ahead", "project_id", "projects", cascade=True),
        _own("written_ahead", "action_id", "actions", cascade=True),
        _person("written_ahead", "edited_by"),
        _pk("written_ahead"),
        schema=SM,
    )
    _index("uq_written_ahead_kind_subject", "written_ahead", ["kind", "subject"])
    _index("ix_written_ahead_project_id", "written_ahead", ["project_id"])
    _index("ix_written_ahead_action_id", "written_ahead", ["action_id"])

    op.create_table(
        "sends",
        _id(),
        _uuid("meeting_id", nullable=False),
        _string("kind", 16, nullable=False),
        _string("key", 120, nullable=False),
        _uuid("action_id"),
        _uuid("change_id"),
        _uuid("project_id"),
        _uuid("person_id"),
        _string("hubspot_deal_id", 32),
        _state("state", 16, "waiting"),
        _uuid("hubspot_write_id"),
        _text("error"),
        sa.Column("tries", sa.SmallInteger(), server_default=sa.text("0"), nullable=False),
        _when("sent_at"),
        _now("created_at"),
        _now("updated_at"),
        _check("sends", "kind", _in_list("kind", SEND_KINDS)),
        _check("sends", "state", _in_list("state", SEND_STATES)),
        _check("sends", "key", "char_length(key) BETWEEN 1 AND 120"),
        _check("sends", "error", "state <> 'failed' OR error IS NOT NULL"),
        _check("sends", "sent", "(state = 'sent') = (sent_at IS NOT NULL)"),
        _check("sends", "tries", "tries >= 0"),
        _own("sends", "meeting_id", "meetings", cascade=True),
        _own("sends", "action_id", "actions", cascade=False),
        _own("sends", "change_id", "agreed_changes", cascade=False),
        _own("sends", "project_id", "projects", cascade=False),
        _person("sends", "person_id"),
        _write("sends"),
        _pk("sends"),
        schema=SM,
    )
    _index("uq_sends_meeting_id_key", "sends", ["meeting_id", "key"])


def downgrade() -> None:
    # Each table goes with its own indexes, after every table that points at it.
    for table in (
        "sends",
        "written_ahead",
        "findings",
        "agreed_changes",
        "update_fields",
        "project_changes",
        "actions",
        "updates",
        "notes",
        "meeting_projects",
        "reminders",
        "projects",
        "meetings",
    ):
        op.drop_table(table, schema=SM)
    op.execute(f"DROP SCHEMA IF EXISTS {SM}")
