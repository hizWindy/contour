"""`finance.receipts`: a claim's receipt, the file itself (PLAN-V35 T2-2, choice 18).

One receipt a claim. The file's bytes are loaded by `file` only, for the one route that serves
it: every other read gives the details (type, size, when) and never the bytes. Nothing here says
who may read: the service checks that first (`claims.py`).

The caller commits.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.files import Upload
from apps.finance.tables import Receipt


@dataclass(frozen=True)
class File:
    """A receipt's bytes with the type that was stored."""

    content: bytes
    content_type: str


async def put(session: AsyncSession, claim_id: uuid.UUID, upload: Upload, now: datetime) -> None:
    """Keeps this file as the claim's receipt, in place of the one it had."""
    values = {
        "content": upload.content,
        "content_type": upload.content_type,
        "size_bytes": upload.size,
        "sha256": upload.sha256,
        "created_at": now,
    }
    await session.execute(
        insert(Receipt)
        .values(id=uuid.uuid4(), claim_id=claim_id, **values)
        .on_conflict_do_update(index_elements=[Receipt.claim_id], set_=values)
    )


async def remove(session: AsyncSession, claim_id: uuid.UUID) -> bool:
    """Takes the claim's receipt away. False: it had none."""
    found = await session.execute(
        delete(Receipt).where(Receipt.claim_id == claim_id).returning(Receipt.id)
    )
    return found.scalar() is not None


async def file(session: AsyncSession, claim_id: uuid.UUID) -> File | None:
    """The claim's receipt with its bytes, or None."""
    found = await session.execute(
        select(Receipt.content, Receipt.content_type).where(Receipt.claim_id == claim_id)
    )
    row = found.first()
    return File(content=row.content, content_type=row.content_type) if row else None
