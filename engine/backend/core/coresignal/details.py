"""A company's growth numbers as Core Signal has them (PLAN-V29 T2-3).

A saved copy is kept in the database (`lead_finder.coresignal_details`), so a company that costs
14 credits to read is paid for once a month, not once for each run. Every text here came from Core
Signal, not from us: the code that builds one cuts and cleans it first
(apps/lead_finder/coresignal_company.py).

Since PLAN-V34 T5-1 it also keeps the company's own details from the same read (`company`: the
industry, description, founded year, size range, ownership, main phone, general email, every
office and the current senior people), for as long as the copy is used (30 days). They show on
the lead card and never go to Claude.
"""

from datetime import datetime

from pydantic import BaseModel, Field

from core.coresignal.record import CompanyDetails


class CoreSignalCompany(BaseModel):
    website: str = Field(
        description="The website it was asked by: a bare domain, like northwind.com.au"
    )
    name: str | None = Field(description="The company's name as Core Signal has it")
    country: str | None = Field(description="Where its head office is, as Core Signal has it")
    headcount_now: int | None = Field(
        description="The people a professional network lists at the company now. Not its real "
        "staff: a count of profiles."
    )
    headcount_12m_ago: int | None = Field(description="The same count 12 months before")
    open_jobs: int | None = Field(description="The job ads it has open now")
    fetched_at: datetime = Field(description="When Core Signal was asked. A saved copy keeps it.")
    company: CompanyDetails | None = Field(
        None,
        description="The company's own details from the same read (PLAN-V34 T5-1). Empty for a "
        "copy saved before it, or read from a snapshot.",
    )
