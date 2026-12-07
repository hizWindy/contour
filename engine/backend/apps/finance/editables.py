"""What Admin's Data tab may change in Finance's tables (PLAN-V35 T2-2; PLAN-V26 choice 18).

**Claim categories** only: a category's name, and whether it can still be picked. A category is
never deleted there, because claims point at it: switch it off instead, and the claims that have
it keep it. Its key never changes. A new category isn't added there yet (TBC).

Claims and receipts are read only in the Data tab: a claim changes on the Finance tab, by its
own steps, and a receipt's file never shows there at all.
"""

from datetime import datetime
from typing import Any, Final

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.tables import LIMITS, Category
from core.data.edits import Choice, Editable, Field, Row, ValueRefused, Values

YES: Final = "yes"
NO: Final = "no"

FIELDS: Final = (
    Field("name", "Category", max_chars=LIMITS["category.name"], required=True),
    Field(
        "active",
        "Can be picked",
        kind="choice",
        required=True,
        choices=(Choice(YES, "Yes"), Choice(NO, "No: claims that have it keep it")),
    ),
)


def read(row: Row, field: Field) -> str | None:
    if field.key == "active":
        return YES if row.get("active") else NO
    value = row.get(field.stored_in)
    return None if value is None else str(value)


async def columns(db: AsyncSession, row: Row, values: Values, now: datetime) -> dict[str, Any]:
    changed: dict[str, Any] = {}
    if "name" in values:
        name = " ".join((values["name"] or "").split())
        if not name:
            raise ValueRefused("name", "Category can't be empty.")
        taken = await db.scalar(
            select(Category.key).where(
                func.lower(Category.name) == name.lower(), Category.key != row["key"]
            )
        )
        if taken is not None:
            raise ValueRefused("name", "Another category has that name.")
        changed["name"] = name
    if "active" in values:
        changed["active"] = values["active"] == YES
    return changed


CATEGORIES: Final = Editable("finance.categories", FIELDS, read=read, columns=columns)
EDITABLES: Final = (CATEGORIES,)
