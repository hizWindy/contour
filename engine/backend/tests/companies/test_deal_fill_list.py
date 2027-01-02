"""The deal fields a review may fill (PLAN-V29 T5-4, `apps/companies/deals/fills.yaml`), and the
values "Update HubSpot" sends. Pure code: no database, no HubSpot, no Claude.

- the list names fields the HubSpot field map has, with HubSpot's names taken from the map, and
  leaves out the two a call note can't tell;
- a wrong list stops the backend at start-up, naming the field;
- a number loses its $ and commas, and a fill off the list, or with an email address or a phone
  number, is never sent;
- the card's words are the plan's.
"""

import uuid
from datetime import date
from pathlib import Path

import pytest
from pydantic import ValidationError

from apps.companies.deals import update
from apps.companies.deals.fills import fill_field, fill_fields, read_fills
from apps.companies.deals.review import ReviewFill
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotWrite
from tests.companies.test_deal_review import LONG_NUMBER


def test_the_list_names_fields_the_map_has_with_hubspots_names() -> None:
    listed = {field.id: field for field in fill_fields()}
    assert list(listed) == [
        "next_step",
        "close_date",
        "amount",
        "strong_incumbent",
        "second_contact_talked_to",
        "last_connected_call",
        "deal_overview",
        "risks_and_challenges",
    ]
    assert (listed["amount"].hubspot, listed["close_date"].hubspot) == ("amount", "closedate")
    assert listed["next_step"].hubspot == "hs_next_step"
    custom = load_field_map().deal_custom
    assert listed["second_contact_talked_to"].hubspot == custom["second_contact_talked_to"]
    assert "decision_maker_tagged" not in listed and "two_contacts_added" not in listed
    assert fill_field("decision_maker_tagged") is None
    # No hint looks like a phone number to the review's own check (a real date would).
    assert not [field.id for field in listed.values() if LONG_NUMBER.search(field.hint)]


@pytest.mark.parametrize(
    ("text", "error"),
    [
        ("fields:\n  - {id: office_size, label: Size, kind: text, hint: a size}\n", "office_size"),
        ("fields:\n  - {id: amount, label: Amount, kind: text, hint: digits}\n", "takes a number"),
        (
            "fields:\n  - {id: amount, label: A, kind: number, hint: x}\n"
            "  - {id: amount, label: B, kind: number, hint: x}\n",
            "same id",
        ),
        ("fields:\n  - {id: amount, label: A, kind: money, hint: x}\n", "kind"),
        ("fields:\n  - {id: amount, label: A, kind: number, hint: x, more: 1}\n", "more"),
        ("fields: []\n", "fields"),
    ],
)
def test_a_wrong_list_stops_the_backend(tmp_path: Path, text: str, error: str) -> None:
    path = tmp_path / "fills.yaml"
    path.write_text(text, encoding="utf-8")
    with pytest.raises((ValueError, ValidationError), match=error):
        read_fills(path, load_field_map())


def fill(field: str, value: str) -> ReviewFill:
    return ReviewFill(
        field=field, label=field, value=value, source="C1", called_on=date(2026, 11, 3)
    )


def test_a_number_loses_its_marks_and_some_fills_are_never_sent() -> None:
    amount = fill_field("amount")
    assert amount is not None
    assert update._value(amount, "A$450,000") == "450000"
    assert update._value(amount, "$2,500,000 AUD") == "2500000"
    next_step = fill_field("next_step")
    assert next_step is not None
    assert update._value(next_step, "  Send   the plan ") == "Send the plan"
    assert update._sendable(fill("office_size", "3 floors")) == (None, update.NOT_LISTED_DETAIL)
    assert update._sendable(fill("next_step", "Ring 0412 345 678"))[1] == update.CONTACT_DETAIL
    link = fill("next_step", "Join https://teams.microsoft.com/l/meetup-join/19%3ameeting_x")
    assert update._sendable(link) == (fill_field("next_step"), None)  # it is no contact detail
    assert update._sendable(fill("amount", "$"))[1] == update.NO_VALUE_DETAIL
    assert update._sendable(fill("close_date", "2027-03-31")) == (fill_field("close_date"), None)


def test_a_send_takes_only_this_deals_deal_fill_preview() -> None:
    review = uuid.uuid4()

    def row(**changes: object) -> HubSpotWrite:
        values: dict[str, object] = {
            "app": "companies",
            "subject": update.subject_of(review),
            "plan": {"kind": "deal", "deal_id": "501"},
        }
        values.update(changes)
        return HubSpotWrite(**values)

    assert update.review_of(row(), "501") == review
    assert update.review_of(row(), "502") is None  # another deal's preview
    assert update.review_of(row(app="lead_finder"), "501") is None
    assert update.review_of(row(plan={"kind": "activity", "deal_id": "501"}), "501") is None
    assert update.review_of(row(subject="assistant_task:x:y"), "501") is None
    assert update.review_of(row(subject="deal_fill:not-an-id"), "501") is None
    assert update.review_of(None, "501") is None


def test_the_card_says_the_plans_words() -> None:
    assert update.UPDATES_OFF == "Updating deals isn't on yet. Ask your Platform admin."
    assert update.updates_off().detail == update.UPDATES_OFF
    assert update.updates_off().code == "deal_updates_off"
