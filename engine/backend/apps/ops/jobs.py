"""Ops' jobs: the logic behind the routes in `api_jobs.py` (PLAN-V35 T4-2, choices 26 to 30).

- **The list** (`list_jobs`): paged, with filters, each row carrying what the list shows. On
  time, late and over budget follow `rules.py`.
- **A change needs the job's version** (`edit_job`, `change_stage`, `delete_job` and the three
  variation writes): the row is held while it changes, and a change made from an older copy is
  refused (409 `job_changed`), so the last write never undoes another person's change without
  anyone seeing it. A change that changes something raises the version by one; a variation is
  part of its job, so its changes raise the job's version too.
- **Bringing a job back needs no version** (`restore_job`): nothing else can change a deleted
  job (every other write answers 404 for one), so there is no other change to undo. A job that
  is live already is given back as it is.
- **The history** (`ops.job_changes`): when a job is added, each stage move, each change of a
  handover date, the budget or the project manager, and a delete or a bring back, with who and
  when. A project manager is kept by name, as the history is read by people.
- **Moving to Done** keeps the day (`handed_over_on`: today in Melbourne, or the day given, never
  a later one) and sets the work to 100% done. Moving back takes the day away. A job that starts
  out Done (added by hand, or from the old tool's file) is 100% done too, handed over on its own
  handover date (never after today). With no date, one added by hand is handed over today, so
  "Handovers this month" counts it; one from the file keeps no day (see `csv_load.py`).
- **A project manager** is an active account with the Ops tick that isn't a Viewer.
- **A client** is picked from our HubSpot copy (its name is saved on the job) or typed.
- **Deleting** marks the job and keeps it. Only an Admin sees deleted jobs or brings one back.
- **Variations**: added as waiting, edited, and decided (approved or declined) with the day. A
  decision can be changed or taken back. No day is ever after today.

Nothing here writes to HubSpot or asks Claude. Every "today" is the Melbourne day.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import change_store, job_store, variation_store
from apps.ops.job_store import JobFilters, JobRecord
from apps.ops.rules import (
    CSV_SOURCE,
    DONE,
    LATE,
    ON_TIME,
    budget_with_variations,
    days_late,
    handover_day,
    is_late,
    is_over_budget,
    stage_label,
    today_of,
)
from apps.ops.schemas import (
    JobChangeOut,
    JobClientOut,
    JobClientsOut,
    JobEdit,
    JobIn,
    JobOut,
    JobPeopleOut,
    JobPersonOut,
    JobRow,
    JobsOut,
    JobStageIn,
    ThisWeekOut,
    VariationDecisionIn,
    VariationEdit,
    VariationIn,
    VariationOut,
    WeekJob,
    WeekVariation,
)
from apps.ops.tables import NAME_MAX, Job, Variation
from core.api.errors import FIELDS_TITLE, Problem
from core.auth.features import ROLE_RANK, effective_features, is_viewer
from core.auth.models import User
from core.hubspot.models import HubSpotCompany

TICK: Final = "ops.jobs"
WEEK_DAYS: Final = 7  # "This week": today and the 6 days after
WEEK_ROWS: Final = 5
CLIENTS_MAX: Final = 20
PEOPLE_MAX: Final = 200
LATE_READ: Final = 200  # the late jobs read to pick the latest 5

VARIATION_LABELS: Final = {"waiting": "Waiting", "approved": "Approved", "declined": "Declined"}

# The words (PLAN-V15 "Words for errors": what happened, then what to do).
NOT_FOUND_TITLE: Final = "We can't find that job"
NOT_FOUND_DETAIL: Final = "It may have been deleted. Go back to Jobs and pick one there."
CHANGED_TITLE: Final = "This job changed while you had it open"
CHANGED_DETAIL: Final = (
    "Someone else saved a change to it. Open the job again to see it, then make your change."
)
VARIATION_TITLE: Final = "We can't find that variation"
VARIATION_DETAIL: Final = "It may have been removed. Open the job again."
MANAGER_WORDS: Final = "Pick someone who has the Ops tick and isn't a Viewer."
COMPANY_WORDS: Final = "We can't find that company. Pick it from the list again, or type the name."
AGREED_WORDS: Final = "The agreed handover can't be before the start date."
EXPECTED_WORDS: Final = "The expected handover can't be before the start date."
FUTURE_WORDS: Final = "This day can't be after today."
HANDED_OVER_WORDS: Final = "Only a job that moves to Done has a handed over day."
DECIDED_WORDS: Final = "The decision day can't be before the day it was sent."
WAITING_WORDS: Final = "A waiting variation has no decision day."
EMPTY_WORDS: Final = "This can't be empty."
SAME_SITE_WORDS: Final = (
    "Another job loaded from the old tool's file has this client and site. It may be a deleted "
    "one. Change the site or the client."
)


@dataclass(frozen=True)
class Actor:
    """Who is doing it. `user_id` is None while sign-in is off."""

    user_id: uuid.UUID | None
    admin: bool = False  # an Admin or the Platform admin (or sign-in is off)


def job_not_found() -> Problem:
    return Problem(404, NOT_FOUND_TITLE, NOT_FOUND_DETAIL, code="job_not_found")


def job_changed() -> Problem:
    return Problem(409, CHANGED_TITLE, CHANGED_DETAIL, code="job_changed")


def variation_not_found() -> Problem:
    return Problem(404, VARIATION_TITLE, VARIATION_DETAIL, code="variation_not_found")


def field_problem(*errors: tuple[str, str]) -> Problem:
    """A 422 that names each field (`body.<name>`) and what is wrong with it."""
    return Problem(
        422,
        FIELDS_TITLE,
        errors[0][1],
        errors=[{"field": f"body.{name}", "message": words} for name, words in errors],
    )


# --- Words ---------------------------------------------------------------------------------------


def money(cents: int) -> str:
    """Cents as Australian dollars: "A$1,200,000", or "A$1,250.50" when it has cents."""
    sign = "-" if cents < 0 else ""
    dollars, rest = divmod(abs(cents), 100)
    return f"{sign}A${dollars:,}" + (f".{rest:02d}" if rest else "")


def short_day(day: date) -> str:
    """ "12 Mar 2027" """
    return f"{day.day} {day:%b %Y}"


def week_day(day: date) -> str:
    """ "Thu 10 Dec" """
    return f"{day:%a} {day.day} {day:%b}"


def _day_words(value: str | None) -> str:
    if not value:
        return "none"
    try:
        return short_day(date.fromisoformat(value))
    except ValueError:
        return value


def _money_words(value: str | None) -> str:
    if not value:
        return "none"
    try:
        return money(int(value))
    except ValueError:
        return value


def change_line(field: str, before: str | None, after: str | None) -> str:
    """One history row in plain words."""
    if field == "created":
        return f"Added, at {stage_label(after or '')}"
    if field == "stage":
        return f"Stage: {stage_label(before or '')} to {stage_label(after or '')}"
    if field == "agreed_handover":
        return f"Agreed handover: {_day_words(before)} to {_day_words(after)}"
    if field == "expected_handover":
        return f"Expected handover: {_day_words(before)} to {_day_words(after)}"
    if field == "budget_cents":
        return f"Budget: {_money_words(before)} to {_money_words(after)}"
    if field == "manager":
        return f"Project manager: {before or 'nobody'} to {after or 'nobody'}"
    if field == "deleted":
        return "Deleted"
    if field == "restored":
        return "Brought back"
    return field


# --- A job as the routes send it ----------------------------------------------------------------


def row_values(record: JobRecord, today: date) -> dict[str, Any]:
    """What a list row carries, from the job and its variations' totals."""
    job = record.job
    late = is_late(job.stage, job.agreed_handover, job.expected_handover, today)
    manager = (
        JobPersonOut(id=job.manager_id, name=record.manager_name)
        if job.manager_id is not None and record.manager_name is not None
        else None
    )
    return {
        "id": job.id,
        "client_name": job.client_name,
        "hubspot_company_id": job.hubspot_company_id,
        "hubspot_deal_id": job.hubspot_deal_id,
        "deal_name": job.deal_name,
        "site_address": job.site_address,
        "manager": manager,
        "stage": job.stage,
        "stage_label": stage_label(job.stage),
        "start_on": job.start_on,
        "agreed_handover": job.agreed_handover,
        "expected_handover": job.expected_handover,
        "handed_over_on": job.handed_over_on,
        "handover_day": handover_day(
            job.handed_over_on, job.expected_handover, job.agreed_handover
        ),
        "budget_cents": job.budget_cents,
        "approved_variations_cents": record.approved_cents,
        "budget_with_variations_cents": budget_with_variations(
            job.budget_cents, record.approved_cents
        ),
        "spent_cents": job.spent_cents,
        "percent_done": job.percent_done,
        "variations_waiting": record.waiting,
        "variations_waiting_cents": record.waiting_cents,
        "oldest_variation_sent_on": record.oldest_waiting,
        "on_time": not late,
        "late": late,
        "days_late": days_late(job.stage, job.agreed_handover, job.expected_handover, today),
        "status_label": LATE if late else ON_TIME,
        "over_budget": is_over_budget(job.budget_cents, record.approved_cents, job.spent_cents),
        "source": job.source,
        "version": job.version,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "deleted_at": job.deleted_at,
    }


def row_of(record: JobRecord, today: date) -> JobRow:
    return JobRow(**row_values(record, today))


def variation_out(variation: Variation, today: date) -> VariationOut:
    waiting = variation.status == "waiting"
    return VariationOut(
        id=variation.id,
        job_id=variation.job_id,
        description=variation.description,
        amount_cents=variation.amount_cents,
        sent_on=variation.sent_on,
        status=variation.status,
        status_label=VARIATION_LABELS.get(variation.status, variation.status),
        decided_on=variation.decided_on,
        days_waiting=max((today - variation.sent_on).days, 0) if waiting else None,
        created_at=variation.created_at,
        updated_at=variation.updated_at,
    )


def change_out(change: change_store.Change) -> JobChangeOut:
    by = (
        JobPersonOut(id=change.by_id, name=change.by_name)
        if change.by_id is not None and change.by_name is not None
        else None
    )
    return JobChangeOut(
        id=change.id,
        at=change.at,
        by=by,
        field=change.field,
        from_value=change.from_value,
        to_value=change.to_value,
        line=change_line(change.field, change.from_value, change.to_value),
    )


async def _job_out(session: AsyncSession, record: JobRecord, today: date) -> JobOut:
    variations = await variation_store.for_job(session, record.job.id)
    history = await change_store.for_job(session, record.job.id)
    return JobOut(
        **row_values(record, today),
        note=record.job.note,
        variations=[variation_out(variation, today) for variation in variations],
        history=[change_out(change) for change in history],
    )


# --- Reads ---------------------------------------------------------------------------------------


async def list_jobs(
    session: AsyncSession, filters: JobFilters, now: datetime, *, limit: int, offset: int
) -> JobsOut:
    """One page of the Jobs list."""
    today = today_of(now)
    records, total = await job_store.find(session, filters, today, limit=limit, offset=offset)
    return JobsOut(
        items=[row_of(record, today) for record in records],
        total=total,
        limit=limit,
        offset=offset,
    )


async def read_job(session: AsyncSession, job_id: uuid.UUID, now: datetime, actor: Actor) -> JobOut:
    """One job with its variations and history. A deleted one only for an Admin."""
    today = today_of(now)
    record = await job_store.get(session, job_id, today, include_deleted=actor.admin)
    if record is None:
        raise job_not_found()
    return await _job_out(session, record, today)


async def _fresh(session: AsyncSession, job_id: uuid.UUID, now: datetime) -> JobOut:
    """The job as it stands after a change, deleted or not."""
    today = today_of(now)
    record = await job_store.get(session, job_id, today, include_deleted=True)
    if record is None:
        raise job_not_found()
    return await _job_out(session, record, today)


def can_manage(user: User) -> bool:
    """This account can be a project manager (see the module text)."""
    return (
        user.active
        and not is_viewer(user.role)
        and TICK in effective_features(user.role, user.features)
    )


async def managers(session: AsyncSession) -> JobPeopleOut:
    """Who can be a project manager, by name."""
    admins = [role for role, rank in ROLE_RANK.items() if rank >= ROLE_RANK["admin"]]
    rows = await session.scalars(
        select(User)
        .where(
            User.active.is_(True),
            User.role != "viewer",
            or_(User.role.in_(admins), User.features.contains([TICK])),
        )
        .order_by(func.lower(User.name), User.id)
        .limit(PEOPLE_MAX)
    )
    return JobPeopleOut(
        people=[JobPersonOut(id=user.id, name=user.name) for user in rows if can_manage(user)]
    )


async def clients(session: AsyncSession, word: str) -> JobClientsOut:
    """The companies in our HubSpot copy whose name holds the word: names that start with it
    first, then A to Z. At most 20. An empty word finds none."""
    word = word.strip()
    if not word:
        return JobClientsOut(clients=[])
    escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    name = HubSpotCompany.name
    rows = await session.execute(
        select(HubSpotCompany.hubspot_id, name, HubSpotCompany.city)
        .where(name.ilike(f"%{escaped}%", escape="\\"))
        .order_by(
            name.ilike(f"{escaped}%", escape="\\").desc(),
            func.lower(name),
            HubSpotCompany.hubspot_id,
        )
        .limit(CLIENTS_MAX)
    )
    return JobClientsOut(
        clients=[
            JobClientOut(hubspot_company_id=company_id, name=company_name, city=city)
            for company_id, company_name, city in rows.all()
        ]
    )


def _week_job(record: JobRecord, today: date, line: str) -> WeekJob:
    values = row_values(record, today)
    return WeekJob(
        id=values["id"],
        client_name=values["client_name"],
        site_address=values["site_address"],
        manager=values["manager"],
        stage=values["stage"],
        stage_label=values["stage_label"],
        handover_day=values["handover_day"],
        days_late=values["days_late"],
        line=line,
    )


def _handover_line(record: JobRecord) -> str:
    job = record.job
    day = handover_day(job.handed_over_on, job.expected_handover, job.agreed_handover)
    return f"Handover {week_day(day)}" if day is not None else "Handover"


def days_words(count: int) -> str:
    return f"{count} day" if count == 1 else f"{count} days"


async def this_week(session: AsyncSession, now: datetime) -> ThisWeekOut:
    """The "This week" box: handovers due in the 7 days from today, late jobs (the most days late
    first) and the oldest waiting variations. At most 5 of each, with the full count."""
    today = today_of(now)
    last = today + timedelta(days=WEEK_DAYS - 1)
    due, due_total = await job_store.find(
        session,
        JobFilters(open=True, handover_from=today, handover_to=last),
        today,
        limit=WEEK_ROWS,
        offset=0,
    )
    late, late_total = await job_store.find(
        session, JobFilters(late=True), today, limit=LATE_READ, offset=0
    )

    def late_days(record: JobRecord) -> int:
        job = record.job
        return days_late(job.stage, job.agreed_handover, job.expected_handover, today)

    late.sort(key=lambda record: (-late_days(record), record.job.client_name.lower()))
    waiting, waiting_total = await variation_store.oldest_waiting(session, limit=WEEK_ROWS)
    return ThisWeekOut(
        from_day=today,
        to_day=last,
        handovers=[_week_job(record, today, _handover_line(record)) for record in due],
        handovers_total=due_total,
        late=[
            _week_job(record, today, f"{days_words(late_days(record))} late")
            for record in late[:WEEK_ROWS]
        ],
        late_total=late_total,
        variations=[
            WeekVariation(
                id=item.id,
                job_id=item.job_id,
                client_name=item.client_name,
                description=item.description,
                amount_cents=item.amount_cents,
                sent_on=item.sent_on,
                days_waiting=max((today - item.sent_on).days, 0),
                line=f"Waiting {days_words(max((today - item.sent_on).days, 0))}",
            )
            for item in waiting
        ],
        variations_total=waiting_total,
    )


# --- Checks a write makes ------------------------------------------------------------------------


async def _manager_name(session: AsyncSession, manager_id: uuid.UUID | None) -> str | None:
    """The project manager's name, or a 422 when the account can't be one. None for nobody."""
    if manager_id is None:
        return None
    user = await session.get(User, manager_id)
    if user is None or not can_manage(user):
        raise field_problem(("manager_id", MANAGER_WORDS))
    return user.name


async def _company_name(session: AsyncSession, company_id: str) -> str:
    """The company's name in our HubSpot copy, or a 422 when it isn't there."""
    name: str | None = await session.scalar(
        select(HubSpotCompany.name).where(HubSpotCompany.hubspot_id == company_id)
    )
    if name is None:
        raise field_problem(("hubspot_company_id", COMPANY_WORDS))
    return name.strip()[:NAME_MAX] or "A company"


def _check_dates(start: date | None, agreed: date | None, expected: date | None) -> None:
    errors: list[tuple[str, str]] = []
    if start is not None and agreed is not None and agreed < start:
        errors.append(("agreed_handover", AGREED_WORDS))
    if start is not None and expected is not None and expected < start:
        errors.append(("expected_handover", EXPECTED_WORDS))
    if errors:
        raise field_problem(*errors)


def _text(day: date | None) -> str | None:
    return day.isoformat() if day is not None else None


def _number(value: int | None) -> str | None:
    return str(value) if value is not None else None


async def _locked(session: AsyncSession, job_id: uuid.UUID, version: int) -> Job:
    """The live job, held for this change. 404 when it is gone or deleted; 409 when it changed
    since the caller read it."""
    job = await job_store.lock(session, job_id)
    if job is None or job.deleted_at is not None:
        raise job_not_found()
    if job.version != version:
        raise job_changed()
    return job


def _touch(job: Job, now: datetime) -> None:
    job.version += 1
    job.updated_at = now


# --- Writes --------------------------------------------------------------------------------------


def handed_over_for(
    stage: str, days: Sequence[date | None], today: date, *, or_today: bool = True
) -> date | None:
    """The handed over day of a job that starts out Done (added by hand, or from the old tool's
    file), as a move to Done keeps one: its first known handover date, never after today. With
    no date it is today, as a move gives, unless `or_today` is off: a row of the old tool's file
    is an old job, and the day it was loaded isn't the day it was handed over. None when it
    isn't Done."""
    if stage != DONE:
        return None
    known = next((day for day in days if day is not None), None)
    if known is None:
        return today if or_today else None
    return min(known, today)


def percent_for(stage: str, percent_done: int) -> int:
    """The share of the work done a new job starts with: a Done job is 100% done, as a move to
    Done sets it."""
    return 100 if stage == DONE else percent_done


async def add_job(session: AsyncSession, body: JobIn, actor: Actor, now: datetime) -> JobOut:
    """A job added by hand."""
    today = today_of(now)
    name = body.client_name
    if body.hubspot_company_id is not None:
        copy_name = await _company_name(session, body.hubspot_company_id)
        name = name or copy_name
    if not name:  # the request's own check makes sure of one or the other
        raise field_problem(("client_name", EMPTY_WORDS))
    await _manager_name(session, body.manager_id)
    _check_dates(body.start_on, body.agreed_handover, body.expected_handover)
    job = Job(
        id=uuid.uuid4(),
        client_name=name,
        hubspot_company_id=body.hubspot_company_id,
        site_address=body.site_address,
        manager_id=body.manager_id,
        stage=body.stage,
        start_on=body.start_on,
        agreed_handover=body.agreed_handover,
        expected_handover=body.expected_handover,
        handed_over_on=handed_over_for(
            body.stage, (body.expected_handover, body.agreed_handover), today
        ),
        budget_cents=body.budget_cents,
        spent_cents=body.spent_cents,
        percent_done=percent_for(body.stage, body.percent_done),
        note=body.note,
        source="hand",
        created_by=actor.user_id,
        created_at=now,
        updated_at=now,
    )
    session.add(job)
    change_store.add(
        session, job.id, "created", before=None, after=job.stage, by=actor.user_id, at=now
    )
    await session.commit()
    return await _fresh(session, job.id, now)


async def edit_job(
    session: AsyncSession, job_id: uuid.UUID, body: JobEdit, actor: Actor, now: datetime
) -> JobOut:
    """Changes the fields sent (see the module text).

    A job loaded from the old tool's file can't take the client and site of another one (the
    database keeps them apart, deleted or not, so the file never loads a job twice): a 422 on
    the site, or on the client when only the client changed. `_change_job` looks first; the
    database's own refusal, when two people save at the same moment, gets the same answer.
    """
    try:
        return await _change_job(session, job_id, body, actor, now)
    except IntegrityError as error:
        await session.rollback()
        if not job_store.is_csv_pair_clash(error):
            raise
        raise _same_site(body) from error


def _same_site(body: JobEdit) -> Problem:
    field = "site_address" if "site_address" in body.model_fields_set else "client_name"
    return field_problem((field, SAME_SITE_WORDS))


async def _change_job(
    session: AsyncSession, job_id: uuid.UUID, body: JobEdit, actor: Actor, now: datetime
) -> JobOut:
    sent = body.model_fields_set - {"version"}
    empty = [
        name
        for name in ("client_name", "site_address", "spent_cents", "percent_done", "note")
        if name in sent and getattr(body, name) is None
    ]
    if empty:
        raise field_problem(*((name, EMPTY_WORDS) for name in empty))
    job = await _locked(session, job_id, body.version)
    changed = False

    def keep(field: str, before: str | None, after: str | None) -> None:
        change_store.add(
            session, job.id, field, before=before, after=after, by=actor.user_id, at=now
        )

    # The client and site as they will be, read before anything is changed: a job from the old
    # tool's file is checked against the others while the database still holds the old words.
    client = job.client_name
    picked = "hubspot_company_id" in sent and body.hubspot_company_id != job.hubspot_company_id
    if picked and body.hubspot_company_id is not None:
        client = await _company_name(session, body.hubspot_company_id)
    if "client_name" in sent and body.client_name is not None:
        client = body.client_name
    site = body.site_address if body.site_address is not None else job.site_address
    if (
        job.source == CSV_SOURCE
        and (client, site) != (job.client_name, job.site_address)
        and await job_store.csv_twin(session, job.id, client, site)
    ):
        raise _same_site(body)
    if picked:
        job.hubspot_company_id = body.hubspot_company_id
        changed = True
    if client != job.client_name:
        job.client_name = client
        changed = True
    if "manager_id" in sent and body.manager_id != job.manager_id:
        after = await _manager_name(session, body.manager_id)
        before = (
            await session.scalar(select(User.name).where(User.id == job.manager_id))
            if job.manager_id is not None
            else None
        )
        keep("manager", before, after)
        job.manager_id = body.manager_id
        changed = True
    start = body.start_on if "start_on" in sent else job.start_on
    agreed = body.agreed_handover if "agreed_handover" in sent else job.agreed_handover
    expected = body.expected_handover if "expected_handover" in sent else job.expected_handover
    _check_dates(start, agreed, expected)
    if start != job.start_on:
        job.start_on = start
        changed = True
    if agreed != job.agreed_handover:
        keep("agreed_handover", _text(job.agreed_handover), _text(agreed))
        job.agreed_handover = agreed
        changed = True
    if expected != job.expected_handover:
        keep("expected_handover", _text(job.expected_handover), _text(expected))
        job.expected_handover = expected
        changed = True
    if "budget_cents" in sent and body.budget_cents != job.budget_cents:
        keep("budget_cents", _number(job.budget_cents), _number(body.budget_cents))
        job.budget_cents = body.budget_cents
        changed = True
    for name in ("site_address", "spent_cents", "percent_done", "note"):
        value = getattr(body, name)
        if name in sent and value is not None and value != getattr(job, name):
            setattr(job, name, value)
            changed = True
    if changed:
        _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def change_stage(
    session: AsyncSession, job_id: uuid.UUID, body: JobStageIn, actor: Actor, now: datetime
) -> JobOut:
    """Moves the job to another stage, and keeps the move in the history with who and when."""
    today = today_of(now)
    if body.handed_over_on is not None:
        if body.stage != DONE:
            raise field_problem(("handed_over_on", HANDED_OVER_WORDS))
        if body.handed_over_on > today:
            raise field_problem(("handed_over_on", FUTURE_WORDS))
    job = await _locked(session, job_id, body.version)
    if body.stage != job.stage:
        change_store.add(
            session, job.id, "stage", before=job.stage, after=body.stage, by=actor.user_id, at=now
        )
        job.stage = body.stage
        if body.stage == DONE:
            job.handed_over_on = body.handed_over_on or today
            job.percent_done = 100
        else:
            job.handed_over_on = None
        _touch(job, now)
    elif body.stage == DONE and body.handed_over_on not in (None, job.handed_over_on):
        job.handed_over_on = body.handed_over_on  # the day of a Done job, set right
        _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def delete_job(
    session: AsyncSession, job_id: uuid.UUID, version: int, actor: Actor, now: datetime
) -> JobOut:
    """Marks the job deleted and keeps it, so its deal never comes back as a new job. A job
    someone else changed since (an old `version`) isn't deleted: the person sees the change
    first."""
    job = await _locked(session, job_id, version)
    job.deleted_at = now
    job.deleted_by = actor.user_id
    change_store.add(session, job.id, "deleted", before=None, after=None, by=actor.user_id, at=now)
    _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def restore_job(
    session: AsyncSession, job_id: uuid.UUID, actor: Actor, now: datetime
) -> JobOut:
    """Brings a deleted job back. One that isn't deleted is given back as it is. It takes no
    version (see the module text): nothing else can change a deleted job."""
    job = await job_store.lock(session, job_id)
    if job is None:
        raise job_not_found()
    if job.deleted_at is not None:
        job.deleted_at = None
        job.deleted_by = None
        change_store.add(
            session, job.id, "restored", before=None, after=None, by=actor.user_id, at=now
        )
        _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def add_variation(
    session: AsyncSession, job_id: uuid.UUID, body: VariationIn, actor: Actor, now: datetime
) -> JobOut:
    """A new variation, waiting for the client."""
    today = today_of(now)
    sent_on = body.sent_on or today
    if sent_on > today:
        raise field_problem(("sent_on", FUTURE_WORDS))
    job = await _locked(session, job_id, body.version)
    session.add(
        Variation(
            job_id=job_id,
            description=body.description,
            amount_cents=body.amount_cents,
            sent_on=sent_on,
            status="waiting",
            created_by=actor.user_id,
            created_at=now,
            updated_at=now,
        )
    )
    _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def _locked_variation(
    session: AsyncSession, job_id: uuid.UUID, variation_id: uuid.UUID, version: int
) -> tuple[Job, Variation]:
    """The live job and its variation, both held for this change. The job first, as every other
    change to a job holds it first."""
    job = await _locked(session, job_id, version)
    variation = await variation_store.lock(session, job_id, variation_id)
    if variation is None:
        raise variation_not_found()
    return job, variation


async def edit_variation(
    session: AsyncSession,
    job_id: uuid.UUID,
    variation_id: uuid.UUID,
    body: VariationEdit,
    now: datetime,
) -> JobOut:
    """Changes a variation's words, amount or sent day: only the fields sent."""
    today = today_of(now)
    sent = body.model_fields_set - {"version"}
    empty = [name for name in sent if getattr(body, name) is None]
    if empty:
        raise field_problem(*((name, EMPTY_WORDS) for name in sorted(empty)))
    job, variation = await _locked_variation(session, job_id, variation_id, body.version)
    if body.sent_on is not None:
        if body.sent_on > today:
            raise field_problem(("sent_on", FUTURE_WORDS))
        if variation.decided_on is not None and body.sent_on > variation.decided_on:
            raise field_problem(("sent_on", DECIDED_WORDS))
    changed = False
    for name in sorted(sent):
        value = getattr(body, name)
        if value != getattr(variation, name):
            setattr(variation, name, value)
            changed = True
    if changed:  # the same values again change nothing: no new version
        variation.updated_at = now
        _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)


async def decide_variation(
    session: AsyncSession,
    job_id: uuid.UUID,
    variation_id: uuid.UUID,
    body: VariationDecisionIn,
    now: datetime,
) -> JobOut:
    """Approved or declined, with the day; or back to waiting, with none."""
    today = today_of(now)
    if body.status == "waiting" and body.decided_on is not None:
        raise field_problem(("decided_on", WAITING_WORDS))
    if body.decided_on is not None and body.decided_on > today:
        raise field_problem(("decided_on", FUTURE_WORDS))
    job, variation = await _locked_variation(session, job_id, variation_id, body.version)
    if body.status == "waiting":
        decided = None
    else:
        decided = body.decided_on or today
        if decided < variation.sent_on:
            raise field_problem(("decided_on", DECIDED_WORDS))
    if (variation.status, variation.decided_on) != (body.status, decided):
        variation.status = body.status
        variation.decided_on = decided
        variation.updated_at = now
        _touch(job, now)
    await session.commit()
    return await _fresh(session, job_id, now)
