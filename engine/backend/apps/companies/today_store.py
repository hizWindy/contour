"""Today's reads for its tiles (PLAN-V33 T4-1): the names of who is on my meetings.

Our HubSpot copy only: nothing here calls HubSpot or Claude. Each read is one query, however many
items Today has. Names only: never an email address or a phone number.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import String, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.models import HubSpotContact, HubSpotOwner

CONTOUR: str = "contour"
CLIENT: str = "client"


@dataclass(frozen=True)
class PeopleNames:
    """Names from our copy, by id: HubSpot users (Contour's people) and contacts (clients')."""

    owners: dict[str, str] = field(default_factory=dict)
    contacts: dict[str, str] = field(default_factory=dict)


async def people_names(
    session: AsyncSession, owner_ids: Iterable[str], contact_ids: Iterable[str]
) -> PeopleNames:
    """These HubSpot users' and contacts' names, in one query. One with no name is left out."""
    owners = sorted({owner for owner in owner_ids if owner})
    contacts = sorted({contact for contact in contact_ids if contact})
    parts = []
    if owners:
        parts.append(
            select(
                literal(CONTOUR, String).label("side"),
                HubSpotOwner.owner_id.label("id"),
                HubSpotOwner.name.label("name"),
            ).where(HubSpotOwner.owner_id.in_(owners))
        )
    if contacts:
        parts.append(
            select(
                literal(CLIENT, String).label("side"),
                HubSpotContact.hubspot_id.label("id"),
                HubSpotContact.name.label("name"),
            ).where(HubSpotContact.hubspot_id.in_(contacts))
        )
    if not parts:
        return PeopleNames()
    rows = await session.execute(parts[0] if len(parts) == 1 else union_all(*parts))
    found = PeopleNames()
    for side, key, name in rows.all():
        if name:
            (found.owners if side == CONTOUR else found.contacts)[key] = name
    return found
