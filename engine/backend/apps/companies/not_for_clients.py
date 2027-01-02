"""What a client must not read: code's check on a line that is meant for them (PLAN-V41 T3-4, choice
36). Pure code: no database, no request.

A person's notes hold our private view. The instructions tell Claude to leave it out, this looks
for it in what Claude wrote, and the person checks last. One word is enough to take a line out: an
email that says too little is fine, and one that says too much isn't.

- **Price talk:** any amount of money, also without its dollar sign (`bare_amounts.py`), and words
  like budget, cost and rent. A paper of ours on its way stays ("We'll send you a quote", "We'll
  price the joinery"): it says nothing of the price.
- **Another client:** any other HubSpot company's name, or "another client".
- **A competitor:** the deal checks' own words for one, and "other firms". We keep no list of
  competitors' names, so one that isn't a HubSpot company is for the person to see (TBC).
- **Our view of them:** what somebody is like or feels ("keen", "difficult"), what we think of
  them, our sales words ("lead", "decision maker"), and talk about them instead of to them.

What a note says to keep quiet is in `quiet_words.py`: the line itself says nothing of it.

Each has its table of cases in `tests/companies/test_thank_you.py` (the amounts are in
`test_bare_amounts.py`): add yours there first.
"""

import re
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Final, Literal

from apps.companies.bare_amounts import has_bare_amount
from apps.companies.deals.checks import load_rules
from apps.companies.named_companies import CompanyNames, name_forms
from apps.companies.note_words import CURLY
from apps.companies.quiet_words import CONFIDENTIAL, any_of
from core.ai_notes import read

# Why a line isn't for them.
NotForThem = Literal["price", "other_client", "competitor", "our_view"]

OUR_NAMES: Final = frozenset(name_forms("Contour Commercial Interiors")) | {
    "Contour",
    "Contour Interiors",
}


@dataclass(frozen=True)
class Client:
    """Who reads the line, and the name of every company we know."""

    key: str
    name: str
    named: CompanyNames = field(repr=False)


def _pattern(*words: str) -> re.Pattern[str]:
    return re.compile(any_of(*words), re.IGNORECASE)


def _plain(text: str) -> str:
    return " ".join(text.replace(CURLY, "'").split())


# --- Price talk ----------------------------------------------------------------------------------

_PRICE: Final = _pattern(
    r"pric(?:e[sdy]?|ing|ey)",
    r"cost(?:s|ed|ings?|ly)?",
    r"budget(?:s|ed|ing|ary)?",
    r"quot(?:e[sd]?|ing|ations?)",
    r"fees?",
    r"rent(?:s|als?)?(?!\s+review)",
    r"discount(?:s|ed|ing)?",
    r"margins?",
    r"mark-?ups?",
    r"rebates?",
    r"incentives?",
    r"dollars?",
    r"bucks",
    r"million",
    r"money",
    r"gst",
    r"cheap(?:er|est|ly)?",
    r"expensive",
    r"overpriced",
    r"afford(?:s|ed|able)?",
    r"invoic(?:e[sd]?|ing)",
    r"deposits?",
    r"payments?",
    r"paid",
    r"pay(?:s|ing)?(?!\s+(?:attention|(?:you\s+)?a\s+visit))",
    r"credit\s+(?:rating|check|score|history|limit)s?",
    r"(?:your|the|a)\s+spend",
    r"spend\s+(?:up\s+to|over|under)",
    r"for\s+free",
    r"free\s+of\s+charge",
    r"(?:no|an?\s+extra)\s+charge",
    r"\d+\s*(?:%|per\s?cent)\s+off",
    r"\d[\d,.]*\s*(?:k|mil|grand)(?!\s+(?:screens?|tvs?|displays?|monitors?|projectors?|videos?))",
    r"(?:per|a)\s+(?:square\s+met(?:re|er)|sqm|m2)",
    r"(?:day|daily|hourly)\s+rates?",
    r"ball-?park",
    r"(?:[5-9]|five|six|seven)[\s-]figures?",
    r"(?:lump|provisional|prime\s+cost|pc)\s+sums?",
    r"progress\s+claims?",
    r"\d+[\s-]days?\s+terms",
    r"(?:best|better|good|lower|our|special)\s+rates?",
    r"our\s+(?:(?:best|current|final|first|last|latest|new|revised)\s+)?(?:numbers?|figures?|pencils?)"
    r"(?!\s+(?:of|one)\b)",
    r"(?:happy|fine|ok(?:ay)?|comfortable|agreed?|live|work)\s+(?:with|on|to)\s+"
    r"(?:the|that|this)\s+(?:numbers?|figures?)(?!\s+of\b)",
    r"contributions?(?!\s+(?:to|at|on|in|during)\s+(?:the\s+|our\s+)?"
    r"(?:chat|day|discussion|meeting|session|talk|workshop)\b)",
    r"contribut(?:e|es|ed|ing)\s+(?:to|towards?)\s+(?:the\s+|your\s+|our\s+)?"
    r"(?:build|fit-?\s?out|joinery|make\s+good|works?)",
    r"(?:cash|fit-?\s?out|joinery|landlord(?:'s)?|lease)\s+allowances?",
)
# A paper of ours with the price in it, on its way or asked for. Quotes they get from others are
# price talk, and so is a price that goes down.
_OUR_PAPER: Final = re.compile(
    r"\b(?:(?:we|i)(?:'ll|\s+will|\s+can)?\s+(?:\w+\s+){0,2}?(?:send|share|email|prepare|provide"
    r"|give|get|bring|finish|finali[sz]e|put\s+together|work\s+on|have|do|draft|write|update)\b"
    r"[^.;,]{0,40}?"
    r"|you(?:'ll\s+|\s+will\s+)(?:get|have|receive|see)\s+(?:our|the|a)\s+(?:\w+\s+){0,2}?"
    r"|you(?:'d\s+like|\s+would\s+like|\s+want|\s+need|\s+asked\s+(?:us\s+)?for)\s+(?:our|the|a)\s+"
    r"(?:\w+\s+){0,2}?)\b"
    r"(?P<price>(?:cost|price|fee|budget)\s+(?:plan|estimate|proposal|breakdown)s?"
    r"|quotes?|quotations?|pricing)\b"
    r"(?!\s+(?:down|up|lower|higher|under|below|over|above|from)\b)",
    re.IGNORECASE,
)
# Our work on a price: "We'll price the joinery". Not how we price it.
_WE_PRICE: Final = re.compile(
    r"\b(?:we|i)(?:'ll|\s+will|\s+can)\s+(?:(?:then|also)\s+)?(?P<price>price|cost|quote)\s+"
    r"(?:(?:up|for)\s+)?(?:the|your|it|this|that|these|those|each|all|both|an?|two|three|\d+)\b"
    r"(?![^.;]*\b(?:low(?:er)?|high(?:er)?|less|more|sharp(?:ly)?|keen(?:ly)?|tight(?:ly)?"
    r"|aggressive(?:ly)?|competitive(?:ly)?|to\s+win)\b)",
    re.IGNORECASE,
)


def talks_price(text: str) -> bool:
    """An amount of money, or talk of prices. Sending a quote is neither."""
    plain = said = _plain(text)
    for ours in (_OUR_PAPER, _WE_PRICE):
        found = ours.search(said)
        if found is not None:
            said = said[: found.start("price")] + said[found.end("price") :]
    return (
        _PRICE.search(said) is not None
        or has_bare_amount(plain)
        or any(number.kind == "money" for number in read(plain).numbers)
    )


# --- Another client, and a competitor ------------------------------------------------------------

_OTHER_CLIENT: Final = re.compile(
    r"(?<!\byour\s)\b(?:another|other|one\s+of\s+our|some\s+of\s+our|existing|past|previous)\s+"
    r"(?:\w+\s+)?(?:clients?|customers?)\b",
    re.IGNORECASE,
)
_OTHER_FIRMS: Final = (
    r"other\s+(?:[\w-]+\s+)?(?:firms|builders|designers|architects|contractors|bidders|tenderers)",
    r"other\s+(?:fit-?\s?out|design|construction|interiors?)\s+"
    r"(?:compan(?:y|ies)|firms?|teams?|studios?|business(?:es)?|groups?|people)",
    r"(?:talk|speak|meet|ask|see|compar|interview|invit|look|quotes?\s+from|hear)\w*\s+"
    r"(?:[\w-]+\s+){0,3}other\s+compan(?:y|ies)",
    r"another\s+(?:[\w-]+\s+)?(?:firm|bidder|tenderer|contractor)",
    r"(?:last|previous|old|former)\s+(?:[\w-]+\s+)?(?:builders?|designers?|architects?|contractors?)",
    r"(?:up|tender\w*|bid\w*)\s+against",
    r"(?:than|with|over)\s+theirs",
)


def names_another_client(text: str, client: Client) -> bool:
    """Another company in HubSpot, by name, or "another client"."""
    ours = name_forms(client.name) | OUR_NAMES
    return _OTHER_CLIENT.search(_plain(text)) is not None or any(
        client.key not in ids and form not in ours
        for form, ids in client.named.named_in(text).items()
    )


@lru_cache
def _competitor() -> re.Pattern[str]:
    return _pattern(*map(re.escape, load_rules().competitors.words), *_OTHER_FIRMS)


def names_a_competitor(text: str) -> bool:
    """A word for one, also in "no competitor": that isn't for the client either."""
    return _competitor().search(_plain(text)) is not None


# --- Our view of them ----------------------------------------------------------------------------

# What we say among ourselves, wherever it stands. Not a "client lounge", and not "your clients".
_OUR_TALK: Final = _pattern(
    r"prospects?(?!\s+of\b)",
    r"pipelines?",
    r"pitch(?:es|ed|ing)?",
    r"hubspot",
    r"crm",
    r"upsell\w*",
    r"cross-?sell\w*",
    r"gate-?keepers?",
    r"blockers?",
    r"decision[\s-]makers?",
    r"(?:find|work|figure)\s+out\s+who",
    r"off\s+the\s+record",
    r"between\s+(?:us|ourselves)",
    CONFIDENTIAL,
    r"in\s+confidence",
    r"(?:we|i)(?:'\w+)?\s+(?:[\w']+\s+){0,5}?internally",
    r"internal\s+(?:only|notes?|use|chat|talk)",
    r"(?:hot|warm|cold|strong|good|qualified|new|this|the|a)\s+leads?"
    r"(?!\s+(?:time|designer|architect|builder|contractor|in|on)\b)",
    r"(?:the|this|that|our)\s+(?:client|customer)s?\b"
    r"(?!\s+(?:lounge|area|zone|room|floor|entrance|entry|suite|space|facing|experience|visit"
    r"|meeting)s?\b)",
    r"(?:the|this|that|our|a)\s+(?:\w+\s+)?deals?(?!\s+with)",
    r"(?:win|winning|won|lose|losing|lost|close|closing|land|landing)\s+(?:(?:this|the|that)\s+)?"
    r"(?:deal|job|tender|account)",
    r"(?:win|winning|won|lose|losing|lost)\s+(?:this|that)\s+one",
    r"win\s+(?:you|them|it)",
    r"(?:close|land)\s+(?:this|it)(?=\s+(?:by|before|in|on|next)\b|[.,;!?]|$)",
    r"push(?:ing)?\s+(?:you|them|for)",
    r"chas(?:e|ing)\s+(?:you|them)",
    r"(?:don't|do\s+not|never)\s+(?:tell|mention|say|share|raise)",
    r"seem(?:s|ed|ingly)?",
    r"appear(?:s|ed)?\s+to",
    r"sound(?:s\s+like|ed)",
    r"c[ao]mes?\s+across\s+as",
    r"(?:my|our)\s+(?:first\s+)?(?:impression|view|read|sense|feeling|guess|take)",
    r"(?:get|got)\s+the\s+(?:impression|feeling|sense)",
    r"gut\s+(?:feel|feeling|says)",
    r"hunch",
    r"not\s+convinced",
    r"unconvinced",
    r"i\s+(?:think|reckon|suspect|feel|guess|doubt)",
    r"we\s+(?:think|reckon|suspect|guess|doubt|feel)\s+(?:that\s+)?(?:you|they|he|she)",
    r"(?:you|they|he|she)(?:'ll|'re|'d)?\s+(?:\w+\s+)?(?:probably|unlikely|likely)",
)
# What somebody is like, or feels. About ourselves it is fine: "We're keen to help".
_FEELS: Final = _pattern(
    r"keen|eager|excited|enthusiastic|impressed|unimpressed",
    r"nervous|anxious|worried|hesitant|reluctant|cautious|wary|sceptical|skeptical|suspicious",
    r"angry|annoy(?:ed|ing)|frustrat(?:ed|ing)|stressed|unhappy|upset|desperate",
    r"unsure|undecided|indecisive|confused|disorgani[sz]ed|clueless|inexperienced|struggling",
    r"difficult|demanding|pushy|picky|fussy|stubborn|rude|arrogant|aggressive",
    r"slow(?!\s+down)",
    r"under\s+pressure",
    r"(?:not|aren't|isn't|weren't|wasn't)\s+(?:\w+\s+)?(?:sure|happy)",
)
_WE_ARE: Final = re.compile(
    r"\b(?:we(?:'re|\s+are|\s+were|'d\s+be|'ll\s+be)|i(?:'m|\s+am|\s+was|'d\s+be|'ll\s+be))\s+"
    r"(?:\w+\s+){0,2}$",
    re.IGNORECASE,
)
# What can be slow or difficult and is no person: "The lifts are slow".
_A_THING: Final = re.compile(
    r"\b(?:(?:access|air\s?con\w*|approvals?|building|council|doors?|internet|lifts?|loading\s+dock"
    r"|parking|permits?|process|site|stairs?|wi-?fi)\s+(?:[\w-]+\s+){0,3}(?:is|are|was|were|can\s+be)"
    r"|it(?:'s|\s+is|\s+was|\s+can\s+be))\s+(?:\w+\s+)?$",
    re.IGNORECASE,
)
# Words that can be about a room too, so only when they are said of a person.
_OF_THEM: Final = re.compile(
    r"\b(?:you|they|he|she|who|team|side)(?:'re|'s|\s+(?:are|is|was|were|can\s+be|looks?|looked"
    r"|got))\s+(?:\w+\s+){0,2}(?:warm|cold|cool|lukewarm|easy|hard|messy|chaotic|junior|stretched"
    r"|serious|ready\s+to\s+(?:sign|buy|commit))\b",
    re.IGNORECASE,
)
_ABOUT_THEM: Final = re.compile(r"^(?:they|he|she|his|her|their)(?:'\w+)?\b", re.IGNORECASE)


def is_our_view(text: str) -> bool:
    """What we think of them, how we talk among ourselves, or talk about them, not to them."""
    plain = _plain(text)
    if any(words.search(plain) for words in (_OUR_TALK, _OF_THEM, _ABOUT_THEM)):
        return True
    for word in _FEELS.finditer(plain):
        before = plain[: word.start()]
        thing = word.group(0).casefold() in ("slow", "difficult") and _A_THING.search(before)
        if not thing and _WE_ARE.search(before) is None:
            return True
    return False


def not_for_them(text: str, client: Client) -> NotForThem | None:
    """Why the client must not read this line, or None."""
    if talks_price(text):
        return "price"
    if names_another_client(text, client):
        return "other_client"
    if names_a_competitor(text):
        return "competitor"
    return "our_view" if is_our_view(text) else None
