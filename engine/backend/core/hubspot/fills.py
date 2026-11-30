"""Filling a deal's empty fields in HubSpot (PLAN-V29 T5-4, choice 34): the Deals tab's "Update
HubSpot", for the fields a deal review read from call notes.

It is one of the core's writers, like the Lead Finder's (`writer.py`), the activity writer
(`activities.py`) and a task's status (`tasks.py`), on the same parts: one open write per subject,
the claim (two clicks can't both write), the step log and the `core.hubspot_writes` table. Its
plan's kind is `deal` and its one step `fields`; each writer refuses the others' rows. A project
asks with a `FillRequest` and never calls HubSpot itself.

1. **Preview** (`preview_fill`): reads the deal's field definitions and the deal now (two free
   requests) and says, for each field, what HubSpot has and whether it would be written. Only an
   empty field is written. Not written, with the reason: a field HubSpot doesn't have, one that
   has a value (it is kept: changing a filled field isn't in PLAN-V29), a value its pick list
   doesn't offer (a pick list or a yes/no takes HubSpot's code, found by its label), a date that
   isn't YYYY-MM-DD, a number that isn't one, and a field asked for twice. A date and time field
   takes the day as midnight UTC, in milliseconds. Saved as "previewed": nothing is written, and
   it works while writing is off. A subject done, being written or part written gets that write
   back unchanged, so a review's fields are filled once.
2. **Write** (`apply_fill`), after a person confirms: the deal is read again right before writing.
   A field is written only while HubSpot still has it empty, as the preview saw it. One filled
   since is held: not written, named in the step's `held`, and its plan entry shows HubSpot's
   value now. The rest go in one change. A change that timed out is checked by reading the deal
   again: there, done; not there, failed, and sending it again is safe, as it reads first.
3. **Writes off** (`HUBSPOT_WRITE_ENABLED`, the client's `writes_allowed`): `HubSpotWritesOff`
   before anything is claimed. A key without the deals write scope (`check.DEALS_WRITE_SCOPE`,
   A4): HubSpot refuses the change, nothing is written, and the step keeps the missing
   permission's title (`MISSING_SCOPE_TITLE`, `missing_scope`). A project asks
   `connection.write_scope_state` first, so it can say so before anything is sent.
4. **A write cut off part way** is settled at once when it can be (failed, with words that say
   sending it again is safe); one left "writing" for `STALLED_AFTER` (5 minutes, the activity
   writer's) is taken over by the next apply, which runs the step again: it reads first.
5. **Our copy at once:** the fields written go into `core.hubspot_deals` (a column, or Contour's
   own field in `custom_fields`, as the sync saves them), so the Deals tab and the next review see
   them before the next sync. A failure there is logged and never fails the write.

Log lines hold ids, step names, states and counts only: never a field's value.
"""

import asyncio
import contextlib
import copy
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, time
from typing import Any, Final

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.activities import (
    ALREADY_DETAIL,
    NO_FIELD_DETAIL,
    NOT_A_CHOICE_DETAIL,
    PATCH_UNSURE_DETAIL,
    SETTLE_SECONDS,
    STALLED_AFTER,
    TWICE_DETAIL,
    FieldKind,
    field_kind,
    same_value,
    value_problem,
)
from core.hubspot.client import (
    MISSING_SCOPE_TITLE,
    Choice,
    HubSpot,
    HubSpotError,
    HubSpotNotFound,
    HubSpotObject,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    PropertyInfo,
)
from core.hubspot.mapping import YES_NO, Converter, Lookups, Problems, load_field_map
from core.hubspot.models import HubSpotDeal, HubSpotWrite
from core.hubspot.writer import (
    OPEN,
    Claim,
    FieldChange,
    OnWritten,
    StepResult,
    WriteInProgress,
    WriteNotFound,
    WriteOut,
    WritePlan,
    WriteStatus,
    choice_code,
    claim_write,
    error_of,
    failed_step,
    get_write,
    latest_write,
    save_preview,
    steps_json,
    take_over_write,
    write_out,
)

log = logging.getLogger(__name__)

KIND: Final = "deal"  # the plan's kind: this writer's rows
STEP: Final = "fields"  # its one step
DEAL_NAME: Final = "dealname"
DATE_AND_TIME: Final = "datetime"  # HubSpot's type for a date and time field
# The plan's keys beside WritePlan's own: how each field's values compare, and each value as our
# copy shows it (a pick list's label, a date and time field's day).
KINDS: Final = "kinds"
SHOWN: Final = "shown"

# What a person reads (PLAN-V15 "Words for errors"): the plan, the step and the errors.
DEAL_GONE_TITLE: Final = "Not in HubSpot"
DEAL_GONE_DETAIL: Final = "This deal isn't in HubSpot. It may have been merged or deleted there."
KEPT_DETAIL: Final = "HubSpot already has a value here, so it is kept."
HELD_DETAIL: Final = (
    "Someone filled it in HubSpot since the preview, so it wasn't written. Check it in HubSpot."
)
NOTHING_DETAIL: Final = "Nothing to fill in HubSpot."
STOPPED_DETAIL: Final = (
    "Contour stopped while sending this. Send it again: HubSpot is read first, so nothing is "
    "written twice."
)


class FillField(BaseModel):
    """One deal field to fill. Written only while HubSpot has it empty."""

    model_config = ConfigDict(frozen=True)

    property: str = Field(min_length=1, max_length=200, description="HubSpot's field name")
    label: str = Field(min_length=1, max_length=200)
    value: str = Field(
        min_length=1,
        max_length=2_000,
        description="Never empty (that clears). A pick list's label or HubSpot's code",
    )


class FillRequest(BaseModel):
    """What one project asks to fill on one deal."""

    model_config = ConfigDict(frozen=True)

    app: str = Field(min_length=1, max_length=64)
    subject: str = Field(min_length=1, max_length=120, description="Like deal_fill:<review id>")
    deal_id: str = Field(min_length=1, max_length=32, description="The deal in HubSpot")
    company_id: str | None = Field(None, max_length=32, description="Its company, for the log")
    company_name: str = Field(min_length=1, max_length=300, description="For the log")
    fields: list[FillField] = Field(min_length=1, max_length=20)


def is_fill(row: HubSpotWrite) -> bool:
    """Whether this writer made the row. Only `apply_fill` writes it."""
    return (row.plan or {}).get("kind") == KIND


def missing_scope(write: WriteOut) -> bool:
    """Whether HubSpot refused the write because the key lacks a permission (the deals write
    scope): nothing was written, and the project says so in its own words."""
    return any(
        step.status == "failed" and (step.detail or "").startswith(MISSING_SCOPE_TITLE)
        for step in write.steps
    )


def _digits(value: str) -> bool:
    text = value.strip()
    return text.isascii() and text.isdigit()


# --- Preview ---------------------------------------------------------------------------------


async def preview_fill(session: AsyncSession, hubspot: HubSpot, request: FillRequest) -> WriteOut:
    """What would be filled, with HubSpot's value now for each field. Saved as "previewed";
    nothing is written, and it works while writing is off. A subject done, being written or part
    written gets that write back unchanged. No database connection waits on HubSpot: the caller
    must have nothing waiting to be saved.

    Raises `HubSpotNotFound` (plain words) when the deal isn't in HubSpot, and any other
    `HubSpotError` from reading it."""
    deal_id = request.deal_id.strip()
    if not _digits(deal_id):  # HubSpot's ids are digits: the client would refuse it unsent
        raise HubSpotNotFound(DEAL_GONE_TITLE, DEAL_GONE_DETAIL)
    existing = await latest_write(session, request.app, request.subject)
    if existing is not None and existing.status not in OPEN:
        return write_out(existing)
    existing_id = existing.id if existing is not None else None
    await session.commit()  # it only read: no connection waits on HubSpot

    definitions = {item.name: item for item in await hubspot.properties("deals")}
    asked = [DEAL_NAME, *(f.property for f in request.fields if f.property in definitions)]
    found = await hubspot.get_object("deals", deal_id, properties=list(dict.fromkeys(asked)))
    if found is None:
        raise HubSpotNotFound(DEAL_GONE_TITLE, DEAL_GONE_DETAIL)

    changes: list[FieldChange] = []
    kinds: dict[str, FieldKind] = {}
    shown: dict[str, str] = {}
    for item in request.fields:
        if any(earlier.property == item.property for earlier in changes):
            changes.append(
                FieldChange(
                    property=item.property,
                    label=item.label,
                    value=item.value.strip(),
                    write=False,
                    reason=TWICE_DETAIL,
                )
            )
            continue
        info = definitions.get(item.property)
        change, words = _fill_change(item, info, found)
        changes.append(change)
        if info is not None:
            kinds[item.property] = _kind(info)
        if words is not None:
            shown[item.property] = words

    plan = WritePlan(
        kind=KIND,
        action="update",
        company_id=request.company_id,
        company_name=request.company_name,
        company_url=None,
        domain=None,
        fields=changes,
        list_name=None,
        list_id=None,
        deal_id=deal_id,
    )
    saved = plan.model_dump(mode="json") | {
        DEAL_NAME: found.text(DEAL_NAME),
        KINDS: kinds,
        SHOWN: shown,
    }
    row = await save_preview(
        session,
        existing_id,
        app=request.app,
        subject=request.subject,
        plan=saved,
        company_id=request.company_id,
        url=found.url,
    )
    return write_out(row)


def _with_choices(info: PropertyInfo) -> PropertyInfo:
    """A yes/no field HubSpot lists no choices for takes its own two: true (Yes) and false (No)."""
    if info.type == "bool" and not info.choices:
        return replace(info, choices=tuple(Choice(label, code) for code, label in YES_NO.items()))
    return info


def _kind(info: PropertyInfo) -> FieldKind:
    """As the activity writer reads a field, with two more rules for a deal's own fields: a pick
    list or a yes/no is a choice even when HubSpot lists no choices (then no value fits it, but a
    yes/no takes HubSpot's true and false), and a date and time field is read as its day."""
    if info.type in ("enumeration", "bool"):
        return "choice"
    if info.type == DATE_AND_TIME:
        return "date"
    return field_kind(info)


def _midnight_ms(day: str) -> str:
    """A day as a date and time field takes it: midnight UTC, in milliseconds since 1970."""
    moment = datetime.combine(date.fromisoformat(day), time(0), tzinfo=UTC)
    return str(int(moment.timestamp()) * 1000)


def _fill_change(
    item: FillField, info: PropertyInfo | None, found: HubSpotObject
) -> tuple[FieldChange, str | None]:
    """What filling one field would do, and the value as our copy shows it (None when it isn't
    written)."""
    value = item.value.strip()
    if info is None:
        change = FieldChange(
            property=item.property,
            label=item.label,
            value=value,
            write=False,
            reason=NO_FIELD_DETAIL,
        )
        return change, None
    info = _with_choices(info)
    kind = _kind(info)
    current = found.text(item.property)
    problem: str | None = None
    shown = value
    if kind == "choice":
        code = choice_code(info, value) if value else None
        if code is None:
            problem = NOT_A_CHOICE_DETAIL
        else:
            value = code
            shown = next(choice.label for choice in info.choices if choice.value == code)
    else:
        problem = value_problem(kind, value)
        if problem is None and kind == "date" and info.type == DATE_AND_TIME:
            value = _midnight_ms(value)
    if current is not None:  # only an empty field is written: HubSpot's value is kept
        same = problem is None and same_value(kind, value, current)
        problem = ALREADY_DETAIL if same else KEPT_DETAIL
    change = FieldChange(
        property=item.property,
        label=item.label,
        value=value,
        current=current,
        write=problem is None,
        reason=problem,
    )
    return change, shown if problem is None else None


# --- Write -----------------------------------------------------------------------------------


async def apply_fill(
    session: AsyncSession,
    hubspot: HubSpot,
    write_id: uuid.UUID,
    *,
    on_written: OnWritten | None = None,
) -> WriteOut:
    """Fills a previewed deal's empty fields, once. A finished write is returned as it is. Raises
    `WriteNotFound` for a row another writer made, `WriteInProgress` while it is being written
    (unless that stopped 5 minutes ago: then it is taken over), and `HubSpotWritesOff` while
    writing is off, before anything is claimed. `on_written` runs when the write is done."""
    row = await get_write(session, write_id)
    if not is_fill(row):
        raise WriteNotFound(str(write_id))
    if row.status == "done":
        return write_out(row)
    taken_over = row.status == "writing"
    kept = row.applied_at or row.created_at
    stalled_before = datetime.now(UTC) - STALLED_AFTER
    if taken_over and kept >= stalled_before:
        raise WriteInProgress(str(write_id))
    if not getattr(hubspot, "writes_allowed", False):
        raise HubSpotWritesOff
    if taken_over:
        claimed = await take_over_write(session, row, stalled_before=stalled_before)
        log.warning("hubspot_deal_fill_taken_over", extra={"write_id": str(write_id)})
    else:
        claimed = await claim_write(session, row)
    claim = Claim.of(claimed)
    plan: dict[str, Any] = copy.deepcopy(claimed.plan or {})
    deal_id = str(plan.get("deal_id") or "")
    try:
        step, written = await _fields_step(session, hubspot, claim, plan, deal_id)
        status: WriteStatus = "failed" if step.status == "failed" else "done"
        await claim.save(
            session,
            {
                "plan": plan,
                "result": steps_json([step]),
                "status": status,
                "error": error_of([step]),
                "finished_at": datetime.now(UTC),
            },
        )
    except (Exception, asyncio.CancelledError):
        await _settle(session, claim, plan)
        raise
    log.info(
        "hubspot_deal_filled",
        extra={
            "write_id": str(write_id),
            "deal_id": deal_id,
            "status": status,
            "written": len(written),
            "held": len(step.held),
        },
    )
    if written:
        await _save_copy(session, deal_id, plan, written)
    out = write_out(await get_write(session, write_id))
    if on_written is not None and status == "done":
        await on_written(session, out)
    return out


async def _fields_step(
    session: AsyncSession,
    hubspot: HubSpot,
    claim: Claim,
    plan: dict[str, Any],
    deal_id: str,
) -> tuple[StepResult, dict[str, str]]:
    """The fill, in one change to the deal, and the values HubSpot has from it now. Each field is
    checked against HubSpot right before: one filled since the preview is held."""
    changes = [FieldChange.model_validate(item) for item in plan.get("fields") or []]
    wanted = [change for change in changes if change.write and change.value.strip()]
    if not wanted:
        return StepResult(step=STEP, status="skipped", detail=NOTHING_DETAIL), {}
    kinds: Mapping[str, Any] = plan.get(KINDS) or {}
    try:
        found = await hubspot.get_object(
            "deals", deal_id, properties=[change.property for change in wanted]
        )
    except HubSpotError as error:
        return failed_step(STEP, error), {}
    if found is None:
        return StepResult(step=STEP, status="failed", detail=DEAL_GONE_DETAIL), {}

    send: dict[str, str] = {}
    there: dict[str, str] = {}
    held: list[FieldChange] = []
    for index, change in enumerate(changes):
        if not (change.write and change.value.strip()):
            continue
        kind = str(kinds.get(change.property, "text"))
        now = found.text(change.property)
        if now is None:
            send[change.property] = change.value
        elif same_value(kind, now, change.value):
            there[change.property] = change.value  # an earlier try landed
        else:
            held.append(change)
            changes[index] = change.model_copy(
                update={
                    "write": False,
                    "current": now,
                    "changed_since": True,
                    "reason": HELD_DETAIL,
                }
            )
    held_names = [change.property for change in held]
    held_words = _held_words(held)
    if held:
        plan["fields"] = [change.model_dump(mode="json") for change in changes]
    if not send:
        if there:
            detail = _join(f"HubSpot already has {_count(len(there))}.", held_words)
            done = StepResult(step=STEP, status="done", detail=detail, held=held_names)
            return done, there
        skipped = StepResult(
            step=STEP, status="skipped", detail=held_words or NOTHING_DETAIL, held=held_names
        )
        return skipped, {}

    await claim.save(session, {"plan": plan})  # still this apply's: nothing is sent otherwise
    try:
        await hubspot.update_object("deals", deal_id, send)
    except HubSpotWriteUncertain:
        if not await _landed(hubspot, deal_id, send, kinds):
            detail = _join(PATCH_UNSURE_DETAIL, held_words)
            return StepResult(step=STEP, status="failed", detail=detail, held=held_names), {}
    except HubSpotError as error:
        failed = failed_step(STEP, error)
        detail = _join(failed.detail or "", held_words)
        return failed.model_copy(update={"detail": detail, "held": held_names}), {}
    detail = _join(f"Filled {_count(len(send) + len(there))}.", held_words)
    return (
        StepResult(step=STEP, status="done", detail=detail, held=held_names),
        {**there, **send},
    )


async def _landed(
    hubspot: HubSpot, deal_id: str, sent: Mapping[str, str], kinds: Mapping[str, Any]
) -> bool:
    """After a change that timed out: whether the deal has every value sent."""
    try:
        found = await hubspot.get_object("deals", deal_id, properties=list(sent))
    except HubSpotError:
        return False
    if found is None:
        return False
    return all(
        same_value(str(kinds.get(name, "text")), found.text(name), value)
        for name, value in sent.items()
    )


def _count(fields: int) -> str:
    return f"{fields} field" if fields == 1 else f"{fields} fields"


def _held_words(held: Sequence[FieldChange]) -> str:
    if not held:
        return ""
    labels = ", ".join(change.label for change in held)
    return f"Filled in HubSpot since the preview, so not written: {labels}."


def _join(*parts: str) -> str:
    return " ".join(part for part in parts if part)


async def _settle(session: AsyncSession, claim: Claim, plan: dict[str, Any]) -> None:
    """An apply stopped part way (a cancel as the backend stops, or an error) settles its write
    at once, while it still holds it: failed, as the change may or may not have landed, and
    sending it again reads the deal first. If even that fails, the write is taken over once
    `STALLED_AFTER` has passed."""
    step = StepResult(step=STEP, status="failed", detail=STOPPED_DETAIL)

    async def settle() -> None:
        with contextlib.suppress(Exception):
            await session.rollback()  # a failed statement leaves the transaction unusable
            await claim.save(
                session,
                {
                    "plan": plan,
                    "result": steps_json([step]),
                    "status": "failed",
                    "error": error_of([step]),
                    "finished_at": datetime.now(UTC),
                },
            )

    log.warning("hubspot_deal_fill_cut_off", extra={"write_id": str(claim.write_id)})
    with contextlib.suppress(Exception, asyncio.CancelledError):
        await asyncio.shield(asyncio.wait_for(settle(), SETTLE_SECONDS))


async def _save_copy(
    session: AsyncSession, deal_id: str, plan: Mapping[str, Any], written: Mapping[str, str]
) -> None:
    """The fields written, into our copy of the deal at once, as the sync saves them: our
    columns (amount, close date, next step) and Contour's own fields in `custom_fields`. A
    failure is logged (its kind only) and never fails the write: the next sync catches up."""
    try:
        fields = load_field_map()
        columns = {hubspot: column for column, hubspot in fields.deals.items()}
        custom = {hubspot: ours for ours, hubspot in fields.deal_custom.items()}
        shown: Mapping[str, Any] = plan.get(SHOWN) or {}
        convert = Converter(Lookups(), Problems())
        row = await session.get(HubSpotDeal, deal_id, populate_existing=True)
        if row is None:
            return
        extra = dict(row.custom_fields or {})
        for name, value in written.items():
            words = str(shown.get(name) or value)
            column = columns.get(name)
            if name in custom:
                text = convert.custom(name, words)  # as text: the words are as HubSpot shows them
                if text is not None:
                    extra[custom[name]] = text
            elif column == "amount_aud":
                row.amount_aud = convert.decimal(words, places=2, below=10**12)
            elif column == "close_date":
                row.close_date = convert.day(words)
            elif column == "next_step":
                row.next_step = convert.text(words, HubSpotDeal, "next_step")
        row.custom_fields = extra
        row.imported_at = datetime.now(UTC)
        await session.commit()
    except Exception as error:
        log.warning(
            "hubspot_deal_copy_not_saved",
            extra={"deal_id": deal_id, "error": type(error).__name__},
        )
        with contextlib.suppress(Exception):
            await session.rollback()
