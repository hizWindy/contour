"""Deals (PLAN-V29 Part 5): each active deal's checks, its rating, what's missing and its next
steps. Its own tab on the website (`apps/deals/`), its backend here, inside the Companies project,
beside Today, call prep and the owners it uses (choice 1).

- `stages.py`: what a deal's stage means on the Companies page (PLAN-V10 B2: open, won, lost or
  dissolved, by its label). It was `apps/companies/deals.py` until this package was made
  (PLAN-V29 T5-2), and its names are still importable from here.
- `checks.py` with `rules.yaml`: the free checks and the rating (choice 31).
- `playbook.py` with `playbook.yaml`: each stage's must-have fields and next steps (choice 32).
- `review.py` with `review.md`: the paid deal review (choice 33), saved in `models.py`.
- `fills.py` with `fills.yaml`, and `update.py`: the fields a review may fill, and "Update
  HubSpot" (choice 34).
- `store.py`, `service.py`, `schemas.py` and `visibility.py`: the tab (choice 36): our copy's
  deals with their companies and contacts, the owner picker, the list, one deal's page and its
  review, and whose deals a person may see (L10).

The Deals tab counts a deal as active when HubSpot doesn't mark its stage closed
(`core.hubspot.deals`, choice 30). The Companies page and the matcher keep their own rule, in
`stages.py`, until Levi says which stages count as won (L7).
"""

from apps.companies.deals.stages import (
    CLOSED_STAGES,
    DISSOLVED_STAGES,
    LOST_STAGES,
    WON_STAGES,
    DealState,
    StageKind,
    stage_kind,
)

__all__ = [
    "CLOSED_STAGES",
    "DISSOLVED_STAGES",
    "LOST_STAGES",
    "WON_STAGES",
    "DealState",
    "StageKind",
    "stage_kind",
]
