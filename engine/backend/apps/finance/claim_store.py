"""`finance.claims`: every read and write of the claims table (PLAN-V35 T2-2).

**Each step is one guarded statement.** Approve, undo, send back, mark paid, withdraw and edit are
each one `UPDATE ... WHERE status = ... RETURNING id`: the database checks the claim's step in the
same statement that changes it. So two approvers who click at once never both act: the second
statement finds nothing to change, and the service tells that person why (`states`). An
approver's own claims are left out by the same statement (`person_id <> :by`), never only by a
check before it.

**An approver decides what they read.** `updated_at` is the claim's change mark: every write
here moves it forward (`_moved`), and a receipt change goes through `edit`, so it moves then too.
An approver's step names each claim with the mark they last read (`Seen`), and the same guarded
statement compares it: a claim its person changed since is left as it was.

Every read leaves deleted claims out (`deleted_at IS NULL`). A claim is read with its receipt's
details (type, size, when), never the file: the file's column is loaded only by
`receipt_store.file`.

The caller commits.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final

from sqlalchemy import (
    ColumnElement,
    DateTime,
    Select,
    and_,
    case,
    exists,
    func,
    literal,
    or_,
    select,
    text,
    tuple_,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.finance.tables import Claim, Receipt
from core.auth.models import User
from core.claim_flags import MELBOURNE, OPEN_STATUSES, WAIT_DAYS, melbourne_day, waiting_before

EDITABLE_STATUSES: Final = ("sent", "sent_back")  # its person may still change or withdraw it
# A claim in one of these steps is still asked for: the same send again makes no second claim.
LIVE_STATUSES: Final = ("sent", "approved", "paid")
# A Postgres advisory lock key, in the two-key form with hashtext(the person's id): one person's
# sends take turns (the keys in use are listed in core/prefs/service.py).
SEND_LOCK: Final = 7_244_711
MARK_STEP: Final = timedelta(microseconds=1)  # the least a claim's change mark moves
# A claim's id with the change mark (`updated_at`) an approver last read for it.
type Seen = tuple[uuid.UUID, datetime]
PAY_RUN_MAX: Final = 5000  # the most lines one pay run file holds
PEOPLE_MAX: Final = 200


@dataclass(frozen=True)
class Row:
    """A claim with its receipt's details (None: no receipt). The file is never loaded."""

    claim: Claim
    receipt: Receipt | None


@dataclass(frozen=True)
class Filters:
    """The approver's list's filters. Each one left empty filters nothing."""

    statuses: tuple[str, ...] = ()
    person_id: uuid.UUID | None = None
    flag: str | None = None  # no_receipt, over_limit, waiting, or any (one of the three)
    category: str | None = None
    month: str | None = None  # the day of the spend, as YYYY-MM
    paid_month: str | None = None  # the pay date, as YYYY-MM
    paid_days: int | None = None  # the pay date is in the last N Melbourne days, today included
    age: str | None = None  # Melbourne days since it was sent: 0-2, 3-7 or 8+
    newest_first: bool = False


@dataclass(frozen=True)
class State:
    """Where a claim stands, to say why a step left it as it was."""

    status: str
    person_id: uuid.UUID
    spent_on: date
    sent_at: datetime
    updated_at: datetime  # its change mark


@dataclass(frozen=True)
class PayLine:
    """One approved claim in the pay run."""

    person_id: uuid.UUID
    person: str
    spent_on: date
    category: str
    amount_cents: int
    gst_cents: int
    job_label: str | None


NOT_DELETED: Final = Claim.deleted_at.is_(None)
# Its own name for the receipts table: the lists join that table too, and the two must not mix.
_ANY_RECEIPT: Final = aliased(Receipt)
HAS_RECEIPT: Final = exists(select(_ANY_RECEIPT.id).where(_ANY_RECEIPT.claim_id == Claim.id))


def month_days(month: str) -> tuple[date, date]:
    """The first day of a month written YYYY-MM, and the first day of the next."""
    year, number = int(month[:4]), int(month[5:7])
    following = date(year + 1, 1, 1) if number == 12 else date(year, number + 1, 1)
    return date(year, number, 1), following


def day_after(day: date) -> datetime:
    """Midnight in Melbourne at the end of this day: a claim sent before it was sent on this
    Melbourne day or an earlier one."""
    following = day + timedelta(days=1)
    return datetime(following.year, following.month, following.day, tzinfo=MELBOURNE)


def is_waiting(now: datetime) -> ColumnElement[bool]:
    """Not paid yet, and sent 8 or more Melbourne days ago: the same rule as `core.claim_flags`."""
    return and_(Claim.status.in_(OPEN_STATUSES), Claim.sent_at < waiting_before(now, WAIT_DAYS))


def flag_is(flag: str, *, now: datetime, limit_cents: int) -> ColumnElement[bool]:
    """A flag as the database counts it."""
    rules: dict[str, ColumnElement[bool]] = {
        "no_receipt": ~HAS_RECEIPT,
        "over_limit": Claim.amount_cents > limit_cents,
        "waiting": is_waiting(now),
    }
    return or_(*rules.values()) if flag == "any" else rules[flag]


def age_is(age: str, now: datetime) -> ColumnElement[bool]:
    """Sent 0 to 2, 3 to 7, or 8 and more Melbourne days ago."""
    three, eight = waiting_before(now, 3), waiting_before(now, WAIT_DAYS)
    if age == "0-2":
        return Claim.sent_at >= three
    if age == "3-7":
        return and_(Claim.sent_at < three, Claim.sent_at >= eight)
    return Claim.sent_at < eight


def conditions(filters: Filters, *, now: datetime, limit_cents: int) -> list[ColumnElement[bool]]:
    found: list[ColumnElement[bool]] = [NOT_DELETED]
    if filters.statuses:
        found.append(Claim.status.in_(filters.statuses))
    if filters.person_id is not None:
        found.append(Claim.person_id == filters.person_id)
    if filters.flag:
        found.append(flag_is(filters.flag, now=now, limit_cents=limit_cents))
    if filters.category:
        found.append(Claim.category == filters.category)
    if filters.month:
        first, following = month_days(filters.month)
        found.append(and_(Claim.spent_on >= first, Claim.spent_on < following))
    if filters.paid_month:
        first, following = month_days(filters.paid_month)
        found.append(and_(Claim.paid_on >= first, Claim.paid_on < following))
    if filters.paid_days:
        first = melbourne_day(now) - timedelta(days=filters.paid_days - 1)
        found.append(and_(Claim.paid_on >= first, Claim.paid_on <= melbourne_day(now)))
    if filters.age:
        found.append(age_is(filters.age, now))
    return found


# The whole list ("Claims to approve" with no step picked) starts with what waits for someone:
# to approve, then to pay, then for its person to fix. What is finished comes after, so a paid
# claim from weeks ago is never the first row (TBC with Al-khair).
STEP_ORDER: Final = ("sent", "approved", "sent_back")


def _order(filters: Filters) -> tuple[ColumnElement[Any], ...]:
    """The list's order: the longest wait first, or the newest. With no step picked, the longest
    wait first goes step by step (`STEP_ORDER`); a picked step, and the newest first, are by the
    time alone."""
    if filters.newest_first:
        return (Claim.sent_at.desc(), Claim.id.desc())
    by_wait = (Claim.sent_at.asc(), Claim.id.asc())
    if filters.statuses:
        return by_wait
    step = case(
        {name: place for place, name in enumerate(STEP_ORDER)},
        value=Claim.status,
        else_=len(STEP_ORDER),
    )
    return (step.asc(), *by_wait)


def _with_receipt() -> Select[Claim, Receipt]:
    # populate_existing: a claim read again after a step shows the step, not what was held.
    return (
        select(Claim, Receipt)
        .outerjoin(Receipt, Receipt.claim_id == Claim.id)
        .execution_options(populate_existing=True)
    )


def _rows(found: Any) -> list[Row]:
    return [Row(claim=claim, receipt=receipt) for claim, receipt in found]


# --- Reads ---------------------------------------------------------------------------------------


async def find(session: AsyncSession, claim_id: uuid.UUID, *, lock: bool = False) -> Row | None:
    """One claim. With `lock`, its row is held until the transaction ends, so its receipt can't
    change under a step and a step can't land under a receipt change."""
    if lock:
        held = await session.scalar(
            select(Claim.id).where(Claim.id == claim_id, NOT_DELETED).with_for_update()
        )
        if held is None:
            return None
    found = await session.execute(_with_receipt().where(Claim.id == claim_id, NOT_DELETED))
    rows = _rows(found)
    return rows[0] if rows else None


async def by_ids(session: AsyncSession, ids: Sequence[uuid.UUID]) -> list[Row]:
    """These claims, in the order asked."""
    if not ids:
        return []
    found = await session.execute(_with_receipt().where(Claim.id.in_(ids), NOT_DELETED))
    rows = {row.claim.id: row for row in _rows(found)}
    return [rows[claim_id] for claim_id in ids if claim_id in rows]


async def mine(
    session: AsyncSession,
    person_id: uuid.UUID,
    *,
    status: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Row], int]:
    """One person's own claims, the newest sent first, and how many there are in all."""
    where = [Claim.person_id == person_id, NOT_DELETED]
    if status:
        where.append(Claim.status == status)
    total = await session.scalar(select(func.count()).select_from(Claim).where(*where))
    found = await session.execute(
        _with_receipt()
        .where(*where)
        .order_by(Claim.sent_at.desc(), Claim.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return _rows(found), int(total or 0)


async def listed(
    session: AsyncSession,
    filters: Filters,
    *,
    now: datetime,
    limit_cents: int,
    limit: int,
    offset: int,
) -> tuple[list[Row], int, int]:
    """A page of everyone's claims for an approver, the longest wait first (or the newest), with
    how many match in all and what they add up to in cents. With no step picked and the longest
    wait first, the steps that wait for someone lead (`STEP_ORDER`)."""
    where = conditions(filters, now=now, limit_cents=limit_cents)
    counted = await session.execute(
        select(func.count(), func.coalesce(func.sum(Claim.amount_cents), 0))
        .select_from(Claim)
        .where(*where)
    )
    total, cents = counted.one()
    found = await session.execute(
        _with_receipt().where(*where).order_by(*_order(filters)).limit(limit).offset(offset)
    )
    return _rows(found), int(total), int(cents)


async def states(session: AsyncSession, ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, State]:
    """Where each of these claims stands now. One that isn't there is left out."""
    if not ids:
        return {}
    found = await session.execute(
        select(
            Claim.id,
            Claim.status,
            Claim.person_id,
            Claim.spent_on,
            Claim.sent_at,
            Claim.updated_at,
        ).where(Claim.id.in_(ids), NOT_DELETED)
    )
    return {
        row.id: State(
            status=row.status,
            person_id=row.person_id,
            spent_on=row.spent_on,
            sent_at=row.sent_at,
            updated_at=row.updated_at,
        )
        for row in found
    }


async def claimants(session: AsyncSession) -> list[tuple[uuid.UUID, str]]:
    """Everyone who has a claim, by name, for the person filter."""
    has_claim = exists(select(Claim.id).where(Claim.person_id == User.id, NOT_DELETED))
    found = await session.execute(
        select(User.id, User.name).where(has_claim).order_by(User.name, User.id).limit(PEOPLE_MAX)
    )
    return [(row.id, row.name) for row in found]


async def names(session: AsyncSession, ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, str]:
    """The names of these accounts: never an email address."""
    wanted = set(ids)
    if not wanted:
        return {}
    found = await session.execute(select(User.id, User.name).where(User.id.in_(wanted)))
    return {row.id: row.name for row in found}


async def pay_lines(session: AsyncSession) -> list[PayLine]:
    """Every approved claim that isn't paid yet, by person and then by day: the pay run. One
    more than `PAY_RUN_MAX` at most, so the caller can say the file was cut."""
    found = await session.execute(
        select(
            Claim.person_id,
            User.name,
            Claim.spent_on,
            Claim.category,
            Claim.amount_cents,
            Claim.gst_cents,
            Claim.job_label,
        )
        .join(User, User.id == Claim.person_id)
        .where(Claim.status == "approved", NOT_DELETED)
        .order_by(User.name, Claim.person_id, Claim.spent_on, Claim.id)
        .limit(PAY_RUN_MAX + 1)
    )
    return [
        PayLine(
            person_id=row.person_id,
            person=row.name,
            spent_on=row.spent_on,
            category=row.category,
            amount_cents=row.amount_cents,
            gst_cents=row.gst_cents,
            job_label=row.job_label,
        )
        for row in found
    ]


async def to_approve(
    session: AsyncSession, *, not_by: uuid.UUID | None
) -> tuple[int, datetime | None]:
    """How many claims wait for this approver, and when the oldest was sent. The approver's own
    claims are left out: they can never approve them. The one count behind Today's "claims to
    approve" and Home's Finance card, so the two always agree. `not_by` is None while sign-in is
    off: nobody is "me", so every Sent claim counts."""
    where = [Claim.status == "sent", NOT_DELETED]
    if not_by is not None:
        where.append(Claim.person_id != not_by)
    found = await session.execute(select(func.count(), func.min(Claim.sent_at)).where(*where))
    count, oldest = found.one()
    return int(count), oldest


async def sent_back_to(session: AsyncSession, person_id: uuid.UUID, *, limit: int) -> list[Claim]:
    """A person's claims that were sent back and wait for a fix, the oldest decision first."""
    found = await session.scalars(
        select(Claim)
        .where(Claim.person_id == person_id, Claim.status == "sent_back", NOT_DELETED)
        .order_by(Claim.decided_at, Claim.id)
        .limit(limit)
    )
    return list(found)


# --- Writes --------------------------------------------------------------------------------------


async def one_send_at_a_time(session: AsyncSession, person_id: uuid.UUID) -> None:
    """This person's sends take turns until the transaction ends, so two identical posts that
    arrive together can't both find no first claim."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(CAST(:space AS integer), hashtext(:key))"),
        {"space": SEND_LOCK, "key": str(person_id)},
    )


async def same_send(
    session: AsyncSession, claim: Claim, sha256: str, *, since: datetime
) -> uuid.UUID | None:
    """The claim this person made since `since` that `claim` (not saved yet) would repeat: the
    same receipt file (by its SHA-256), day, amount, GST, words, category, client job and note,
    and still Sent, Approved or Paid. The first one, or None. A withdrawn or sent-back claim
    doesn't count: sending it anew is then what the person means."""
    found = await session.scalar(
        select(Claim.id)
        .join(Receipt, Receipt.claim_id == Claim.id)
        .where(
            Claim.person_id == claim.person_id,
            Claim.created_at >= since,
            Claim.status.in_(LIVE_STATUSES),
            NOT_DELETED,
            Receipt.sha256 == sha256,
            Claim.spent_on == claim.spent_on,
            Claim.amount_cents == claim.amount_cents,
            Claim.gst_cents == claim.gst_cents,
            Claim.what_for == claim.what_for,
            Claim.category == claim.category,
            Claim.job_kind == claim.job_kind,
            Claim.job_id.is_not_distinct_from(claim.job_id),
            Claim.note.is_not_distinct_from(claim.note),
        )
        .order_by(Claim.created_at, Claim.id)
        .limit(1)
    )
    return found


async def add(session: AsyncSession, claim: Claim) -> Claim:
    session.add(claim)
    await session.flush()
    return claim


def _moved(now: datetime) -> ColumnElement[datetime]:
    """A claim's next change mark: now, and always after the mark it had. So two changes never
    share a mark, even inside one moment or when a server's clock steps back."""
    return func.greatest(literal(now, DateTime(timezone=True)), Claim.updated_at + MARK_STEP)


def _as_read(seen: Sequence[Seen]) -> ColumnElement[bool]:
    """These claims, each only while its change mark is still the one that was read."""
    return tuple_(Claim.id, Claim.updated_at).in_(list(seen))


async def _step(
    session: AsyncSession,
    where: Sequence[ColumnElement[bool]],
    values: dict[str, Any],
    *,
    now: datetime,
) -> list[uuid.UUID]:
    """One guarded step: the claims that were in the right step change, their change mark moves,
    and their ids come back."""
    found = await session.execute(
        update(Claim)
        .where(NOT_DELETED, *where)
        .values(**values, updated_at=_moved(now))
        .returning(Claim.id)
        .execution_options(synchronize_session=False)
    )
    return list(found.scalars())


async def approve(
    session: AsyncSession, seen: Sequence[Seen], *, by: uuid.UUID, now: datetime
) -> list[uuid.UUID]:
    """Sent claims of other people become Approved, each only as it was read. Gives the ones
    that changed."""
    if not seen:
        return []
    return await _step(
        session,
        [_as_read(seen), Claim.status == "sent", Claim.person_id != by],
        {"status": "approved", "decided_by": by, "decided_at": now},
        now=now,
    )


async def undo_approve(
    session: AsyncSession, seen: Sequence[Seen], *, by: uuid.UUID, now: datetime
) -> list[uuid.UUID]:
    """Approved claims that aren't paid go back to Sent, as they were: the time they were sent
    stays, so the wait is still counted from it. Each only as it was read."""
    if not seen:
        return []
    return await _step(
        session,
        [_as_read(seen), Claim.status == "approved", Claim.person_id != by],
        {"status": "sent", "decided_by": None, "decided_at": None},
        now=now,
    )


async def send_back(
    session: AsyncSession, seen: Seen, *, by: uuid.UUID, note: str, now: datetime
) -> bool:
    """A Sent claim of someone else goes back to its person with what needs fixing, only as it
    was read."""
    changed = await _step(
        session,
        [_as_read([seen]), Claim.status == "sent", Claim.person_id != by],
        {"status": "sent_back", "decided_by": by, "decided_at": now, "send_back_note": note},
        now=now,
    )
    return bool(changed)


async def pay(
    session: AsyncSession,
    seen: Sequence[Seen],
    *,
    by: uuid.UUID,
    paid_on: date,
    now: datetime,
) -> list[uuid.UUID]:
    """Approved claims of other people become Paid on `paid_on`, each only as it was read. A
    claim whose day of the spend is after the pay date is left: nothing is paid back before it
    was spent. So is one that was last sent after the pay date, by Melbourne's days: nothing is
    paid back before it was asked for, and "days to repay" never counts a pay date before the
    send."""
    if not seen:
        return []
    return await _step(
        session,
        [
            _as_read(seen),
            Claim.status == "approved",
            Claim.person_id != by,
            Claim.spent_on <= paid_on,
            Claim.sent_at < day_after(paid_on),
        ],
        {"status": "paid", "paid_on": paid_on, "paid_by": by, "paid_at": now},
        now=now,
    )


async def withdraw(
    session: AsyncSession, claim_id: uuid.UUID, *, person_id: uuid.UUID, now: datetime
) -> bool:
    """Its own person takes a claim back while it is Sent or Sent back."""
    changed = await _step(
        session,
        [
            Claim.id == claim_id,
            Claim.person_id == person_id,
            Claim.status.in_(EDITABLE_STATUSES),
        ],
        {"status": "withdrawn"},
        now=now,
    )
    return bool(changed)


async def edit(
    session: AsyncSession,
    claim_id: uuid.UUID,
    *,
    person_id: uuid.UUID,
    values: dict[str, Any],
    now: datetime,
) -> bool:
    """Its own person changes a claim while it is Sent or Sent back. A claim that was sent back
    is sent again by the same statement: it is Sent from now, and the decision goes (the note of
    what needed fixing stays). A Sent claim keeps the time it was sent. `values` may be empty: a
    receipt that was added, swapped or taken away comes through here too, so the claim's change
    mark moves, and a sent-back claim is sent again."""
    changed = await _step(
        session,
        [
            Claim.id == claim_id,
            Claim.person_id == person_id,
            Claim.status.in_(EDITABLE_STATUSES),
        ],
        {
            **values,
            "status": "sent",
            "sent_at": case((Claim.status == "sent_back", now), else_=Claim.sent_at),
            "decided_by": None,
            "decided_at": None,
        },
        now=now,
    )
    return bool(changed)
