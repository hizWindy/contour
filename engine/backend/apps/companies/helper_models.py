"""The saved text of Companies' AI helpers (PLAN-V35 T5-1, choices 31, 33 and 34, and PLAN-V41
T1-5), made after `companies.deal_reviews`: a status, the facts Claude was given, the checked text,
code's own text, the cost, plain words for what went wrong, and a unique index, so a second job or
a second click never pays twice.

`companies.weekly_reports`: one row a person and week (the Monday, Melbourne time).

- **The numbers are code's** (`numbers`: calls, first meetings, pre-reads sent, deals moved), with
  when they were counted (`counted_at`). Claude never writes them.
- **The three answers** (`answers`: wins, help, focus) are what the rep sees, edits and sends.
  They start as Claude's checked draft (`ai_written`), or empty for the rep to type. `draft`
  keeps Claude's checked lines as they came, so they can be measured against what was sent.
- **Status:** `drafting` while a draft is being made, `ready` to check, `failed` when Claude
  couldn't write (the numbers still show, and the rep can type), `sent` once the rep sent it. A
  sent report is never changed again, but its numbers are counted once more when its week ends.
- **`error`** is one plain line on why there is no AI text: the helper is off, its limit is
  reached, or Claude failed. Always there when `failed`.
- **`facts`** holds counts and codes only (how many notes and meetings went in, whether names
  went, the prompt's version, how many lines the number check dropped): never a name or a note.
- **`nudged_at`:** Monday's reminder went, once.
- **`so_far`** is "Fills itself in" (PLAN-V41 T3-6): what the 5:00 pm job added this week, and
  `filled_at` when it last added something. The job makes the week's row as `ready`, and never
  sets `ai_written`, so Friday's draft still runs. Its shape, all of it empty until the first fill:

      {"boxes": {"wins": {"lines": [...],     what AI added, a line each, oldest first
                          "put": "..."|null,  the box's words as AI last left them. null: AI never
                                              wrote in it. The box is untouched while `answers`
                                              still holds these words, or is empty with null here
                          "waiting": [...]},  lines kept beside a box the person changed ("Add")
                 "help": {...}, "focus": {...}},
       "read": ["call:123", ...],             the ids of the notes AI has read: `contour:` and our
                                              own id for a call note, else `call:` or `meeting:`
                                              and HubSpot's
       "added": {"day": "2027-01-05", "lines": 2},  "AI added 2 lines today."
       "prompt": "weekly-fill-..."}           the instructions' version

`companies.call_picks`: one row a person and day (Melbourne time), the morning's first calls.

- **`candidates`** are code's (up to 10): each company with code's reason. **`picks`** are the 3
  that show: Claude's pick with why now and a first line (`ai_written`), or code's top 3 with
  code's reasons. Company names are our own HubSpot copy's.
- **Status:** `drafting`, then `ready` (Claude's, or code's when the helper is off), or `failed`
  when Claude couldn't answer: code's top 3 still show, with `error` in plain words.

**PLAN-V41's tables** (T1-5). In each one: `facts` holds counts and codes only, never a name or a
note. `error` is one plain line on why there is no AI text. `copied_at` is when the HubSpot copy it
read was made, so the page can say how new its facts are (choice 41). `started_at` and
`finished_at` are the writing under way or the last one: `finished_at` is empty exactly while it
runs, and `written_at` is when the words that show were written. Words written before stay while
new ones are on their way, and when those fail.

`companies.week_summaries` (T2-6, choices 18 and 19): one row a person and week, the summary on
Calendar.

- **The text:** `headline`, one line for the week; and `meetings`, one entry for each client
  meeting, soonest first: `{"key", "about", "suggestion", "sources": [ids]}`. `key` names the
  meeting as the page's rows do. An entry without words shows code's own line.
- **`sources`** are the facts those ids point at, as the page links them: `{"id", "label", "day",
  "link"}`.
- **`fingerprint`** is the meetings it was written from (which, when, and what they're about).
  `changed_at` is when they last changed since: "Meetings changed since this was written." It is
  written again 3 minutes after that time, and then `changed_at` is empty.
- **Two counts for one day** (`rewrites_on`, Melbourne time): `change_rewrites` after a change (4 a
  day for one person) and `person_rewrites` for "Write it again" (6 a day). A limit is for a person,
  so add up the person's rows of that day.
- **`trigger`:** `job`, `change` or `person` ("Write it again", with who in `made_by`).

`companies.promise_reads` and `companies.promises` (T3-3, choice 35): what we promised.

- **A read** is one note AI has read, or is reading, so no note is read twice. `source` and
  `source_id` are HubSpot's own: a `call`, a `meeting`, or a `note` (the words of "How did it
  go?", or a meeting logged in Contour HQ). A call sent from Contour is in two of our tables, and
  has one id in HubSpot. One that HubSpot never answered about, and that a person found there, is
  under the call note's own id. A note is read once it is in HubSpot, never before.
- **A promise** is one thing Contour said it would do: its words (160 letters), the words in the
  note that show it (`quote`), the day it names if it names one (`due_on`, worked out by code), when
  it was said, and whose it is: `owner_id` in HubSpot, and `user_id` when they have an account.
- **`state`:** `open`, `done` or `not_a_promise`, with who pressed it and when. Undo sets it back
  to `open`. Only an open one shows.
- **Its HubSpot task,** once it has one: `task_link` is `made` (from the same note, or with "Make it
  a task") or `matched` (by close words). We keep no copy of tasks, so the job saves the task's
  state here, with when it asked: a promise whose task is `done` says "Looks done".

`companies.thank_yous` (T3-4, choice 36): one row a meeting, the draft of its thank-you email.

- **The meeting** is a HubSpot meeting (`meeting_id`), a booking of ours (`booking_id`), or both,
  and each has one draft at most. `held_at` is when it was: no draft after 3 days.
- **`user_id`** sent the notes, or answered "How did it go?". The draft is theirs, and so is the AI
  work in the top bar. `trigger` says which: `notes`, `follow_up`, or `person` ("Write it again").
- **`draft`** is Claude's checked lines as they came, each with its facts: `{"thanks", "agreed",
  "next_steps"}`. `subject` and `body` are what shows: code's greeting and sign-off around those
  lines, then the person's own changes (`edited_at`). A changed draft is never written over.

`companies.day_plans` (T3-5, choice 37): one row a person and day, Plan my day.

- **`items`** is the day in order: `{"kind": "task"|"meeting"|"busy"|"gap", "starts_at",
  "ends_at"}`, and for a task its HubSpot id, its words, its minutes and the reason (90 letters).
  `did_not_fit` holds the tasks with no room. A busy time never has a title.
- **`ai_written`:** AI chose the order. False: it is code's own order.
- **`planned_from`** is the moment it plans from, and `remakes` how often "Plan the rest of my day"
  was pressed (6 a day).

`companies.weekly_summaries` (T3-7, choice 39): one row a week, the team's summary. Its model is
`TeamSummary`.

- **`lines`** has three parts, wins, help and focus: `{"wins": [{"text", "reports": [ids]}], ...}`.
- **`report_ids`** are the sent reports it read, and `reports_due` how many people were due one:
  "From 7 of 9 reports." A sent report that isn't in the list came late, so it is written again, an
  hour after Claude was last asked (`facts.asked_at`) at the soonest.
- **Fewer than 2 sent:** the row is there with no lines, and `error` says why. So the next report
  that is sent writes the first summary.

`companies.call_tips` (T3-8, choice 40): one row a person, the tips that show now. **Only that
person may read them.** Admin → Data shows who and when, never the words.

- **`tips`:** up to 3, each `{"text", "times", "call_ids"}`. `times` is how many of the
  `best_calls` show it, counted by code: "6 of your 9 best calls".
- **`written_at`** is when they were made: each person gets new ones every 4 weeks.

`companies.call_rests` (T3-1, no AI): "Stop trying", one row for each person someone stopped
ringing: who (a HubSpot contact, or only the company when the call had no contact), and since
when. Undo deletes the row. It stays when its owner is deleted, so Restore brings the list back.

Money is an exact decimal, to a millionth of a dollar. Times are UTC. No email address and no
phone number is kept: notes are scrubbed before Claude reads them, and every line Claude writes is
checked again.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import (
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
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql.elements import TextClause

import core.auth.models  # noqa: F401  (these tables point at core.users)
from core.db.base import CORE_SCHEMA, Base

SCHEMA: Final = "companies"
REPORT_STATUSES: Final = ("drafting", "ready", "failed", "sent")
REPORT_TRIGGERS: Final = ("job", "person")  # Friday's job, or the rep's own "Draft it now"
PICK_STATUSES: Final = ("drafting", "ready", "failed")

# PLAN-V41. A text written ahead: on its way, there to read, or not written (why is in `error`).
WRITTEN_STATUSES: Final = ("drafting", "ready", "failed")
# What started a week's summary: the 6:40 am job, a change to a meeting, or "Write it again".
SUMMARY_TRIGGERS: Final = ("job", "change", "person")
PLAN_TRIGGERS: Final = ("job", "person")  # the 6:55 am job, or "Plan the rest of my day"
# What started a thank-you email: the meeting's notes were sent, "How did it go?" was answered
# with held, or the person pressed "Write it again".
THANK_YOU_TRIGGERS: Final = ("notes", "follow_up", "person")
# Which of HubSpot's records a promise came from. `note`: the words of "How did it go?".
PROMISE_SOURCES: Final = ("call", "meeting", "note")
READ_STATUSES: Final = ("reading", "read", "failed")
PROMISE_STATES: Final = ("open", "done", "not_a_promise")
# How a promise got its HubSpot task: made from it (or from the same note), or matched by words.
TASK_LINKS: Final = ("made", "matched")
TASK_STATES: Final = ("open", "done", "gone")  # in HubSpot, as last asked. gone: deleted there
PROMISE_MAX_CHARS: Final = 160


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


def _now() -> TextClause:
    return text("now()")


# A week starts on a Monday.
MONDAY: Final = "extract(isodow FROM week_start) = 1"
WHY_FAILED: Final = "status <> 'failed' OR error IS NOT NULL"
ENDED: Final = "(status = 'drafting') = (finished_at IS NULL)"


class WeeklyReport(Base):
    """One person's weekly report for one week (see the module text)."""

    __tablename__ = "weekly_reports"
    __table_args__ = (
        CheckConstraint(_in_list("status", REPORT_STATUSES), name="status"),
        CheckConstraint(_in_list("trigger", REPORT_TRIGGERS), name="trigger"),
        # A week starts on a Monday.
        CheckConstraint("extract(isodow FROM week_start) = 1", name="week_start"),
        CheckConstraint("(status = 'sent') = (sent_at IS NOT NULL)", name="sent_at"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One report a person and week: a second job or a second click is a no-op.
        Index("ux_weekly_reports_person_week", "user_id", "week_start", unique=True),
        # Everyone's reports for a week, for Monday's email and Reporting's past weeks.
        Index("ix_weekly_reports_week", "week_start", "status"),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    week_start: Mapped[date] = mapped_column(Date)  # the Monday, Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    trigger: Mapped[str] = mapped_column(String(8), server_default="job")
    # How many steps are done: 0 counting the week, 1 writing the draft, 2 ready to check.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    numbers: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    counted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    questions: Mapped[list[Any]] = mapped_column(  # the three questions it was drafted with
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    draft: Mapped[list[Any] | None] = mapped_column(JSONB)  # Claude's checked lines, as they came
    answers: Mapped[list[Any]] = mapped_column(  # the three answers, as the rep sees them
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why there is no AI text
    made_by: Mapped[uuid.UUID | None] = mapped_column(  # who pressed "Draft it now"; none: the job
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    nudged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    # Moves on every change through SQLAlchemy: a draft left running by a restart is found by it.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )
    # When the draft now being written (or the last one) started, and when it ended.
    draft_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    drafted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "Fills itself in" (PLAN-V41 T3-6): what the 5:00 pm job added (the module text has its
    # shape), and when it last added something.
    so_far: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    filled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CallPicks(Base):
    """One person's first calls for one day (see the module text)."""

    __tablename__ = "call_picks"
    __table_args__ = (
        CheckConstraint(_in_list("status", PICK_STATUSES), name="status"),
        CheckConstraint("status <> 'failed' OR error IS NOT NULL", name="error"),
        CheckConstraint("(status = 'drafting') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One list a person and day: a second job or a second click is a no-op.
        Index("ux_call_picks_person_day", "user_id", "day", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    day: Mapped[date] = mapped_column(Date)  # Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    candidates: Mapped[list[Any]] = mapped_column(  # code's, up to 10, best first
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    picks: Mapped[list[Any]] = mapped_column(  # the 3 that show
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why these are code's picks
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


def _cost() -> Mapped[Decimal]:
    """What its requests cost, in US$: every rewrite is added."""
    return mapped_column(Numeric(12, 6), server_default=text("0"))


class WeekSummary(Base):
    """One person's summary of their client meetings in one week (PLAN-V41 T2-6; see the module
    text). Not the team's: that is `TeamSummary`."""

    __tablename__ = "week_summaries"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint(_in_list("trigger", SUMMARY_TRIGGERS), name="trigger"),
        CheckConstraint(MONDAY, name="week_start"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint(ENDED, name="finished_at"),
        CheckConstraint("change_rewrites >= 0 AND person_rewrites >= 0", name="rewrites"),
        # A count without its day would never start again at zero.
        CheckConstraint(
            "rewrites_on IS NOT NULL OR (change_rewrites = 0 AND person_rewrites = 0)",
            name="rewrites_on",
        ),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One summary a person and week: a second job or a second click is a no-op.
        Index("ux_week_summaries_person_week", "user_id", "week_start", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    week_start: Mapped[date] = mapped_column(Date)  # the Monday, Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    trigger: Mapped[str] = mapped_column(String(8), server_default="job")
    made_by: Mapped[uuid.UUID | None] = mapped_column(  # who pressed "Write it again", or none
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    # How many steps are done: 0 reading the meetings, 1 writing the summary, 2 ready.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    headline: Mapped[str | None] = mapped_column(Text)  # one line for the week
    meetings: Mapped[list[Any]] = mapped_column(  # one entry a client meeting, soonest first
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    sources: Mapped[list[Any]] = mapped_column(  # the facts the lines point at, as links
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    tasks_missing: Mapped[bool] = mapped_column(  # HubSpot was too slow for the open tasks
        Boolean, default=False, server_default=text("false")
    )
    copied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fingerprint: Mapped[str | None] = mapped_column(String(64))  # of the meetings it was made from
    changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rewrites_on: Mapped[date | None] = mapped_column(Date)  # the day the two counts are for
    change_rewrites: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))
    person_rewrites: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why there is no AI text
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class PromiseRead(Base):
    """One note AI has read for promises, or is reading (PLAN-V41 T3-3; see the module text)."""

    __tablename__ = "promise_reads"
    __table_args__ = (
        CheckConstraint(_in_list("source", PROMISE_SOURCES), name="source"),
        CheckConstraint(_in_list("status", READ_STATUSES), name="status"),
        CheckConstraint("btrim(source_id) <> ''", name="source_id"),
        CheckConstraint("tries >= 1 AND found >= 0", name="counts"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint("(status = 'reading') = (finished_at IS NULL)", name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # Each note is read once, whoever asks: the job, or the send of the note itself.
        Index("ux_promise_reads_source", "source", "source_id", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    source: Mapped[str] = mapped_column(String(8))  # PROMISE_SOURCES
    source_id: Mapped[str] = mapped_column(String(64))  # HubSpot's own id
    company_key: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(8), server_default="reading")
    tries: Mapped[int] = mapped_column(SmallInteger, server_default=text("1"))
    found: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))  # promises kept
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a word of it
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())


class Promise(Base):
    """One thing Contour said it would do for a client (PLAN-V41 T3-3; see the module text)."""

    __tablename__ = "promises"
    __table_args__ = (
        CheckConstraint(_in_list("source", PROMISE_SOURCES), name="source"),
        CheckConstraint(
            f"btrim(words) <> '' AND char_length(words) <= {PROMISE_MAX_CHARS}", name="words"
        ),
        CheckConstraint("btrim(quote) <> ''", name="quote"),
        CheckConstraint(_in_list("state", PROMISE_STATES), name="state"),
        CheckConstraint("(state = 'open') = (decided_at IS NULL)", name="decided_at"),
        CheckConstraint(
            f"task_link IS NULL OR {_in_list('task_link', TASK_LINKS)}", name="task_link"
        ),
        CheckConstraint(
            f"task_state IS NULL OR {_in_list('task_state', TASK_STATES)}", name="task_state"
        ),
        # A task's facts need the task.
        CheckConstraint(
            "(hubspot_task_id IS NULL) = (task_link IS NULL) "
            "AND (task_state IS NULL OR hubspot_task_id IS NOT NULL)",
            name="task",
        ),
        Index("ux_promises_read_position", "read_id", "position", unique=True),
        # A company's open promises: on its meeting, the pre-read, the brief and the summary.
        Index("ix_promises_company_state", "company_key", "state", text("said_at DESC")),
        # The promise a task keeps, for Plan my day.
        Index(
            "ix_promises_hubspot_task",
            "hubspot_task_id",
            postgresql_where=text("hubspot_task_id IS NOT NULL"),
        ),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    read_id: Mapped[uuid.UUID] = mapped_column(  # the reading that found it
        Uuid, ForeignKey(f"{SCHEMA}.promise_reads.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(SmallInteger)  # its place in the note, from 0
    # Its note, as on the read: here too, so one table answers "From your call on 11 December".
    source: Mapped[str] = mapped_column(String(8))
    source_id: Mapped[str] = mapped_column(String(64))
    company_key: Mapped[str] = mapped_column(String(64))  # a HubSpot id, or lead:<id>
    company_name: Mapped[str] = mapped_column(String(300))
    # Whose it is: who made the call or held the meeting. Kept when the account is removed.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    owner_id: Mapped[str | None] = mapped_column(String(32))  # HubSpot's owner id
    words: Mapped[str] = mapped_column(Text)
    quote: Mapped[str] = mapped_column(Text)  # the words in the note that show it
    due_on: Mapped[date | None] = mapped_column(Date)  # the day it names, worked out by code
    said_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # the call or the meeting
    state: Mapped[str] = mapped_column(String(16), server_default="open")
    decided_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hubspot_task_id: Mapped[str | None] = mapped_column(String(32))
    task_link: Mapped[str | None] = mapped_column(String(8))  # TASK_LINKS
    task_state: Mapped[str | None] = mapped_column(String(8))  # None: not asked yet
    task_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class ThankYou(Base):
    """The draft of one meeting's thank-you email (PLAN-V41 T3-4; see the module text)."""

    __tablename__ = "thank_yous"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint(_in_list("trigger", THANK_YOU_TRIGGERS), name="trigger"),
        CheckConstraint("meeting_id IS NOT NULL OR booking_id IS NOT NULL", name="meeting"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint(ENDED, name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One draft a meeting, by whichever id we know it.
        Index(
            "ux_thank_yous_meeting",
            "meeting_id",
            unique=True,
            postgresql_where=text("meeting_id IS NOT NULL"),
        ),
        Index(
            "ux_thank_yous_booking",
            "booking_id",
            unique=True,
            postgresql_where=text("booking_id IS NOT NULL"),
        ),
        # A person's own, for the AI work in the top bar.
        Index("ix_thank_yous_user", "user_id", text("started_at DESC")),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    meeting_id: Mapped[str | None] = mapped_column(String(32))  # HubSpot's meeting
    booking_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)  # calendar.bookings, a plain id
    # Who sent the notes or answered "How did it go?". Kept when the account is removed.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    trigger: Mapped[str] = mapped_column(String(16))  # THANK_YOU_TRIGGERS
    company_key: Mapped[str] = mapped_column(String(64))  # a HubSpot id, or lead:<id>
    company_name: Mapped[str] = mapped_column(String(300))
    contact_id: Mapped[str | None] = mapped_column(String(32))  # HubSpot's contact id, if any
    person_name: Mapped[str | None] = mapped_column(String(240))  # who it greets
    title: Mapped[str] = mapped_column(String(300))  # the meeting's, as it was
    held_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # when the meeting started
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    # How many steps are done: 0 reading the notes, 1 writing the email, 2 ready.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    draft: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # Claude's checked lines
    subject: Mapped[str | None] = mapped_column(String(300))  # the two that show
    body: Mapped[str | None] = mapped_column(Text)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why there is no draft
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class DayPlan(Base):
    """One person's plan for one day (PLAN-V41 T3-5; see the module text)."""

    __tablename__ = "day_plans"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint(_in_list("trigger", PLAN_TRIGGERS), name="trigger"),
        CheckConstraint("remakes >= 0", name="remakes"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint(ENDED, name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One plan a person and day: a second job or a second click is a no-op.
        Index("ux_day_plans_person_day", "user_id", "day", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    day: Mapped[date] = mapped_column(Date)  # Melbourne time
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    trigger: Mapped[str] = mapped_column(String(8), server_default="job")
    made_by: Mapped[uuid.UUID | None] = mapped_column(  # who pressed for it; none: the job
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="SET NULL")
    )
    # How many steps are done: 0 reading the tasks, 1 putting them in order, 2 ready.
    stage: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    items: Mapped[list[Any]] = mapped_column(  # the day, in order
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    did_not_fit: Mapped[list[Any]] = mapped_column(  # "Didn't fit today"
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    tasks_missing: Mapped[bool] = mapped_column(  # HubSpot didn't answer: meetings and gaps only
        Boolean, default=False, server_default=text("false")
    )
    copied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    planned_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    remakes: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why it is code's order
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class TeamSummary(Base):
    """The team's week in three short parts, from the reports people sent (PLAN-V41 T3-7; see the
    module text). Not one person's meetings: that is `WeekSummary`."""

    __tablename__ = "weekly_summaries"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint(MONDAY, name="week_start"),
        CheckConstraint("reports_due >= 0", name="reports_due"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint(ENDED, name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One summary a week: a second job or a second late report is a no-op.
        Index("ux_weekly_summaries_week", "week_start", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    week_start: Mapped[date] = mapped_column(Date)  # the Monday of the week the reports are for
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    lines: Mapped[dict[str, Any]] = mapped_column(  # wins, help and focus
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    report_ids: Mapped[list[Any]] = mapped_column(  # the sent reports it read
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    reports_due: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a name
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    ai_written: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line: why there is no summary
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class CallTips(Base):
    """What one person's best calls share (PLAN-V41 T3-8; see the module text). Only they may read
    it: no route answers with another person's, and Admin → Data shows who and when only."""

    __tablename__ = "call_tips"
    __table_args__ = (
        CheckConstraint(_in_list("status", WRITTEN_STATUSES), name="status"),
        CheckConstraint("best_calls >= 0", name="best_calls"),
        CheckConstraint(WHY_FAILED, name="error"),
        CheckConstraint(ENDED, name="finished_at"),
        CheckConstraint("cost_usd >= 0", name="cost"),
        # One row a person: new tips take the old ones' place.
        Index("ux_call_tips_person", "user_id", unique=True),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    status: Mapped[str] = mapped_column(String(16), server_default="drafting")
    tips: Mapped[list[Any]] = mapped_column(  # up to 3, each with its calls' ids
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    best_calls: Mapped[int] = mapped_column(SmallInteger, server_default=text("0"))
    facts: Mapped[dict[str, Any]] = mapped_column(  # counts and codes only: never a word of it
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    copied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cost_usd: Mapped[Decimal] = _cost()
    error: Mapped[str | None] = mapped_column(Text)  # one plain line
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=_now(), onupdate=func.now()
    )


class CallRest(Base):
    """Someone a person stopped ringing, from Try again's "Stop trying" (PLAN-V41 T3-1; see the
    module text). Undo deletes the row."""

    __tablename__ = "call_rests"
    __table_args__ = (
        CheckConstraint("contact_id IS NOT NULL OR company_key IS NOT NULL", name="who"),
        # A second press is a no-op, for a contact and for a company with no contact.
        Index(
            "ux_call_rests_contact",
            "user_id",
            "contact_id",
            unique=True,
            postgresql_where=text("contact_id IS NOT NULL"),
        ),
        Index(
            "ux_call_rests_company",
            "user_id",
            "company_key",
            unique=True,
            postgresql_where=text("contact_id IS NULL"),
        ),
        {"schema": SCHEMA},
    )
    __mapper_args__ = {"eager_defaults": True}  # noqa: RUF012  (SQLAlchemy reads it)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(  # who stopped trying
        Uuid, ForeignKey(f"{CORE_SCHEMA}.users.id", ondelete="CASCADE")
    )
    contact_id: Mapped[str | None] = mapped_column(String(32))  # HubSpot's contact id
    company_key: Mapped[str | None] = mapped_column(String(64))  # a HubSpot id, or lead:<id>
    person_name: Mapped[str | None] = mapped_column(String(240))  # as they were then
    company_name: Mapped[str | None] = mapped_column(String(300))
    stopped_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now())
