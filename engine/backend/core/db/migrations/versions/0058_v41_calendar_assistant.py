"""PLAN-V41 T1-5: Stage A's tables, for Calendar (Part 2) and the Assistant (Part 3).

It only adds, so the older code can run on this database. It writes to no row that is there.

**Eight new tables in `companies`,** made after `companies.weekly_reports` and
`companies.call_picks`. `apps/companies/helper_models.py` says what each holds:

- `week_summaries` (T2-6): one row a person and week, the summary of their client meetings.
- `promise_reads` and `promises` (T3-3): each note AI has read, once, and what we promised in it.
- `thank_yous` (T3-4): one row a meeting, the draft of its thank-you email.
- `day_plans` (T3-5): one row a person and day, Plan my day.
- `weekly_summaries` (T3-7): one row a week, the team's summary.
- `call_tips` (T3-8): one row a person, what their best calls share.
- `call_rests` (T3-1): someone a person stopped ringing, from Try again.

**New columns:**

- `calendar.bookings` (T2-8): `about`, `about_in_invite` (off), `online_with` and `join_url`.
- `calendar.connections` (T2-8): `teams_ok` and `teams_checked_at`.
- `companies.meeting_forms` (T2-8): `about`, because a pre-read's draft reads its own row.
- `companies.weekly_reports` (T3-6): `so_far` (`{}`) and `filled_at`.

**One new index,** `core.ix_hubspot_calls_owner_called_at`: a person's calls, the newest first. Try
again reads by owner, and today that reads the whole table.

**Locks on a live table.** All of it runs in one transaction, and a lock is held until its end. So
the order is from the weakest lock to the strongest, and the pages wait for the shortest time:

1. The index first. Building it is the only slow part, and it blocks only writes to
   `hubspot_calls` (the HubSpot copy, and a call being sent). Reading goes on. Built plain, not
   `CONCURRENTLY`, which can't run in a transaction. On 2 Jan 2027 it took 0.04 s for 30,000
   calls (19 MB) and 0.15 s for 200,000 (126 MB) in the cloud session's database, with the table
   in memory. On the live database it may have to come from disk first, so allow a few seconds
   (TBC).
2. The new tables. They are empty, and point at `core.users`, so nobody's account can change for
   a moment. Reading goes on.
3. The columns last. Each needs its table alone for a moment, reads too. None rewrites a table:
   they start empty or with a fixed default. The new checks read `bookings` and `meeting_forms`
   once, a few hundred rows each.

It waits at most 10 seconds for a lock, as the app does (`lock_timeout`). A table that stays busy
then stops the migration with nothing changed, and the version that is live goes on, instead of
every page waiting behind it. Deploy again after that, and not during the 6:00 am HubSpot copy.

Going down drops the tables, the columns and the index, with what they held: the summaries, plans,
promises, emails, tips and the people someone stopped ringing; what each meeting was about, its
platform and its link (the meeting keeps its link in Outlook); and what filled a weekly report so
far. Its answers stay.

No email address and no phone number is kept here.

Revision ID: 0058_v41_calendar_assistant
Revises: 0057_user_department
Create Date: 2027-01-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0058_v41_calendar_assistant"
down_revision: str | Sequence[str] | None = "0057_user_department"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CORE = "core"
CALENDAR = "calendar"
COMPANIES = "companies"
USERS = "users"
CALLS = "hubspot_calls"
CALLS_INDEX = "ix_hubspot_calls_owner_called_at"
BOOKINGS = "bookings"
CONNECTIONS = "connections"
FORMS = "meeting_forms"
REPORTS = "weekly_reports"
WEEKS = "week_summaries"
READS = "promise_reads"
PROMISES = "promises"
EMAILS = "thank_yous"
PLANS = "day_plans"
TEAM = "weekly_summaries"
TIPS = "call_tips"
RESTS = "call_rests"

# Frozen copies of the lists, so this migration never changes when the models do.
WRITTEN = ("drafting", "ready", "failed")
SUMMARY_TRIGGERS = ("job", "change", "person")
PLAN_TRIGGERS = ("job", "person")
EMAIL_TRIGGERS = ("notes", "follow_up", "person")
PROMISE_SOURCES = ("call", "meeting", "note")
READ_STATUSES = ("reading", "read", "failed")
PROMISE_STATES = ("open", "done", "not_a_promise")
TASK_LINKS = ("made", "matched")
TASK_STATES = ("open", "done", "gone")
ONLINE_WITH = ("teams", "zoom", "meet")
WHY_FAILED = "status <> 'failed' OR error IS NOT NULL"
ENDED = "(status = 'drafting') = (finished_at IS NULL)"
MONDAY = "extract(isodow FROM week_start) = 1"


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _or_none(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IS NULL OR {_in_list(column, values)}"


def _id() -> sa.Column[object]:
    return sa.Column("id", sa.Uuid(), nullable=False)


def _person(name: str, *, needed: bool) -> sa.Column[object]:
    return sa.Column(name, sa.Uuid(), nullable=not needed)


def _words(name: str, size: int | None = None, *, needed: bool = False) -> sa.Column[object]:
    """Text, or a short text with a longest length."""
    kind = sa.Text() if size is None else sa.String(size)
    return sa.Column(name, kind, nullable=not needed)


def _choice(name: str, size: int, default: str | None) -> sa.Column[object]:
    if default is None:
        return sa.Column(name, sa.String(size), nullable=False)
    return sa.Column(name, sa.String(size), server_default=default, nullable=False)


def _count(name: str, default: int | None = 0) -> sa.Column[object]:
    if default is None:
        return sa.Column(name, sa.SmallInteger(), nullable=False)
    return sa.Column(name, sa.SmallInteger(), server_default=sa.text(str(default)), nullable=False)


def _stage() -> sa.Column[object]:
    return sa.Column("stage", sa.Integer(), server_default=sa.text("0"), nullable=False)


def _yes_no(name: str) -> sa.Column[object]:
    """Yes or no, starting at no."""
    return sa.Column(name, sa.Boolean(), server_default=sa.text("false"), nullable=False)


def _json(name: str, default: str | None) -> sa.Column[object]:
    """A JSON column: with a fixed default, or one that may be empty."""
    if default is None:
        return sa.Column(name, postgresql.JSONB(astext_type=sa.Text()), nullable=True)
    return sa.Column(
        name,
        postgresql.JSONB(astext_type=sa.Text()),
        server_default=sa.text(f"'{default}'::jsonb"),
        nullable=False,
    )


def _moment(name: str, *, now: bool = False, needed: bool = False) -> sa.Column[object]:
    if now:
        return sa.Column(
            name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        )
    return sa.Column(name, sa.DateTime(timezone=True), nullable=not needed)


def _cost() -> sa.Column[object]:
    return sa.Column(
        "cost_usd", sa.Numeric(precision=12, scale=6), server_default=sa.text("0"), nullable=False
    )


def _check(table: str, name: str, rule: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(rule, name=op.f(f"ck_{table}_{name}"))


def _points_at_user(table: str, column: str, on_delete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column],
        [f"{CORE}.{USERS}.id"],
        name=op.f(f"fk_{table}_{column}_users"),
        ondelete=on_delete,
    )


def _key(table: str) -> sa.PrimaryKeyConstraint:
    return sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}"))


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '10s'")
    # 1. The index: it blocks only writes to the calls.
    op.create_index(CALLS_INDEX, CALLS, ["owner_id", sa.text("called_at DESC")], schema=CORE)
    # 2. The new tables.
    _create_week_summaries()
    _create_promises()
    _create_thank_yous()
    _create_day_plans()
    _create_weekly_summaries()
    _create_call_tips()
    _create_call_rests()
    # 3. The columns: each needs its table alone for a moment.
    _add_columns()
    # A later migration in the same run starts without this limit.
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def _create_week_summaries() -> None:
    """Each person's summary of a week's client meetings (T2-6)."""
    op.create_table(
        WEEKS,
        _id(),
        _person("user_id", needed=True),
        sa.Column("week_start", sa.Date(), nullable=False),
        _choice("status", 16, "drafting"),
        _choice("trigger", 8, "job"),
        _person("made_by", needed=False),
        _stage(),
        _words("headline"),
        _json("meetings", "[]"),
        _json("sources", "[]"),
        _json("facts", "{}"),
        _yes_no("tasks_missing"),
        _moment("copied_at"),
        _words("fingerprint", 64),
        _moment("changed_at"),
        sa.Column("rewrites_on", sa.Date(), nullable=True),
        _count("change_rewrites"),
        _count("person_rewrites"),
        _yes_no("ai_written"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("written_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(WEEKS, "status", _in_list("status", WRITTEN)),
        _check(WEEKS, "trigger", _in_list("trigger", SUMMARY_TRIGGERS)),
        _check(WEEKS, "week_start", MONDAY),
        _check(WEEKS, "error", WHY_FAILED),
        _check(WEEKS, "finished_at", ENDED),
        _check(WEEKS, "rewrites", "change_rewrites >= 0 AND person_rewrites >= 0"),
        _check(
            WEEKS,
            "rewrites_on",
            "rewrites_on IS NOT NULL OR (change_rewrites = 0 AND person_rewrites = 0)",
        ),
        _check(WEEKS, "cost", "cost_usd >= 0"),
        _points_at_user(WEEKS, "user_id", "CASCADE"),
        _points_at_user(WEEKS, "made_by", "SET NULL"),
        _key(WEEKS),
        schema=COMPANIES,
    )
    # One summary a person and week: a second job or a second click is a no-op.
    op.create_index(
        "ux_week_summaries_person_week",
        WEEKS,
        ["user_id", "week_start"],
        unique=True,
        schema=COMPANIES,
    )


def _create_promises() -> None:
    """What we promised (T3-3): each note AI has read, and the promises in it."""
    op.create_table(
        READS,
        _id(),
        _choice("source", 8, None),
        _words("source_id", 64, needed=True),
        _words("company_key", 64, needed=True),
        _choice("status", 8, "reading"),
        _count("tries", 1),
        _count("found"),
        _json("facts", "{}"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("created_at", now=True),
        _check(READS, "source", _in_list("source", PROMISE_SOURCES)),
        _check(READS, "status", _in_list("status", READ_STATUSES)),
        _check(READS, "source_id", "btrim(source_id) <> ''"),
        _check(READS, "counts", "tries >= 1 AND found >= 0"),
        _check(READS, "error", WHY_FAILED),
        _check(READS, "finished_at", "(status = 'reading') = (finished_at IS NULL)"),
        _check(READS, "cost", "cost_usd >= 0"),
        _key(READS),
        schema=COMPANIES,
    )
    # Each note is read once, whoever asks.
    op.create_index(
        "ux_promise_reads_source", READS, ["source", "source_id"], unique=True, schema=COMPANIES
    )
    op.create_table(
        PROMISES,
        _id(),
        sa.Column("read_id", sa.Uuid(), nullable=False),
        _count("position", None),
        _choice("source", 8, None),
        _words("source_id", 64, needed=True),
        _words("company_key", 64, needed=True),
        _words("company_name", 300, needed=True),
        _person("user_id", needed=False),
        _words("owner_id", 32),
        _words("words", needed=True),
        _words("quote", needed=True),
        sa.Column("due_on", sa.Date(), nullable=True),
        _moment("said_at", needed=True),
        _choice("state", 16, "open"),
        _person("decided_by", needed=False),
        _moment("decided_at"),
        _words("hubspot_task_id", 32),
        _words("task_link", 8),
        _words("task_state", 8),
        _moment("task_checked_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(PROMISES, "source", _in_list("source", PROMISE_SOURCES)),
        _check(PROMISES, "words", "btrim(words) <> '' AND char_length(words) <= 160"),
        _check(PROMISES, "quote", "btrim(quote) <> ''"),
        _check(PROMISES, "state", _in_list("state", PROMISE_STATES)),
        _check(PROMISES, "decided_at", "(state = 'open') = (decided_at IS NULL)"),
        _check(PROMISES, "task_link", _or_none("task_link", TASK_LINKS)),
        _check(PROMISES, "task_state", _or_none("task_state", TASK_STATES)),
        _check(
            PROMISES,
            "task",
            "(hubspot_task_id IS NULL) = (task_link IS NULL) "
            "AND (task_state IS NULL OR hubspot_task_id IS NOT NULL)",
        ),
        sa.ForeignKeyConstraint(
            ["read_id"],
            [f"{COMPANIES}.{READS}.id"],
            name=op.f("fk_promises_read_id_promise_reads"),
            ondelete="CASCADE",
        ),
        _points_at_user(PROMISES, "user_id", "SET NULL"),
        _points_at_user(PROMISES, "decided_by", "SET NULL"),
        _key(PROMISES),
        schema=COMPANIES,
    )
    op.create_index(
        "ux_promises_read_position",
        PROMISES,
        ["read_id", "position"],
        unique=True,
        schema=COMPANIES,
    )
    # A company's open promises: on its meeting, the pre-read, the brief and the summary.
    op.create_index(
        "ix_promises_company_state",
        PROMISES,
        ["company_key", "state", sa.text("said_at DESC")],
        schema=COMPANIES,
    )
    # The promise a task keeps, for Plan my day.
    op.create_index(
        "ix_promises_hubspot_task",
        PROMISES,
        ["hubspot_task_id"],
        schema=COMPANIES,
        postgresql_where=sa.text("hubspot_task_id IS NOT NULL"),
    )


def _create_thank_yous() -> None:
    """The draft of a meeting's thank-you email (T3-4)."""
    op.create_table(
        EMAILS,
        _id(),
        _words("meeting_id", 32),
        sa.Column("booking_id", sa.Uuid(), nullable=True),
        _person("user_id", needed=False),
        _choice("trigger", 16, None),
        _words("company_key", 64, needed=True),
        _words("company_name", 300, needed=True),
        _words("contact_id", 32),
        _words("person_name", 240),
        _words("title", 300, needed=True),
        _moment("held_at", needed=True),
        _choice("status", 16, "drafting"),
        _stage(),
        _json("draft", None),
        _words("subject", 300),
        _words("body"),
        _moment("edited_at"),
        _json("facts", "{}"),
        _yes_no("ai_written"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("written_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(EMAILS, "status", _in_list("status", WRITTEN)),
        _check(EMAILS, "trigger", _in_list("trigger", EMAIL_TRIGGERS)),
        _check(EMAILS, "meeting", "meeting_id IS NOT NULL OR booking_id IS NOT NULL"),
        _check(EMAILS, "error", WHY_FAILED),
        _check(EMAILS, "finished_at", ENDED),
        _check(EMAILS, "cost", "cost_usd >= 0"),
        _points_at_user(EMAILS, "user_id", "SET NULL"),
        _key(EMAILS),
        schema=COMPANIES,
    )
    # One draft a meeting, by whichever id we know it.
    for index, column in (
        ("ux_thank_yous_meeting", "meeting_id"),
        ("ux_thank_yous_booking", "booking_id"),
    ):
        op.create_index(
            index,
            EMAILS,
            [column],
            unique=True,
            schema=COMPANIES,
            postgresql_where=sa.text(f"{column} IS NOT NULL"),
        )
    op.create_index(
        "ix_thank_yous_user", EMAILS, ["user_id", sa.text("started_at DESC")], schema=COMPANIES
    )


def _create_day_plans() -> None:
    """Each person's plan for a day (T3-5)."""
    op.create_table(
        PLANS,
        _id(),
        _person("user_id", needed=True),
        sa.Column("day", sa.Date(), nullable=False),
        _choice("status", 16, "drafting"),
        _choice("trigger", 8, "job"),
        _person("made_by", needed=False),
        _stage(),
        _json("items", "[]"),
        _json("did_not_fit", "[]"),
        _json("facts", "{}"),
        _yes_no("tasks_missing"),
        _moment("copied_at"),
        _moment("planned_from"),
        _count("remakes"),
        _yes_no("ai_written"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("written_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(PLANS, "status", _in_list("status", WRITTEN)),
        _check(PLANS, "trigger", _in_list("trigger", PLAN_TRIGGERS)),
        _check(PLANS, "remakes", "remakes >= 0"),
        _check(PLANS, "error", WHY_FAILED),
        _check(PLANS, "finished_at", ENDED),
        _check(PLANS, "cost", "cost_usd >= 0"),
        _points_at_user(PLANS, "user_id", "CASCADE"),
        _points_at_user(PLANS, "made_by", "SET NULL"),
        _key(PLANS),
        schema=COMPANIES,
    )
    # One plan a person and day: a second job or a second click is a no-op.
    op.create_index(
        "ux_day_plans_person_day", PLANS, ["user_id", "day"], unique=True, schema=COMPANIES
    )


def _create_weekly_summaries() -> None:
    """The team's week, from the reports people sent (T3-7)."""
    op.create_table(
        TEAM,
        _id(),
        sa.Column("week_start", sa.Date(), nullable=False),
        _choice("status", 16, "drafting"),
        _json("lines", "{}"),
        _json("report_ids", "[]"),
        _count("reports_due"),
        _json("facts", "{}"),
        _yes_no("ai_written"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("written_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(TEAM, "status", _in_list("status", WRITTEN)),
        _check(TEAM, "week_start", MONDAY),
        _check(TEAM, "reports_due", "reports_due >= 0"),
        _check(TEAM, "error", WHY_FAILED),
        _check(TEAM, "finished_at", ENDED),
        _check(TEAM, "cost", "cost_usd >= 0"),
        _key(TEAM),
        schema=COMPANIES,
    )
    # One summary a week: a second job or a second late report is a no-op.
    op.create_index("ux_weekly_summaries_week", TEAM, ["week_start"], unique=True, schema=COMPANIES)


def _create_call_tips() -> None:
    """What one person's best calls share (T3-8)."""
    op.create_table(
        TIPS,
        _id(),
        _person("user_id", needed=True),
        _choice("status", 16, "drafting"),
        _json("tips", "[]"),
        _count("best_calls"),
        _json("facts", "{}"),
        _moment("copied_at"),
        _cost(),
        _words("error"),
        _moment("started_at", now=True),
        _moment("finished_at"),
        _moment("written_at"),
        _moment("created_at", now=True),
        _moment("updated_at", now=True),
        _check(TIPS, "status", _in_list("status", WRITTEN)),
        _check(TIPS, "best_calls", "best_calls >= 0"),
        _check(TIPS, "error", WHY_FAILED),
        _check(TIPS, "finished_at", ENDED),
        _check(TIPS, "cost", "cost_usd >= 0"),
        _points_at_user(TIPS, "user_id", "CASCADE"),
        _key(TIPS),
        schema=COMPANIES,
    )
    # One row a person: new tips take the old ones' place.
    op.create_index("ux_call_tips_person", TIPS, ["user_id"], unique=True, schema=COMPANIES)


def _create_call_rests() -> None:
    """Someone a person stopped ringing (T3-1)."""
    op.create_table(
        RESTS,
        _id(),
        _person("user_id", needed=True),
        _words("contact_id", 32),
        _words("company_key", 64),
        _words("person_name", 240),
        _words("company_name", 300),
        _moment("stopped_at", now=True),
        _check(RESTS, "who", "contact_id IS NOT NULL OR company_key IS NOT NULL"),
        _points_at_user(RESTS, "user_id", "CASCADE"),
        _key(RESTS),
        schema=COMPANIES,
    )
    # A second press is a no-op, for a contact and for a company with no contact.
    op.create_index(
        "ux_call_rests_contact",
        RESTS,
        ["user_id", "contact_id"],
        unique=True,
        schema=COMPANIES,
        postgresql_where=sa.text("contact_id IS NOT NULL"),
    )
    op.create_index(
        "ux_call_rests_company",
        RESTS,
        ["user_id", "company_key"],
        unique=True,
        schema=COMPANIES,
        postgresql_where=sa.text("contact_id IS NULL"),
    )


def _add_columns() -> None:
    """What the booking form, the pre-read and the weekly report gain (T2-8 and T3-6)."""
    op.add_column(REPORTS, _json("so_far", "{}"), schema=COMPANIES)
    op.add_column(REPORTS, _moment("filled_at"), schema=COMPANIES)
    op.add_column(FORMS, _words("about"), schema=COMPANIES)
    op.create_check_constraint(
        op.f(f"ck_{FORMS}_about"), FORMS, "char_length(about) <= 1000", schema=COMPANIES
    )
    op.add_column(CONNECTIONS, sa.Column("teams_ok", sa.Boolean(), nullable=True), schema=CALENDAR)
    op.add_column(CONNECTIONS, _moment("teams_checked_at"), schema=CALENDAR)
    op.create_check_constraint(
        op.f(f"ck_{CONNECTIONS}_teams_ok"),
        CONNECTIONS,
        "teams_ok IS NULL OR teams_checked_at IS NOT NULL",
        schema=CALENDAR,
    )
    op.add_column(BOOKINGS, _words("about"), schema=CALENDAR)
    op.add_column(BOOKINGS, _yes_no("about_in_invite"), schema=CALENDAR)
    op.add_column(BOOKINGS, _words("online_with", 16), schema=CALENDAR)
    op.add_column(BOOKINGS, _words("join_url"), schema=CALENDAR)
    for name, rule in (
        ("online_with", _or_none("online_with", ONLINE_WITH)),
        ("join_url", "join_url IS NULL OR left(join_url, 8) = 'https://'"),
        ("about", "char_length(about) <= 1000"),
    ):
        op.create_check_constraint(op.f(f"ck_{BOOKINGS}_{name}"), BOOKINGS, rule, schema=CALENDAR)


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '10s'")
    for name in ("about", "join_url", "online_with"):
        op.drop_constraint(op.f(f"ck_{BOOKINGS}_{name}"), BOOKINGS, type_="check", schema=CALENDAR)
    for column in ("join_url", "online_with", "about_in_invite", "about"):
        op.drop_column(BOOKINGS, column, schema=CALENDAR)
    op.drop_constraint(
        op.f(f"ck_{CONNECTIONS}_teams_ok"), CONNECTIONS, type_="check", schema=CALENDAR
    )
    op.drop_column(CONNECTIONS, "teams_checked_at", schema=CALENDAR)
    op.drop_column(CONNECTIONS, "teams_ok", schema=CALENDAR)
    op.drop_constraint(op.f(f"ck_{FORMS}_about"), FORMS, type_="check", schema=COMPANIES)
    op.drop_column(FORMS, "about", schema=COMPANIES)
    op.drop_column(REPORTS, "filled_at", schema=COMPANIES)
    op.drop_column(REPORTS, "so_far", schema=COMPANIES)
    # Each table's own indexes go with it. `promises` points at `promise_reads`, so it goes first.
    for table in (RESTS, TIPS, TEAM, PLANS, EMAILS, PROMISES, READS, WEEKS):
        op.drop_table(table, schema=COMPANIES)
    op.drop_index(CALLS_INDEX, table_name=CALLS, schema=CORE)
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
