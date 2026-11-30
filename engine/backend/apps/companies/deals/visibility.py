"""Who may see which deals on the Deals tab (PLAN-V29 choice 36, L10), in one place.

The routes check the Deals tick (`companies.deals`); a Viewer reads, but never starts a review or
updates HubSpot. Beyond the tick, whose deals a person may see is `may_see_deal`: everyone's, for
now (TBC with Levi, L10). The list, the owner picker, a deal's page, its review and its fills all
ask it, so Levi's answer changes this one function.
"""

from dataclasses import dataclass

from core.api.access import can_feature
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext

RESEARCH = "companies.research"  # a review made with a research report needs this tick too


@dataclass(frozen=True)
class DealAccess:
    """The person looking at deals: their account (None while sign-in is off), their HubSpot
    owner, whether they may see research reports, and whether they only read (a Viewer)."""

    auth: AuthContext | None
    me: str | None  # their HubSpot owner id, when their account is linked
    reports: bool  # the Research tick: a review made with a research report
    reads_only: bool  # a Viewer: never starts a review, never updates HubSpot

    @classmethod
    def of(cls, auth: AuthContext | None) -> "DealAccess":
        owner = auth.user.hubspot_owner_id if auth is not None else None
        return cls(
            auth=auth,
            me=(owner or "").strip() or None,
            reports=can_feature(auth, RESEARCH),
            reads_only=auth is not None and is_viewer(auth.user.role),
        )


def may_see_deal(access: DealAccess, owner_id: str | None) -> bool:
    """Whether this person may see a deal owned by `owner_id` (None: no owner). Everyone with the
    Deals tick sees every owner's deals, for now (TBC with Levi, L10)."""
    return True
