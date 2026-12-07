"""The website's pages that Finance's answers point at (PLAN-V35 T2-4 and T2-5).

Today's items, the Claims report's numbers and its Do next rows each carry a link. They are made
here, in one place, so the website builds its two pages to these addresses:

- `/finance/claims`: My claims. `?claim=<id>` opens one claim.
- `/finance/approve`: Claims to approve. Its query is the approver's list's own filters, by the
  same names and values as `GET /finance/approver/claims` takes (`status` may repeat, `person`,
  `flag`, `category`, `month`, `paid_month`, `paid_days`, `age`), so a link opens the list with
  the filter that a number counted. `?claim=<id>` opens one claim there.

Reporting's Claims module makes the same links itself (`apps/dashboards/claims.py`): it can't
import this project, and a test checks the two agree.
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Final
from urllib.parse import urlencode

MY_CLAIMS: Final = "/finance/claims"
APPROVE: Final = "/finance/approve"


def my_claim(claim_id: uuid.UUID | str) -> str:
    """My claims, with one claim open."""
    return f"{MY_CLAIMS}?{urlencode({'claim': str(claim_id)})}"


def approve_list(filters: Mapping[str, str | Sequence[str]] | None = None) -> str:
    """Claims to approve, with these filters. A list value repeats its name, like
    `status=sent&status=approved`."""
    if not filters:
        return APPROVE
    return f"{APPROVE}?{urlencode(filters, doseq=True)}"
