"""What a client must not read: code's check on a line that is meant for them (PLAN-V41 T3-4, choice
36). Pure code: no database, no request.

A person's notes hold our private view. The instructions tell Claude to leave it out, this looks
for it in what Claude wrote, and the person checks last. One word is enough to take a line out: an
email that says too little is fine, and one that says too much isn't.

- **Price talk:** any amount of money, and words like budget, cost and rent. A paper of ours on its
  way stays ("We'll send you a quote", "We'll price the joinery"): it says nothing of the price.
- **Another client:** any other HubSpot company's name, or "another client".
- **A competitor:** the deal checks' own words for one, and "other firms". We keep no list of
  competitors' names, so one that isn't a HubSpot company is for the person to see (TBC).
- **Our view of them:** what somebody is like or feels ("keen", "difficult"), what we think of
  them, our sales words ("lead", "decision maker"), and talk about them instead of to them.
- **What the note keeps quiet** (`kept_quiet`): "Don't mention the delay", "Off the record", and
  what stands under "Internal:". It reads the note around the quoted words, because the line itself
  says nothing of it.

Each has its table of cases in `tests/companies/test_thank_you.py`: add yours there first.
"""

import re
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Final, Literal

from apps.companies.deals.checks import load_rules
from apps.companies.named_companies import CompanyNames, name_forms
from apps.companies.note_words import CURLY
from core.ai_notes import read

# Why a line isn't for them.
NotForThem = Literal["price", "other_client", "competitor", "our_view", "private"]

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


def _any(*words: str) -> str:
    return rf"\b(?:{'|'.join(words)})\b"


def _pattern(*words: str) -> re.Pattern[str]:
    return re.compile(_any(*words), re.IGNORECASE)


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
    return _PRICE.search(said) is not None or any(
        number.kind == "money" for number in read(plain).numbers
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

# A room for these is what they want, and nothing that we keep from them.
_CONFIDENTIAL: Final = (
    r"confidential(?:ly)?(?!\s+(?:areas?|bins?|calls?|chats?|conversations?|documents?|files?"
    r"|meetings?|papers?|rooms?|spaces?|talks?|waste|work)\b)"
)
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
    _CONFIDENTIAL,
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


# --- What the note keeps quiet -------------------------------------------------------------------

_IT: Final = r"(?:it|this|that)"
_THEM: Final = (
    r"(?:them|him|her|anyone|any(?:body|\s+of\s+them)|(?:(?:the|their|her|his)\s+)?"
    r"(?:board|client|people|staff|team))"
)
_KEEP_QUIET: Final = _any(
    r"(?:don't|dont|do\s+not|never|mustn't|must\s+not|shouldn't|should\s+not|won't|let's\s+not)\s+"
    r"(?:\w+\s+)?(?:tell|mention|raise|bring\s+up|let\s+on|let\s+\w+\s+know"
    rf"|(?:say|share)\s+(?:anything|so|{_IT})|pass\s+{_IT}\s+on)",
    rf"not\s+to\s+(?:tell|(?:mention|say|share)\s+{_IT}|pass\s+{_IT}\s+on)",
    rf"(?:haven't|hasn't|have\s+not|has\s+not|not)\s+(?:\w+\s+)?told\s+{_THEM}",
    rf"(?:didn't|did\s+not)\s+(?:\w+\s+)?tell\s+{_THEM}",
    r"they\s+(?:don't|do\s+not)\s+know\s+(?:about|that|we)",
    r"(?:people|staff|team)\s+(?:don't|doesn't|do\s+not|does\s+not)\s+know",
    r"(?:nobody|no[\s-]one)\s+(?:else\s+)?knows?",
    r"(?:not|isn't|aren't|hasn't\s+been)\s+(?:yet\s+)?(?:announced|public)",
    r"embargo(?:ed)?",
    r"hush[\s-]+hush",
    r"(?:is|it's|that's|very|highly|commercially)\s+sensitive",
    r"off\s+the\s+record",
    r"between\s+(?:us|ourselves|you\s+and\s+(?:me|i))",
    _CONFIDENTIAL,
    r"in\s+confidence",
    r"internal\s+(?:only|notes?|use|chat|talk)",
    r"(?:internal|private|confidential)(?=\s*[:\])]|\s+[-\u2013\u2014]\s)",
    r"(?:just|only)\s+for\s+us",
    r"for\s+(?:us\s+only|our\s+(?:eyes|ears))",
    r"not\s+for\s+(?:the\s+)?(?:client|customer|them|sharing)",
    rf"keep(?:ing)?\s+{_IT}\s+(?:quiet|internal|between|to\s+(?:ourselves|yourself))",
    r"kept\s+quiet",
)
_QUIET: Final = re.compile(_KEEP_QUIET, re.IGNORECASE)
# The whole sentence only says that, so it is about the one before it: "Don't tell them yet."
_THAT_WAS_QUIET: Final = re.compile(
    r"^\W*(?:(?:but|so|and|please|pls|all|we|i|they|he|she|asked|us|me|that's|it's"
    rf"|{_IT}\s+is|{_IT})\W+)*{_KEEP_QUIET}"
    r"(?:\W+(?:them|him|her|it|this|that|anyone|anything|about|to|the|client|yet|please|though|for"
    r"|now|us|(?:until|till)(?>(?:\s+[\w']+){1,3})))*\W*$",
    re.IGNORECASE,
)
_SENTENCE_END: Final = re.compile(r"[.!?]+(?=\s|$)|\n")
NEAR: Final = 200  # a transcript can have no full stops: no more letters than this on each side
_HEADING: Final = re.compile(r"^\W*(?P<words>[^\W\d_][\w' ,/()-]{0,50}?)\s*:(?!\d)")
_PRIVATE_HEADING: Final = re.compile(
    r"^(?:strictly\s+)?(?:internal|private|confidential)(?:\s+(?:only|notes?|comments?|info|points?"
    rf"|stuff))*$|^(?:just\s+)?for\s+us$|^our\s+(?:view|thoughts|read|take)$|{_KEEP_QUIET}",
    re.IGNORECASE,
)
_OPEN_HEADING: Final = re.compile(
    r"^\W*(?:to[\s-]?do|next\s+steps?|agreed|for\s+(?:them|the\s+client))\b[^:\n]*:", re.IGNORECASE
)


def _under_a_private_heading(said: str, end: int) -> bool:
    """Whether the words that end here stand after "Internal:", on its line or under it. An empty
    line ends that, and so does a heading of its own line, or one that is for them."""
    private = False
    for line in said[:end].split("\n"):
        heading = _HEADING.match(line)
        if heading is not None and _PRIVATE_HEADING.search(heading["words"]):
            private = True
        elif not line.strip() or line.rstrip().endswith(":") or _OPEN_HEADING.match(line):
            private = False
    return private


def kept_quiet(said: str, start: int, end: int) -> bool:
    """Whether a note keeps these words of it (from `start` to `end`) from the client: their own
    sentence says so, or the next one does and is about nothing else, or the heading above them."""
    said = said.replace(CURLY, "'")  # one letter for another, so every place stays
    first = max((found.end() for found in _SENTENCE_END.finditer(said, 0, start)), default=0)
    stop = _SENTENCE_END.search(said, end)
    last, rest = (stop.start(), said[stop.end() :]) if stop is not None else (len(said), "")
    after = _SENTENCE_END.split(rest.lstrip(" .!?\n"), maxsplit=1)[0]
    return (
        _QUIET.search(said[max(first, start - NEAR) : min(last, end + NEAR)]) is not None
        or (len(after) <= NEAR and _THAT_WAS_QUIET.match(after) is not None)
        or _under_a_private_heading(said, end)
    )
