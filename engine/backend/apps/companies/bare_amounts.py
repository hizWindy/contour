"""An amount of money written without its dollar sign (PLAN-V41 T3-9): "450,000 for the fitout",
"under 450 thousand", "450 a square". Pure code: no database, no request.

Somebody who writes a note in a hurry leaves the sign out, and no price may reach a client. So a
number is money until the words around it say what else it is. A good line lost costs little.

- **A big number** is 1,000 or more, a decimal like 1.2, or one with "thousand", "grand" or an "m"
  for a million. It is fine when what it counts or measures comes next ("1,200 square metres",
  "1,500 new desks"), as a year or a time ("from 2027", "at 10.30"), in an address ("3000 Collins
  Street", "VIC 3008") and behind a label ("Suite 1201").
- **A small one** is money only when it is said like a price: "happy with 450", "450 for the
  fitout", "450 a square", "putting in 200".

Its limits (TBC): a price that looks like a year ("We can do it for 1990"), and a small number that
nothing around it gives away ("You have 450 for that").

Its cases are in `tests/companies/test_bare_amounts.py`: add yours there first.
"""

import re
from decimal import Decimal
from typing import Final

from core.claude.place import CAPITALS

_DIGITS: Final = r"\d[\d,.]*"
_HUNDREDS: Final = r"(?<![\w.,/])[1-9]\d\d"  # 100 to 999
_ROUGHLY: Final = (
    r"(?:about\s+|around\s+|roughly\s+|up\s+to\s+|under\s+|over\s+|less\s+than\s+|at\s+least\s+"
    r"|(?:no\s+)?more\s+than\s+|another\s+|an\s+(?:extra|other)\s+)?"
)

# Every number in a line: 450,000; 450 000; 450000; 1.2; 450. An "m" or "thousand" belongs to it.
_NUMBER: Final = re.compile(
    r"(?<![\w.,/])(?P<digits>\d{1,3}(?:[ ,]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\d)"
    r"(?P<size>\s?(?:thousand|grand|m(?:il+s?)?)\b)?"
    r"|\b(?P<word>thousands?|(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve"
    r"|few|couple(?:\s+of)?|hundred)\s+grand(?!\s+(?:entr\w+|stair\w*|plans?|opening|piano))"
    r"|(?:an?|half(?:\s+a)?|couple\s+of)\s+mil+s?)\b",
    re.IGNORECASE,
)
_THIS_MANY_IS_BIG: Final = 1_000
_MOST_MILLIONS: Final = 100  # "200m" of cable is metres
_LONGEST: Final = 10_000  # millimetres, in a drawing
_LIKE_A_PRICE: Final = 100  # a smaller number isn't an amount that people leave the sign off
_NEAR: Final = 80  # letters on each side of a number that say what it is

# --- What else a number can be -------------------------------------------------------------------

# What it counts. One of a thing that is bought is its price ("the 1,200 chair"), so those are only
# here as more than one.
_THINGS: Final = "|".join(
    (
        r"people|persons?|ppl|pax|staff|employees|workers|team\s+members|heads|headcount|seats?",
        r"visitors|guests|members|students|patients|residents|users|customers|clients|drivers",
        r"desks|workstations|workpoints|chairs|stools|tables|lockers|booths|pods|screens|monitors",
        r"laptops|phones|headsets|doors|windows|lights|panels|tiles|plants|trees|power\s?points",
        r"points|sockets|outlets|boxes|crates|files|books|pages|drawings|samples|pallets|parcels",
        r"rooms|floors|levels|sites|branches|stores|shops|offices|buildings|beds?|spaces|spots|bays"
        r"|bikes|cars|trucks|vehicles|containers|steps|meals|calls|visits|emails|bookings|times",
        r"square(?:\s+(?:met(?:re|er)s?|feet|foot))?|squares|sq\.?\s?(?:m|met(?:re|er)s?|ft)",
        r"sqms?|m2|lm|mm|cm|km|kms|(?:centi|milli|kilo)?met(?:re|er)s?|lit(?:re|er)s?",
        r"kg|kgs|kilos?|kilograms?|tonnes?|watts?|kw|amps?|lux|lumens|decibels?|db|degrees",
        r"(?:minute|min|hour|hr|day|week|fortnight|month|year)s?(?!\s+(?:one|two|three|\d))",
        r"stars?|green\s+stars?|percent|per\s+cent|out\s+of\s+\d",
    )
)
_KINDS: Final = (  # words that can stand between, and say nothing of money
    r"additional|big|car|cubic|current|data|different|existing|extra|fixed|full-?\s?time|further"
    r"|good|gross|hot|hybrid|internal|large|lettable|lineal|linear|local|long|meeting|more|net|new"
    r"|office|old|open|other|parking|part-?\s?time|permanent|remote|shared|sit-stand"
    r"|small|spare|square|standing|usable|wide|work"
)
_COUNTS: Final = re.compile(
    r"^(?:\s*(?:\+|-?\s?odd\b|or\s+so\b|plus\b|ish\b))?\s*-?\s*"
    r"(?:of\s+(?:your|our|their|the)\s+)?"
    rf"(?:(?:{_KINDS})\s+){{0,3}}(?:(?:{_THINGS})\b|%|m\u00b2)",
    re.IGNORECASE,
)
_RANGE: Final = re.compile(
    r"^\s*(?:-|\u2013|\bto\b|\bor\b|\band\b)\s*(?P<other>\d[\d,]*(?:\.\d+)?)"
)
_SIZE_AFTER: Final = re.compile(  # "1800 x 800", "2700 high". Not "450,000 by 12 June"
    r"^\s*(?:(?:x|\u00d7|by(?=\s*\d{3,4}\b(?!\s+[A-Z])))\s*\d"
    r"|(?:wide|high|tall|deep|long|thick|clear|centres)\b)",
    re.IGNORECASE,
)
_SIZE_BEFORE: Final = re.compile(r"\d(?:\s?mm)?\s*(?:x|\u00d7|by)\s*$", re.IGNORECASE)
_METRES: Final = re.compile(  # "1.5m wide", "5m of glass". Not "1.5m for the move"
    r"^\s*-?\s*(?:wide|high|tall|deep|long|apart|clear|across|away|between|from\s+(?:the|your|our)"
    r"|x\b|by\s+\d|corridors?|ceilings?|desks|bench(?:es)?|walls?|lengths?|gaps?|runs?"
    r"|of\s+(?:bench|cable|carpet|clearance|ducting|glass|joinery|shelving|space|storage|wall))\b",
    re.IGNORECASE,
)
_YEAR: Final = re.compile(r"(?:19[5-9]\d|20[0-4][1-9]|20[1-4]0)")  # 2000 is an amount too
_MORE_LETTERS: Final = re.compile(r"^(?:st|nd|rd|th)\b", re.IGNORECASE)  # the 1000th
_CLOCK: Final = re.compile(  # 10.30, 9.05. Before 3, a price in millions is as likely: 1.25
    r"(?:0?[12]\.(?:00|15|30|45)|(?:0?[3-9]|1\d|2[0-3])\.[0-5]\d)"
)
_CLOCK_BEFORE: Final = re.compile(
    r"(?<!'re\s)(?<!\bare\s)(?<!\bis\s)(?<!\bsit\s)(?<!\bhold\s)(?<!\bstay\s)(?<!\bit\s)"
    r"\b(?:at|by|from|until|till|before|after|to)\s+$",
    re.IGNORECASE,
)
_CLOCK_AFTER: Final = re.compile(r"^\s?[ap]\.?m\b", re.IGNORECASE)
_STATES: Final = "|".join((*CAPITALS, *CAPITALS.values()))
_LABEL_BEFORE: Final = re.compile(
    r"\b(?:(?i:(?:level|suite|room|unit|lot|shop|option|stage|phase|section|clause|page|drawing"
    r"|revision|version)(?:\s+(?:number|no\.?))?|ratio(?:\s+(?:of|is|at))?)|AS(?:/NZS)?|ISO|NCC"
    rf"|{_STATES}),?\s*#?$"
)
_STREET_AFTER: Final = re.compile(
    r"^\s+(?:[A-Z][\w'\u2019.-]*\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Parade|Pde|Terrace"
    r"|Tce|Highway|Hwy|Boulevard|Blvd|Place|Pl|Square|Drive|Dr|Court|Ct|Crescent|Cres|Quay|Way"
    r"|Esplanade|Circuit|Mall|Close)\b"
)
_A_NAME_AFTER: Final = re.compile(r"^\s+[A-Z][a-z]")  # "happy with 120 Collins"

# --- What makes a small number a price -----------------------------------------------------------

_LEAD: Final = re.compile(  # "happy with 450", "do it for 450", "keep it under 450"
    r"\b(?:(?:happy|fine|good|ok(?:ay)?|comfortable|live|go(?:ing)?)\s+with"
    r"|(?:we|you|they)(?:'re|\s+are|\s+were)\s+at|between|spend|sav(?:e|es|ed|ing)\s+(?:you|us|them)"
    r"|said|quoted|offer(?:ed|ing)?|sett?led\s+(?:on|at)|agreed?\s+(?:on|to)"
    r"|sign(?:s|ed)?\s+off(?:\s+on)?|approv(?:e|es|ed)|(?:cap|limit|max(?:imum)?|top)\s+(?:is|was|of|at)"
    r"|(?:go|went|get|got|drop(?:ped)?)\s+(?:(?:up\s+|down\s+)?to|as\s+(?:low|high)\s+as)"
    r"|(?:do|build|deliver|finish|complete)\s+(?:it|this|that|them|everything"
    r"|the\s+(?:whole\s+)?(?:lot|thing|works?|job|fit-?\s?out|joinery|build|project))"
    r"(?:\s+all)?\s+for"
    r"|(?:stay|keep|kept|come|came|hold|held|cap(?:ped)?|land(?:ed)?)\s+(?:it\s+|this\s+|that\s+)?"
    r"(?:in\s+|down\s+)?(?:at|to|under|below|within|around))\s+"
    rf"{_ROUGHLY}$",
    re.IGNORECASE,
)
_A_SQUARE: Final = r"(?:square|sq|met(?:re|er)|lineal\s+met(?:re|er)|lm|m2|m\u00b2|sqm)(?!\w)"
_A_PRICE: Final = re.compile(
    "|".join(
        (
            rf"\d[\d,.]+\s*(?:/|\b(?:per|a)\b)\s*{_A_SQUARE}"
            r"(?!\s+(?:apart|away|higher|lower)\b)",
            r"\d\s?psm\b",
            rf"{_HUNDREDS}\s+(?:an?|per)\s+(?:head|person|desk|seat|chair|screen|locker|room|day|week"
            r"|month|quarter|year|annum)\b",
            r"(?<![\w.,/])\d{2,3}\s+(?:an|per)\s+hour\b",
            rf"{_HUNDREDS}\s+(?:each|apiece|p\.?a\b|p\.?w\b|pcm\b)",
            rf"{_HUNDREDS}\s+(?:net|gross)\b(?!\s+(?:lettable|usable|internal|square|sq|area|floor))",
            rf"{_HUNDREDS}\s+(?:for|on|towards?|into)\s+(?:(?:the|this|that|your|our|all)\s+)?"
            r"(?:\w+\s+)?(?:fit-?\s?outs?|works?|job|lot|build|refurb\w*|project|joinery|furniture"
            r"|make\s+good|everything|it)\b(?!\s+(?:team|group|manager))",
            rf"{_DIGITS}\s?[km]?\s+(?:left\s+)?to\s+(?:spend|play\s+with)\b",
            rf"{_DIGITS}\s+all[\s-]up\b",
            rf"{_DIGITS}\s+all[\s-]in\b(?!\s+(?:a|the|one|our|your)\b)",
            rf"{_HUNDREDS}\s+(?:tops|max(?:imum)?|or\s+less|in\s+the\s+bank)\b",
            rf"{_HUNDREDS}\s+(?:is|was|would\s+be)\s+(?:too\s+)?(?:high|low|much|steep|dear|fair)\b",
            rf"(?:knock|shave|take|took|cut)\s+{_ROUGHLY}{_DIGITS}\s+off\b",
            r"\d\s?%\s+up\s*front\b",
            r"[$\u20ac\u00a3]|\d\s?(?:aud|usd|nzd)\b",
            r"(?:put(?:s|ting)?|chip(?:s|ping|ped)?|kick(?:s|ing|ed)?|throw(?:s|ing|n)?"
            rf"|tip(?:s|ping|ped)?)\s+in\s+{_ROUGHLY}(?:half|a\s+third|{_DIGITS})\s*"
            r"(?:$|[.,;:!?)]|(?:for|to|towards?|on|if|and|plus|of|at|when|once|from|as|by|but|so)\b)",
        )
    ),
    re.IGNORECASE,
)


def _says_what_else(number: re.Match[str], value: Decimal | None, before: str, after: str) -> bool:
    """Whether the words around a number say what it counts, or that it is a year, a time or a part
    of an address."""
    if _COUNTS.match(after):
        return True
    if value is None:
        return False
    digits, size = number["digits"], (number["size"] or "").strip()
    if size:
        return size == "m" and (value >= _MOST_MILLIONS or _METRES.match(after) is not None)
    if value < _LONGEST and (_SIZE_AFTER.match(after) or _SIZE_BEFORE.search(before)):
        return True
    other = _RANGE.match(after)
    if other is not None:
        # "1,200 to 1,500 square metres": one reason for both. Not "450,000 and 20 desks".
        end = Decimal(other["other"].replace(",", ""))
        if end * 2 >= value and _COUNTS.match(after[other.end() :]):
            return True
    if "," in digits or " " in digits:
        return False  # no year, time or address is written so
    if "." in digits:
        timed = _CLOCK_BEFORE.search(before) or _CLOCK_AFTER.match(after)
        return bool(_LABEL_BEFORE.search(before) or (_CLOCK.fullmatch(digits) and timed))
    return bool(
        _YEAR.fullmatch(digits)
        or _MORE_LETTERS.match(after)
        or _LABEL_BEFORE.search(before)
        or _STREET_AFTER.match(after)
    )


def has_bare_amount(line: str) -> bool:
    """Whether a line holds an amount of money that has no dollar sign (see the module text)."""
    if _A_PRICE.search(line) is not None:
        return True
    for number in _NUMBER.finditer(line):
        digits = number["digits"]
        value = Decimal(digits.replace(",", "").replace(" ", "")) if digits else None
        before = line[max(0, number.start() - _NEAR) : number.start()]
        after = line[number.end() : number.end() + _NEAR]
        big = (
            value is None
            or number["size"] is not None
            or "." in digits
            or value >= _THIS_MANY_IS_BIG
            or (
                value >= _LIKE_A_PRICE
                and _LEAD.search(before) is not None
                and _A_NAME_AFTER.match(after) is None
            )
        )
        if big and not _says_what_else(number, value, before, after):
            return True
    return False
