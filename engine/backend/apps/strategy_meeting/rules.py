"""The Strategy meeting's rules that are code, not AI (PLAN-V38). Pure: no database.

Part 1 has two, which the Now tile, Today and the later parts share:

- **Ready** (choice 19): a project is ready when it was updated since the last meeting, or
  nothing new happened since its last update. A project never updated isn't ready. Before the
  first meeting, any saved update makes it ready. "Something new" is the deal's last activity in
  HubSpot's copy (its calls, notes and meetings); the drafts' lane may add Contour HQ's own call
  notes.
- **Who owns a project's update** (choice 3): the deal's HubSpot owner (the BD rep), and its
  Client relations rep, each through the account linked to that HubSpot user. A person without a
  HubSpot user owns nothing: they read.

The later parts add the list's own rules here (sections, quarters, totals and the flags).
"""

import uuid
from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Final

READY_WORDS: Final = "Ready means updated, or nothing new since the last update."


def is_ready(
    *, saved_at: datetime | None, last_meeting_at: datetime | None, new_at: datetime | None
) -> bool:
    """Whether a project is ready (see the module text). `saved_at`: its last saved update.
    `last_meeting_at`: when the last meeting ended (None: no meeting yet). `new_at`: when
    something new last happened on the deal (None: nothing known)."""
    if saved_at is None:
        return False
    if last_meeting_at is None or saved_at >= last_meeting_at:
        return True
    return new_at is None or new_at <= saved_at


def owners(
    deal_owner_id: str | None,
    cr_rep_owner_id: str | None,
    cr_rep_account: uuid.UUID | None,
    linked: Mapping[str, Iterable[uuid.UUID]],
    accounts_with_hubspot: Iterable[uuid.UUID] = (),
) -> frozenset[uuid.UUID]:
    """The accounts that own a project's update. `deal_owner_id`: the deal's HubSpot owner.
    The Client relations rep is a HubSpot owner (`cr_rep_owner_id`, when the field map reads it
    from HubSpot) or an account (`cr_rep_account`, while Contour HQ keeps it). `linked`: the
    accounts linked to each HubSpot owner. `accounts_with_hubspot`: the accounts that have a
    HubSpot user, so a Client relations rep kept in Contour HQ owns only with one."""
    found: set[uuid.UUID] = set()
    for owner_id in (deal_owner_id, cr_rep_owner_id):
        if owner_id:
            found.update(linked.get(owner_id, ()))
    if cr_rep_account is not None and cr_rep_account in set(accounts_with_hubspot):
        found.add(cr_rep_account)
    return frozenset(found)
