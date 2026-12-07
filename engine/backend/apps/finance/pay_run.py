"""The pay run: a CSV of every approved claim that isn't paid yet (PLAN-V35 choice 16).

One line a claim (person, date, category, amount, GST, client job), by person and then by day.
Then a total for each person, and one for everyone. So the person who pays copies one number a
person into the bank, and the lines above show what it is made of.

An approver's own approved claims are in the file: they are owed like anyone's. Another approver
marks them paid.

Every cell goes through `core/csv_safe.py`: words a person typed (what a claim's job is called, a
person's name) can never run as a formula when the file opens in a spreadsheet. Money is written
as exact decimals, like 84.50: never a float.
"""

import uuid
from datetime import date
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import category_store, claim_store
from apps.finance.claim_store import PAY_RUN_MAX, PayLine
from apps.finance.schemas import NO_CLIENT, to_dollars
from core.csv_safe import Cell, csv_bytes

HEADER: Final = ("Person", "Date", "Category", "Amount", "GST", "Client job")
TOTAL: Final = "Total"
EVERYONE: Final = "Everyone"
CUT: Final = (
    f"Only the first {PAY_RUN_MAX:,} claims are in this file. "
    "Mark them paid, then download the pay run again."
)
MEDIA_TYPE: Final = "text/csv; charset=utf-8"


def file_name(day: date) -> str:
    return f"pay-run-{day.isoformat()}.csv"


def headers(day: date) -> dict[str, str]:
    """A download, never kept by a browser or a proxy, and never read as another type."""
    return {
        "Content-Disposition": f'attachment; filename="{file_name(day)}"',
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
    }


def rows(lines: list[PayLine], categories: dict[str, str]) -> list[tuple[Cell, ...]]:
    """The file's rows: the header, a line a claim, a total a person, and everyone's total."""
    kept = lines[:PAY_RUN_MAX]
    found: list[tuple[Cell, ...]] = [HEADER]
    totals: dict[uuid.UUID, tuple[str, int, int]] = {}
    for line in kept:
        found.append(
            (
                line.person,
                line.spent_on,
                categories.get(line.category, line.category),
                to_dollars(line.amount_cents),
                to_dollars(line.gst_cents),
                line.job_label or NO_CLIENT,
            )
        )
        _, amount, gst = totals.get(line.person_id, (line.person, 0, 0))
        totals[line.person_id] = (line.person, amount + line.amount_cents, gst + line.gst_cents)
    for person, amount, gst in totals.values():  # in the lines' order: by name
        found.append((person, TOTAL, "", to_dollars(amount), to_dollars(gst), ""))
    found.append(
        (
            EVERYONE,
            TOTAL,
            "",
            to_dollars(sum(line.amount_cents for line in kept)),
            to_dollars(sum(line.gst_cents for line in kept)),
            "",
        )
    )
    if len(lines) > PAY_RUN_MAX:
        found.append((CUT, "", "", "", "", ""))
    return found


async def csv_file(session: AsyncSession) -> bytes:
    """The pay run as a CSV file's bytes."""
    lines = await claim_store.pay_lines(session)
    categories = {item.key: item.name for item in await category_store.listed(session)}
    return csv_bytes(rows(lines, categories))
