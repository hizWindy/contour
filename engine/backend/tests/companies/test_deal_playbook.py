"""Each deal stage's must-have fields and next steps, and what's missing (PLAN-V29 T5-2, choice
32): pure code, no database.

- the shipped draft lists every active stage of the three pipelines with 3 next steps, and no
  closed stage;
- a deal's stage is found by its labels, without case, spaces or dashes, and a stage it doesn't
  list gets the default and says so;
- what's missing is each empty must-have, in order, and a "No" answer isn't missing;
- a wrong playbook stops the start.

The draft is TBC with Levi (L9). Made-up deals only.
"""

from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from apps.companies.deals.checks import DealFacts
from apps.companies.deals.playbook import (
    PLAYBOOK_FILE,
    STANDARD_FIELDS,
    MissingField,
    filled,
    label_key,
    load_playbook,
    missing_words,
    read_playbook,
    stage_play,
)
from core.hubspot.mapping import load_field_map

PLAYBOOK = load_playbook()
# The active stages, by pipeline, from Contour's HubSpot (PLAN-V29, "What exists already"). The
# Whales Pipeline's proposal labels are TBC.
ACTIVE = {
    "Sales Pipeline": [
        "Unqualified Information Deal",
        "Verified Information Deal",
        "Contour Validated Deal",
        "Qualified Deal",
        "Strategy Proposal Request",
        "Early Strategy Engagement",
        "Handed Over to Client Relations",
        "Proposal Submitted - <50%",
        "Proposal Submitted - 50%",
        "Proposal Submitted - 70%",
        "Design Engagement",
        "LOI",
        "On Hold",
    ],
    "Leads": ["Lead"],
    "Whales Pipeline": [
        "Unqualified Deal",
        "Validated Whale",
        "Qualified Deal - Pre Hand Over",
        "Handover/Active Pitching",
        "Proposal Submitted <50%",
        "Proposal Submitted 50%",
        "Proposal Submitted 70%",
        "Design Engagement",
    ],
}
CLOSED = {
    "Sales Pipeline": ["Ordered - Contract Signed", "Closed lost", "Dissolved"],
    "Whales Pipeline": ["Contract Signed - transfer to main pipeline", "Closed lost"],
}


def test_the_draft_lists_every_active_stage_with_three_next_steps() -> None:
    for pipeline, stages in ACTIVE.items():
        for stage in stages:
            play = stage_play(pipeline, stage)
            assert play.listed, (pipeline, stage)
            assert len(play.next_steps) == 3, (pipeline, stage)
            assert all(name in PLAYBOOK.fields for name in play.must_have)
    assert len(stage_play("Nowhere", "Nothing").next_steps) == 3  # the default too


def test_a_closed_stage_isnt_listed_its_deals_arent_active() -> None:
    for pipeline, stages in CLOSED.items():
        for stage in stages:
            assert not stage_play(pipeline, stage).listed, (pipeline, stage)


def test_every_field_the_playbook_names_is_one_the_facts_can_tell() -> None:
    ours = set(STANDARD_FIELDS) | set(load_field_map().deal_custom)
    assert set(PLAYBOOK.fields) <= ours
    empty = DealFacts()
    assert not any(filled(empty, name) for name in PLAYBOOK.fields)


@pytest.mark.parametrize(
    ("pipeline", "stage", "found"),
    [
        ("Sales Pipeline", "  qualified   DEAL ", "Qualified Deal"),
        ("sales pipeline", "Proposal Submitted - <50%", "Proposal Submitted - <50%"),
        ("Whales Pipeline", "Proposal Submitted - <50%", "Proposal Submitted <50%"),  # no dash
        ("Whales Pipeline", "Handover / Active Pitching", "Handover/Active Pitching"),
        ("Leads", "LEAD", "Lead"),
    ],
)
def test_a_stage_is_found_by_its_labels_whatever_the_case_spaces_or_dashes(
    pipeline: str, stage: str, found: str
) -> None:
    play = stage_play(pipeline, stage)
    assert (play.listed, play.stage) == (True, found)


def test_a_stage_the_playbook_doesnt_list_gets_the_default_and_says_so() -> None:
    for pipeline, stage in (("Sales Pipeline", "Somewhere New"), ("Other", "Lead"), (None, None)):
        play = stage_play(pipeline, stage)
        assert not play.listed and (play.pipeline, play.stage) == (pipeline, stage)
        assert play.must_have == ("owner", "next_step")
    # "Qualified Deal" is a Sales stage: the Whales Pipeline's is another label.
    assert not stage_play("Whales Pipeline", "Qualified Deal").listed


def test_what_is_missing_is_each_empty_must_have_in_order() -> None:
    play = stage_play("Sales Pipeline", "Qualified Deal")
    assert play.must_have == (
        "owner",
        "deal_overview",
        "next_step",
        "amount",
        "close_date",
        "decision_maker_tagged",
    )
    nothing = DealFacts(stage="Qualified Deal")
    assert [field.id for field in PLAYBOOK.missing(nothing, play)] == list(play.must_have)
    some = DealFacts(
        owner_id="11",
        amount=Decimal("250000.00"),
        has_next_step=True,
        custom={"deal_overview": "Two floors.", "decision_maker_tagged": "No"},  # "No" is answered
    )
    left = PLAYBOOK.missing(some, play)
    assert left == [MissingField(id="close_date", label="close date")]
    assert missing_words(left) == "Missing: close date"
    assert missing_words(PLAYBOOK.missing(nothing, play)) == (
        "Missing: owner, deal overview, next step, amount, close date, decision maker tagged"
    )
    assert missing_words([]) is None


def test_on_hold_needs_a_next_activity_date_not_a_next_step() -> None:
    play = stage_play("Sales Pipeline", "On Hold")
    held = DealFacts(owner_id="11", has_next_step=True)
    assert [field.id for field in PLAYBOOK.missing(held, play)] == ["next_activity"]


def test_labels_read_without_case_spaces_or_dashes() -> None:
    assert label_key("Proposal Submitted - <50%") == "proposal submitted <50%"
    assert label_key("  Handover/Active   Pitching ") == "handover active pitching"
    assert label_key(None) == ""


# --- A wrong playbook stops the start -------------------------------------------------------------


def shipped() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(PLAYBOOK_FILE.read_text(encoding="utf-8"))
    return data


def write(tmp_path: Path, data: dict[str, Any]) -> Path:
    path = tmp_path / "playbook.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    return path


def sales(data: dict[str, Any]) -> dict[str, Any]:
    stages: dict[str, Any] = data["pipelines"]["Sales Pipeline"]
    return stages


@pytest.mark.parametrize(
    "spoil",
    [
        lambda data: sales(data)["LOI"]["must_have"].append("signed_by"),  # not in `fields`
        lambda data: sales(data).update({"loi": sales(data)["LOI"]}),  # LOI twice
        lambda data: sales(data)["LOI"].update(next_steps=["Call"] * 6),  # more than 5
        lambda data: sales(data)["LOI"].update(next_steps=[]),  # none
        lambda data: sales(data)["LOI"]["must_have"].append("owner"),  # owner twice
        lambda data: data["default"].pop("next_steps"),
    ],
)
def test_a_wrong_playbook_is_refused(spoil: Any, tmp_path: Path) -> None:
    data = shipped()
    spoil(data)
    with pytest.raises(ValidationError):
        read_playbook(write(tmp_path, data), load_field_map())


def test_a_field_that_isnt_ours_is_refused(tmp_path: Path) -> None:
    data = shipped()
    data["fields"]["signed_by"] = "signed by"
    with pytest.raises(ValueError, match="signed_by"):
        read_playbook(write(tmp_path, data), load_field_map())
