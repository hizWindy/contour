"""Claims: the rules (PLAN-V35 T2-2, choices 12 to 19). No Claude, and no HubSpot request.

**Who may do what.**

- Anyone signed in, a Viewer too, sends a claim and sees their own. They change, withdraw and
  swap the receipt of their own claim while it is Sent or Sent back. Changing a claim that was
  sent back sends it again.
- A claim and its receipt open to its own person and to the approvers (the `finance.approve`
  tick), nobody else. Someone else gets the same 403 whether the claim exists or not, so a guess
  at an id learns nothing.
- An approver approves, undoes an approval, sends back with a note and marks paid. **Never their
  own claim**: one claim answers 403, and in a batch their own claims are left with the reason
  and the rest is done. A Viewer with the tick looks but can't decide (the routes' guard).
- A claim belongs to an account. While sign-in is off there is no "me", so a write answers 409
  `no_account`; the lists still open.

**The steps.** Sent, then Approved, then Paid. Or Sent back (with a note), which its person fixes
and so sends again. Or Withdrawn by its person. Undo takes an Approved claim back to Sent, only
while it isn't paid. Each step is one guarded statement (`claim_store.py`), so a second click, or
a second approver, changes nothing and reads why in plain words.

**An approver decides what they read.** Every answer carries the claim's change mark
(`updated_at`), which moves with every change to the claim or its receipt. Approve, undo, send
back and mark paid each take the mark the approver last read, and the guarded statement compares
it. So a claim its person changed after the approver opened it (a new amount, the receipt taken
away) is left as it was, with the reason `changed`, and the approver looks again.

**The pay date** is today in Melbourne unless one is given. It is never after today, never
before a claim's own day of the spend, and never before the Melbourne day the claim was last
sent: nothing is paid back before it was spent or asked for (TBC). So "days to repay" (the last
send to the pay date) never counts a pay date from before the send.

**Words a person typed** (what it was for, the note, the send-back note) are kept with any email
address, key or passcode hidden: Finance stores no contact details. Numbers stay, because an
invoice number matters.

**The same send twice makes one claim.** The website sends a claim once. A second, identical
post from the same person inside 10 minutes (the same receipt file, day, amount, GST, words,
category, client job and note, while the first is still Sent, Approved or Paid) answers with the
first claim and makes nothing. Only a claim with a receipt is matched: the file's SHA-256 is the
proof that it is the same one. One person's sends take turns, so two posts at once can't both
get through.

Every function commits its own work.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import category_store, claim_store, jobs, receipt_store
from apps.finance.claim_store import EDITABLE_STATUSES, Filters, Row, Seen, State
from apps.finance.files import MAX_BYTES, Upload
from apps.finance.schemas import (
    AMOUNT_MAX,
    NO_CLIENT,
    STATUS_WORDS,
    ApproverClaimsOut,
    BatchOut,
    CategoryOut,
    ClaimAction,
    ClaimFormOut,
    ClaimJobOut,
    ClaimOut,
    ClaimPatch,
    ClaimSeenIn,
    ClaimsOut,
    PersonRef,
    ReceiptOut,
    SkippedOut,
    SkipReason,
    to_cents,
    to_dollars,
    usual_gst,
)
from apps.finance.tables import LIMITS, RECEIPT_TYPES, Category, Claim
from core.api.errors import Problem
from core.apps import AppSpec
from core.claim_flags import (
    OPEN_STATUSES,
    days_waited,
    flags_of,
    limit_cents,
    melbourne_day,
    words,
)
from core.config import Settings
from core.data.masking import hide_contacts

RECEIPT_URL: Final = "/api/v1/finance/claims/{id}/receipt"
FIX_TITLE: Final = "Some fields need a fix"
GONE: Final = "Someone who has left"  # an account that is gone: a claim keeps its row
SAME_SEND: Final = timedelta(minutes=10)  # an identical send this soon is the first one again


@dataclass(frozen=True)
class Sent:
    """What a send gave: the claim, and whether it is the claim an identical send made a moment
    ago (`again`), so nothing new was made."""

    claim: ClaimOut
    again: bool = False


@dataclass(frozen=True)
class Asker:
    """Who asks. `user_id` is None while sign-in is off. `approver`: they have the Approve
    claims tick, so they may read every claim. `viewer`: they look but never decide."""

    user_id: uuid.UUID | None
    approver: bool
    viewer: bool = False

    @property
    def can_decide(self) -> bool:
        return self.approver and self.user_id is not None and not self.viewer


# --- The plain refusals ----------------------------------------------------------------------


def no_account() -> Problem:
    return Problem(
        409,
        "Sign in first",
        "A claim belongs to a person, so this needs sign-in to be on.",
        code="no_account",
    )


def not_yours() -> Problem:
    """The same answer for a claim that isn't there and one that is someone else's."""
    return Problem(403, "Not open to you", "This claim isn't open to you.", code="claim_not_yours")


def only_its_person() -> Problem:
    return Problem(
        403,
        "Not your claim",
        "Only the person who sent a claim can change or withdraw it. You can send it back.",
        code="claim_not_yours",
    )


def not_found() -> Problem:
    return Problem(
        404, "Claim not found", "That claim isn't there any more.", code="claim_not_found"
    )


def no_receipt() -> Problem:
    return Problem(404, "No receipt", "This claim has no receipt.", code="receipt_not_found")


def own_claim() -> Problem:
    return Problem(
        403,
        "That's your own claim",
        "You can't approve, send back or mark paid your own claim. Another approver has to.",
        code="own_claim",
    )


def view_only() -> Problem:
    return Problem(
        403, "View only", "Viewers can look but not change things.", code="viewer_read_only"
    )


def field_problem(field: str, message: str, code: str = "claim_invalid") -> Problem:
    return Problem(
        422, FIX_TITLE, message, code=code, errors=[{"field": f"body.{field}", "message": message}]
    )


# Why a step left a claim as it was.
REASONS: Final[dict[SkipReason, str]] = {
    "own_claim": "It is your own claim. Another approver has to do this.",
    "not_found": "It isn't there any more.",
    "already_approved": "It was approved already.",
    "already_paid": "It was paid already.",
    "already_sent_back": "It was sent back already.",
    "withdrawn": "Its person withdrew it.",
    "not_approved": "It isn't approved.",
    "pay_date_before_claim": "The pay date is before the day of the spend.",
    "pay_date_before_sent": "The pay date is before the day the claim was sent.",
    "changed": "It changed since it was last read. Open it again.",
}
# What its own person reads when their claim can't change any more.
LOCKED: Final = {
    "approved": (
        "already_approved",
        "It was approved already, so it can't change. Ask an approver.",
    ),
    "paid": ("already_paid", "It was paid already, so it can't change."),
    "withdrawn": ("withdrawn", "It was withdrawn already."),
}


def locked(status: str) -> Problem:
    code, detail = LOCKED.get(status, ("changed", REASONS["changed"]))
    return Problem(409, "This claim can't change now", detail, code=code)


def why_not(
    action: str,
    state: State | None,
    *,
    by: uuid.UUID,
    seen: datetime,
    paid_on: date | None = None,
) -> SkipReason:
    """Why an approver's step left this claim as it was. `seen` is the change mark the approver
    read; `paid_on` is the pay date that was asked, for mark paid."""
    if state is None:
        return "not_found"
    if state.person_id == by:
        return "own_claim"
    status = state.status
    if status == "withdrawn":
        return "withdrawn"
    if status == "paid":
        return "already_paid"
    if status == "sent_back":
        return "already_sent_back"
    if status == "approved" and action in ("approve", "send_back"):
        return "already_approved"
    if status == "sent" and action in ("pay", "undo"):
        return "not_approved"
    # It is in the right step, and it isn't the approver's own.
    if state.updated_at != seen:
        return "changed"  # it isn't as the approver read it
    if action == "pay" and paid_on is not None:
        if paid_on < state.spent_on:
            return "pay_date_before_claim"
        if paid_on < melbourne_day(state.sent_at):
            return "pay_date_before_sent"
    return "changed"  # someone's step landed between the two statements


def step_problem(reason: SkipReason) -> Problem:
    """One claim's refusal, by why."""
    if reason == "not_found":
        return not_found()
    if reason == "own_claim":
        return own_claim()
    return Problem(409, "Nothing was changed", REASONS[reason], code=reason)


# --- Reading -------------------------------------------------------------------------------------


def _decider(asker: Asker) -> uuid.UUID:
    """The approver's account, or the plain refusal."""
    if asker.user_id is None:
        raise no_account()
    if asker.viewer:
        raise view_only()
    return asker.user_id


def _me(asker: Asker) -> uuid.UUID:
    if asker.user_id is None:
        raise no_account()
    return asker.user_id


def _seen(row: Row | None, asker: Asker) -> Row:
    """The claim, for its own person or an approver. Anyone else reads the same 403 whether it
    exists or not."""
    if row is not None and (asker.approver or row.claim.person_id == asker.user_id):
        return row
    raise not_found() if asker.approver else not_yours()


def _own(row: Row | None, asker: Asker) -> Row:
    """The claim, for its own person only."""
    if row is None:
        raise not_found() if asker.approver else not_yours()
    if asker.user_id is None or row.claim.person_id != asker.user_id:
        raise only_its_person() if asker.approver else not_yours()
    return row


def _category(found: Category | None, key: str) -> CategoryOut:
    if found is None:  # the foreign key keeps this from happening
        return CategoryOut(key=key, name=key, active=False)
    return CategoryOut(key=found.key, name=found.name, active=found.active)


def _actions(claim: Claim, asker: Asker) -> list[ClaimAction]:
    mine = asker.user_id is not None and claim.person_id == asker.user_id
    if mine:
        return ["edit", "withdraw"] if claim.status in EDITABLE_STATUSES else []
    if not asker.can_decide:
        return []
    if claim.status == "sent":
        return ["approve", "send_back"]
    if claim.status == "approved":
        return ["undo_approve", "mark_paid"]
    return []


def _out(
    row: Row,
    *,
    asker: Asker,
    people: dict[uuid.UUID, str],
    categories: dict[str, Category],
    limit: int,
    now: datetime,
) -> ClaimOut:
    claim, receipt = row.claim, row.receipt

    def person(user_id: uuid.UUID | None) -> PersonRef | None:
        return None if user_id is None else PersonRef(id=user_id, name=people.get(user_id, GONE))

    flags = flags_of(
        status=claim.status,
        amount_cents=claim.amount_cents,
        has_receipt=receipt is not None,
        sent_at=claim.sent_at,
        now=now,
        limit=limit,
    )
    return ClaimOut(
        id=claim.id,
        person=PersonRef(id=claim.person_id, name=people.get(claim.person_id, GONE)),
        mine=asker.user_id is not None and claim.person_id == asker.user_id,
        spent_on=claim.spent_on,
        what_for=claim.what_for,
        category=_category(categories.get(claim.category), claim.category),
        job=ClaimJobOut(
            kind=claim.job_kind,
            id=claim.job_id,
            label=claim.job_label or NO_CLIENT,
        ),
        amount=to_dollars(claim.amount_cents),
        gst=to_dollars(claim.gst_cents),
        note=claim.note,
        status=claim.status,
        status_word=STATUS_WORDS[claim.status],
        sent_at=claim.sent_at,
        updated_at=claim.updated_at,
        days_waiting=(days_waited(claim.sent_at, now) if claim.status in OPEN_STATUSES else None),
        decided_by=person(claim.decided_by),
        decided_at=claim.decided_at,
        send_back_note=claim.send_back_note,
        paid_on=claim.paid_on,
        paid_by=person(claim.paid_by),
        receipt=(
            None
            if receipt is None
            else ReceiptOut(
                content_type=receipt.content_type,
                size_bytes=receipt.size_bytes,
                added_at=receipt.created_at,
                url=RECEIPT_URL.format(id=claim.id),
            )
        ),
        flags=list(flags),
        flag_words=words(flags),
        actions=_actions(claim, asker),
    )


async def outs(
    session: AsyncSession, rows: Sequence[Row], *, asker: Asker, settings: Settings, now: datetime
) -> list[ClaimOut]:
    """The claims as the API sends them, with each person's name and each category's."""
    ids = {
        user_id
        for row in rows
        for user_id in (row.claim.person_id, row.claim.decided_by, row.claim.paid_by)
        if user_id is not None
    }
    people = await claim_store.names(session, list(ids))
    categories = {item.key: item for item in await category_store.listed(session)}
    limit = limit_cents(settings.claim_limit_aud)
    return [
        _out(row, asker=asker, people=people, categories=categories, limit=limit, now=now)
        for row in rows
    ]


async def _one(
    session: AsyncSession, claim_id: uuid.UUID, *, asker: Asker, settings: Settings, now: datetime
) -> ClaimOut:
    row = await claim_store.find(session, claim_id)
    if row is None:
        raise not_found()
    (out,) = await outs(session, [row], asker=asker, settings=settings, now=now)
    return out


async def form(session: AsyncSession, *, asker: Asker, settings: Settings) -> ClaimFormOut:
    """What the New claim sheet needs before it opens."""
    categories = await category_store.listed(session, only_active=True)
    return ClaimFormOut(
        categories=[_category(item, item.key) for item in categories],
        claim_limit=settings.claim_limit_aud.quantize(Decimal("0.01")),
        file_max_bytes=MAX_BYTES,
        file_types=list(RECEIPT_TYPES),
        amount_max=AMOUNT_MAX,
        can_send=asker.user_id is not None,
        can_approve=asker.approver,
    )


async def my_claims(
    session: AsyncSession,
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
    status: str | None,
    limit: int,
    offset: int,
) -> ClaimsOut:
    """My own claims, the newest first. Nobody is "me" while sign-in is off: an empty list."""
    if asker.user_id is None:
        return ClaimsOut(items=[], total=0, limit=limit, offset=offset)
    rows, total = await claim_store.mine(
        session, asker.user_id, status=status, limit=limit, offset=offset
    )
    items = await outs(session, rows, asker=asker, settings=settings, now=now)
    return ClaimsOut(items=items, total=total, limit=limit, offset=offset)


async def read(
    session: AsyncSession, claim_id: uuid.UUID, *, asker: Asker, settings: Settings, now: datetime
) -> ClaimOut:
    """One claim, for its own person or an approver."""
    row = _seen(await claim_store.find(session, claim_id), asker)
    (out,) = await outs(session, [row], asker=asker, settings=settings, now=now)
    return out


async def receipt_file(
    session: AsyncSession, claim_id: uuid.UUID, *, asker: Asker
) -> tuple[receipt_store.File, date]:
    """A claim's receipt, the file, for its own person or an approver, with the claim's day (for
    the file's name)."""
    row = _seen(await claim_store.find(session, claim_id), asker)
    if row.receipt is None:
        raise no_receipt()
    found = await receipt_store.file(session, claim_id)
    if found is None:
        raise no_receipt()
    return found, row.claim.spent_on


async def approver_list(
    session: AsyncSession,
    filters: Filters,
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
    limit: int,
    offset: int,
) -> ApproverClaimsOut:
    """Everyone's claims for an approver, the longest wait first, with the filters' totals."""
    cents_limit = limit_cents(settings.claim_limit_aud)
    rows, total, cents = await claim_store.listed(
        session, filters, now=now, limit_cents=cents_limit, limit=limit, offset=offset
    )
    people = await claim_store.claimants(session)
    waiting, _ = await claim_store.to_approve(session, not_by=asker.user_id)
    return ApproverClaimsOut(
        items=await outs(session, rows, asker=asker, settings=settings, now=now),
        total=total,
        amount_total=to_dollars(cents),
        limit=limit,
        offset=offset,
        people=[PersonRef(id=user_id, name=name) for user_id, name in people],
        claim_limit=settings.claim_limit_aud.quantize(Decimal("0.01")),
        to_approve=waiting,
        can_decide=asker.can_decide,
    )


# --- A claim's own person ------------------------------------------------------------------------


def clean_text(value: str, limit: int) -> str:
    """Words a person typed, trimmed, with any email address, key or passcode hidden."""
    return hide_contacts(value.strip(), numbers=False)[:limit].strip()


def _what_for(value: str) -> str:
    cleaned = clean_text(" ".join(value.split()), LIMITS["claim.what_for"])
    if not cleaned:
        raise field_problem("what_for", "Say what it was for, like the shop's name.")
    return cleaned


def _note(value: str | None) -> str | None:
    return clean_text(value or "", LIMITS["claim.note"]) or None


def _spent_on(value: date, now: datetime) -> date:
    if value > melbourne_day(now):
        raise field_problem("spent_on", "The day of the spend can't be after today.")
    if value.year < 2000:
        raise field_problem("spent_on", "Check the year of the day of the spend.")
    return value


def _money(amount: Decimal, gst: Decimal | None) -> tuple[int, int]:
    """The amount and the GST in cents. With no GST given: the amount divided by 11."""
    if amount <= 0:
        raise field_problem("amount", "The amount has to be more than 0.")
    if amount > AMOUNT_MAX:
        raise field_problem("amount", f"One claim can be up to A${AMOUNT_MAX:,.0f}.")
    held = usual_gst(amount) if gst is None else gst
    if held < 0:
        raise field_problem("gst", "GST can't be less than 0.")
    if held > amount:
        raise field_problem("gst", "GST can't be more than the amount.")
    return to_cents(amount), to_cents(held)


async def _category_key(session: AsyncSession, key: str, *, kept: str | None = None) -> str:
    """A category that can be picked: one that is on, or the one the claim has already."""
    found = await category_store.find(session, key.strip())
    if found is None or not (found.active or found.key == kept):
        raise field_problem("category", "Pick a category from the list.")
    return found.key


async def send(
    session: AsyncSession,
    *,
    asker: Asker,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    spent_on: date,
    what_for: str,
    category: str,
    amount: Decimal,
    gst: Decimal | None,
    job_kind: str,
    job_id: str | None,
    note: str | None,
    upload: Upload | None,
) -> Sent:
    """Sends a new claim for the person who asks, with its receipt if one came. The same send
    again inside 10 minutes gives the first claim back and makes nothing (see the module
    text)."""
    me = _me(asker)
    amount_cents, gst_cents = _money(amount, gst)
    job = await jobs.checked(session, specs, job_kind, job_id)
    claim = Claim(
        person_id=me,
        spent_on=_spent_on(spent_on, now),
        what_for=_what_for(what_for),
        category=await _category_key(session, category),
        job_kind=job.kind,
        job_id=job.id,
        job_label=job.label,
        amount_cents=amount_cents,
        gst_cents=gst_cents,
        note=_note(note),
        status="sent",
        sent_at=now,
        created_at=now,
        updated_at=now,
    )
    if upload is not None:
        await claim_store.one_send_at_a_time(session, me)
        first = await claim_store.same_send(session, claim, upload.sha256, since=now - SAME_SEND)
        if first is not None:
            await session.rollback()  # nothing was written: this lets the person's turn go
            again = await _one(session, first, asker=asker, settings=settings, now=now)
            return Sent(claim=again, again=True)
    claim_id = (await claim_store.add(session, claim)).id
    if upload is not None:
        await receipt_store.put(session, claim_id, upload, now)
    await session.commit()
    return Sent(claim=await _one(session, claim_id, asker=asker, settings=settings, now=now))


async def _changes(
    session: AsyncSession,
    claim: Claim,
    patch: ClaimPatch,
    *,
    specs: Sequence[AppSpec],
    now: datetime,
) -> dict[str, Any]:
    """The columns a change writes. A field left out, or sent empty, stays as it is, except the
    note: an empty note takes it away."""
    sent = patch.model_fields_set
    values: dict[str, Any] = {}
    if patch.spent_on is not None:
        values["spent_on"] = _spent_on(patch.spent_on, now)
    if patch.what_for is not None:
        values["what_for"] = _what_for(patch.what_for)
    if patch.category is not None:
        values["category"] = await _category_key(session, patch.category, kept=claim.category)
    if patch.amount is not None or patch.gst is not None:
        amount = patch.amount if patch.amount is not None else to_dollars(claim.amount_cents)
        # A new amount with no GST beside it: the usual eleventh, as on a new claim.
        values["amount_cents"], values["gst_cents"] = _money(amount, patch.gst)
    if patch.job_kind is not None:
        job = await jobs.checked(session, specs, patch.job_kind, patch.job_id)
        values |= {"job_kind": job.kind, "job_id": job.id, "job_label": job.label}
    elif patch.job_id is not None:
        raise jobs.refused(jobs.PICK_FROM_LIST)
    if "note" in sent:
        values["note"] = _note(patch.note)
    return {key: value for key, value in values.items() if getattr(claim, key) != value}


async def edit(
    session: AsyncSession,
    claim_id: uuid.UUID,
    patch: ClaimPatch,
    *,
    asker: Asker,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
) -> ClaimOut:
    """Its own person changes a claim while it is Sent or Sent back. A claim that was sent back
    is sent again, even when nothing else changed: that is its "Send again"."""
    me = _me(asker)
    row = _own(await claim_store.find(session, claim_id), asker)
    claim = row.claim
    if claim.status not in EDITABLE_STATUSES:
        raise locked(claim.status)
    values = await _changes(session, claim, patch, specs=specs, now=now)
    if values or claim.status == "sent_back":
        changed = await claim_store.edit(session, claim_id, person_id=me, values=values, now=now)
        if not changed:  # an approver's step landed first
            state = (await claim_store.states(session, [claim_id])).get(claim_id)
            await session.rollback()
            raise locked(state.status if state else "")
        await session.commit()
    return await _one(session, claim_id, asker=asker, settings=settings, now=now)


async def withdraw(
    session: AsyncSession, claim_id: uuid.UUID, *, asker: Asker, settings: Settings, now: datetime
) -> ClaimOut:
    """Its own person takes a claim back while it is Sent or Sent back."""
    me = _me(asker)
    _own(await claim_store.find(session, claim_id), asker)
    changed = await claim_store.withdraw(session, claim_id, person_id=me, now=now)
    if not changed:
        state = (await claim_store.states(session, [claim_id])).get(claim_id)
        await session.rollback()
        raise locked(state.status if state else "")
    await session.commit()
    return await _one(session, claim_id, asker=asker, settings=settings, now=now)


async def _held(session: AsyncSession, claim_id: uuid.UUID, asker: Asker) -> uuid.UUID:
    """The claim's row, held for its own person while it can still change. The lock keeps an
    approver's step and a receipt change from crossing."""
    me = _me(asker)
    row = _own(await claim_store.find(session, claim_id, lock=True), asker)
    status = row.claim.status
    if status not in EDITABLE_STATUSES:
        await session.rollback()
        raise locked(status)
    return me


async def put_receipt(
    session: AsyncSession,
    claim_id: uuid.UUID,
    upload: Upload,
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
) -> ClaimOut:
    """Its own person adds a receipt, or swaps the one it has. A sent-back claim is sent again."""
    me = await _held(session, claim_id, asker)
    await receipt_store.put(session, claim_id, upload, now)
    await claim_store.edit(session, claim_id, person_id=me, values={}, now=now)
    await session.commit()
    return await _one(session, claim_id, asker=asker, settings=settings, now=now)


async def remove_receipt(
    session: AsyncSession, claim_id: uuid.UUID, *, asker: Asker, settings: Settings, now: datetime
) -> ClaimOut:
    """Its own person takes the receipt away. A claim with none stays as it is."""
    me = await _held(session, claim_id, asker)
    if await receipt_store.remove(session, claim_id):
        await claim_store.edit(session, claim_id, person_id=me, values={}, now=now)
    await session.commit()
    return await _one(session, claim_id, asker=asker, settings=settings, now=now)


# --- An approver ---------------------------------------------------------------------------------


def _as_read(claims: Sequence[ClaimSeenIn]) -> dict[uuid.UUID, datetime]:
    """Each claim once, in the order asked, with the change mark the approver read for it. A
    claim named twice counts once: the first one."""
    wanted: dict[uuid.UUID, datetime] = {}
    for claim in claims:
        wanted.setdefault(claim.id, claim.updated_at)
    return wanted


def _seen_list(wanted: dict[uuid.UUID, datetime]) -> list[Seen]:
    return list(wanted.items())


async def _batch(
    session: AsyncSession,
    action: str,
    wanted: dict[uuid.UUID, datetime],
    changed: Sequence[uuid.UUID],
    *,
    by: uuid.UUID,
    asker: Asker,
    settings: Settings,
    now: datetime,
    paid_on: date | None = None,
) -> BatchOut:
    """What a batch did, and why each claim it left was left. One claim asked for, and it was
    the approver's own or isn't there: that is a refusal, not a batch."""
    ids = list(wanted)
    done = set(changed)
    left = [claim_id for claim_id in ids if claim_id not in done]
    found = await claim_store.states(session, left)
    skipped = [
        (
            claim_id,
            why_not(action, found.get(claim_id), by=by, seen=wanted[claim_id], paid_on=paid_on),
        )
        for claim_id in left
    ]
    if len(ids) == 1 and skipped and skipped[0][1] in ("own_claim", "not_found"):
        await session.rollback()
        raise step_problem(skipped[0][1])
    await session.commit()
    rows = await claim_store.by_ids(session, [claim_id for claim_id in ids if claim_id in done])
    return BatchOut(
        done=await outs(session, rows, asker=asker, settings=settings, now=now),
        skipped=[
            SkippedOut(id=claim_id, reason=reason, detail=REASONS[reason])
            for claim_id, reason in skipped
        ],
    )


async def approve(
    session: AsyncSession,
    claims: Sequence[ClaimSeenIn],
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
) -> BatchOut:
    """Approves the Sent claims among these, each only as the approver read it, and never the
    approver's own."""
    by, wanted = _decider(asker), _as_read(claims)
    changed = await claim_store.approve(session, _seen_list(wanted), by=by, now=now)
    return await _batch(
        session, "approve", wanted, changed, by=by, asker=asker, settings=settings, now=now
    )


async def undo_approve(
    session: AsyncSession,
    claims: Sequence[ClaimSeenIn],
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
) -> BatchOut:
    """Takes the Approved claims among these back to Sent, while they aren't paid, each only as
    the approver read it."""
    by, wanted = _decider(asker), _as_read(claims)
    changed = await claim_store.undo_approve(session, _seen_list(wanted), by=by, now=now)
    return await _batch(
        session, "undo", wanted, changed, by=by, asker=asker, settings=settings, now=now
    )


async def pay(
    session: AsyncSession,
    claims: Sequence[ClaimSeenIn],
    paid_on: date | None,
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
) -> BatchOut:
    """Marks the Approved claims among these paid, on the pay date (today in Melbourne unless
    one is given), each only as the approver read it."""
    by, wanted = _decider(asker), _as_read(claims)
    today = melbourne_day(now)
    day = paid_on or today
    if day > today:
        raise field_problem("paid_on", "The pay date can't be after today.")
    changed = await claim_store.pay(session, _seen_list(wanted), by=by, paid_on=day, now=now)
    return await _batch(
        session,
        "pay",
        wanted,
        changed,
        by=by,
        asker=asker,
        settings=settings,
        now=now,
        paid_on=day,
    )


async def send_back(
    session: AsyncSession,
    claim_id: uuid.UUID,
    note: str,
    seen: datetime,
    *,
    asker: Asker,
    settings: Settings,
    now: datetime,
) -> ClaimOut:
    """Sends a Sent claim back to its person with what needs fixing, only as the approver read
    it (`seen`, its change mark)."""
    by = _decider(asker)
    words_kept = clean_text(note, LIMITS["claim.send_back_note"])
    if not words_kept:
        raise field_problem("note", "Say what needs fixing.")
    sent_back = await claim_store.send_back(
        session, (claim_id, seen), by=by, note=words_kept, now=now
    )
    if not sent_back:
        state = (await claim_store.states(session, [claim_id])).get(claim_id)
        await session.rollback()
        raise step_problem(why_not("send_back", state, by=by, seen=seen))
    await session.commit()
    return await _one(session, claim_id, asker=asker, settings=settings, now=now)
