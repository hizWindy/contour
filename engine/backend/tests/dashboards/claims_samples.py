"""Made-up claims for the Claims dashboard's tests (PLAN-V35 T2-5), worked out by hand.

`NOW` is 2 Dec 2026, 9:00 pm in Melbourne, so "N days ago" is N Melbourne days. This month is
December (1 and 2 Dec so far); last month is November. The claim limit is A$500 and the goal is
7 days. Every name is made up.

Paid (sent, then the pay date, so the days it took):

| Claim | Sent          | Paid    | Days | Amount  | Category  | Spent  |
|-------|---------------|---------|------|---------|-----------|--------|
| P1    | 22 Nov (10d)  | 26 Nov  | 4    | 100.00  | travel    | 20 Nov |
| P2    | 12 Nov (20d)  | 14 Nov  | 2    | 50.00   | meals     | 10 Nov |
| P3    | 23 Nov (9d)   | 2 Dec   | 9    | 200.00  | travel    | 1 Dec  |
| P4    | 29 Nov (3d)   | 1 Dec   | 2    | 30.50   | office    | 28 Nov |
| P5    | 18 Oct (45d)  | 28 Oct  | 10   | 80.00   | travel    | 15 Oct |
| P6    | 27 Oct (36d)  | 2 Nov   | 6    | 20.00   | meals     | 25 Oct |

- **Days to repay** (paid 3 Nov to 2 Dec: P1 to P4): 2, 2, 4, 9, so the median is 3. The 30
  days before (paid 4 Oct to 2 Nov: P5, P6): 6 and 10, median 8. Down 5.
- **Paid this month** (1 and 2 Dec): P3 + P4 = 230.50. The same point last month (1 and 2 Nov):
  P6 = 20.00. Up 210.50.

Not paid yet:

| Claim | Step     | Sent | Amount | Receipt | Category  | Spent  | Person | Flags               |
|-------|----------|------|--------|---------|-----------|--------|--------|---------------------|
| W1    | sent     | 1d   | 40.00  | yes     | travel    | 1 Dec  | Jo     | none                |
| W2    | sent     | 5d   | 600.00 | yes     | materials | 26 Nov | Pat    | over the limit      |
| W3    | approved | 9d   | 75.25  | yes     | meals     | 20 Nov | Jo     | waiting             |
| W4    | sent     | 12d  | 10.00  | no      | office    | 19 Nov | Sam    | no receipt, waiting |
| W5    | approved | 2d   | 20.00  | no      | travel    | 30 Nov | Sam    | no receipt          |

- **Money waiting**: 40 + 600 + 75.25 + 10 + 20 = 745.25, in 5 claims: 3 to approve, 2 approved.
- **Problems to check**: W2, W3, W4 and W5: 4 (2 no receipt, 1 over the limit, 2 waiting).
- **By age**: 0 to 2 days: W1 + W5 = 60.00. 3 to 7: W2 = 600.00. 8 or more: W3 + W4 = 85.25.
- **To approve**, the longest wait first: W4, W2, W1.

B1 was sent back (999.00, travel, spent 1 Dec): it waits on its person, so it is in no number.

**Spend by category** (sent, approved or paid, by the day of the spend):

- December: travel = P3 200 + W1 40 = 240.00 (2 claims).
- November: travel = P1 100 + W5 20 = 120.00; meals = P2 50 + W3 75.25 = 125.25; office = P4
  30.50 + W4 10 = 40.50; materials = W2 600.00.
- P5 and P6 were spent in October: in neither month.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Final

from apps.dashboards.claims import ClaimsFacts
from core.dashboard_facts import ClaimFact

NOW: Final = datetime(2026, 12, 2, 10, 0, tzinfo=UTC)  # 9:00 pm in Melbourne
JO, PAT, SAM = (uuid.UUID(int=number) for number in (1, 2, 3))
NAMES: Final = {JO: "Jo Sample", PAT: "Pat Sample", SAM: "Sam Sample"}
CATEGORIES: Final = {
    "travel": "Travel and parking",
    "meals": "Meals and entertainment",
    "office": "Office supplies",
    "materials": "Materials and samples",
}


def claim(
    key: str,
    status: str,
    sent_days_ago: int,
    cents: int,
    category: str,
    spent_on: date,
    *,
    paid_on: date | None = None,
    receipt: bool = True,
    person: uuid.UUID = JO,
) -> ClaimFact:
    return ClaimFact(
        id=key,
        person_id=person,
        status=status,
        spent_on=spent_on,
        category=category,
        category_name=CATEGORIES[category],
        amount_cents=cents,
        sent_at=NOW - timedelta(days=sent_days_ago),
        paid_on=paid_on,
        has_receipt=receipt,
    )


def nov(day: int) -> date:
    return date(2026, 11, day)


def dec(day: int) -> date:
    return date(2026, 12, day)


def october(day: int) -> date:
    return date(2026, 10, day)


CLAIMS: Final = (
    claim("P1", "paid", 10, 10000, "travel", nov(20), paid_on=nov(26)),
    claim("P2", "paid", 20, 5000, "meals", nov(10), paid_on=nov(14)),
    claim("P3", "paid", 9, 20000, "travel", dec(1), paid_on=dec(2)),
    claim("P4", "paid", 3, 3050, "office", nov(28), paid_on=dec(1)),
    claim("P5", "paid", 45, 8000, "travel", october(15), paid_on=october(28)),
    claim("P6", "paid", 36, 2000, "meals", october(25), paid_on=nov(2)),
    claim("W1", "sent", 1, 4000, "travel", dec(1), person=JO),
    claim("W2", "sent", 5, 60000, "materials", nov(26), person=PAT),
    claim("W3", "approved", 9, 7525, "meals", nov(20), person=JO),
    claim("W4", "sent", 12, 1000, "office", nov(19), receipt=False, person=SAM),
    claim("W5", "approved", 2, 2000, "travel", nov(30), receipt=False, person=SAM),
    claim("B1", "sent_back", 4, 99900, "travel", dec(1), person=PAT),
)


def facts(*claims: ClaimFact, counted: bool = True) -> ClaimsFacts:
    return ClaimsFacts(now=NOW, claims=claims or CLAIMS, names=NAMES, counted=counted)
