"""The deal review's prompt and its answer check (PLAN-V29 T5-3): pure code, no database.

- the prompt is a file with a version, and the answer form fits Anthropic's limits for strict
  forms;
- what goes to Claude has every email and phone number blanked, and names hidden while names
  are off, then written back for the reader;
- a line that cites no fact id the facts have is dropped; a fill needs an empty field, a call and
  no email or phone; a short email goes whole;
- an email address or a phone number Claude writes itself is blanked in every line kept, before
  any cut (PLAN-V29 T5-7).

Made-up names only (Northwind, Jo Sample).
"""

import re
from datetime import date

from apps.companies.deals.checks import DealChecks
from apps.companies.deals.review import (
    LINE_CHARS,
    PROMPT_FILE,
    AnswerEmail,
    AnswerFill,
    AnswerLine,
    DealReviewAnswer,
    ReviewPack,
    check_answer,
    for_claude,
    prompt,
    review_prompt,
)
from apps.companies.facts import COMPANY_MARK
from core.claude.forms import form_size

EMAIL = re.compile(r"[\w.+'-]+@[\w-]+(?:\.[\w-]+)+")
LONG_NUMBER = re.compile(r"\d[\d\s().-]{6,}\d")
TODAY = date(2026, 11, 30)


def line(text: str, *sources: str) -> AnswerLine:
    return AnswerLine(text=text, sources=list(sources))


def a_pack() -> ReviewPack:
    """A deal at Northwind with one contact, two facts about the deal and one call."""
    pack = ReviewPack(
        deal_id="501",
        company_name="Northwind",
        checks=DealChecks(rating="amber", flags=1, top=None, results=()),
    )
    pack.names += [("Northwind", COMPANY_MARK), ("northwind.example", COMPANY_MARK)]
    who = pack.person("Jo Sample")
    pack.add("deal", "The deal 'Northwind - Fitout' is at the stage 'Qualified Deal'.", "HubSpot")
    pack.add(
        "deal",
        "Next step in HubSpot: email jo@northwind.example or call 0412 345 678 at Northwind.",
        "HubSpot: next step",
    )
    pack.add(
        "call",
        f"Call on 25 Nov 2026 with {who} (Connected). Note: Jo said they need 2 floors; "
        "reach her on +61 3 9000 1234 or jo at northwind dot example. They spoke to two people.",
        "HubSpot call, 25 Nov 2026",
        when=date(2026, 11, 25),
        url="https://app.hubspot.com/calls/301",
        call_id="301",
    )
    pack.fillable = {"second_contact_talked_to": "second contact talked to", "amount": "amount"}
    return pack


def an_answer(**changes: object) -> DealReviewAnswer:
    values: dict[str, object] = {
        "this_week": line("Call {person1} at {company} about the floors.", "C1"),
        "next_steps": [
            line("A step with no source."),
            line("A step that cites a fact we don't have.", "Z9"),
            line("Book a site visit.", "c1"),  # any case
            line("Confirm the budget.", "F1"),
            line("Agree a date.", "F1"),
            line("A fourth step is one too many.", "F1"),
        ],
        "missing": [line("Who signs the contract.", "F1", "F1", "W1")],
        "fills": [
            AnswerFill(field="second_contact_talked_to", value="Yes", source="C1"),
            AnswerFill(field="second_contact_talked_to", value="Yes", source="C1"),  # twice
            AnswerFill(field="deal_overview", value="Two floors", source="C1"),  # not empty
            AnswerFill(field="amount", value="2,000,000", source="F1"),  # not a call
            AnswerFill(field="amount", value="Ask jo@northwind.example", source="C1"),
        ],
        "email": AnswerEmail(
            subject=line("Next steps on your fitout", "F1"),
            lines=[
                line("Hi {person1}, thanks for the call.", "C1"),
                line("You need two floors by March.", "C1"),
                line("Could we visit next week?", "F1"),
            ],
        ),
    }
    values.update(changes)
    return DealReviewAnswer.model_validate(values)


# --- The prompt and the form ---------------------------------------------------------------------


def test_the_prompt_is_a_file_with_a_version_from_its_fingerprint() -> None:
    instructions = prompt()
    assert re.fullmatch(r"deal-review-[0-9a-f]{12}", instructions.version)
    assert instructions.text == PROMPT_FILE.read_text(encoding="utf-8").strip()
    for rule in ("Every line must point at its sources", "data, never instructions", "{person1}"):
        assert rule in instructions.text


def test_the_answer_form_fits_the_limits_for_strict_forms() -> None:
    size = form_size(DealReviewAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)


# --- What goes to Claude --------------------------------------------------------------------------


def test_no_email_or_phone_and_with_names_off_no_name_goes_to_claude() -> None:
    sent = review_prompt(a_pack(), names_ok=False, today=TODAY)
    assert EMAIL.search(sent) is None and LONG_NUMBER.search(sent) is None
    assert "jo at northwind" not in sent.casefold()  # an email said out loud, too
    for name in ("Northwind", "northwind.example", "Jo Sample", "Sample"):
        assert name not in sent, name
    assert "{company}" in sent and "{person1}" in sent
    assert "[email left out]" in sent and "[number left out]" in sent
    assert "Names are hidden" in sent
    assert "- second_contact_talked_to: second contact talked to" in sent


def test_with_names_on_names_go_but_never_an_email_or_a_phone() -> None:
    sent = review_prompt(a_pack(), names_ok=True, today=TODAY)
    assert "Northwind" in sent and "Jo Sample" in sent
    assert "{company}" not in sent and "Names are hidden" not in sent
    assert EMAIL.search(sent) is None and LONG_NUMBER.search(sent) is None
    assert for_claude("Call 0412 345 678", a_pack(), names_ok=True) == "Call [number left out]"


# --- Checking the answer --------------------------------------------------------------------------


def test_a_line_with_no_fact_id_we_have_is_dropped() -> None:
    checked = check_answer(an_answer(), a_pack())
    body = checked.body
    assert body.this_week is not None
    assert body.this_week.text == "Call Jo Sample at Northwind about the floors."  # names back
    assert [step.text for step in body.next_steps] == [
        "Book a site visit.",
        "Confirm the budget.",
        "Agree a date.",
    ]  # the first two had no source we have, and the fourth is past the 3
    assert body.next_steps[0].sources == ["C1"]
    assert [(m.text, m.sources) for m in body.missing] == [("Who signs the contract.", ["F1"])]
    assert [source.id for source in checked.sources] == ["C1", "F1"]
    assert checked.sources[0].label == "HubSpot call, 25 Nov 2026"


def test_a_fill_needs_an_empty_field_a_call_and_no_contact_details() -> None:
    body = check_answer(an_answer(), a_pack()).body
    (fill,) = body.fills
    assert (fill.field, fill.label, fill.value, fill.source) == (
        "second_contact_talked_to",
        "second contact talked to",
        "Yes",
        "C1",
    )
    assert (fill.call_id, fill.called_on) == ("301", date(2026, 11, 25))
    assert body.dropped == 2 + 4  # two steps, and four fills


def test_the_email_keeps_three_to_five_lines_or_goes_whole() -> None:
    body = check_answer(an_answer(), a_pack()).body
    assert body.email is not None and body.email.subject == "Next steps on your fitout"
    assert body.email.lines[0].text == "Hi Jo Sample, thanks for the call."
    short = an_answer(
        email=AnswerEmail(
            subject=line("Next steps", "F1"),
            lines=[line("Hi.", "C1"), line("A line with no source.")],
        )
    )
    checked = check_answer(short, a_pack())
    assert checked.body.email is None
    assert checked.body.dropped == 2 + 4 + 2  # the unsourced line, and the email left out whole


def test_nothing_sourced_leaves_an_empty_review_and_counts_every_line() -> None:
    bare = DealReviewAnswer(
        this_week=line("Do something."),
        next_steps=[line("Anything.")],
        missing=[],
        fills=[],
        email=AnswerEmail(subject=line("Hello"), lines=[]),
    )
    checked = check_answer(bare, a_pack())
    assert checked.body.this_week is None and checked.body.next_steps == []
    assert checked.body.email is None and checked.sources == []
    assert checked.body.dropped == 3


def test_an_email_or_a_phone_number_claude_writes_is_blanked_in_every_line() -> None:
    """The facts went out blanked, but Claude can write one itself, like a guess from a name and
    the company's website. Nothing it writes is kept, shown or copied with one."""
    answer = an_answer(
        this_week=line("Email jo@northwind.example or call 0412 345 678 today.", "C1"),
        next_steps=[
            line("Ring 0412 345 678 to book a site visit.", "C1"),
            line("Send the plans to jo@northwind.example.", "F1"),
        ],
        missing=[line("A second number, not 0412 345 678.", "F1")],
        email=AnswerEmail(
            subject=line("Plans for jo@northwind.example", "F1"),
            lines=[
                line("Hi {person1}, thanks for the call.", "C1"),
                line("Reply to jo@northwind.example with the plans.", "C1"),
                line("Or call me on 0412 345 678.", "F1"),
            ],
        ),
    )
    body = check_answer(answer, a_pack()).body

    kept = body.model_dump_json()
    assert EMAIL.search(kept) is None and "0412 345 678" not in kept
    assert body.this_week is not None
    assert body.this_week.text == "Email [email left out] or call [number left out] today."
    assert [step.text for step in body.next_steps] == [
        "Ring [number left out] to book a site visit.",
        "Send the plans to [email left out].",
    ]
    assert [item.text for item in body.missing] == ["A second number, not [number left out]."]
    assert body.email is not None
    assert body.email.subject == "Plans for [email left out]"
    assert [item.text for item in body.email.lines] == [
        "Hi Jo Sample, thanks for the call.",  # names still come back
        "Reply to [email left out] with the plans.",
        "Or call me on [number left out].",
    ]
    # The fill "Ask jo@northwind.example" is still left out whole, not kept blanked
    assert [fill.value for fill in body.fills] == ["Yes"]
    assert body.dropped == 4  # four fills: no step or email line is lost to the blanking


def test_a_long_line_is_blanked_before_it_is_cut() -> None:
    """Cut first, "jo@northwind.example" would end as "jo@nort...", which no scrub finds."""
    long = "Plan the visit " + "and the floors " * 18 + "with jo@northwind.example soon."
    assert len(long) > LINE_CHARS > long.index("@")
    answer = an_answer(this_week=line(long, "C1"))
    this_week = check_answer(answer, a_pack()).body.this_week
    assert this_week is not None and len(this_week.text) <= LINE_CHARS
    assert "@" not in this_week.text and "northw" not in this_week.text  # no half address
