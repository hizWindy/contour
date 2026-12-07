"""Finance's routes, under /api/v1/finance (PLAN-V35 Parts 2 and 3).

Finance has a page that needs no tick ("My claims", choice 4), so every route names its own guard:
`open_page()` for one anyone signed in may call, on their own claims only, or
`need("finance.approve")` for an approver's (`core/api/access.py`). The backend won't start while
a route names neither.

Each part of Finance has its own router, joined here: claims in `api_claims.py`, and card coding
in `api_card.py` with Part 3.
"""

from fastapi import APIRouter

router = APIRouter()
