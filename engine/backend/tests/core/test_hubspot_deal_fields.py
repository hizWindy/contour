"""More deal data from HubSpot (PLAN-V29 T5-1), as pure code: no database.

- the field map reads HubSpot's time in stage, last and next activity and count of contacts, and
  Contour's own deal fields, each by our name;
- a custom field is saved as HubSpot's screen shows it, by its kind, with emails and phone numbers
  left out of a text;
- each pipeline stage keeps HubSpot's closed flag, and a deal's contacts are two ids;
- the contacts on deals are read when HubSpot allows it, and skipped with one warning when not;
- a field HubSpot lacks is one warning that names no file;
- the deal check's lines are numbers and fixed words only.

Made-up names only (Northwind, Jo Sample).
"""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from core.hubspot.client import (
    Association,
    HubSpotError,
    HubSpotMissingScope,
    HubSpotObject,
    HubSpotUnavailable,
    Pipeline,
    PropertyInfo,
    Stage,
)
from core.hubspot.deals import DealCounts, describe
from core.hubspot.mapping import (
    CUSTOM_TEXT_CHARS,
    Converter,
    DealContactRow,
    DealStageRow,
    FieldMap,
    Lookups,
    Problems,
    deal_contact_rows,
    deal_row,
    load_field_map,
    stage_rows,
)
from core.hubspot.sync import (
    DEAL_CONTACTS_FAILED,
    DEAL_CONTACTS_WAITING,
    missing_fields,
    read_deal_contacts,
)
from tests.core.hubspot_fake import (
    CUSTOM_DEAL_FIELDS,
    SALES,
    WHALES,
    FakeHubSpot,
    deal_field,
)

FIELDS = load_field_map()
CUSTOM = {
    "decision_maker_tagged": "have_you_tagged_the_decision_maker_",
    "strong_incumbent": "is_there_a_strong_incumbent_",
    "two_contacts_added": "have_you_added_2_relevant_contacts_to_the_deal_",
    "second_contact_talked_to": "have_you_talked_to_a_second_client_contact_",
    "last_connected_call": "last_connected_call",
    "deal_overview": "deal_overview",
    "risks_and_challenges": "risks___challenges",
}
# One more kind than Contour's own fields have: a number.
DEFINITIONS = (*CUSTOM_DEAL_FIELDS, deal_field("contour_points", "number", "number"))


def convert(deal_fields: tuple[PropertyInfo, ...] = DEFINITIONS) -> Converter:
    lookups = Lookups.build(
        owners=[("11", "Jo Sample")],
        pipelines=[SALES, WHALES],
        company_fields=[],
        time_zone="Australia/Melbourne",
        deal_fields=deal_fields,
    )
    return Converter(lookups, Problems())


def deal(**properties: str | None) -> HubSpotObject:
    return HubSpotObject(
        id="501",
        properties={"dealname": "Northwind - Fitout", **properties},
        associations={"companies": (Association("101", True),)},
    )


# --- The field map -----------------------------------------------------------------------------


def test_the_field_map_reads_the_new_deal_fields_and_contours_own() -> None:
    assert {
        column: FIELDS.deals[column]
        for column in ("stage_entered_at", "last_activity", "next_activity_at", "contacts_count")
    } == {
        "stage_entered_at": "hs_v2_date_entered_current_stage",
        "last_activity": "notes_last_updated",
        "next_activity_at": "notes_next_activity_date",
        "contacts_count": "num_associated_contacts",
    }
    assert FIELDS.deal_custom == CUSTOM
    asked = FIELDS.deal_properties()
    assert set(CUSTOM.values()) <= set(asked) and "hs_v2_date_entered_current_stage" in asked
    assert len(asked) == len(set(asked))  # each field once


@pytest.mark.parametrize(
    "custom",
    [
        {"Decision Maker": "have_you_tagged_the_decision_maker_"},  # not a name of ours
        {"decision_maker_tagged": "Has Spaces"},  # not a HubSpot field name
        {"deal_name_again": "dealname"},  # a field `deals` reads already
    ],
)
def test_a_wrong_custom_field_is_refused(custom: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        FieldMap.model_validate(FIELDS.model_dump() | {"deal_custom": custom})


def test_a_field_map_without_custom_fields_still_loads() -> None:
    data = FIELDS.model_dump()
    del data["deal_custom"]
    assert FieldMap.model_validate(data).deal_custom == {}


# --- A deal's new fields -----------------------------------------------------------------------


def test_a_deal_reads_its_time_in_stage_activity_contacts_and_pipeline() -> None:
    row = deal_row(
        deal(
            dealstage="presentationscheduled",
            pipeline="default",
            hs_v2_date_entered_current_stage="2026-09-30T14:30:00Z",
            notes_last_updated="1763251200000",  # milliseconds, as HubSpot also sends
            notes_next_activity_date="2026-12-01T22:00:00.000Z",
            num_associated_contacts="2",
        ),
        FIELDS,
        convert(),
    )
    assert row is not None
    assert (row.pipeline_id, row.stage_id, row.stage) == (
        "default",
        "presentationscheduled",
        "Qualified Deal",
    )
    assert row.stage_entered_at == datetime(2026, 9, 30, 14, 30, tzinfo=UTC)
    assert row.last_activity == datetime(2025, 11, 16, tzinfo=UTC)
    assert row.next_activity_at == datetime(2026, 12, 1, 22, 0, tzinfo=UTC)
    assert row.contacts_count == 2
    assert row.custom_fields == {}  # none of Contour's own fields was filled


def test_contours_own_fields_are_saved_as_hubspot_shows_them() -> None:
    row = deal_row(
        deal(
            have_you_tagged_the_decision_maker_="true",
            is_there_a_strong_incumbent_="not_sure",
            have_you_added_2_relevant_contacts_to_the_deal_="a;b",  # no choices known: as is
            have_you_talked_to_a_second_client_contact_="false",  # a yes/no with no choices
            last_connected_call="2026-11-03T13:30:00Z",  # 4 Nov in Melbourne
            deal_overview=(
                "  Fitout of two floors.\n\n Jo Sample: jo@northwind.example,  0412 345 678 "
            ),
            risks___challenges="<p>A rival firm is <b>pitching</b>.</p><p>Budget not set.</p>",
        ),
        FIELDS,
        convert(),
    )
    assert row is not None
    assert row.custom_fields == {
        "decision_maker_tagged": "Yes",
        "strong_incumbent": "Not sure",
        "two_contacts_added": "a, b",
        "second_contact_talked_to": "No",
        "last_connected_call": "2026-11-04",
        "deal_overview": "Fitout of two floors.\nJo Sample: [email left out], [number left out]",
        "risks_and_challenges": "A rival firm is pitching.\nBudget not set.",
    }
    assert "jo@" not in str(row.model_dump()) and "0412" not in str(row.model_dump())


def test_an_empty_custom_field_is_left_out() -> None:
    row = deal_row(deal(deal_overview="   ", risks___challenges=None), FIELDS, convert())
    assert row is not None and row.custom_fields == {}


def test_a_custom_field_hubspot_didnt_describe_is_read_as_text() -> None:
    c = convert(deal_fields=())
    assert c.custom("have_you_tagged_the_decision_maker_", " true ") == "true"
    assert c.custom("deal_overview", "Call 0412 345 678") == "Call [number left out]"


def test_a_number_a_date_and_a_long_text_by_their_kind() -> None:
    c = convert()
    assert c.custom("contour_points", "1,250.50") == "1250.5"
    assert c.custom("contour_points", "100") == "100"
    assert c.custom("contour_points", "0.0000001") == "0"
    assert c.custom("contour_points", "lots") is None
    assert c.custom("contour_points", "1e999999") is None  # never a million digits
    assert c.problems.bad_value == 2
    as_date = convert((deal_field("last_connected_call", "date", "date"),))
    assert as_date.custom("last_connected_call", "2026-11-03") == "2026-11-03"
    long = c.custom("deal_overview", "word " * 2_000)
    assert long is not None and len(long) <= CUSTOM_TEXT_CHARS
    assert c.problems.cut_to_fit == 1
    assert all("word" not in line for line in c.problems.lines())  # counts only, never values
    # A huge field: only its start is read, and nothing past the cut is kept.
    huge = c.custom("deal_overview", "word " * 5_000 + "jo@northwind.example " + "x" * 50_000)
    assert huge is not None and len(huge) <= CUSTOM_TEXT_CHARS and "@" not in huge


def test_a_deal_with_its_fields_still_needs_a_company() -> None:
    c = convert()
    record = HubSpotObject(id="502", properties={"dealname": "Northwind", "deal_overview": "x"})
    assert deal_row(record, FIELDS, c) is None and c.problems.no_company == 1


# --- Stages and contacts -----------------------------------------------------------------------


def test_each_stage_keeps_hubspots_closed_flag() -> None:
    rows = stage_rows([SALES, WHALES])
    assert [(row.pipeline_id, row.stage_id, row.closed) for row in rows] == [
        ("default", "34700939", False),
        ("default", "presentationscheduled", False),
        ("default", "closedwon", True),
        ("default", "closedlost", True),
        ("default", "contractsent", True),
        ("68405822", "132920979", False),
    ]
    assert rows[1] == DealStageRow(
        pipeline_id="default",
        stage_id="presentationscheduled",
        pipeline="Sales Pipeline",
        label="Qualified Deal",
        display_order=3,
        closed=False,
    )


def test_an_odd_stage_list_is_cut_to_fit_and_never_twice() -> None:
    odd = Pipeline(
        "default",
        "Sales Pipeline",
        (
            Stage("open", "L" * 200, False, 0),
            Stage("open", "Twice", True, 1),  # the same id again: the first stays
            Stage("x" * 65, "Too long an id", False, 2),
        ),
    )
    (row,) = stage_rows([odd, Pipeline("p" * 65, "Too long", (Stage("a", "A", False, 0),))])
    assert (row.stage_id, len(row.label), row.closed) == ("open", 120, False)


def test_a_deals_contacts_are_two_ids_once_each_for_the_deals_read() -> None:
    links = {"501": ("201", "202", "201"), "502": ("203",), "999": ("204",), "503": ("9" * 33,)}
    assert deal_contact_rows(links, ["501", "502", "503", "501"]) == [
        DealContactRow(hubspot_deal_id="501", hubspot_contact_id="201"),
        DealContactRow(hubspot_deal_id="501", hubspot_contact_id="202"),
        DealContactRow(hubspot_deal_id="502", hubspot_contact_id="203"),
    ]


async def test_the_contacts_on_deals_are_read_when_hubspot_allows_it() -> None:
    fake = FakeHubSpot()
    fake.add_deal("501", "101", contacts=["201", "202"])
    fake.add_deal("502", "101")
    assert await read_deal_contacts(fake, ["501", "502"]) == ({"501": ("201", "202")}, [])
    assert "linked_deals_contacts" in fake.calls
    fake.calls.clear()
    assert await read_deal_contacts(fake, []) == ({}, [])
    assert fake.calls == []  # nothing to read, nothing asked


@pytest.mark.parametrize(
    ("error", "warning"),
    [
        (HubSpotMissingScope(["crm.objects.contacts.read"]), DEAL_CONTACTS_WAITING),
        (HubSpotUnavailable("HubSpot is busy", "Too many requests (429)."), DEAL_CONTACTS_FAILED),
    ],
)
async def test_the_contacts_on_deals_are_skipped_with_one_warning(
    error: HubSpotError, warning: str
) -> None:
    fake = FakeHubSpot()
    fake.add_deal("501", "101", contacts=["201"])
    fake.fail["linked_deals_contacts"] = [error]
    assert await read_deal_contacts(fake, ["501"]) == (None, [warning])


# --- The words ---------------------------------------------------------------------------------


def plain_fields(names: list[str]) -> list[PropertyInfo]:
    return [PropertyInfo(name, name, "string", "text", None, False) for name in names]


def test_a_field_hubspot_lacks_is_one_warning_naming_no_file() -> None:
    companies = plain_fields(FIELDS.company_properties())
    deals = plain_fields(FIELDS.deal_properties())
    assert missing_fields(FIELDS, companies, deals) == []
    lacking = ("last_connected_call", "hs_v2_date_entered_current_stage")
    fewer = [item for item in deals if item.name not in lacking]
    assert missing_fields(FIELDS, companies, fewer) == [
        "HubSpot has no deal field named hs_v2_date_entered_current_stage, last_connected_call. "
        "Those stay empty in our copy, and the rest was saved. Tell the developer, who updates "
        "the list of fields the sync reads."
    ]
    (both,) = missing_fields(FIELDS, companies[1:], fewer)
    assert both.startswith(f"HubSpot has no company field named {companies[0].name} and no deal")
    assert ".yaml" not in both and "core/" not in both


def test_the_deal_check_says_numbers_and_never_a_name() -> None:
    counts = DealCounts(
        deals=8_943,
        from_sync=8_943,
        stages=27,
        closed_stages=7,
        unknown_stage=0,
        active=1_204,
        owner=1_150,
        amount=980,
        close_date=1_010,
        next_step=301,
        stage_entered=1_204,
        last_activity=1_100,
        next_activity=402,
        contacts_count=850,
        linked_contacts=0,
        custom={"decision_maker_tagged": 400, "deal_overview": 12},
    )
    lines = describe(counts)
    text = "\n".join(lines)
    assert lines[0] == "Deals in our copy: 8,943 (8,943 from the sync, 0 from an export)."
    assert "Active deals (in a stage HubSpot doesn't mark closed): 1,204." in lines
    assert any(line.startswith("  an owner") and line.endswith("1,150  (96%)") for line in lines)
    assert any("decision_maker_tagged (Contour's own field)" in line for line in lines)
    assert any(line.endswith("0  (0%)") for line in lines)  # contacts linked: none yet
    assert "know" in text and "A full sync" not in text  # every stage is known
    none_active = describe(counts.model_copy(update={"active": 0, "unknown_stage": 5, "owner": 0}))
    assert any(line.endswith("      0") for line in none_active)  # no share of nothing
    assert any("A full sync fills" in line for line in none_active)
