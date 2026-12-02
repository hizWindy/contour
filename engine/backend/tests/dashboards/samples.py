"""Made-up facts for the Dashboards' tests (PLAN-V30): a few companies, calls, meetings, leads,
pre-reads and deals around one fixed moment. Every name is made up.

`NOW` is 2 Dec 2026, 9:00 pm in Melbourne (10:00 in UTC), so a whole number of days back is a
whole number of Melbourne days back, and "N days ago" reads as N. It is day 63 of the quarter
that started on 1 Oct: 62 of its 92 days are gone.
"""

from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from apps.dashboards.facts import (
    BdFacts,
    Call,
    Company,
    Deal,
    Meeting,
    NewLead,
    PreReadFact,
    SalesDeal,
    SalesFacts,
    Source,
)
from apps.dashboards.stages import bucket_of
from apps.dashboards.words import MELBOURNE, melbourne_day
from core.config import Settings

NOW = datetime(2026, 12, 2, 10, 0, tzinfo=UTC)  # 9:00 pm in Melbourne (daylight time)
JO, SAM, KIM, LEE = "o1", "o2", "o3", "o4"  # Jo and Sam are in the BD team; Kim and Lee sell
NAMES = {JO: "Jo Sample", SAM: "Sam Sample", KIM: "Kim Sample", LEE: "Lee Sample"}
BD_TEAM = frozenset({JO, SAM})


def ago(days: float) -> datetime:
    return NOW - timedelta(days=days)


def ahead(days: float) -> datetime:
    return NOW + timedelta(days=days)


def call(
    company: str | None,
    owner: str | None,
    days_ago: float,
    *,
    key: str | None = None,
    contact: str | None = None,
    source: Source = "hubspot",
) -> Call:
    made = ago(days_ago)
    return Call(
        key=key or f"{source}:{company}:{days_ago}",
        company_id=company,
        owner_id=owner,
        at=made,
        contact_id=contact,
        source=source,
    )


def meeting(
    meeting_id: str,
    company: str | None,
    owner: str | None,
    days: float,
    *,
    cancelled: bool = False,
) -> Meeting:
    """A meeting `days` from now: below 0 is past."""
    return Meeting(
        id=meeting_id,
        company_id=company,
        owner_id=owner,
        starts_at=NOW + timedelta(days=days),
        cancelled=cancelled,
    )


def company(company_id: str, name: str, owner: str | None = None) -> Company:
    return Company(
        id=company_id,
        name=name,
        owner_id=owner,
        hubspot_url=f"https://app.hubspot.com/contacts/1/company/{company_id}",
    )


def new_lead(company_id: str, days_ago: float, via: Any = "hubspot") -> NewLead:
    return NewLead(company_id=company_id, since=ago(days_ago), via=via)


def deal(deal_id: str, company_id: str, days_ago: float) -> Deal:
    return Deal(id=deal_id, company_id=company_id, opened=melbourne_day(ago(days_ago)))


def pre_read(
    form_id: str, meeting_id: str | None, company_id: str | None, sent_days_ago: float | None
) -> PreReadFact:
    return PreReadFact(
        form_id=form_id,
        meeting_id=meeting_id,
        company_id=company_id,
        sent_at=ago(sent_days_ago) if sent_days_ago is not None else None,
    )


def facts(**parts: Any) -> BdFacts:
    """BdFacts at `NOW`, with the owners' names and the BD team unless said otherwise."""
    made = BdFacts(now=NOW, owner_names=NAMES, team_name="BD", team_owners=BD_TEAM)
    return replace(made, **parts)


def settings(**values: Any) -> Settings:
    """The settings as .env would give them, without the developer's own .env."""
    return Settings(_env_file=None, **values)


def sales_deal(
    deal_id: str,
    company_id: str,
    owner: str | None,
    stage: str,
    *,
    closed: bool | None = False,
    pipeline: str = "Sales Pipeline",
    amount: int | None = None,
    close: date | None = None,
    contact: date | None = None,
    entered: date | None = None,
    order: int | None = None,
    name: str | None = None,
) -> SalesDeal:
    """A deal of the Sales (or Whales) Pipeline. `closed` is HubSpot's flag on its stage (None:
    our copy doesn't know the stage); `contact` its company's last contact."""
    return SalesDeal(
        id=deal_id,
        name=name or f"Deal {deal_id}",
        company_id=company_id,
        pipeline=pipeline,
        stage=stage,
        stage_order=order,
        bucket=bucket_of(stage, closed),
        amount=Decimal(amount) if amount is not None else None,
        close_date=close,
        created=None,
        stage_entered=(
            datetime(entered.year, entered.month, entered.day, 9, tzinfo=MELBOURNE)
            if entered is not None
            else None
        ),
        owner_id=owner,
        last_contact=contact,
        hubspot_url=f"https://app.hubspot.com/contacts/1/deal/{deal_id}",
    )


def sales_facts(**parts: Any) -> SalesFacts:
    """SalesFacts at `NOW`, with the owners' names, unless said otherwise."""
    made = SalesFacts(now=NOW, owner_names=NAMES)
    return replace(made, **parts)
