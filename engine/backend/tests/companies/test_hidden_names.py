"""PLAN-V35 T5-7: hiding names from Claude and putting them back, for the AI helpers
(`facts.hide_whole`, `hide_each`, `facts.put_names_back`, the weekly report's request).

The review found two faults with the names switch off:

- a meeting titled "Intro with Kim Demo, CFO" went whole to Claude;
- with a contact "Will Grant", the rep's own "They will grant us access" was hidden as a name,
  and came back on screen as "Will Grant give us site access".

Made-up names only (Northwind, Kim Demo, Will Grant, Jo Sample).
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest

from apps.companies.facts import company_forms, hide_whole, no_labels, put_names_back
from apps.companies.first_calls import Candidate, FirstCallsAnswer, PickAnswer, Reason
from apps.companies.first_calls import build_request as first_calls_request
from apps.companies.first_calls import check_answer as check_first_calls
from apps.companies.known_names import NO_NAMES
from apps.companies.weekly_report import WeeklyAnswer, build_request, check_answer
from apps.companies.weekly_week import Week, WeekNote, WeekNumbers
from core.hidden_names import hide_each, names_found

MONDAY = date(2026, 11, 2)
NOW = datetime(2026, 11, 6, 1, 0, tzinfo=UTC)  # Friday 12:00 in Melbourne
AT = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)
PAIRS = [("Will Grant", "{person1}"), ("Northwind Pty Ltd", "{company1}"), ("Northwind", "{c2}")]


# --- Hiding --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "hidden"),
    [
        ("Will Grant asked for a quote.", "{person1} asked for a quote."),
        ("I rang Will Grant.", "I rang {person1}."),
        ("Will Grant's team is moving.", "{person1}'s team is moving."),
        ("Will  Grant rang.", "{person1} rang."),  # the spaces a person typed
        ("Northwind Pty Ltd signed.", "{company1} signed."),  # the longest name first
        ("Northwind signed.", "{c2} signed."),
        # A plain word that is part of a name, or the name in another case, is left alone
        ("They will grant us access.", "They will grant us access."),
        ("Will they grant us access?", "Will they grant us access?"),
        ("We will Grant them a visit.", "We will Grant them a visit."),
        ("Grant rang back.", "Grant rang back."),  # a part on its own goes as typed
        ("The Northwinds are cold.", "The Northwinds are cold."),  # whole words only
    ],
)
def test_only_a_whole_name_as_it_is_written_is_hidden(text: str, hidden: str) -> None:
    assert hide_whole(text, PAIRS) == hidden


@pytest.mark.parametrize(
    ("text", "found"),
    [
        ("Northwind Logistics wants the plan.", {"Northwind Logistics"}),  # the longer name only
        ("Northwind wants it, and so does Contoso.", {"Northwind", "Contoso"}),
        ("northwind wants it.", set()),  # another case, as `hide_whole`: not found
        ("Northwinds wants it.", set()),  # not a whole name
        ("Ask  Lena\nSample first.", {"Lena Sample"}),  # any space between its words
        ("Nothing here.", set()),
    ],
)
def test_names_found_finds_whole_names_the_longest_first(text: str, found: set[str]) -> None:
    names = ["Northwind", "Northwind Logistics", "Contoso", "Lena  Sample", ""]
    assert names_found(text, names) == found
    assert names_found(text, []) == set()


def test_a_name_is_never_hidden_inside_a_label_already_made() -> None:
    """One pass: "person" is a name here, and the label {person1} holds that word."""
    pairs = [("Will Grant", "{person1}"), ("person", "{person2}")]
    assert hide_whole("Will Grant is the person to ring.", pairs) == (
        "{person1} is the {person2} to ring."
    )
    assert hide_whole("Nothing to hide.", []) == "Nothing to hide."


def test_what_stood_under_each_label_comes_back_as_it_was_written() -> None:
    """PLAN-V41 T3-3: one company written in two ways can be said again in the note's own words."""
    pairs = [("Northwind Pty Ltd", "{company1}"), ("Northwind", "{company1}"), PAIRS[0]]
    assert hide_each("Northwind  Pty Ltd rang. Will Grant told Northwind.", pairs) == (
        "{company1} rang. {person1} told {company1}.",
        ("Northwind  Pty Ltd", "Will Grant", "Northwind"),
    )
    assert hide_each("Nobody rang.", pairs) == ("Nobody rang.", ())
    assert hide_each("Northwind rang.", []) == ("Northwind rang.", ())


def test_a_company_is_hidden_in_every_way_its_name_is_written() -> None:
    assert company_forms("Access Group Pty Ltd") == {
        "Access Group Pty Ltd",
        "Access Group Pty",
        "Access Group",
        "Access",
    }
    assert company_forms("Northwind") == {"Northwind"}
    assert company_forms("AB Pty Ltd") == {"AB Pty Ltd", "AB Pty"}  # "AB" is too short to hide


# --- Putting back --------------------------------------------------------------------------------


def test_only_the_labels_code_made_are_put_back_and_in_one_pass() -> None:
    back = {"{person1}": "Will Grant", "{company1}": "Studio {person1} Pty Ltd"}
    assert put_names_back("{person1} rang.", back) == "Will Grant rang."
    # A name that looks like a label is not read again
    assert put_names_back("{company1} rang.", back) == "Studio {person1} Pty Ltd rang."
    assert put_names_back("{person1} and {person1}.", back) == "Will Grant and Will Grant."
    # A label code never made: the caller throws the line out
    assert put_names_back("{person2} rang.", back) is None
    assert put_names_back("{person1} met {company9}.", back) is None
    assert put_names_back("They will grant us access.", back) == "They will grant us access."


def test_curly_brackets_a_person_typed_never_look_like_a_label() -> None:
    assert no_labels("Use {company2} here.") == "Use (company2) here."


# --- The weekly report's request -----------------------------------------------------------------


def request_of(notes: list[WeekNote], *, names_ok: bool) -> Any:
    return build_request(
        week=Week(MONDAY),
        now=NOW,
        numbers=WeekNumbers(calls=2),
        questions=[{"key": "wins", "text": "What were your wins this week?"}],
        notes=notes,
        names_ok=names_ok,
        candidates=NO_NAMES,
    )


def test_a_plain_word_is_not_hidden_and_comes_back_as_it_was() -> None:
    """The review's case: "They will grant us access" with a contact called Will Grant."""
    notes = [
        WeekNote(
            "call",
            AT,
            "Northwind",
            "Will Grant",
            None,
            "They will grant us access. Will Grant asked for a quote.",
        )
    ]
    request = request_of(notes, names_ok=False)
    assert "They will grant us access." in request.text
    assert "{person1} asked for a quote." in request.text
    assert "Will Grant" not in request.text and "Northwind" not in request.text
    answer = WeeklyAnswer(
        wins=["They will grant us site access."],
        help=["{person1} at {company1} wants a quote."],
        focus=["Ring {person4} next week."],  # a label code never made
    )
    checked = check_answer(answer, request)
    assert checked.lines == {
        "wins": ("They will grant us site access.",),
        "help": ("Will Grant at Northwind wants a quote.",),
        "focus": (),
    }
    assert checked.dropped == 1


def test_a_meetings_contacts_are_hidden_and_its_title_does_not_go() -> None:
    """The review's case: a meeting titled "Intro with Kim Demo, CFO"."""
    notes = [
        WeekNote(
            "meeting",
            AT,
            "Northwind",
            None,
            "Intro with Kim Demo, CFO",
            "Kim Demo liked the plan. Lee Demo wants 2 floors.",
            ("Kim Demo", "Lee Demo"),
        )
    ]
    hidden = request_of(notes, names_ok=False)
    for secret in ("Kim Demo", "Lee Demo", "Northwind", "Intro with", "CFO"):
        assert secret not in hidden.text, secret
    assert "{person1} liked the plan. {person2} wants 2 floors." in hidden.text
    kept = check_answer(WeeklyAnswer(wins=["{person1} liked the plan."], help=[], focus=[]), hidden)
    assert kept.lines["wins"] == ("Kim Demo liked the plan.",)
    # With the names switch on, the title and the names go
    shown = request_of(notes, names_ok=True)
    assert "Intro with Kim Demo, CFO" in shown.text and "Lee Demo wants 2 floors." in shown.text
    assert shown.back == {}


def test_a_label_a_rep_typed_is_not_one_of_ours() -> None:
    notes = [
        WeekNote("call", AT, "Northwind", None, None, "Use {company2} here."),
        WeekNote("call", AT, "Sample Logistics Pty Ltd", None, None, "Rang them."),
    ]
    request = request_of(notes, names_ok=False)
    assert "Use (company2) here." in request.text
    assert "{company2}" in request.text  # ours: the second note's own company


# --- First calls: the same code path -------------------------------------------------------------


def test_first_calls_hide_and_put_back_a_company_the_same_way() -> None:
    candidates = [
        Candidate(
            key="201",
            name="Access Group Pty Ltd",
            score=40,
            reasons=(
                Reason(
                    kind="account_pick",
                    text="Access Group is opening a second office.",
                    plain="Access Group is opening a second office with access for all.",
                ),
            ),
        )
    ]
    request = first_calls_request(candidates, today=MONDAY, names_ok=False)
    assert "Access Group" not in request.text
    assert "{company1} is opening a second office with access for all." in request.text
    answer = FirstCallsAnswer(
        picks=[
            PickAnswer(
                id="c1",
                why_now="{company1} is opening a second office.",
                first_line="Could we get access to the new office, {company1}?",
            )
        ]
    )
    (pick,) = check_first_calls(answer, request).picks
    assert pick.why_now == "Access Group Pty Ltd is opening a second office."
    assert pick.first_line == "Could we get access to the new office, Access Group Pty Ltd?"
    made_up = FirstCallsAnswer(
        picks=[PickAnswer(id="c1", why_now="{company7} is growing.", first_line="Hello.")]
    )
    (kept,) = check_first_calls(made_up, request).picks
    assert kept.why_now == "Access Group is opening a second office."  # code's own reason
    assert kept.first_line == "Hello."
