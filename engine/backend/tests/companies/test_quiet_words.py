"""What a note keeps quiet (PLAN-V41 T3-4, `apps/companies/quiet_words.py`): the usual ways to say
it, and the everyday words beside them that say no such thing."""

import time

import pytest

from apps.companies.quiet_words import kept_quiet, not_to_mention

LIFT = "the lift comes in May"

# Its own sentence says it.
IN_ITS_SENTENCE = (
    f"Don't mention that {LIFT}.",
    f"They want two desks. Please don\u2019t tell them that {LIFT}!",
    f"They don't know that {LIFT}.",
    f"We haven't told them {LIFT}.",
    f"Off the record, {LIFT}.",
    f"Between us: {LIFT}.",
    f"So {LIFT} (confidential).",
    f"So {LIFT}, but keep it between us.",
    f"So {LIFT} (don't tell them).",
    f"So {LIFT} (not public yet).",
    f"So {LIFT} - not for the client.",
    f"So {LIFT}, which they don't know yet.",
    f"So {LIFT}, they haven't been told.",
    f"Do not share - {LIFT}.",
    f"Internal - {LIFT}.",
    f"[Internal] {LIFT}.",
    f"*Internal* {LIFT}.",
)
# The sentence after it says that, and nothing else.
AFTER_IT = (
    "Don't tell them yet.",
    "We don't want to tell them yet.",
    "Don't tell Jo yet.",
    "Don't tell {person1} yet.",
    "We haven't told them yet",
    "We haven't said anything to them.",
    "They haven't told staff.",
    "They haven't been told.",
    "They don't know yet.",
    "Jo doesn't know.",
    "Jo hasn't been told yet.",
    "The client isn't aware.",
    "Nobody knows yet.",
    "I didn't mention it.",
    "That's off the record. They want two desks.",
    "That's confidential. Don't tell anyone.",
    "Please keep this quiet for now.",
    "Let's keep that to ourselves.",
    "Keep it under wraps for now.",
    "She asked us not to mention it.",
    "They've asked that we don't share this.",
    "Don't pass it on until they've signed.",
    "Don't share, because it may change.",
    "Not to be shared with the client.",
    "We can't say that yet.",
    "It's not public yet.",
    "It hasn't been announced.",
    "This is sensitive.",
    "It's still a secret.",
    "We're under an NDA on this.",
    "For internal use only.",
    "For our eyes only.",
    "Don't put that in the thank-you email.",
    "Leave this out of the email.",
    "Leave this out.",
    "Not for the email.",
    "Don't email them this.",
)
# The sentence before it says that, and nothing in it points back.
BEFORE_IT = (
    "Off the record.",
    "Just between us.",
    "Confidential.",
    "Internal only.",
    "This is confidential.",
    "Don't tell them this yet.",
)
UNDER_A_HEADING = (
    f"Internal: {LIFT}.",
    f"Internal: a good talk. So {LIFT}.",
    f"Internal only - a good talk. So {LIFT}.",
    f"They want two desks. Internal only: {LIFT}.",
    f"INTERNAL NOTES:\n- a good talk\n- {LIFT}",
    f"Internal notes\n- a good talk\n- {LIFT}",
    f"Not for the client:\nThey said: {LIFT}",
    f"What they don't know:\n- a good talk\n- {LIFT}",
    f"Our view:\n- a good talk\n- {LIFT}",
    f"Sensitive: {LIFT}.",
)
QUIET = (
    *IN_ITS_SENTENCE,
    *(f"So {LIFT}. {words}" for words in AFTER_IT),
    f"So {LIFT}\nWe haven't told them yet",
    f"- {LIFT}\n- not for them yet",
    *(f"A good talk. {words} So {LIFT}." for words in BEFORE_IT),
    f"Don't tell them yet. So {LIFT}.",  # nothing stands before it that it could be about
    *UNDER_A_HEADING,
)
NOT_QUIET = (
    f"Don't mention the delay on level 4. So {LIFT}.",
    f"So {LIFT}. Don't mention the delay on level 4.",
    f"So {LIFT}. Don't tell the landlord yet.",
    f"They want two desks. Don't tell them yet. So {LIFT}.",  # it is about the desks
    f"They don't know when they move, but {LIFT}.",
    f"So {LIFT}. They don't know yet if they'll stay.",
    f"So {LIFT}. Don't forget to tell them.",
    f"So {LIFT}. We can't wait to tell them.",
    f"So {LIFT}. We don't know yet.",
    f"So {LIFT}. We haven't been told.",
    f"So {LIFT}. They didn't mention it.",
    f"So {LIFT}. He didn't say anything.",
    f"Their staff don't know where to sit. So {LIFT}.",
    f"They'll discuss it internally, and {LIFT}.",
    f"They want a room for confidential calls, and {LIFT}.",
    f"They'd like a private office. So {LIFT}.",
    f"Private offices: {LIFT}.",
    f"Private offices - 3 of them, and {LIFT}.",
    f"Internal stairs stay, and {LIFT}.",
    f"Internal stairs\n- {LIFT}",
    f"Two desks, not to mention {LIFT}.",
    f"They won't say why, but {LIFT}.",
    f"They haven't told us the headcount. So {LIFT}.",
    f"They haven't been told how big the floor is. So {LIFT}.",
    f"We can't say when the permit comes. So {LIFT}.",
    f"We didn't talk about the kitchen. So {LIFT}.",
    f"So {LIFT}. We'll share the plan on Friday.",
    f"So {LIFT}. Leave the walls out.",
    f"The secret is good light. So {LIFT}.",
    f"So {LIFT}. They want to keep it between 40 and 50 desks.",
    f"Internal notes:\n- a good talk\n\nSo {LIFT}.",
    f"Internal:\nA good talk\nFor the client:\nSo {LIFT}.",
    f"Internal: a good talk\nTo do: see that {LIFT}",
    f"We met at 10:30 and {LIFT}.",
)


def is_quiet(said: str) -> bool:
    start = said.index(LIFT)
    return kept_quiet(said, start, start + len(LIFT))


@pytest.mark.parametrize("said", QUIET)
def test_a_note_keeps_these_words_quiet(said: str) -> None:
    assert is_quiet(said)


@pytest.mark.parametrize("said", NOT_QUIET)
def test_words_beside_others_that_say_no_such_thing(said: str) -> None:
    assert not is_quiet(said)


@pytest.mark.parametrize(
    ("said", "things"),
    [
        ("Don't mention the delay on level 4.", {"delay"}),
        ("Please don\u2019t mention the new carpet yet.", {"carpet"}),
        ("Don't mention to Jo that the lift is late.", {"lift"}),
        ("Don't tell them the lift is late.", {"lift"}),
        ("Don't tell Jo about the second option.", {"option"}),
        ("We shouldn't raise the delay with them.", {"delay"}),
        ("Hold off on mentioning the delay.", {"delay"}),
        ("They want desks. We haven't told them about the delay.", {"delay"}),
        ("- haven't mentioned the delay", {"delay"}),
        ("They don't know about the delay.", {"delay"}),
        ("We don't want to mention the delay.", {"delay"}),
        ("Don't mention the delay. Don't talk about the other building.", {"delay", "building"}),
        # About what was said before it, or nothing that we keep from them.
        ("Don't tell them yet.", set()),
        ("Don't tell them until Friday.", set()),
        ("Don't tell the landlord yet.", set()),
        ("Don't mention it to the landlord.", set()),
        ("Don't mention that to the landlord.", set()),
        ("Don't forget to mention the plan.", set()),
        ("They didn't mention parking.", set()),
        ("They don't know how big it is.", set()),
        ("We don't know about parking.", set()),
    ],
)
def test_what_a_note_says_not_to_mention(said: str, things: set[str]) -> None:
    assert not_to_mention(said) == things


def test_a_transcript_with_no_full_stops() -> None:
    """One "don't tell them" far away says nothing of these words."""
    far = " and so on" * 40
    assert not is_quiet(f"don't tell them yet{far} {LIFT}{far} don't tell them yet")


@pytest.mark.parametrize(
    "filler",
    ["\n", "\n ", ".", "!", "-", "--- ", "(", "don't tell a ", "until it it ", "we met and "],
)
def test_a_long_odd_note_isnt_slow(filler: str) -> None:
    """Empty lines made it take a minute and a half, before how far it looks was limited."""
    began = time.perf_counter()
    said = f"{filler * (30_000 // len(filler))}{LIFT} {filler * (30_000 // len(filler))}"
    is_quiet(said)
    not_to_mention(said)
    assert time.perf_counter() - began < 3
