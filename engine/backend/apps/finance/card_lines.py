"""Card lines: coding them (PLAN-V35 T3-2 and T3-3, choices 23 and 24). No Claude here.

**Who.** Everything needs the "Code the card statement" tick (`finance.card_coding`); the routes
that change something refuse a Viewer. Nobody else ever sees a card line.

**The steps.** A line is To code, then Coded (it has an account), then Exported (an export took
it). A line is coded in one of three ways, and each is a person's own click:

- **confirm** its sure suggestion (`confirm`, up to 200 lines at once: "Confirm 42 codes"). The
  account is the line's own suggestion as the database holds it, never one the browser sent.
- **answer** its question: one of its two answers is an account, sent like any pick (`change`).
- **pick** an account by hand (`change`).

`uncode` takes Coded lines back to To code: the Undo of a confirm. An Exported line can't change
until its export is undone; it can still get a receipt.

**Two people.** Every change sends the line's `version`, and is one guarded statement
(`line_store.py`). A change made from an old copy changes nothing: one line answers 409
`line_changed`, and in a batch the line is under `skipped` with why. So nobody's work is undone
silently.

**An account** must be on the account list and switched on to be picked. A line keeps an account
that is switched off later.

**A receipt** (choice 8's checks, `files.py`): a JPEG, a PNG or a PDF by its first bytes, 2 MB
at most, one a line, served only to people with the tick. A spend with none is "Missing
receipt"; a refund needs none.

Every function that changes something commits its own work.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import account_store, claim_store, line_store
from apps.finance.card_csv import mask_cards
from apps.finance.card_schemas import (
    CARD_STATUS_WORDS,
    CardAccountOut,
    CardBatchOut,
    CardCountsOut,
    CardLineAction,
    CardLineOut,
    CardLinePatch,
    CardLineRef,
    CardLinesOut,
    CardReceiptOut,
    CardSkippedOut,
    CardSkipReason,
    CardSuggestionOut,
)
from apps.finance.files import Upload
from apps.finance.line_store import Filters, Row, State
from apps.finance.schemas import PersonRef, to_dollars
from apps.finance.statements import GONE, Actor
from apps.finance.tables import CardAccount, CardLine
from core.api.errors import Problem
from core.data.masking import hide_contacts

RECEIPT_URL: Final = "/api/v1/finance/card/lines/{id}/receipt"
HOLDERS_SHOWN: Final = 50

REASONS: Final[dict[CardSkipReason, str]] = {
    "not_found": "It isn't there any more.",
    "changed": "Someone changed it just now. Open it again.",
    "already_coded": "It was coded already.",
    "exported": "It was exported already. Undo the export to change it.",
    "not_sure": "It has no sure suggestion to confirm. Pick its account.",
    "account_off": "Its suggested account was switched off. Pick another account.",
    "not_coded": "It isn't coded.",
}


def line_not_found() -> Problem:
    return Problem(
        404,
        "Card line not found",
        "That card line isn't there any more.",
        code="card_line_not_found",
    )


def line_changed() -> Problem:
    return Problem(409, "This line changed", REASONS["changed"], code="line_changed")


def line_exported() -> Problem:
    return Problem(409, "This line was exported", REASONS["exported"], code="line_exported")


def no_receipt() -> Problem:
    return Problem(404, "No receipt", "This card line has no receipt.", code="receipt_not_found")


def bad_account(code: str, *, off: bool) -> Problem:
    message = (
        f"The account {code} was switched off. Pick another account."
        if off
        else "That account isn't on the account list. Pick one from the list."
    )
    return Problem(
        422,
        "Pick an account from the list",
        message,
        code="account_off" if off else "account_not_found",
        errors=[{"field": "body.account_code", "message": message}],
    )


# --- Reading -------------------------------------------------------------------------------------


def _account(code: str | None, accounts: Mapping[str, CardAccount]) -> CardAccountOut | None:
    if code is None:
        return None
    found = accounts.get(code)
    if found is None:  # the foreign key keeps this from happening
        return CardAccountOut(code=code, name=code, kind=None, active=False)
    return CardAccountOut(code=found.code, name=found.name, kind=found.kind, active=found.active)


def _suggestion(line: CardLine, accounts: Mapping[str, CardAccount]) -> CardSuggestionOut | None:
    if line.suggestion is None or line.suggested_by is None:
        return None
    answers = [
        answer
        for answer in (
            _account(line.answer_a_code, accounts),
            _account(line.answer_b_code, accounts),
        )
        if answer is not None
    ]
    return CardSuggestionOut(
        kind=line.suggestion,
        by=line.suggested_by,
        account=_account(line.suggested_code, accounts),
        question=line.question,
        answers=answers,
    )


def _actions(
    line: CardLine, actor: Actor, accounts: Mapping[str, CardAccount]
) -> list[CardLineAction]:
    if not actor.can_code:
        return []
    if line.status == "exported":
        return ["receipt"]
    found: list[CardLineAction] = ["code"]
    suggested = accounts.get(line.suggested_code or "")
    if line.status == "to_code" and line.suggestion == "sure" and suggested and suggested.active:
        found.append("confirm")
    if line.status == "coded":
        found.append("uncode")
    return [*found, "receipt"]


def line_out(
    row: Row,
    *,
    accounts: Mapping[str, CardAccount],
    people: Mapping[uuid.UUID, str],
    actor: Actor,
) -> CardLineOut:
    line, receipt = row.line, row.receipt
    coder = line.coded_by
    return CardLineOut(
        id=line.id,
        version=line.version,
        statement_id=line.statement_id,
        month=row.month,
        row=line.row,
        spent_on=line.spent_on,
        description=line.description,
        amount=to_dollars(line.amount_cents),
        refund=line.amount_cents < 0,
        card_holder=line.card_holder,
        status=line.status,
        status_word=CARD_STATUS_WORDS[line.status],
        suggestion=_suggestion(line, accounts),
        account=_account(line.account_code, accounts),
        coded_by=None if coder is None else PersonRef(id=coder, name=people.get(coder, GONE)),
        coded_at=line.coded_at,
        note=line.note,
        receipt=(
            None
            if receipt is None
            else CardReceiptOut(
                content_type=receipt.content_type,
                size_bytes=receipt.size_bytes,
                added_at=receipt.created_at,
                url=RECEIPT_URL.format(id=line.id),
            )
        ),
        missing_receipt=receipt is None and line.amount_cents > 0,
        export_id=line.export_id,
        actions=_actions(line, actor, accounts),
    )


async def outs(session: AsyncSession, rows: Sequence[Row], actor: Actor) -> list[CardLineOut]:
    """The rows as answers, with the accounts and the names read once for all of them."""
    codes = {
        code
        for row in rows
        for code in (
            row.line.account_code,
            row.line.suggested_code,
            row.line.answer_a_code,
            row.line.answer_b_code,
        )
        if code
    }
    accounts = await account_store.by_codes(session, codes)
    people = await claim_store.names(
        session, [row.line.coded_by for row in rows if row.line.coded_by]
    )
    return [line_out(row, accounts=accounts, people=people, actor=actor) for row in rows]


async def listed(
    session: AsyncSession, filters: Filters, *, limit: int, offset: int, actor: Actor
) -> CardLinesOut:
    rows = await line_store.page(session, filters, limit=limit, offset=offset)
    totals = await line_store.totals(session, filters)
    stats = await line_store.scope_stats(session, filters)
    return CardLinesOut(
        items=await outs(session, rows, actor),
        total=totals.total,
        amount_total=to_dollars(totals.amount_cents),
        confirmable=totals.confirmable,
        counts=CardCountsOut(to_code=stats.to_code, coded=stats.coded, exported=stats.exported),
        card_holders=await line_store.card_holders(session, filters, limit=HOLDERS_SHOWN),
        limit=limit,
        offset=offset,
        can_code=actor.can_code,
    )


async def _one(session: AsyncSession, line_id: uuid.UUID, actor: Actor) -> CardLineOut:
    row = await line_store.find(session, line_id)
    if row is None:
        raise line_not_found()
    return (await outs(session, [row], actor))[0]


async def read(session: AsyncSession, line_id: uuid.UUID, actor: Actor) -> CardLineOut:
    return await _one(session, line_id, actor)


# --- One line ------------------------------------------------------------------------------------


def clean_note(note: str | None) -> str | None:
    """A note a person typed, kept with any card number cut to its last 4 digits and any email
    address or phone number hidden. Empty: none."""
    words = hide_contacts(mask_cards(" ".join((note or "").split())))
    return words or None


async def change(
    session: AsyncSession,
    line_id: uuid.UUID,
    body: CardLinePatch,
    *,
    actor: Actor,
    now: datetime,
) -> CardLineOut:
    """A person's change to one line: its account (an answer to its question, or a pick by
    hand), back to To code (`account_code` sent empty), or its note. 409 `line_changed` from an
    old copy, 409 `line_exported` once it is exported, 422 for an account that can't be picked."""
    sent = body.model_fields_set - {"version"}
    values: dict[str, Any] = {}
    if "account_code" in sent:
        code = (body.account_code or "").strip()
        if code:
            account = (await account_store.by_codes(session, [code])).get(code)
            if account is None or not account.active:
                raise bad_account(code, off=account is not None)
            values |= {
                "status": "coded",
                "account_code": account.code,
                "coded_by": actor.user_id,
                "coded_at": now,
            }
        else:
            values |= {
                "status": "to_code",
                "account_code": None,
                "coded_by": None,
                "coded_at": None,
            }
    if "note" in sent:
        values["note"] = clean_note(body.note)
    if not values:  # nothing was sent: the line as it is, if the copy is current
        row = await line_store.find(session, line_id)
        if row is None:
            raise line_not_found()
        if row.line.version != body.version:
            raise line_changed()
        return (await outs(session, [row], actor))[0]
    if not await line_store.change(session, line_id, body.version, values, now):
        await session.rollback()
        state = (await line_store.states(session, [line_id])).get(line_id)
        if state is None:
            raise line_not_found()
        raise line_exported() if state.status == "exported" else line_changed()
    await session.commit()
    return await _one(session, line_id, actor)


# --- Many lines ----------------------------------------------------------------------------------


def why_not(action: str, state: State | None, version: int) -> CardSkipReason:
    """Why a guarded statement left this line as it was."""
    if state is None:
        return "not_found"
    if state.status == "exported":
        return "exported"
    if state.version != version:
        return "changed"
    if action == "uncode":
        return "not_coded" if state.status != "coded" else "changed"
    if state.status == "coded":
        return "already_coded"
    if state.suggestion != "sure":
        return "not_sure"
    return "account_off" if not state.suggested_active else "changed"


async def _batch(
    session: AsyncSession,
    action: str,
    lines: Sequence[CardLineRef],
    *,
    actor: Actor,
    now: datetime,
) -> CardBatchOut:
    wanted = {line.id: line.version for line in lines}  # a line asked twice is done once
    done: list[uuid.UUID] = []
    for line_id, version in wanted.items():
        if action == "confirm":
            changed = await line_store.confirm(session, line_id, version, by=actor.user_id, now=now)
        else:
            changed = await line_store.uncode(session, line_id, version, now)
        if changed:
            done.append(line_id)
    await session.commit()
    left = [line_id for line_id in wanted if line_id not in set(done)]
    states = await line_store.states(session, left)
    rows = await line_store.by_ids(session, done)
    skipped = []
    for line_id in left:
        reason = why_not(action, states.get(line_id), wanted[line_id])
        skipped.append(CardSkippedOut(id=line_id, reason=reason, detail=REASONS[reason]))
    return CardBatchOut(
        done=await outs(session, [rows[line_id] for line_id in done if line_id in rows], actor),
        skipped=skipped,
    )


async def confirm(
    session: AsyncSession, lines: Sequence[CardLineRef], *, actor: Actor, now: datetime
) -> CardBatchOut:
    """Takes each line's own sure suggestion as its account ("Confirm 42 codes")."""
    return await _batch(session, "confirm", lines, actor=actor, now=now)


async def uncode(
    session: AsyncSession, lines: Sequence[CardLineRef], *, actor: Actor, now: datetime
) -> CardBatchOut:
    """Takes Coded lines back to To code: the Undo of a confirm."""
    return await _batch(session, "uncode", lines, actor=actor, now=now)


# --- Receipts ------------------------------------------------------------------------------------


async def put_receipt(
    session: AsyncSession, line_id: uuid.UUID, upload: Upload, *, actor: Actor, now: datetime
) -> CardLineOut:
    if await line_store.find(session, line_id) is None:
        raise line_not_found()
    await line_store.put_receipt(session, line_id, upload, by=actor.user_id, now=now)
    await session.commit()
    return await _one(session, line_id, actor)


async def remove_receipt(session: AsyncSession, line_id: uuid.UUID, *, actor: Actor) -> CardLineOut:
    if await line_store.find(session, line_id) is None:
        raise line_not_found()
    await line_store.remove_receipt(session, line_id)
    await session.commit()
    return await _one(session, line_id, actor)


async def receipt_file(session: AsyncSession, line_id: uuid.UUID) -> line_store.File:
    found = await line_store.receipt_file(session, line_id)
    if found is None:
        if await line_store.find(session, line_id) is None:
            raise line_not_found()
        raise no_receipt()
    return found
