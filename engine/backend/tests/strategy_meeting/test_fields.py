"""The field map (PLAN-V38 T1-3, choice 5): a mapped field is read from Contour HQ's copy of
HubSpot, an unmapped one from Contour HQ, and description and location show nothing until they
are mapped. The settings refuse a deal's stage, the deal's other own fields (T1-6) and a field
mapped twice. Pure: no database. Made-up deals only (Northwind)."""

from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError

from apps.strategy_meeting import fields
from apps.strategy_meeting.fields import TAB_FIELDS
from core.config import DEAL_OWN_FIELDS, STRATEGY_FIELDS, STRATEGY_READ_ONLY, Settings
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotDeal


def plain(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


def northwind() -> HubSpotDeal:
    return HubSpotDeal(
        hubspot_deal_id="9",
        hubspot_company_id="101",
        name="Northwind fit-out",
        amount_aud=Decimal("2500000.00"),
        close_date=date(2027, 3, 31),
        next_step="Send the test fit",
        custom_fields={
            "deal_overview": "A two-floor fit-out in the CBD.",
            "risks_and_challenges": "A strong incumbent.",
            "last_connected_call": "2026-12-01",
        },
        source="api",
    )


def test_the_tabs_fields_are_the_settings_fields() -> None:
    assert set(TAB_FIELDS) == set(STRATEGY_FIELDS)
    assert {"description", "location"} == STRATEGY_READ_ONLY


def test_every_field_starts_kept_in_contour_hq_and_the_tab_works_the_same() -> None:
    settings = plain()
    for field in TAB_FIELDS:
        place = fields.place(settings, field)
        assert place.hubspot is None
        assert place.where == ("nowhere" if field in STRATEGY_READ_ONLY else "contour")
    assert fields.value(settings, "status", northwind(), "Layout agreed.") == "Layout agreed."
    assert fields.value(settings, "rating", None, "4") == "4"
    assert fields.writable(settings) == {}


def test_description_and_location_show_nothing_until_mapped_and_are_never_written() -> None:
    assert fields.value(plain(), "description", northwind(), "kept") is None
    mapped = plain(
        strategy_meeting_field_description="deal_overview",
        strategy_meeting_field_location="location",
    )
    assert fields.value(mapped, "description", northwind(), None) == (
        "A two-floor fit-out in the CBD."
    )
    assert fields.writable(mapped) == {}


def test_a_mapped_field_reads_the_hubspot_copy_never_contour_hqs_own() -> None:
    settings = plain(
        strategy_meeting_field_status="deal_overview",  # one of Contour's own: custom_fields
        strategy_meeting_field_next_action="risks___challenges",  # by HubSpot's own name
        strategy_meeting_field_strategy_date="last_connected_call",
        strategy_meeting_field_cr_rep="pre_construction_manager",  # not copied yet (S2)
    )
    deal = northwind()
    assert fields.value(settings, "status", deal, "kept") == "A two-floor fit-out in the CBD."
    assert fields.value(settings, "next_action", deal, "kept") == "A strong incumbent."
    assert fields.value(settings, "strategy_date", deal, None) == "2026-12-01"
    # The copy doesn't read it yet: it shows nothing until fields.yaml names it.
    assert not fields.copied("pre_construction_manager")
    assert fields.value(settings, "cr_rep", deal, "kept") is None
    assert fields.value(settings, "status", None, "kept") is None  # the deal isn't in the copy
    assert fields.writable(settings) == {
        "status": "deal_overview",
        "next_action": "risks___challenges",
        "cr_rep": "pre_construction_manager",
        "strategy_date": "last_connected_call",
    }


def test_the_copy_reads_a_deals_own_field_as_the_screen_shows_it() -> None:
    deal = northwind()
    assert fields.copy_value(deal, "hs_next_step") == "Send the test fit"
    assert fields.copy_value(deal, "closedate") == "2027-03-31"
    assert fields.copy_value(deal, "amount") == "2500000"  # whole, as written


def test_the_meeting_settings_say_where_the_status_update_is_saved() -> None:
    assert fields.saved_to(plain()) == "The status update is kept in Contour HQ."
    mapped = plain(strategy_meeting_field_status="sales_meeting_notes")
    assert fields.saved_to(mapped) == (
        "The status update is saved to HubSpot's Sales Meeting Notes."
    )
    assert fields.field_words("pre_construction_manager") == "Pre Construction Manager"


@pytest.mark.parametrize("stage", ["dealstage", "pipeline"])
def test_the_field_map_never_names_a_deals_stage(stage: str) -> None:
    with pytest.raises(ValidationError) as caught:
        plain(strategy_meeting_field_list=stage)
    [problem] = caught.value.errors()
    assert problem["loc"] == ("strategy_meeting_field_list",)
    assert "never mapped" in problem["msg"]


@pytest.mark.parametrize("own", sorted(DEAL_OWN_FIELDS - {"dealstage", "pipeline"}))
def test_the_field_map_never_names_one_of_the_deals_own_fields(own: str) -> None:
    """Mapped to the close date, saving the status update would write over it."""
    with pytest.raises(ValidationError) as caught:
        plain(strategy_meeting_field_status=own)
    [problem] = caught.value.errors()
    assert problem["loc"] == ("strategy_meeting_field_status",)
    assert problem["msg"] == (
        f"{own} is one of the deal's own fields, like its name, owner, amount or close date: "
        "never mapped."
    )


def test_the_deals_own_fields_are_every_field_the_copy_reads() -> None:
    copied = set(load_field_map().deals.values())
    assert {
        "closedate",
        "amount",
        "dealname",
        "hubspot_owner_id",
        "dealstage",
        "pipeline",
    } <= copied
    assert copied == DEAL_OWN_FIELDS  # a new line in fields.yaml's deals: joins the list


def test_one_hubspot_field_holds_one_of_the_tabs_fields() -> None:
    with pytest.raises(ValidationError) as caught:
        plain(
            strategy_meeting_field_status="sales_meeting_notes",
            strategy_meeting_field_next_action="sales_meeting_notes",
        )
    assert sorted(problem["loc"][0] for problem in caught.value.errors()) == [
        "strategy_meeting_field_next_action",
        "strategy_meeting_field_status",
    ]


def test_the_meetings_own_settings_refuse_in_plain_words() -> None:
    with pytest.raises(ValidationError) as caught:
        plain(strategy_meeting_count_from="2026-02-31")
    assert "This isn't a real day" in str(caught.value)
    with pytest.raises(ValidationError) as caught:
        plain(strategy_meeting_minutes_to="jo.sample@contourinteriors.com.au, not an address")
    words = [problem["msg"] for problem in caught.value.errors()]
    assert all("strategy_meeting" not in text for text in words), words
    assert plain(
        strategy_meeting_minutes_to="Jo.Sample@Example.test"
    ).strategy_meeting_minutes_to == ["jo.sample@example.test"]
