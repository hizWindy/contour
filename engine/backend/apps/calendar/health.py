"""Calendar's facts for Admin's Health row "Outlook calendar" (PLAN-V35 T6-2): how many people
are connected, how many must connect again, and the last error in plain words. Counts only:
never a token, and never anyone's address."""

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import connection_store
from core.health.outlook import OutlookFacts


async def outlook_facts(session: AsyncSession) -> OutlookFacts:
    counts = await connection_store.counts(session)
    return OutlookFacts(
        connected=counts.connected,
        reconnect=counts.reconnect,
        last_error=counts.last_error,
        last_error_at=counts.last_error_at,
    )
