"""Finance's routes, under /api/v1/finance (PLAN-V35 Parts 2 and 3).

Finance is a project with an open page (`AppSpec.open_to_all`, choice 4): anyone signed in
reaches this router, and every route names its own guard, `open_page()` or `need(...)`. The
backend won't start while one names neither.

- Claims (`api_claims.py`, T2-2).
- Card coding (`api_card.py`, T3-2 and T3-3), under `/card`.
"""

from fastapi import APIRouter

from apps.finance import api_card, api_claims

router = APIRouter()
router.include_router(api_claims.router)
router.include_router(api_card.router)
