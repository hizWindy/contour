"""Delete and Restore a person (PLAN-V37 Part 2, choices 9 to 13).

**Delete keeps the record.** About 30 columns point at a person and Finance's claims refuse a
removed one, so the row stays: their past work keeps their name (`users.names_of`), and Restore
can bring them back. Delete, in the caller's one transaction:

- switches sign-in off (`active` false) and ends every session. The flag is the same one
  switching off uses, so every place that already skips a switched-off person skips a deleted
  one, and older code (a rollback, PLAN-V37 M2) still keeps them out;
- clears their HubSpot user, so it is free for someone else (the sync never links them again,
  `core.hubspot.owners`); the sign-in log keeps which it was;
- stops their invite link;
- asks each project to forget what it keeps for them only (`core.person_deleted`): Calendar
  deletes their saved Outlook keys, and Companies what AI wrote for them alone (their day plans,
  call tips and week summaries);
- and sets `deleted_at` and `deleted_by`. Nothing is written to HubSpot.

The sign-in log gets "account deleted" with what it changed: whether they could sign in, how many
sessions ended, which HubSpot user they had and how it was matched, whether an invite stopped,
and what each project forgot.

**Restore** brings them back as they were, signed out: sign-in as it was before Delete (read from
that log entry; switched on when the entry is gone), and their HubSpot user only while no other
account has it and it is still an active user in our copy of HubSpot (the same check as setting
one by hand; the review of T2-4). Their Outlook needs connecting again, and an ended invite stays
ended. The log gets "account restored".

Both add to the caller's transaction, whose row for the person is locked. The caller commits.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import audit, invites, sessions
from core.auth.features import is_platform_admin
from core.auth.models import OWNER_MATCHES, User
from core.hubspot import owners
from core.person_deleted import forget_for

if TYPE_CHECKING:
    from core.apps import AppSpec

DELETED = "account_deleted"
RESTORED = "account_restored"


@dataclass(frozen=True)
class Restored:
    hubspot_back: bool  # their HubSpot user came back
    hubspot_taken: bool  # they had one, and another account has it now
    hubspot_archived: bool = False  # they had one, and it isn't active in HubSpot now


def may_delete(user: User, by_id: uuid.UUID | None) -> bool:
    """Nobody deletes their own account or the Platform admin's (choice 11), as for switching
    off. `by_id` is who asks, or None where sign-in is off."""
    return user.id != by_id and not is_platform_admin(user.role)


async def delete(
    db: AsyncSession,
    user: User,
    *,
    app: FastAPI,
    specs: Sequence["AppSpec"],
    by_id: uuid.UUID | None,
    made_by: Mapping[str, object],
    now: datetime,
) -> None:
    """Deletes a person who isn't deleted yet (see the module text). The caller has checked
    `may_delete`, holds the row's lock, and commits."""
    was_active = user.active
    user.active = False
    ended = await sessions.end_for_user(db, user.id, now)
    owner_id, matched_by = user.hubspot_owner_id, user.hubspot_owner_matched_by
    user.hubspot_owner_id = None
    user.hubspot_owner_matched_by = None
    had_invite = invites.has_one(user)
    invites.stop(user)
    forgot = await forget_for(app, db, specs, user.id)
    user.deleted_at = now
    user.deleted_by = by_id
    audit.add_entry(
        db,
        DELETED,
        user_id=user.id,
        details={
            "was_active": was_active,
            "sessions_ended": ended,
            "hubspot_owner_id": owner_id,
            "hubspot_owner_matched_by": matched_by,
            "invite_stopped": had_invite,
            "forgot": forgot,
            **made_by,
        },
        at=now,
    )


async def restore(
    db: AsyncSession, user: User, *, made_by: Mapping[str, object], now: datetime
) -> Restored:
    """Brings a deleted person back (see the module text). The caller holds the row's lock and
    commits."""
    entry = await audit.last_of(db, user.id, DELETED)
    was = entry.details if entry is not None else {}
    owner_id = was.get("hubspot_owner_id")
    matched_by = was.get("hubspot_owner_matched_by")
    back = taken = archived = False
    if isinstance(owner_id, str) and owner_id and user.hubspot_owner_id is None:
        taken = await owners.held_by_another(db, owner_id, user.id)
        archived = not await owners.is_active(db, owner_id)
        if not taken and not archived and not user.no_hubspot_user:
            user.hubspot_owner_id = owner_id
            user.hubspot_owner_matched_by = (
                matched_by if matched_by in OWNER_MATCHES else owners.BY_PERSON
            )
            back = True
    user.active = was.get("was_active") is not False
    user.deleted_at = None
    user.deleted_by = None
    audit.add_entry(
        db,
        RESTORED,
        user_id=user.id,
        details={
            "active": user.active,
            "hubspot_owner_id": owner_id if back else None,
            "hubspot_back": back,
            "hubspot_taken": taken,
            "hubspot_archived": archived,
            **made_by,
        },
        at=now,
    )
    return Restored(hubspot_back=back, hubspot_taken=taken, hubspot_archived=archived)
