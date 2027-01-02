"""What a note keeps quiet (PLAN-V41 T3-4, `apps/companies/quiet_words.py`): the usual ways to say
it, and the everyday words beside them that say no such thing."""

import time

import pytest

from apps.companies.quiet_words import kept_quiet, not_to_mention, private_facts, tells_it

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
    f"It's confidential and work starts soon, so {LIFT}.",
    f"This stays in the room: {LIFT}.",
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
    f"FYI only, {LIFT}.",
    f"Just FYI, {LIFT}.",
    f"Just FYI {LIFT}.",
    f"For your information only: {LIFT}.",
    f"On the quiet, {LIFT}.",
    f"Jo told me on the quiet that {LIFT}.",
    f"Jo told me privately: {LIFT}.",
    f"Privately, {LIFT}.",
    f"Unofficially, {LIFT}.",
    f"Jo told me in confidence that {LIFT}.",
    f"I wasn't meant to know that {LIFT}.",
    f"We're not supposed to have heard it, but {LIFT}.",
    f"Jo doesn't want it getting out that {LIFT}.",
    f"Jo doesnt want it known that {LIFT}.",  # typed in a hurry
    f"Let's keep quiet about it, but {LIFT}.",
    f"Only the board knows that {LIFT}.",
    f"So {LIFT}, which nobody is supposed to know.",
    f"So {LIFT}, but it isn't common knowledge.",
    f"So {LIFT}, but that stays between us.",
    f"So {LIFT} (not for Jo).",
    f"So {LIFT} (note to self).",
    f"In strict confidence, {LIFT}.",
    f"I probably shouldn't say, but {LIFT}.",
    f"Jo let slip that {LIFT}.",
    f"She told me in private that {LIFT}.",
    f"Our notes only: {LIFT}.",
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
    # Only for us.
    "FYI only.",
    "Just FYI.",
    "FYI only, please.",
    "Just for your info.",
    "For info only.",
    "Not for Jo.",
    "Not for Jo's ears.",
    "Not for distribution.",
    "Not for wider circulation.",
    "Not to be circulated.",
    "Keep this one to yourselves.",
    "Keep that bit to yourself.",
    "I'm keeping this to myself.",
    "Keep this from the board.",
    "This stays between us.",
    "This must stay between us.",
    "It stays in this room.",
    "That doesn't leave this room.",
    "It goes no further.",
    "Keep it under your hat.",
    "Keep this under our hats for now.",
    "Keep a lid on it.",
    "Keep mum.",
    "He asked us to keep quiet about it.",
    "Let's keep quiet about that.",
    "We should stay quiet about it.",
    "They asked us to keep quiet.",
    "Please be discreet.",
    "Let's be discreet about this.",
    "Hush.",
    "Between you, me and the gatepost.",
    "Keep this close to your chest.",
    "Keep that in the team.",
    "On the down low.",
    "Off-the-record.",
    "For Contour's eyes only.",
    "Not for external use.",
    # Don't say it, and don't write it.
    "NB don't let Jo know.",
    "PS: don't tell them.",
    "Don't tell Jo's boss.",
    "Don't tell her manager yet.",
    "Don't tell them yet as we're still working on it.",
    "Please dont share.",
    "Don't bring it up.",
    "Don't bring that up with Jo.",
    "Don't let on.",
    "Don't let on that we know.",
    "Don't let it slip.",
    "Don't spread it around.",
    "Don't say a word.",
    "Not a word to anyone.",
    "Say nothing for now.",
    "Best not to mention it.",
    "Better not say anything.",
    "Best left unsaid.",
    "Don't quote me.",
    "Don't quote me on that.",
    "Don't put it in writing.",
    "Don't write that down.",
    "Don't put this in the notes.",
    "Keep it off the email.",
    "Jo would rather we didn't say.",
    "She'd rather we didn't say anything.",
    "Jo'd prefer that we don't mention it.",
    "They'd rather we kept it quiet.",
    "You didn't hear it from me.",
    "Don't say I told you.",
    "Don't say where you heard it.",
    "Please don't pass this to anyone.",
    "Don't discuss with the staff.",
    "I promised Jo I wouldn't say anything.",
    "We agreed not to mention it.",
    "Please leave out of the email.",
    "Don't include this.",
    # Who doesn't know it, and mustn't.
    "Jo told me in confidence.",
    "Jo Sample told us that in confidence.",
    "{person1} told me in confidence.",
    "Jo doesn't want it getting out.",
    "Jo doesn't want this to get out.",
    "She doesn't want word getting out yet.",
    "They don't want anyone to know.",
    "Jo doesn't want the staff to find out.",
    "Jo hasn't told the staff yet.",
    "Jo Sample hasn't told the board.",
    "She hasn't let the staff know.",
    "Jo is yet to tell the staff.",
    "Jo's boss doesn't know.",
    "The staff can't know yet.",
    "Jo mustn't find out.",
    "Only the board knows.",
    "Only a few people know.",
    "Nobody else knows yet.",
    "Nobody is supposed to know.",
    "Nobody outside the board knows.",
    "We can't let Jo know.",
    "They mustn't hear about it.",
    "I wasn't meant to know that.",
    "We're not supposed to know.",
    "I shouldn't know this.",
    "She shouldn't have told me.",
    # It isn't out.
    "Not common knowledge.",
    "It's not common knowledge yet.",
    "It isn't widely known.",
    "It's not official yet.",
    "Word isn't out yet.",
    "They're not ready to announce it.",
    "They're keeping this under wraps.",
    "It's under embargo until March.",
)
# The sentence before it says that, and nothing in it points back.
BEFORE_IT = (
    "Off the record.",
    "Just between us.",
    "Confidential.",
    "Internal only.",
    "This is confidential.",
    "Don't tell them this yet.",
    "FYI only.",
    "NB don't let Jo know.",
    "Jo told me in confidence.",
    "{person1} told me in confidence.",
    "Keep this one to yourselves.",
    "This stays between us.",
    "Don't quote me.",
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
    f"Note to self: {LIFT}.",
    f"Note to self - {LIFT}.",
    f"Notes to self\n- a good talk\n- {LIFT}",
    f"FYI only:\n- a good talk\n- {LIFT}",
    f"Not for Jo:\n- a good talk\n- {LIFT}",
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
    f"They want a confidential HR room, and {LIFT}.",
    f"The long table stays in the room, and {LIFT}.",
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
    f"FYI {LIFT}.",
    f"FYI: {LIFT}.",
    f"FYI - {LIFT}.",
    f"For your info, {LIFT}.",
    f"Just so you know, {LIFT}.",
    f"Note: {LIFT}.",
    f"They want desks on the quiet side, and {LIFT}.",
    f"They need a room to keep quiet in, and {LIFT}.",
    f"The entrance should be discreet, and {LIFT}.",
    f"They can't get out of the lease, and {LIFT}.",
    f"They can't get out before June. So {LIFT}.",
    f"They don't want the noise getting out. So {LIFT}.",
    f"They don't want it to get out of hand, and {LIFT}.",
    f"Nobody knows how to book a room, and {LIFT}.",
    f"They say nothing has changed, and {LIFT}.",
    f"Their screen stays in the room, and {LIFT}.",
    f"Visitors aren't meant to hear the calls, and {LIFT}.",
    f"They aren't allowed to share desks, and {LIFT}.",
    f"The plan isn't for Friday, and {LIFT}.",
    f"So {LIFT}, not for Friday.",
    f"So {LIFT}. Don't quote them yet.",  # a price, and not about the lift
    f"So {LIFT}. We only need to know the date.",
    f"So {LIFT}. Just let me know.",
    f"So {LIFT}. Only Jo knows how to open it.",
    f"So {LIFT}. They want it in writing.",
    f"So {LIFT}. Nothing in writing yet.",
    f"So {LIFT}. We can't go any further until the lease is signed.",
    f"So {LIFT}. They'd rather we didn't use carpet.",
    f"So {LIFT}. Jo would rather have two desks.",
    f"So {LIFT}. Jo told me about the kitchen.",
    f"So {LIFT}. Jo hasn't told us the headcount.",
    f"So {LIFT}. Jo hasn't told them how many desks.",
    f"So {LIFT}. Jo didn't say anything.",
    f"So {LIFT}. {{person1}} didn't say anything.",
    f"So {LIFT}. They haven't let us know.",
    f"So {LIFT}. Parking isn't public.",  # about parking
    f"So {LIFT}. Parking is confidential.",
    f"So {LIFT}. It's no secret that they like light.",
    f"So {LIFT}. We can't know until March.",
    f"So {LIFT}. Jo can't find out the date.",
    f"So {LIFT}. They can't let us know before Friday.",
    f"So {LIFT}. They need a place to talk in private.",
    f"So {LIFT}. We don't use it.",
    f"So {LIFT}. He said nothing about cost.",
    f"So {LIFT}. Only the board can decide.",
    f"So {LIFT}. They'd rather stay in Docklands.",
    f"So {LIFT}. Nobody has seen the plan yet.",
    f"So {LIFT}. We need to tell the landlord.",
    f"The date is March, we can't let it slip, and {LIFT}.",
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
        ("Dont mention the delay.", {"delay"}),
        ("Let's keep quiet about the delay.", {"delay"}),
        ("Jo doesn't know about the delay.", {"delay"}),
        ("Nobody knows about the delay.", {"delay"}),
        ("Jo hasn't told the staff about the delay.", {"delay"}),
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


# (a note that keeps something quiet, lines that tell it, lines that don't)
LEAVING = (
    "You're leaving Collins Street in March",
    "You leave Collins Street",
    "We'll send you the plan for Collins Street",  # a line too few is fine
)
OTHERS = ("You'd like two options", "We'll send you the plan for level 4 by Friday")
MEETING = (
    ("Off the record, they're leaving Collins Street in March.", LEAVING, OTHERS),
    (
        "They want two options. They're leaving Collins Street. Don't tell them yet.",
        LEAVING,
        OTHERS,
    ),
    ("Jo told me in confidence. They're leaving Collins Street.", LEAVING, OTHERS),
    ("Internal only: they're leaving Collins Street in March.", LEAVING, OTHERS),
    (
        "Internal:\n- a good talk\n- leaving Collins Street\n\nThey want two options.",
        LEAVING,
        OTHERS,
    ),
    ("They're leaving Collins Street (not for Jo).", LEAVING, OTHERS),
    (
        "Between us, they're leaving Collins Street because Jo hates the lift and the light.",
        (*LEAVING, "Jo hates the lift"),
        (*OTHERS, "You'd like more light"),
    ),
    ("Confidential: redundancies.", ("You're planning redundancies",), OTHERS),
    (
        "Confidential - merger with Sample Labs next year.\n\nThey want two options.",
        ("You're merging with Sample Labs", "The merger is next year"),
        OTHERS,
    ),
    (
        "This stays in the room: their CEO doesn't like the new building.",
        ("Your CEO dislikes the new building",),
        ("Your CEO will join the next meeting", *OTHERS),
    ),
    (
        "Don't tell anyone: the board is selling the company.",
        ("You're selling the company",),
        ("We'll send the plan to your board", *OTHERS),
    ),
    # A person's name isn't what it says, and a company's is.
    (
        "Off the record, Jo thinks Sam is too slow. Internal: it's Priya who decides.",
        ("Jo thinks Sam is slow", "Priya decides"),
        ("Sam will ring Jo", "We'll send Jo and Priya the plan", *OTHERS),
    ),
    # It keeps nothing quiet.
    ("They're leaving Collins Street in March. FYI the lift is out.", (), (*LEAVING, *OTHERS)),
    ("They want a confidential printing room.", (), ("You'd like a printing room", *OTHERS)),
)


@pytest.mark.parametrize(("note", "told", "fine"), MEETING)
def test_a_line_tells_what_a_private_sentence_is_about(
    note: str, told: tuple[str, ...], fine: tuple[str, ...]
) -> None:
    """Wherever else in the meeting's notes the plain fact stands (T3-9)."""
    facts = private_facts(note, ["Jo Sample", "Sam", "Priya"])
    assert [line for line in (*told, *fine) if tells_it(line, facts)] == list(told)


def test_a_transcript_with_no_full_stops() -> None:
    """One "don't tell them" far away says nothing of these words."""
    far = " and so on" * 40
    assert not is_quiet(f"don't tell them yet{far} {LIFT}{far} don't tell them yet")


@pytest.mark.parametrize(
    "filler",
    [
        "\n",
        "\n ",
        ".",
        "!",
        "-",
        "--- ",
        "(",
        "don't tell a ",
        "don't want a ",
        "nobody at a ",
        "only we ",
        "Jo and ",
        "until it it ",
        "we met and ",
    ],
)
def test_a_long_odd_note_isnt_slow(filler: str) -> None:
    """Empty lines made it take a minute and a half, before how far it looks was limited."""
    began = time.perf_counter()
    said = f"{filler * (30_000 // len(filler))}{LIFT} {filler * (30_000 // len(filler))}"
    is_quiet(said)
    not_to_mention(said)
    tells_it(LIFT, private_facts(said))
    assert time.perf_counter() - began < 3
