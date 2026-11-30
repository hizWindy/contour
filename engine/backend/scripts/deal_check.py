"""Counts what our copy of HubSpot's deals holds, for the Deals tab (PLAN-V29 T5-1 and T5-7).

From engine/backend, at the laptop, after a full sync:

    uv run --no-sync python scripts/deal_check.py

Free and read only: it reads our database in a read-only transaction, never HubSpot, and needs
no key. It prints counts only, never a name or a deal's text, so its answer can go in the plan's
Log: the deals in our copy, the active ones (in a stage HubSpot doesn't mark closed), and how
many active deals have an owner, an amount, a close date, a next step, a time in stage, a last
and a next activity date, contacts (HubSpot's count, and the links in our copy), and each of
Contour's own deal fields (`deal_custom` in core/hubspot/fields.yaml). The counting is
`core.hubspot.deals`, which the tests check.
"""

import asyncio
import sys

from sqlalchemy import text

from core.db.engine import get_engine, get_sessionmaker
from core.hubspot.deals import deal_counts, describe
from core.runtime import loop_factory


async def main() -> int:
    try:
        async with get_sessionmaker()() as session:
            # Nothing here may write: Postgres refuses any change in this transaction.
            await session.execute(text("SET TRANSACTION READ ONLY"))
            counts = await deal_counts(session)
    finally:
        await get_engine().dispose()
    print("\n".join(describe(counts)))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main(), loop_factory=loop_factory()))
