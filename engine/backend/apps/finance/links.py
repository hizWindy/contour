"""The website's pages that Finance's answers point at (PLAN-V35 T2-4, T2-5 and T3-5).

Today's items, the Claims and Card coding reports' numbers and their Do next rows each carry a
link. They are made here, in one place, so the website builds its pages to these addresses:

- `/finance/claims`: My claims. `?claim=<id>` opens one claim.
- `/finance/approve`: Claims to approve. Its query is the approver's list's own filters, by the
  same names and values as `GET /finance/approver/claims` takes (`status` may repeat, `person`,
  `flag`, `category`, `month`, `paid_month`, `paid_days`, `age`), so a link opens the list with
  the filter that a number counted. `?claim=<id>` opens one claim there.
- `/finance/card`: Card coding. Its query is the line list's own filters, by the same names and
  values as `GET /finance/card/lines` takes (`month` as YYYY-MM, `statement`, `status` may
  repeat, `account`, `card_holder`, `suggestion`, `receipt`, `q`, `sort`), so a link opens the
  list with the filter that a number counted.

Reporting's Claims and Card coding modules make the same links themselves
(`apps/dashboards/claims.py`, `apps/dashboards/card_coding.py`): they can't import this project,
and a test checks the two agree.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import date
from typing import Final
from urllib.parse import urlencode

MY_CLAIMS: Final = "/finance/claims"
APPROVE: Final = "/finance/approve"
CARD: Final = "/finance/card"


def my_claim(claim_id: uuid.UUID | str) -> str:
    """My claims, with one claim open."""
    return f"{MY_CLAIMS}?{urlencode({'claim': str(claim_id)})}"


def approve_list(filters: Mapping[str, str | Sequence[str]] | None = None) -> str:
    """Claims to approve, with these filters. A list value repeats its name, like
    `status=sent&status=approved`."""
    if not filters:
        return APPROVE
    return f"{APPROVE}?{urlencode(filters, doseq=True)}"


def month_text(month: date) -> str:
    """A month as the filters take it, like 2026-11."""
    return f"{month:%Y-%m}"


def card_list(
    month: date | None = None, filters: Mapping[str, str | Sequence[str]] | None = None
) -> str:
    """Card coding, on this statement month, with these filters of the line list."""
    query: dict[str, str | Sequence[str]] = {}
    if month is not None:
        query["month"] = month_text(month)
    query.update(filters or {})
    if not query:
        return CARD
    return f"{CARD}?{urlencode(query, doseq=True)}"
