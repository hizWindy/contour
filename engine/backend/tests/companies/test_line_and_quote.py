"""PLAN-V41 T3-9, the review's finding 4: a line of the thank-you email, or a promise, against the
words it quotes (`line_and_quote.py`). Pure code. Made-up companies and people only.
"""

import time

import pytest

from apps.companies.line_and_quote import no_promise, says_the_same

# (the quoted words, a line that says the same in other words)
SAME = (
    ("I'll send the floor plan by Friday", "We'll send the floor plan by Friday"),
    ("I'll send the floor plan by Friday", "We'll send you the floor plan by Friday"),
    ("will send floor plan", "We'll send you the floor plan"),
    ("We'll send the floor plan by Friday", "You'll have the floor plan by Friday"),
    ("They want two desks", "You'd like two desks"),
    ("They want desks", "You'd like desks"),
    ("They asked us to look at the kitchen", "We'll look at the kitchen for you"),
    ("They asked about the kitchen", "You asked about the kitchen"),
    ("They asked about the kitchen", "You'd like to talk about the kitchen"),
    ("They need a quiet room near the lift", "You're after a quiet room"),
    ("Jo showed us around", "Thank you for showing us around"),
    ("Priya walked us through the floor plan", "Thanks for walking us through the floor plan"),
    ("They have 120 people", "You have 120 people"),
    # Both have a "not", wherever it stands.
    ("We can't start the works before March", "We can't start the works before March"),
    ("We can't start the works before March", "The works can't start before March"),
    ("They don't want carpet", "You'd like no carpet"),
    ("They don't want carpet", "You'd like to avoid carpet"),
    ("They dont want to move twice", "You don't want to move twice"),
    ("They want desks instead of offices", "You'd like desks, not offices"),
    ("They no longer need level 4", "You don't need level 4 any more"),
    ("The permit isn't in yet", "The permit isn't in yet"),
    ("No doubt they'd like more light", "You'd like more light"),
    ("They want 60 desks, no more than that", "You'd like 60 desks"),
    ("They can't be out for more than a weekend", "You can't be out for more than a weekend"),
    ("They haven't decided on the carpet", "You haven't decided on the carpet yet"),
    ("Keep level 2, give back level 3", "You'd like to keep level 2 and give back level 3"),
    ("Jo to confirm headcount", "You'll confirm the headcount"),
    ("They asked if we could share some photos", "You asked us to share some photos"),
    # A "not" about something else, or that isn't one.
    ("No problem, we'll send the plan", "We'll send the plan"),
    ("Don't forget to send them the plan", "We'll send you the plan"),
    ("No rush on the plan, they want it by March", "You'd like the plan by March"),
    ("They can't wait to see the plan", "You'd like to see the plan"),
    ("We'll send the plan, not the lease", "We'll send you the plan"),
    ("We'll send the plan if they don't object", "We'll send you the plan"),
    ("Two desks? No, three desks", "You'd like three desks"),
    ("Jo can't make Friday so we'll meet on Monday", "We'll meet on Monday"),
    ("We don't just do design, we build too", "We design and we build too"),
    # They do it, and so does the line.
    ("Jo will send us the lease", "You'll send us the lease"),
    ("They'll send the lease on Friday", "You'll send us the lease on Friday"),
    ("They'll review the lease and we'll send the plan", "We'll send you the plan"),
    # A speaker's "we" in a transcript can be theirs.
    ("We'd like two desks", "You'd like two desks"),
    ("We're moving to level 4 in May", "You're moving to level 4 in May"),
    ("We need a quiet room", "You need a quiet room"),
    ("You'll send me the plan", "We'll send you the plan"),
)
# (the quoted words, a line that doesn't say what they say)
NOT_THE_SAME = (
    # Only one of them has a "not".
    ("We can't start the works before March", "We can start the works before March"),
    ("We can't start the works before March", "We're starting the works before March"),
    ("We won't redo the kitchen", "We'll redo the kitchen"),
    ("We\u2019re not going to redo the kitchen", "We'll redo the kitchen"),
    ("They never said yes to level 4", "You said yes to level 4"),
    ("They no longer want level 4", "You'd like level 4"),
    ("The landlord hasn't agreed to the make good", "The landlord has agreed to the make good"),
    ("The permit isn't in yet", "The permit is in"),
    ("Level 4 isn't big enough", "Level 4 is big enough"),
    ("They dont want carpet in the kitchen", "You'd like carpet in the kitchen"),
    ("They want level 4 without the kitchen", "You'd like level 4 and the kitchen"),
    ("They want to avoid carpet", "You'd like carpet"),
    ("We'll send the plan, not the lease", "We'll send you the lease"),
    ("They want desks instead of offices", "You'd like offices"),
    ("They want desks instead of offices", "You'd like offices, not desks"),
    ("They'd like offices", "You don't want offices"),
    ("I doubt we can keep the kitchen", "We can keep the kitchen"),
    ("It's unlikely they'll keep the kitchen", "You'll keep the kitchen"),
    ("They ruled out open plan", "You'd like open plan"),
    ("The landlord won't pay for the lift", "The landlord will pay for the lift"),
    ("We can start in the kitchen", "We can't start in the kitchen"),
    ("They asked for a new kitchen, I said not now", "We'll add a new kitchen"),
    ("A new kitchen? We said no to a new kitchen", "We said yes to a new kitchen"),
    # Who does it is swapped.
    ("We'll send the floor plan by Friday", "You'll send us the floor plan by Friday"),
    ("I'm sending the floor plan", "You're sending us the floor plan"),
    ("They'll send the floor plan", "We'll send you the floor plan"),
    ("Jo will send us the floor plan", "We'll send you the floor plan"),
    ("Jo to send us the lease", "We'll send you the lease"),
    ("They asked us to send the floor plan", "You'll send us the floor plan"),
    # About something else, with one word of it.
    ("We'll send the floor plan by Friday", "We'll rebuild the whole floor by Friday"),
    ("They asked about the kitchen", "We'll build the kitchen first"),
    ("We may look at the lease with them", "We guarantee your lease will be signed"),
    ("We'll send the plan", "We'll change the plan"),
    ("They want two desks", "You'd like a bigger kitchen"),
)


@pytest.mark.parametrize(("quote", "line"), SAME)
def test_a_line_that_says_the_same_in_other_words(quote: str, line: str) -> None:
    assert says_the_same(line, quote)


@pytest.mark.parametrize(("quote", "line"), NOT_THE_SAME)
def test_a_line_that_says_something_else(quote: str, line: str) -> None:
    assert not says_the_same(line, quote)


# (the quoted words, what Claude says we promised): ours to do all the same
PROMISED = (
    ("I'll send the floor plan by Friday", "Send the floor plan by Friday"),
    ("Send floor plan Fri", "Send the floor plan"),
    ("To do: send the floor plan", "Send the floor plan"),
    ("They asked us to send the plan", "Send the plan"),
    ("Jo asked me to send them the plan", "Send the plan"),
    ("Jo will need the plan by Friday", "Send the plan"),
    ("Sam will send them the plan", "Send the plan"),  # Sam can be one of ours
    ("You'll send me the plan", "Send the plan"),  # the client, in a transcript
    ("They'll have the plan by Friday", "Send the plan by Friday"),
    # A "not" beside it loses no promise.
    ("I haven't sent the plan yet, I'll do it today", "Send the plan"),
    ("Jo doesn't have the plan: send it Friday", "Send the plan"),
    ("They don't have our floor plan so I'll email it", "Email the floor plan"),
    ("I can't find the lease, will ask Sam", "Ask Sam for the lease"),
    ("Not sure about parking, I'll check", "Check the parking"),
    ("Don't forget to send the plan", "Send the plan"),
    ("No problem, I'll send the plan", "Send the plan"),
    ("We won't send the plan until March", "Send the plan in March"),
    ("We won't start before March", "Don't start before March"),
    ("I won't ring Jo before March", "Hold off ringing Jo"),
    # They do a part of it, and we do the rest.
    ("They still don't have the quote, sending it tomorrow", "Send the quote"),
    ("Couldn't open the file so I'll resend", "Resend the file"),
    ("Can't do Friday, will ring Monday", "Ring on Monday"),
    ("Not now but we'll ring in March", "Ring in March"),
    ("They don't want a call, email instead", "Email them"),
    ("I owe them a programme", "Send a programme"),
    ("Jo will send us the brief and I'll price it", "Price the brief"),
    ("They'll choose the carpet, I'll bring samples", "Bring carpet samples"),
)
NOT_PROMISED = (
    ("We can't start the works before March", "Start the works before March"),
    ("We won't redo the kitchen", "Redo the kitchen"),
    ("I told them we don't do joinery", "Do the joinery"),
    ("We\u2019re not able to do level 5", "Do level 5"),
    ("They asked us to look at the kitchen, I said not now", "Look at the kitchen"),
    ("They want a mezzanine but we can't", "Build a mezzanine"),
    ("Jo will send us the floor plan by Friday", "Send Jo the floor plan by Friday"),
    ("They'll send the lease", "Send the lease"),
    ("She's sending us the lease", "Send the lease"),
    ("Jo to send us the lease", "Send the lease"),
    ("Jo will get us the numbers", "Get the numbers"),
    ("They wanted a site visit, we said no", "Arrange a site visit"),
    ("Not going to chase the landlord", "Chase the landlord"),
)


@pytest.mark.parametrize(("quote", "what"), PROMISED)
def test_these_words_promise_it(quote: str, what: str) -> None:
    assert not no_promise(what, quote)


@pytest.mark.parametrize(("quote", "what"), NOT_PROMISED)
def test_these_words_promise_no_such_thing(quote: str, what: str) -> None:
    assert no_promise(what, quote)


@pytest.mark.parametrize("filler", ["not ", "we'll send ", "a ", "no, ", "Jo will ", "- "])
def test_a_long_odd_text_isnt_slow(filler: str) -> None:
    text = filler * (30_000 // len(filler))
    began = time.perf_counter()
    says_the_same(text, text)
    no_promise(text, text)
    assert time.perf_counter() - began < 2
