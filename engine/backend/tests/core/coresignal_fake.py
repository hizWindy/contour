"""A fake Core Signal, and saved answers in the shape its docs show (PLAN-V29 T2-3).

The answers are Enrich answers (`GET /cdapi/v2/company_multi_source/enrich`), shaped like the
docs' Company Record Sample and Growth Signals bundle, read on 30 Nov 2026: the core record's
`company_name`, `website`, `website_domain`, `hq_country` and `employees_count`, and the bundle's
`employees_count_change`, `employees_count_by_month` and `active_job_postings_count_change`. The
first one also holds fields the record has but `fields` never asks for (public phones and emails,
and its people), to prove nothing reads them. Every company, number and person is made up.

`FakeCoreSignal` answers from these through the real parser (`read_record`), so a test sees what
the real client would make of the same answer. It costs nothing and reaches no network.
"""

from collections.abc import Mapping
from copy import deepcopy
from typing import Any

from apps.lead_finder.rules import LeadFinderRules
from core.coresignal.client import CoreSignalError, GrowthRecord, read_record

NORTHWIND = "northwind.com.au"
SAMPLE_LOGISTICS = "samplelogistics.com.au"
SAMPLE_HIRING = "samplehiring.com.au"
SAMPLE_MONTHS = "samplemonths.com.au"


def _months(newest: tuple[int, int], counts: list[int]) -> list[dict[str, Any]]:
    """The monthly counts, newest first, as the docs show them: `{employees_count, date}` with a
    `YYYY-MM-DD` date on the 1st of each month."""
    year, month = newest
    out = []
    for count in counts:
        out.append({"employees_count": count, "date": f"{year:04d}-{month:02d}-01"})
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return out


def _change(current: int, yearly: int, before: int) -> dict[str, Any]:
    """An `..._change` part as the docs show it, with the monthly and quarterly numbers too."""
    return {
        "current": current,
        "change_monthly": 2,
        "change_monthly_percentage": 1.0,
        "change_quarterly": 5,
        "change_quarterly_percentage": 3.0,
        "change_yearly": yearly,
        "change_yearly_percentage": round(yearly * 100 / before, 2) if before else None,
    }


# Northwind grew from 250 to 310 in 12 months (24%) and has 14 job ads open: fast growth, twice.
NORTHWIND_ANSWER: dict[str, Any] = {
    "company_id": 5001234,
    "company_name": "Northwind Logistics Pty Ltd",
    "website": "https://www.northwind.com.au",
    "website_domain": NORTHWIND,
    "hq_country": "Australia",
    "employees_count": 310,
    "employees_count_change": _change(310, 60, 250),
    "employees_count_by_month": _months(
        (2026, 11), [310, 304, 298, 290, 284, 280, 275, 270, 266, 260, 256, 252, 250]
    ),
    "active_job_postings_count_change": _change(14, 9, 5),
    # In the record, never asked for, never kept
    "company_phone_numbers": ["(03) 5550 0100"],
    "company_emails": ["hello@northwind.example"],
    "featured_employees": [
        {"id": "fe_1", "full_name": "Jo Sample", "headline": "CEO at Northwind"},
    ],
}

# Sample Logistics grew 5% (200 to 210) and has 3 job ads open: no sign.
SAMPLE_LOGISTICS_ANSWER: dict[str, Any] = {
    "company_name": "Sample Logistics Pty Ltd",
    "website_domain": SAMPLE_LOGISTICS,
    "hq_country": "Australia",
    "employees_count": 210,
    "employees_count_change": _change(210, 10, 200),
    "employees_count_by_month": _months((2026, 11), [210, 208, 205, 200]),
    "active_job_postings_count_change": _change(3, 1, 2),
}

# Sample Hiring stayed at 120 people but has 12 job ads open: the sign from the jobs alone.
SAMPLE_HIRING_ANSWER: dict[str, Any] = {
    "company_name": "Sample Hiring",
    "website_domain": SAMPLE_HIRING,
    "employees_count": 120,
    "employees_count_change": _change(120, 0, 120),
    "active_job_postings_count_change": _change(12, 7, 5),
}

# Sample Months has no yearly change part: 12 months ago comes from the monthly counts, with dates
# written YYYY-MM, which the search schema allows.
SAMPLE_MONTHS_ANSWER: dict[str, Any] = {
    "company_name": "Sample Months",
    "website_domain": SAMPLE_MONTHS,
    "employees_count": 150,
    "employees_count_by_month": [
        {"employees_count": 150, "date": "2026-10"},
        {"employees_count": 140, "date": "2026-04"},
        {"employees_count": 120, "date": "2025-10"},
    ],
}

ANSWERS: dict[str, dict[str, Any]] = {
    NORTHWIND: NORTHWIND_ANSWER,
    SAMPLE_LOGISTICS: SAMPLE_LOGISTICS_ANSWER,
    SAMPLE_HIRING: SAMPLE_HIRING_ANSWER,
    SAMPLE_MONTHS: SAMPLE_MONTHS_ANSWER,
}


def answer_for(website: str, **changes: Any) -> dict[str, Any]:
    """A copy of one saved answer, with some fields changed."""
    return {**deepcopy(ANSWERS[website]), **changes}


class FakeCoreSignal:
    """Answers like Core Signal's Enrich. Records every website asked in `calls`.

    - `answers`: the JSON Core Signal would send, by website. One not listed is a company Core
      Signal doesn't know (a 404), which costs nothing.
    - `failure`: an error to raise on every call, like a timeout.
    """

    def __init__(
        self,
        answers: Mapping[str, dict[str, Any]] | None = None,
        *,
        failure: CoreSignalError | None = None,
    ) -> None:
        self.answers = dict(ANSWERS if answers is None else answers)
        self.failure = failure
        self.calls: list[str] = []

    async def company_by_website(self, website: str) -> GrowthRecord | None:
        self.calls.append(website)
        if self.failure is not None:
            raise self.failure
        data = self.answers.get(website)
        return None if data is None else read_record(deepcopy(data))


def rules_with_coresignal(rules: LeadFinderRules, **number_changes: Any) -> LeadFinderRules:
    """The rules with `core_signal` listed in `size.growth_sources`, and any change to
    `size.growth_numbers`, like `open_jobs=20`."""
    size = rules.criteria.size
    numbers = size.growth_numbers.model_copy(update=number_changes)
    changed = size.model_copy(update={"growth_sources": ["core_signal"], "growth_numbers": numbers})
    return rules.model_copy(
        update={"criteria": rules.criteria.model_copy(update={"size": changed})}
    )
