"""PLAN-V41 T3-9: an amount of money with no dollar sign (`bare_amounts.py`), which may not reach a
client. Pure code. Each amount goes, and each number that is something else stays."""

import time

import pytest

from apps.companies.bare_amounts import has_bare_amount
from apps.companies.not_for_clients import talks_price

AMOUNTS = (
    # A number of 1,000 or more, however it is written
    "You're happy with 450,000 for the fitout",
    "The works come to 450,000 all up",
    "You want to stay under 450 thousand",
    "You have 450000 for the move",
    "You have 450 000 for the move",
    "You can sign off up to 250,000 yourself",
    "We're 50,000 under the others",
    "The landlord is putting in 200,000",
    "We need 450,000 by 12 June",
    "You have 450,000 for 20 desks",
    "You have 450,000 and 20 desks",
    "You want 1,200 to 1,500 for the joinery",
    "You'd like a 450,000 fitout",
    "You picked the 1,200 chair",
    "You have 4500 left",
    "You have 450,000 including desks",
    "We'll do 2 x 450,000",
    "The second option is 4500",
    "Doors 4500, joinery 20000",
    "We can do it for 2000",
    "You have a thousand for the chairs",
    "We'll do it for ten grand",
    "You have a few grand left",
    "We'll do level 3 for 85,000 and level 4 for 90,000",
    "You want 1,200 per person spent on furniture",
    # A million, said short
    "You have 1.2 for the move",
    "We're at 1.25 now",
    "You have 1.5M for the move",
    "You have 1.5m for the move",
    "You have 2 m for the fitout",
    "We said 2 mill",
    "You have half a mil for the move",
    "You have half mil for the move",
    "You're happy with 1 to 1.2m",
    "Your board signed off 1.35",
    # A smaller number that is said like a price
    "You're happy with 450",
    "We said 450",
    "We're at 450 and you want 400",
    "You want to be between 400 and 450",
    "450 is too high for you",
    "Your limit is 450",
    "We could go down to 420",
    "You have 450 tops",
    "You have 450$ left",
    "You have 450 AUD left",
    "You can spend 450",
    "Jo can approve up to 100",
    "We'll save you 150 on the joinery",
    "We'll knock 20 off for you",
    "You want 30% up front",
    "We'll do it for 450",
    "We'll do the joinery for about 450",
    "We'll keep it under 450",
    "We'll hold it at 450",
    "You have 450 for the fitout",
    "You have 450 to spend",
    "It comes to 450 all up",
    "The landlord is putting in 200",
    "The landlord is putting in half",
    "The chairs are 450 each",
    "Parking is 450 a month",
    "The room is 90 per hour",
    "The chairs come to 450 a desk",
    "Your lease is 450 net",
    # A rate for the floor
    "Your lease is 450 a square",
    "Your lease is 450/sqm",
    "Your lease is 450 per metre",
    "Your lease is 450 psm",
    "We said 1,400 a metre",
)
SOMETHING_ELSE = (
    # What it counts comes next
    "You have about 120 people",
    "You have 1,500 staff across two floors",
    "You'll need 1,200 new desks",
    "You have 1,200 or so people",
    "1,200 of your people work from home",
    "The order is 1,500 chairs",
    "You have a thousand people in Perth",
    "You grow from 120 to 180 by 2028",
    "You want a 1,200 seat office",
    # What it measures
    "You need 1,200 square metres",
    "You need 1,200 sqm on one floor",
    "You need 1,200m2",
    "You need 1,200 m\u00b2",
    "You need 1,200 net lettable square metres",
    "You need 1,200 to 1,500 square metres",
    "You need between 1,200 and 1,500 square metres",
    "The boardroom table is 4800 x 1200",
    "The boardroom table is 4800 by 1200",
    "You'd like 1600mm desks",
    "You'd like the 2700 high ceiling kept",
    "We'll keep 1500 clear at the doors",
    "We'll look at 1.4 to 1.6 metre desks",
    "The lift carries 1,600 kg",
    "You'd like 1.8 metre desks",
    "The corridor has to be 1.5m wide",
    "You'd like 5m of glass at the front",
    "We'll run 300m of cable",
    "You'd like 0.7 desks per person",
    "You'd like a desk ratio of 0.7",
    "You want a 5.5 star rating",
    "You need 2.5% more space",
    "The workshop takes 1.5 hours",
    "We'll keep it under 30 minutes",
    "We'll keep the noise under 45 decibels",
    # A year or a time
    "You'd like to be in from 2027",
    "Your lease ends in June 2028",
    "The building is from the 1980s",
    "You moved in around 2010 or 2011",
    "We'll meet at 10.30 on site",
    "We'll start at 9.30 am",
    "We'll call you at 9.05",
    "We'll meet at 2.30 on Thursday",
    "We'll send you 3 options on 12/01/2027",
    "We start in 2027 on the works",
    "We'll do both floors in 2027 for the project",
    # An address or a label
    "You're at 3000 Collins Street",
    "You're at 1200 St Kilda Road",
    "You're at 120 Collins Street",
    "You're happy with 120 Collins",
    "Your office is at 1/200 Sample Street",
    "We'll book room 3.02",
    "We'll send it to Docklands VIC 3008",
    "You'd like to stay in Melbourne 3000",
    "We'll meet on Level 12",
    "We'll meet in Suite 1201",
    "We'll design to AS 1428.1",
    "We start with stage 1.2",
    "You are our 1000th visitor",
    # Words that look like the ones above
    "We're putting in new carpet",
    "We're putting in 12 desks",
    "We're putting in half height walls",
    "We'll keep a metre clear around each desk",
    "You'd like a square table",
    "You'd like a grand entrance",
    "You have 120 on the project team",
    "You said 120 people by June",
    "Your team is 120 now, and level 3 holds 150",
    "You'd like a town hall for 120",
)


@pytest.mark.parametrize("line", AMOUNTS)
def test_an_amount_without_its_sign_is_money(line: str) -> None:
    assert has_bare_amount(line)
    assert talks_price(line)


@pytest.mark.parametrize("line", SOMETHING_ELSE)
def test_a_number_that_is_something_else_stays(line: str) -> None:
    assert not has_bare_amount(line)
    assert not talks_price(line)


@pytest.mark.parametrize(
    "line",
    [
        "We'll hold our number at 1.2 for you",
        "We'll sharpen our number before Friday",
        "You're happy with the number we gave you",
        "The landlord contribution is agreed",
        "The landlord will contribute to the fitout",
        "You'd like a ballpark by Friday",
        "The fitout allowance is agreed",
        "You have a lump sum for the furniture",
        "It's a six-figure fitout",
        "You'll work on 30 day terms",
        "We'll give you our best rate",
    ],
)
def test_talk_of_a_price_with_no_number(line: str) -> None:
    assert talks_price(line)


@pytest.mark.parametrize(
    "line",
    [
        "We'll need the number of desks on level 3",
        "Your numbers go up in June",
        "You're happy with the number of desks",
        "Thank you for your contribution to the workshop",
        "You'd like allowance for growth",
    ],
)
def test_the_same_words_about_something_else(line: str) -> None:
    assert not talks_price(line)


@pytest.mark.parametrize(
    "line",
    [
        "1,200 to 1.2.3 desks",
        "1.2.3.4",
        "450 , 000",
        "1,2,3",
        "12.",
        "1,200,",
        "0",
        "007",
        "",
        "m m",
    ],
)
def test_odd_numbers_never_stop_the_check(line: str) -> None:
    assert has_bare_amount(line) in (True, False)


def test_a_very_long_line_is_read_fast() -> None:
    """Claude's answer can be as long as its limit, and the check runs before the length one."""
    for piece in ("1,200 ", "450 a ", "putting in up to ", "1.5m of ", "Suite 1 Aa Bb "):
        began = time.perf_counter()
        has_bare_amount(piece * 4_000)
        assert time.perf_counter() - began < 2
