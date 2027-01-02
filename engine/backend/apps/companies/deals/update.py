""" "Update HubSpot": a deal review's fills, written to the deal (PLAN-V29 T5-4, choice 34). The
routes are in api_deals.py.

- **The preview** (`preview_fills`): the review's fills (every one, or those picked), each with
  the field, the new value and its source call, as core's deal fill writer sees them in HubSpot
  now (`core/hubspot/fills.py`, two free reads): `new` (HubSpot has it empty, so it will be
  written), `kept` (HubSpot has a value, which stays) or `refused` (HubSpot can't take the value).
  It is saved as a preview, and nothing is written.
- **The send** (`send_fills`), after the website's 5-second hold with Undo: the preview is written
  as it was previewed, empty fields only, in one change, logged in `core.hubspot_writes`. A field
  HubSpot filled since the preview is held: not written, and the answer says so. A review's fills
  are written once: the write's subject is the review (`deal_fill:<review id>`), so another
  preview or send of a review that was sent gives that write back, and nothing is sent again.
  Once a fill lands, the deal's review is made again in the background if what it reads changed
  (PLAN-V40 choice 28, `ahead.deals_changed`).
- **Updating deals isn't on yet** until the key has the deals write scope (A4) and HubSpot
  writing is switched on: nothing is sent, and the answer gives the card's words (`UPDATES_OFF`);
  the website offers Copy. The scope is known from the connection check, else one free probe
  (`connection.write_scope_state`), kept for 10 minutes. With writing off, HubSpot isn't asked.
- **Who may:** the Deals tick, and a Viewer never updates HubSpot (the routes say so); only
  someone who may see the deal (`visibility.may_see_deal`: everyone's, TBC with Levi, L10) and the
  review (`review.may_see`: a review made with a research report needs the Research tick).
- **The values:** a fill is written as the review gives it, with a number's $ and commas left
  out. A field off the fill list (`fills.yaml`) or a value with an email address or a phone number
  is never sent.

No database connection is held while HubSpot answers. Log lines hold ids, states and counts only,
never a value.
"""

import logging
import re
import uuid
from collections.abc import Sequence
from datetime import date
from typing import Annotated, Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import visibility
from apps.companies.deals.ahead import deals_changed
from apps.companies.deals.fills import FillField as ListedField
from apps.companies.deals.fills import fill_field
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import ReviewBody, ReviewFill, may_see
from apps.companies.deals.visibility import DealAccess
from apps.companies.facts import scrub
from core.api.errors import Problem
from core.api.models import OutModel
from core.config import Settings
from core.hubspot import fills as core_fills
from core.hubspot.check import DEALS_WRITE_SCOPE
from core.hubspot.client import HubSpotError, HubSpotNotFound, HubSpotWritesOff
from core.hubspot.connection import (
    hubspot_set_up,
    known_write_scope,
    learn_write_scope,
    open_hubspot,
    write_scope_state,
)
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotWrite
from core.hubspot.writer import (
    OPEN,
    FieldChange,
    StepResult,
    WriteInProgress,
    WriteNotFound,
    WriteOut,
    WriteStatus,
    latest_write,
    write_out,
)

log = logging.getLogger(__name__)

APP: Final = "companies"
SUBJECT: Final = "deal_fill"  # the write's subject: deal_fill:<review id>
RETRY_SECONDS: Final = 30
MONEY_MARKS: Final = re.compile(r"(?i)a\$|\$|\baud\b|,|\s")  # left out of a number

# The words (choice 34 and PLAN-V15 "Words for errors": what happened, then what to do).
UPDATES_OFF: Final = "Updating deals isn't on yet. Ask your Platform admin."  # the card's words
NOT_LISTED_DETAIL: Final = "Contour doesn't fill this field in HubSpot. Copy it instead."
CONTACT_DETAIL: Final = (
    "It holds an email address or a phone number, so it isn't sent. Copy it instead."
)
NO_VALUE_DETAIL: Final = "There's no value to write here. Copy it instead."

FillState = Literal["new", "kept", "refused", "written", "held", "failed", "unchecked"]
FieldName = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,63}$")]


# --- What the routes take and give -----------------------------------------------------------


class DealFillIn(BaseModel):
    """Which review's fills to preview."""

    model_config = ConfigDict(extra="forbid")

    review_id: uuid.UUID = Field(description="The deal's review, from its review route")
    fields: list[FieldName] | None = Field(
        None,
        min_length=1,
        max_length=20,
        description="Our names of the fills to write, like close_date. Null: every fill",
        examples=[["second_contact_talked_to"]],
    )


class DealFillSend(BaseModel):
    """The preview to write, after the hold."""

    model_config = ConfigDict(extra="forbid")

    write_id: uuid.UUID = Field(description="The preview's `write_id`")


class DealFillLine(OutModel):
    """One fill: the field, the new value and its source call, and what happens to it."""

    field: str = Field(description="Our name for the field, like close_date")
    label: str = Field(description="The field in words, like 'Close date'")
    value: str = Field(description="The new value, as the review gives it, like 'Yes'")
    source: str = Field(description="The call it comes from, among the review's facts: C1, C2 ...")
    call_id: str | None = Field(None, description="HubSpot's id of that call")
    call_url: str | None = Field(None, description="That call in HubSpot")
    called_on: date | None = Field(None, description="The call's day, Melbourne time")
    state: FillState = Field(
        description=(
            "new: HubSpot has it empty, so it will be written. kept: HubSpot has a value, which "
            "stays (Contour doesn't change a filled field). refused: it can't be written (see "
            "`reason`). written: it is in HubSpot now. held: someone filled it in HubSpot since "
            "the preview, so it wasn't written. failed: HubSpot didn't take the change (see "
            "`reason`). unchecked: HubSpot wasn't asked, because updating deals isn't on yet"
        )
    )
    reason: str | None = Field(None, description="Why it isn't, or wasn't, written, in plain words")


class DealFillOut(OutModel):
    """A review's fills and their write to HubSpot (PLAN-V29 T5-4). Every field is always sent."""

    deal_id: str
    review_id: uuid.UUID
    write_id: uuid.UUID | None = Field(
        description="The preview to send after the hold. null: HubSpot wasn't asked"
    )
    status: WriteStatus | None = Field(
        description=(
            "previewed: nothing is written yet. done: the send is finished (each fill's `state` "
            "says what was written). failed: HubSpot didn't take it, and sending again is safe. "
            "writing: it is being sent now. null: HubSpot wasn't asked"
        )
    )
    can_write: bool = Field(description="The fills can be sent now: show Update HubSpot")
    waiting_for: str | None = Field(
        None,
        description=(
            "Why they can't be sent, in the card's words: 'Updating deals isn't on yet. Ask your "
            "Platform admin.' The card then offers Copy"
        ),
    )
    fills: list[DealFillLine]
    detail: str | None = Field(None, description="What the send did, in plain words, once sent")
    hubspot_url: str | None = Field(None, description="The deal in HubSpot")


# --- The problems ----------------------------------------------------------------------------


def deal_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that deal",
        "This deal is no longer in our HubSpot copy. Sync with HubSpot, then open the deal again.",
        code="deal_not_found",
    )


def review_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that review",
        "It may have been made again, or it isn't open to your account. Open the deal again.",
        code="review_not_found",
    )


def review_not_ready() -> Problem:
    return Problem(
        409,
        "This review isn't ready",
        "The review is still being written, or it failed. Wait for it, or open the deal again.",
        code="review_not_ready",
    )


def nothing_to_fill() -> Problem:
    return Problem(
        422,
        "Nothing to fill",
        "This review has no fields to fill in HubSpot. Log the next call, then review the deal "
        "again.",
        code="nothing_to_fill",
    )


def fill_not_in_review() -> Problem:
    return Problem(
        422,
        "That field isn't in this review",
        "Pick the fields from the review's list, then try again.",
        code="fill_not_in_review",
    )


def preview_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that preview",
        "It may be for another deal. Press Update HubSpot again to preview the fields.",
        code="fill_preview_not_found",
    )


def updates_off() -> Problem:
    """Without the deals write scope or with HubSpot writing off (409): nothing was sent."""
    return Problem(409, "HubSpot can't be updated yet", UPDATES_OFF, code="deal_updates_off")


def fill_sending() -> Problem:
    return Problem(
        409,
        "These fields are being sent",
        "They are being sent to HubSpot right now. Wait a moment, then open the deal again.",
        code="fill_sending",
    )


def deal_not_in_hubspot() -> Problem:
    return Problem(
        404,
        "This deal isn't in HubSpot",
        "It may have been merged or deleted there. Sync with HubSpot, then open the deal again.",
        code="deal_not_in_hubspot",
    )


def hubspot_unavailable(what: str) -> Problem:
    """HubSpot didn't answer (503). `what`: what didn't happen."""
    return Problem(
        503,
        "HubSpot didn't answer",
        f"HubSpot didn't answer, so {what}. Try again in a minute.",
        code="hubspot_unavailable",
        headers={"Retry-After": str(RETRY_SECONDS)},
    )


# --- The review, its fills and the write -----------------------------------------------------


def subject_of(review_id: uuid.UUID) -> str:
    """The write's subject: one per review, so a review's fills are written once."""
    return f"{SUBJECT}:{review_id.hex}"


def review_of(row: HubSpotWrite | None, deal_id: str) -> uuid.UUID | None:
    """The review a deal fill write is for, when it is this project's, for this deal."""
    if row is None or row.app != APP or not core_fills.is_fill(row):
        return None
    if (row.plan or {}).get("deal_id") != deal_id or not row.subject.startswith(f"{SUBJECT}:"):
        return None
    try:
        return uuid.UUID(row.subject.removeprefix(f"{SUBJECT}:"))
    except ValueError:
        return None


async def _review(
    session: AsyncSession, deal_id: str, review_id: uuid.UUID, *, access: DealAccess
) -> tuple[HubSpotDeal, DealReview]:
    """The deal in our copy, and its review, when this person may see both (`may_see_deal`, L10,
    and `may_see`: a review made with a research report needs the Research tick)."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None or not visibility.may_see_deal(access, deal.owner_id):
        raise deal_not_found()
    row = await session.get(DealReview, review_id)
    if row is None or row.hubspot_deal_id != deal_id or not may_see(row, reports=access.reports):
        raise review_not_found()
    return deal, row


def _fills(row: DealReview) -> list[ReviewFill]:
    body = ReviewBody.model_validate(row.review) if row.review else None
    return list(body.fills) if body is not None else []


def _picked(row: DealReview, names: Sequence[str] | None) -> list[ReviewFill]:
    """The review's fills to preview: every one, or those named."""
    if row.status != "ready":
        raise review_not_ready()
    fills = _fills(row)
    if names is not None:
        wanted = set(names)
        if wanted - {fill.field for fill in fills}:
            raise fill_not_in_review()
        fills = [fill for fill in fills if fill.field in wanted]
    if not fills:
        raise nothing_to_fill()
    return fills


def _in(write: WriteOut, fills: Sequence[ReviewFill]) -> list[ReviewFill]:
    """The review's fills a write carries, in the review's order."""
    planned = {change.property for change in write.plan.fields}
    return [
        fill
        for fill in fills
        if (listed := fill_field(fill.field)) is not None and listed.hubspot in planned
    ]


def _value(listed: ListedField, value: str) -> str:
    """The value as HubSpot gets it: tidy spaces, and a number without its $ and commas."""
    text = " ".join(value.split())
    return MONEY_MARKS.sub("", text) if listed.kind == "number" else text


def _sendable(fill: ReviewFill) -> tuple[ListedField | None, str | None]:
    """The fill's field on the list, and why it is never sent (None when it may be)."""
    listed = fill_field(fill.field)
    if listed is None:
        return None, NOT_LISTED_DETAIL
    if scrub(fill.value, keep_links=True) != fill.value:
        return listed, CONTACT_DETAIL
    if not _value(listed, fill.value):
        return listed, NO_VALUE_DETAIL
    return listed, None


def _request(
    row: DealReview,
    deal: HubSpotDeal,
    company: HubSpotCompany | None,
    fills: Sequence[ReviewFill],
) -> core_fills.FillRequest | None:
    """The write core's writer gets, or None when no fill may be sent."""
    fields: list[core_fills.FillField] = []
    for fill in fills:
        listed, problem = _sendable(fill)
        if listed is None or problem is not None:
            continue
        value = _value(listed, fill.value)
        fields.append(
            core_fills.FillField(property=listed.hubspot, label=listed.label, value=value)
        )
    if not fields:
        return None
    return core_fills.FillRequest(
        app=APP,
        subject=subject_of(row.id),
        deal_id=deal.hubspot_deal_id,
        company_id=deal.hubspot_company_id,
        company_name=(company.name if company is not None else None) or deal.name,
        fields=fields,
    )


def _step(write: WriteOut | None) -> StepResult | None:
    if write is None:
        return None
    return next((step for step in write.steps if step.step == core_fills.STEP), None)


def _state(
    change: FieldChange | None, step: StepResult | None, status: WriteStatus
) -> tuple[FillState, str | None]:
    if change is None:
        return "refused", NOT_LISTED_DETAIL
    if change.changed_since and not change.write:
        return "held", change.reason
    if not change.write:
        return ("kept" if change.current is not None else "refused"), change.reason
    if status in ("previewed", "writing") or step is None:
        return "new", None
    if step.status == "failed":
        return "failed", step.detail
    return "written", None


def _lines(fills: Sequence[ReviewFill], write: WriteOut | None) -> list[DealFillLine]:
    changes = {change.property: change for change in write.plan.fields} if write else {}
    step = _step(write)
    lines: list[DealFillLine] = []
    for fill in fills:
        listed, problem = _sendable(fill)
        state: FillState
        reason: str | None
        if problem is not None:
            state, reason = "refused", problem
        elif write is None or listed is None:
            state, reason = "unchecked", None
        else:
            state, reason = _state(changes.get(listed.hubspot), step, write.status)
        lines.append(
            DealFillLine(
                field=fill.field,
                label=listed.label if listed is not None else fill.label,
                value=fill.value,
                source=fill.source,
                call_id=fill.call_id,
                call_url=fill.call_url,
                called_on=fill.called_on,
                state=state,
                reason=reason,
            )
        )
    return lines


def _out(
    deal: HubSpotDeal,
    row: DealReview,
    fills: Sequence[ReviewFill],
    write: WriteOut | None,
    *,
    ready: bool,
) -> DealFillOut:
    """The answer. `ready`: updating deals is on (the switch, and the scope as known)."""
    open_write = write is not None and write.status in OPEN
    lines = _lines(fills, write)
    sendable = any(line.state in ("new", "failed") for line in lines)  # failed: safe again
    step = _step(write)
    finished = write is not None and write.status not in ("previewed", "writing")
    return DealFillOut(
        deal_id=deal.hubspot_deal_id,
        review_id=row.id,
        write_id=write.id if write is not None else None,
        status=write.status if write is not None else None,
        can_write=ready and open_write and sendable,
        waiting_for=UPDATES_OFF if not ready and (write is None or open_write) else None,
        fills=lines,
        detail=step.detail if finished and step is not None else None,
        hubspot_url=(write.hubspot_url if write is not None else None) or deal.hubspot_url,
    )


def updates_on(app: FastAPI, settings: Settings) -> bool:
    """HubSpot is set up and writing is on: the scope is checked apart, as that asks HubSpot."""
    return hubspot_set_up(app) and settings.hubspot_write_enabled


def _ready_now(app: FastAPI, settings: Settings) -> bool:
    """Updating deals is on as far as this backend knows, without asking HubSpot."""
    return updates_on(app, settings) and known_write_scope(app, DEALS_WRITE_SCOPE) != "no"


# --- Preview, send and read ------------------------------------------------------------------


async def preview_fills(
    session: AsyncSession,
    deal_id: str,
    body: DealFillIn,
    *,
    app: FastAPI,
    settings: Settings,
    access: DealAccess,
) -> DealFillOut:
    """The review's fills as HubSpot has the deal now, saved as a preview. A review whose fills
    were sent gives that write back, and HubSpot isn't asked. With updating deals not on yet,
    HubSpot isn't asked either (a probe of the scope apart), and the card's words come back."""
    deal, row = await _review(session, deal_id, body.review_id, access=access)
    fills = _picked(row, body.fields)
    known = await latest_write(session, APP, subject_of(row.id))
    if known is not None and known.status not in OPEN:  # sent, or being sent: once only
        written = write_out(known)
        return _out(deal, row, _in(written, _fills(row)), written, ready=True)
    company = await session.get(HubSpotCompany, deal.hubspot_company_id)
    request = _request(row, deal, company, fills)
    if request is None:  # no fill may be sent: each says why
        return _out(deal, row, fills, None, ready=True)
    if not updates_on(app, settings):
        return _out(deal, row, fills, None, ready=False)
    await session.commit()  # no database connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                return _out(deal, row, fills, None, ready=False)
            scope = await write_scope_state(app, hubspot, DEALS_WRITE_SCOPE, "deals")
            if scope == "no":
                return _out(deal, row, fills, None, ready=False)
            previewed = await core_fills.preview_fill(session, hubspot, request)
    except HubSpotNotFound:
        raise deal_not_in_hubspot() from None
    except HubSpotError as error:
        log.warning("deal_fill_preview_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("nothing was checked or sent") from None
    log.info(
        "deal_fill_previewed",
        extra={"write_id": str(previewed.id), "fills": len(fills), "status": previewed.status},
    )
    shown = fills if previewed.status in OPEN else _in(previewed, _fills(row))
    return _out(deal, row, shown, previewed, ready=True)


async def send_fills(
    session: AsyncSession,
    deal_id: str,
    body: DealFillSend,
    *,
    app: FastAPI,
    settings: Settings,
    access: DealAccess,
) -> DealFillOut:
    """Writes the preview, once: empty fields only, a field filled since the preview held. A
    preview that was sent gives its write back, and nothing is sent again. Updating deals not on
    yet: 409 with the card's words, and nothing is sent."""
    saved = await session.get(HubSpotWrite, body.write_id)
    review_id = review_of(saved, deal_id)
    if saved is None or review_id is None:
        raise preview_not_found()
    deal, row = await _review(session, deal_id, review_id, access=access)
    if saved.status == "done":
        written = write_out(saved)
        return _out(deal, row, _in(written, _fills(row)), written, ready=True)
    if not updates_on(app, settings):
        raise updates_off()
    write_id = saved.id
    await session.commit()  # no database connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise updates_off()
            if await write_scope_state(app, hubspot, DEALS_WRITE_SCOPE, "deals") == "no":
                raise updates_off()
            written = await core_fills.apply_fill(session, hubspot, write_id)
    except HubSpotWritesOff:
        raise updates_off() from None
    except WriteInProgress:
        raise fill_sending() from None
    except WriteNotFound:
        raise preview_not_found() from None
    except HubSpotError as error:
        log.warning("deal_fill_send_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("nothing was sent") from None
    ready = True
    if core_fills.missing_scope(written):  # the key lost the scope since: nothing was written
        learn_write_scope(app, DEALS_WRITE_SCOPE, "no")
        ready = False
    log.info(
        "deal_fill_sent",
        extra={"write_id": str(written.id), "status": written.status, "ready": ready},
    )
    if written.status in ("done", "partial"):
        # The deal changed through Contour HQ: its review is made again if what it reads changed
        # (PLAN-V40 choice 28), in the background.
        deals_changed(app, deal_id=deal_id)
    return _out(deal, row, _in(written, _fills(row)), written, ready=ready)


async def fills_of(
    session: AsyncSession,
    deal_id: str,
    review_id: uuid.UUID,
    *,
    app: FastAPI,
    settings: Settings,
    access: DealAccess,
) -> DealFillOut | None:
    """The review's write, if it has one: previewed, sent or part sent. None if none. It reads our
    log only, never HubSpot, so a Viewer may read it too."""
    deal, row = await _review(session, deal_id, review_id, access=access)
    known = await latest_write(session, APP, subject_of(row.id))
    if known is None:
        return None
    written = write_out(known)
    return _out(deal, row, _in(written, _fills(row)), written, ready=_ready_now(app, settings))
