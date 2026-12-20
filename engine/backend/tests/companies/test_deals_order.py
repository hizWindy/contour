"""The Deals list's two orders, each row's next-step button, the rating groups and the flag
filter's check (PLAN-V31 T5-1, choices 32 and 35; T4-2). Fast: pure code over made-up deals, no
database. The routes are tested with the database in `test_deals_tab.py`.

Made-up names only (Northwind, Sample Logistics Pty Ltd).
"""

from dataclasses import replace
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, get_args

import pytest

from apps.companies.deals import service
from apps.companies.deals.checks import CHECK_IDS, MELBOURNE, Touch, load_rules
from apps.companies.deals.schemas import NextStep
from apps.companies.deals.store import DealRecord
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.models import HubSpotCompany, HubSpotDeal

TODAY = date(2026, 12, 2)
NOW = datetime.combine(TODAY, time(9, 0), tzinfo=MELBOURNE)
QUIET = 14
# Nothing to flag: a next step, recent contact, a decision maker and three contacts.
CLEAR: dict[str, Any] = {
    "next_step": "Send the floor plan",
    "contacts_count": 3,
    "custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "No"},
    "last_contacted": TODAY - timedelta(days=2),
    "close_date": TODAY + timedelta(days=60),
}
COMPANY = HubSpotCompany(hubspot_id="101", name="Northwind", source="api")


def record(deal_id: str, name: str, *, created: date | None, **more: Any) -> DealRecord:
    values: dict[str, Any] = {
        "hubspot_deal_id": deal_id,
        "hubspot_company_id": "101",
        "name": name,
        "pipeline": "Sales Pipeline",
        "stage": "Qualified Deal",
        "owner_id": "o1",
        "amount_aud": Decimal("100000.00"),
        "created_in_hubspot": created,
        "source": "api",
    }
    deal = HubSpotDeal(**(values | CLEAR | more))
    return DealRecord(deal=deal, company=COMPANY, contacts=None, active=True)


def ago(days: int) -> date:
    return TODAY - timedelta(days=days)


RECORDS = [
    # red: no next step, and no contact for 40 days
    record("1", "Northwind - Fitout", created=ago(200), next_step=None, last_contacted=ago(40)),
    # amber: its close date passed; the newest of all
    record("2", "Northwind - Level 2", created=ago(1), close_date=ago(5)),
    # green, created 10 days ago
    record("3", "Sample Logistics - Office", created=ago(10)),
    # green, no created date: last in its group, and last of all when newest first
    record("4", "Sample Logistics - Annex", created=None, amount_aud=None),
    # green, created the same day as 3: the name decides ("annex" before "office")
    record("5", "Sample Logistics - Annex", created=ago(10)),
]


async def rows(sort: service.ListOrder) -> list[str]:
    rated = await service.rate_all(RECORDS, TODAY, QUIET)
    return [item.row.deal_id for item in service.order_of(rated, sort)]


async def test_newest_first_by_hubspots_created_date_with_none_last() -> None:
    assert await rows("newest") == ["2", "5", "3", "1", "4"]


async def test_by_rating_is_red_amber_then_green_newest_first_inside_each() -> None:
    assert await rows("rating") == ["1", "2", "5", "3", "4"]


async def test_today_and_the_assistant_keep_the_most_urgent_order() -> None:
    """Red first, then more flags, the more important top flag, the sooner close date, the
    name: green 3 and 5 share a close date, so the name puts 5 ("Annex") first."""
    assert await rows("urgent") == ["1", "2", "4", "5", "3"]
    rated = await service.in_order(RECORDS, settings=Settings(_env_file=None), now=NOW)
    assert [item.row.deal_id for item in rated] == ["1", "2", "4", "5", "3"]


async def test_a_flag_that_doesnt_count_never_moves_a_deal_ahead_in_the_most_urgent_order() -> None:
    """PLAN-V40 T1-5, finding 8. Two amber deals: one with no contact (1 flag), one with few
    contacts and two engagement flags (3 flags, 1 that counts). No contact is the more important
    flag, so that deal stays first, as before the engagement checks came."""
    quiet = record("7", "Northwind - Quiet", created=ago(5), last_contacted=ago(40))
    one_call = Touch(at=NOW - timedelta(days=3), contact="201")
    busy = replace(
        record("8", "Northwind - Busy", created=ago(5), contacts_count=1), touches=(one_call,)
    )
    rated = {item.row.deal_id: item for item in await service.rate_all([busy, quiet], TODAY, QUIET)}
    assert rated["7"].row.flag_ids == ["no_contact"]
    assert rated["8"].row.flag_ids == ["few_contacts", "no_meeting", "one_person"]
    assert rated["7"].row.rating == rated["8"].row.rating == "amber"

    assert [item.row.deal_id for item in service.order_of(list(rated.values()))] == ["7", "8"]

    # With the same counting flags and the same top flag, more flags of any kind come first.
    alone = record("9", "Northwind - Alone", created=ago(5), contacts_count=1)
    again = await service.rate_all([alone, busy], TODAY, QUIET)
    assert again[0].row.flag_ids == ["few_contacts"]
    assert [item.row.deal_id for item in service.order_of(again)] == ["8", "9"]


async def test_each_row_has_its_created_date_flags_stage_day_and_next_step() -> None:
    rated = {item.row.deal_id: item.row for item in await service.rate_all(RECORDS, TODAY, QUIET)}
    red, amber, green = rated["1"], rated["2"], rated["3"]
    assert (red.created_in_hubspot, red.flag_ids, red.next_step) == (
        ago(200),
        ["no_next_step", "no_contact"],
        "set_next_step",
    )
    assert (amber.flag_ids, amber.next_step) == (["close_date_passed"], "fix_close_date")
    assert (green.flag_ids, green.next_step, green.top_flag) == ([], "open", None)
    assert rated["4"].created_in_hubspot is None
    assert red.stage_entered is None and red.days_in_stage is None  # not known yet


def test_every_flag_has_its_next_step_button() -> None:
    """Choice 35: call prep for no contact and a stuck deal; the fill for an empty next step;
    the close date; a contact for the three about people; open for a named rival."""
    assert set(service.NEXT_STEPS) == set(CHECK_IDS)
    assert set(service.NEXT_STEPS.values()) <= set(get_args(NextStep))
    assert service.NEXT_STEPS == {
        "close_date_passed": "fix_close_date",
        "no_next_step": "set_next_step",
        "no_contact": "call_now",
        "stuck_in_stage": "call_now",
        "senior_not_contacted": "add_contact",
        "no_decision_maker": "add_contact",
        "incumbent_or_competitor": "open",
        "few_contacts": "add_contact",
        # PLAN-V40 choice 6: the three engagement checks.
        "no_meeting": "call_now",
        "one_person": "call_now",
        "close_after_lease": "fix_close_date",
    }


async def test_the_groups_count_every_deal_and_add_up_the_amounts() -> None:
    rated = await service.rate_all(RECORDS, TODAY, QUIET)
    groups = service.groups_of([item.row for item in rated]).model_dump()
    assert groups == {
        "all": {"count": 5, "value_aud": Decimal("400000.00")},  # 4 has no amount
        "red": {"count": 1, "value_aud": Decimal("100000.00")},
        "amber": {"count": 1, "value_aud": Decimal("100000.00")},
        "green": {"count": 3, "value_aud": Decimal("200000.00")},
    }
    empty = service.groups_of([]).model_dump()
    assert empty["all"] == {"count": 0, "value_aud": Decimal("0.00")}


def test_a_flag_filter_is_one_of_the_rules_flags() -> None:
    assert {rule.id for rule in load_rules().checks} == set(CHECK_IDS)
    for flag in CHECK_IDS:
        assert service.known_flag(flag) == flag
    assert service.known_flag(None) is None
    assert service.known_flag("  ") is None  # blank: no filter
    for wrong in ("too_quiet", "Close date passed", "close_date_passed "):
        with pytest.raises(Problem) as refused:
            service.known_flag(wrong)
        assert (refused.value.status, refused.value.code) == (422, "unknown_flag")
        assert refused.value.detail == service.UNKNOWN_FLAG_DETAIL
