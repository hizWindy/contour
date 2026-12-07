"""The export for Xero or MYOB (PLAN-V35 T3-2, choice 24): a month's Coded lines as a CSV file.

- **An export takes every Coded line of the month** and marks it Exported, so it isn't exported
  twice. Lines still To code stay behind for a later export. With nothing Coded: 409
  `nothing_to_export`. Nothing is sent to the accounts: Finance imports the file itself.
- **The same export always gives the same file.** The export keeps which lines it took; an
  Exported line can't change; and the file is built from those lines in a fixed order. So the
  file can be downloaded again at any time and is the same, byte for byte.
- **Undo** (`undo`) takes an export's lines back to Coded and deletes the export, for an import
  that went wrong or a line that needs another code.
- **Two layouts**, both built here. The columns are **TBC**: they follow each one's import
  layout as we know it, and one real import is checked before going live (M3).
  - **Xero** (a precoded bank statement): Date (dd/mm/yyyy), Amount, Payee, Description,
    Reference, Account Code. Money out is below zero, so a spend of A$27.40 is `-27.40` and a
    refund is `27.40`.
  - **MYOB**: Date (dd/mm/yyyy), Memo, Account Number, Debit Amount, Credit Amount. A spend is a
    debit and a refund is a credit, both above zero.
- **No card number leaves in a file.** A line's words were cut when it was saved; they go
  through the same mask (`card_csv.mask_cards`) once more here.
- **Every cell goes through `core/csv_safe.py`.** A description that starts like a formula
  (`=`, `+`, `-`, `@`, a tab or a return) gets a `'` in front, so a spreadsheet shows it as
  text. An amount is a number the code made, written exactly, so `-27.40` stays a number.

Every function that changes something commits its own work.
"""

import uuid
from collections.abc import Sequence
from datetime import date, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import claim_store, export_store, statement_store
from apps.finance.card_csv import mask_cards
from apps.finance.card_schemas import (
    CardExportLayout,
    CardExportOut,
    CardExportsOut,
    CardUndoOut,
)
from apps.finance.export_store import FileLine
from apps.finance.schemas import PersonRef, to_dollars
from apps.finance.statements import GONE, Actor, month_label
from apps.finance.tables import CardExport
from core.api.errors import Problem
from core.csv_safe import Cell, csv_bytes

MEDIA_TYPE: Final = "text/csv; charset=utf-8"
FILE_URL: Final = "/api/v1/finance/card/exports/{id}/file"
XERO_HEADER: Final = ("Date", "Amount", "Payee", "Description", "Reference", "Account Code")
MYOB_HEADER: Final = ("Date", "Memo", "Account Number", "Debit Amount", "Credit Amount")


def export_not_found() -> Problem:
    return Problem(
        404,
        "Export not found",
        "That export isn't there any more. It may have been undone.",
        code="export_not_found",
    )


def nothing_to_export() -> Problem:
    return Problem(
        409,
        "Nothing to export",
        "No line of this month is coded and waiting for an export.",
        code="nothing_to_export",
    )


def file_name(export: CardExport) -> str:
    """A name the server makes, like `card-coding-2026-11-xero-3f2b9c1d.csv`."""
    return f"card-coding-{export.month:%Y-%m}-{export.format}-{export.id.hex[:8]}.csv"


def headers(export: CardExport) -> dict[str, str]:
    """A download, never kept by a browser or a proxy, and never read as another type."""
    return {
        "Content-Disposition": f'attachment; filename="{file_name(export)}"',
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
    }


def day_text(day: date) -> str:
    return f"{day:%d/%m/%Y}"


def xero_rows(lines: Sequence[FileLine]) -> list[tuple[Cell, ...]]:
    """Xero's layout: money out is below zero."""
    rows: list[tuple[Cell, ...]] = [XERO_HEADER]
    for line in lines:
        rows.append(
            (
                day_text(line.spent_on),
                to_dollars(-line.amount_cents),
                mask_cards(line.description),
                mask_cards(line.note or ""),
                mask_cards(line.card_holder or ""),
                line.account_code,
            )
        )
    return rows


def myob_rows(lines: Sequence[FileLine]) -> list[tuple[Cell, ...]]:
    """MYOB's layout: a spend is a debit, a refund is a credit, both above zero."""
    rows: list[tuple[Cell, ...]] = [MYOB_HEADER]
    for line in lines:
        spend = line.amount_cents > 0
        description, note = mask_cards(line.description), mask_cards(line.note or "")
        memo = f"{description} ({note})" if note else description
        rows.append(
            (
                day_text(line.spent_on),
                memo,
                line.account_code,
                to_dollars(line.amount_cents) if spend else "",
                "" if spend else to_dollars(-line.amount_cents),
            )
        )
    return rows


def file_bytes(layout: str, lines: Sequence[FileLine]) -> bytes:
    """The file for these lines in this layout."""
    return csv_bytes(myob_rows(lines) if layout == "myob" else xero_rows(lines))


def export_out(export: CardExport, people: dict[uuid.UUID, str]) -> CardExportOut:
    maker = export.made_by
    return CardExportOut(
        id=export.id,
        month=export.month,
        month_label=month_label(export.month),
        layout=export.format,
        line_count=export.line_count,
        total=to_dollars(export.total_cents),
        made_by=None if maker is None else PersonRef(id=maker, name=people.get(maker, GONE)),
        made_at=export.made_at,
        file_name=file_name(export),
        url=FILE_URL.format(id=export.id),
    )


async def make(
    session: AsyncSession, month: date, layout: CardExportLayout, *, actor: Actor, now: datetime
) -> CardExportOut:
    """Exports the month's Coded lines (see the module text)."""
    taken = await export_store.take_coded(session, month)
    if not taken:
        await session.rollback()
        raise nothing_to_export()
    made = await export_store.add(
        session,
        month=month,
        layout=layout,
        line_ids=[line_id for line_id, _ in taken],
        total_cents=sum(cents for _, cents in taken),
        by=actor.user_id,
        now=now,
    )
    await statement_store.set_last_export(session, month)
    export_id = made.id
    await session.commit()
    return await one(session, export_id)


async def one(session: AsyncSession, export_id: uuid.UUID) -> CardExportOut:
    export = await export_store.get(session, export_id)
    if export is None:
        raise export_not_found()
    people = await claim_store.names(session, [p for p in (export.made_by,) if p])
    return export_out(export, people)


async def listed(
    session: AsyncSession, *, month: date | None, limit: int, offset: int
) -> CardExportsOut:
    items, total = await export_store.page(session, month=month, limit=limit, offset=offset)
    people = await claim_store.names(session, [item.made_by for item in items if item.made_by])
    return CardExportsOut(
        items=[export_out(item, people) for item in items], total=total, limit=limit, offset=offset
    )


async def file(session: AsyncSession, export_id: uuid.UUID) -> tuple[CardExport, bytes]:
    """The export and its file. The same export always gives the same bytes."""
    export = await export_store.get(session, export_id)
    if export is None:
        raise export_not_found()
    lines = await export_store.lines(session, export_id)
    return export, file_bytes(export.format, lines)


async def undo(session: AsyncSession, export_id: uuid.UUID, *, now: datetime) -> CardUndoOut:
    """Undoes an export: its lines are Coded again and can change. 404 `export_not_found` for
    one that was undone already, so a second click changes nothing."""
    export = await export_store.get(session, export_id)
    if export is None:
        raise export_not_found()
    month = export.month
    back = await export_store.undo(session, export_id, now)
    if back is None:
        await session.rollback()
        raise export_not_found()
    await statement_store.set_last_export(session, month)
    await session.commit()
    return CardUndoOut(month=month, lines=back)
