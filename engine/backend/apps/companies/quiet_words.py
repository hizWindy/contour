"""What a note keeps quiet (PLAN-V41 T3-4, choice 36): "Don't mention the delay", "Off the record",
and what stands under "Internal:". Pure code: no database, no request.

A line of the thank-you email says nothing of it, so code reads the note around the words that the
line comes from (`kept_quiet`). They are kept quiet when:

- **their own sentence** says so: "They move in May, but keep that between us."
- **a sentence beside them** says that and nothing else. "Don't tell them yet." is about the one
  before it. "Off the record." can be about the one after it too, so it keeps both quiet.
- **a heading** above them does: "Internal:", "Not for the client:". An empty line ends that, and so
  does the next heading.

And a thing that a note says not to mention stays out, wherever the meeting's notes name it
(`not_to_mention`): with "Don't mention the delay", no line is about the delay.

A line too few is fine in an email, and a line too many isn't. These are the usual ways to say it,
not every way, so the person checks last. Each has its case in
`tests/companies/test_quiet_words.py`: add yours there first.
"""

import re
from itertools import pairwise
from typing import Final

from apps.companies.note_words import CURLY, about, words_in
from core.hidden_names import LABEL


def any_of(*words: str) -> str:
    """One of these, as whole words."""
    return rf"\b(?:{'|'.join(words)})\b"


# A room for these is what they want, and nothing that we keep from them.
CONFIDENTIAL: Final = (
    r"confidential(?:ly)?(?!\s+(?:areas?|bins?|calls?|chats?|conversations?|documents?|files?"
    r"|meetings?|papers?|rooms?|spaces?|talks?|waste|work)\b)"
)

_IT: Final = r"(?:it|this|that|these|those|so|anything)"
_THEM: Final = (
    r"(?:them|him|her|anyone|anybody|(?:(?:the|their|her|his|any)\s+)?"
    r"(?:board|clients?|customers?|people|staff|team))"
)
# A word between a "not" and what isn't done: "don't want to tell them". Not "don't forget to".
_ONE_MORE: Final = r"(?:(?!(?:forget|wait)\b)\w+\s+(?:to\s+)?)?"
_DONT: Final = (
    r"(?:don't|dont|do\s+not|never|mustn't|must\s+not|shouldn't|should\s+not|let's\s+not"
    rf"|hold\s+off(?:\s+on)?)\s+{_ONE_MORE}"
)
_CANT: Final = rf"(?:can't|cannot|can\s+not|won't|will\s+not|not\s+to)\s+{_ONE_MORE}"
_NOT_YET: Final = rf"(?:haven't|hasn't|have\s+not|has\s+not|didn't|did\s+not|not)\s+{_ONE_MORE}"
_OUR_EMAIL: Final = (
    r"(?:the|an|any|that|this|our|my)\s+(?:[\w-]+\s+){0,2}"
    r"(?:e-?mail|mail|message|letter|thank[\s-]you)"
)

# Words that keep their whole sentence quiet.
_QUIET: Final = re.compile(
    any_of(
        rf"{_DONT}(?:tell(?:ing)?(?!\s+(?:me|us)\b)|mention(?:ing)?|rais(?:e|ing)"
        r"|bring(?:ing)?\s+up|let(?:ting)?\s+on|let(?:ting)?\s+(?:\w+\s+){1,2}know)",
        rf"(?:{_DONT}|{_CANT})(?:tell\s+{_THEM}|(?:mention|say|share|repeat|forward|discuss)\s+{_IT}"
        rf"|share\s+with\s+{_THEM}|talk\s+about\s+{_IT}|pass\s+{_IT}\s+on)",
        rf"{_DONT}(?:e-?mail|send|show)\s+{_THEM}\s+{_IT}",
        rf"{_DONT}(?:put|include|write|add|use|have)\s+{_IT}\s+in(?:to)?\s+{_OUR_EMAIL}",
        rf"(?:leave|keep)\s+{_IT}\s+out\s+of\s+{_OUR_EMAIL}",
        rf"not\s+(?:for|in)\s+{_OUR_EMAIL}",
        rf"{_NOT_YET}(?:told|tell)\s+{_THEM}",
        r"they\s+(?:don't|do\s+not)\s+know\s+(?:about|that|we)",
        r"(?:nobody|no[\s-]one)\s+(?:else\s+)?(?:knows?|has\s+been\s+told)",
        r"(?:not|isn't|aren't|hasn't\s+been)\s+(?:yet\s+)?(?:announced|public)",
        r"embargo(?:ed)?",
        r"hush[\s-]+hush",
        r"(?:under|signed)\s+(?:an?\s+)?nda",
        r"under\s+wraps",
        r"(?:is|it's|that's|very|highly|commercially)\s+sensitive",
        r"off\s+the\s+record",
        r"between\s+(?:us|ourselves|you\s+and\s+(?:me|i))",
        CONFIDENTIAL,
        r"in\s+confidence",
        r"internal\s+(?:only|notes?|use|chat|talk)",
        r"(?:just|only)\s+for\s+us",
        r"for\s+(?:us\s+only|(?:our|your)\s+(?:eyes|ears))",
        r"not\s+for\s+(?:(?:the\s+)?(?:client|customer)|them|sharing)",
        rf"keep(?:ing)?\s+{_IT}\s+(?:quiet|internal|secret|private|between"
        r"|to\s+(?:ourselves|yourself))",
        r"kept\s+(?:quiet|secret|private)",
    ),
    re.IGNORECASE,
)
# Words that do so only when the sentence, or its part between two marks, says nothing else: "They
# don't know yet", and not "They don't know yet if they'll stay".
_QUIET_ALONE: Final = re.compile(
    any_of(
        r"internal|private|sensitive|(?:top\s+)?secret",
        r"(?:contour|team|us)\s+only",
        r"(?:our|your)\s+eyes\s+only",
        rf"(?:{_DONT}|{_CANT})(?:share|repeat|forward|be\s+(?:shared|repeated|passed\s+on))",
        # We didn't say it. What they didn't say to us is something else.
        rf"(?<!\bthey\s)(?<!\bhe\s)(?<!\bshe\s){_NOT_YET}(?:(?:said|say|mention(?:ed)?|raised?"
        rf"|shared?)\s+{_IT}|br(?:ing|ought)\s+{_IT}\s+up)",
        # Somebody doesn't know it, and it isn't us: "Jo doesn't know".
        r"(?:(?!(?:we|i)\b)[\w']+\s+)?(?<!\bwe\s)(?<!\bi\s)"
        rf"(?:{_NOT_YET}been\s+told|(?:don't|doesn't|do\s+not|does\s+not)\s+know"
        r"|(?:not|isn't|aren't)\s+(?:yet\s+)?aware)",
        rf"(?:leave|keep)\s+{_IT}\s+out",
        r"mum's\s+the\s+word",
    ),
    re.IGNORECASE,
)
# The small words that can stand beside those, and say nothing of their own.
_SMALL: Final = frozenset(
    word.text
    for word in words_in(
        """
        a about all also an and anyone anything are as ask asked asks at be been being best better
        but by can client clients could course did do does either else ever for from good had has
        have he her him his i i'd i'll i'm i've in info is it it'll it's its just keep let's me
        must my need needs no not note notes now of ok on one one's only or our over people please
        pls points should she since so staff still strictly stuff such team that that's the their
        them then they they'd they've they're things this though to too us very want wants was we
        we'd we'll we're we've were what which while who will with would yet you your
        """
    )
)
# Until when, or why: it says nothing of what is kept quiet.
_UNTIL: Final = re.compile(r"\b(?:until|till|before|unless|because|in\s+case)\b.*", re.DOTALL)

NEAR: Final = 200  # a transcript can have no full stops: no more letters than this on each side
_SENTENCE_END: Final = re.compile(r"(?<![.!?])[.!?]+(?=\s|$)|\n")
_MARKS: Final = re.compile(r"[,;:()\[\]*\u2013\u2014]|\s-+\s")  # between the parts of a sentence
_POINTS_BACK: Final = re.compile(r"\b(?:that|that's|it|it's|yet)\b", re.IGNORECASE)
_POINTS_ON: Final = re.compile(r"\bthis\b", re.IGNORECASE)


def _says_only_that(text: str) -> bool:
    """Whether a sentence, a part of one or a heading says to keep something quiet, and nothing
    else. A name in it is somebody who mustn't know: "Don't tell Jo yet"."""
    if len(text) > NEAR:
        return False
    text = re.sub(r"^\W+", "", LABEL.sub("them", text))
    text = text[:1].lower() + text[1:]  # the first capital is the sentence's own
    rest, whole = _QUIET.subn(" ", text)
    rest, alone = _QUIET_ALONE.subn(" ", rest)
    words = re.findall(r"\w+(?:'\w+)*", _UNTIL.sub("", rest))
    return whole + alone > 0 and all(
        word.casefold() in _SMALL or word[0].isupper() for word in words
    )


def _sentences(said: str) -> list[tuple[int, int]]:
    """Where each sentence is. The end of a line ends one too."""
    ends = [0, *(found.end() for found in _SENTENCE_END.finditer(said)), len(said)]
    return [(first, last) for first, last in pairwise(ends) if re.search(r"\w", said[first:last])]


def _keeps_the_next_quiet(said: str, first: int, last: int) -> bool:
    """Whether this sentence, which says only that, can be about the one after it: nothing in it
    points back, or nothing stands before it."""
    sentence = said[first:last]
    return (
        _POINTS_BACK.search(sentence) is None
        or _POINTS_ON.search(sentence) is not None
        or re.search(r"\w", re.split(r"\n\s*\n", said[:first])[-1]) is None
    )


# --- Headings ------------------------------------------------------------------------------------

_HEADING: Final = re.compile(  # "Internal: ...", "INTERNAL ONLY - ..."
    r"^\W*(?P<words>[^\W\d_][\w' /()-]{0,50}?)(?:\s*:(?!\d)|\s+[-\u2013\u2014]\s)"
)
_HEADING_ALONE: Final = re.compile(  # "Internal notes" on a line of its own
    r"^\W*(?P<words>(?:internal|private|confidential|off\s+the\s+record|between\s+us|not\s+for)\b"
    r"[\w' ]{0,30})\W*$",
    re.IGNORECASE,
)
_OUR_HEADING: Final = re.compile(
    r"^(?:just\s+)?for\s+us$|^(?:our|my)\s+(?:view|thoughts|read|take|impression|feeling)s?$"
    r"|^gut\s+feel(?:ing)?$",
    re.IGNORECASE,
)
_OPEN_HEADING: Final = re.compile(
    r"^\W*(?:to[\s-]?do|next\s+steps?|agreed|for\s+(?:them|the\s+client))\b[^:\n]*:", re.IGNORECASE
)


def _is_private(heading: str) -> bool:
    return (
        _QUIET.search(heading) is not None
        or _OUR_HEADING.match(heading) is not None
        or _says_only_that(heading)
    )


def _under_a_private_heading(said: str, end: int) -> bool:
    """Whether the words that end here stand after "Internal:", on its line or under it. An empty
    line ends that, and so does a heading of its own line, or one that is for them."""
    private = False
    for line in said[:end].split("\n"):
        heading = _HEADING.match(line) or _HEADING_ALONE.match(line)
        if heading is not None and _is_private(heading["words"]):
            private = True
        elif not line.strip() or line.rstrip().endswith(":") or _OPEN_HEADING.match(line):
            private = False
    return private


# --- What the email's checks ask -----------------------------------------------------------------


def kept_quiet(said: str, start: int, end: int) -> bool:
    """Whether a note keeps these words of it (from `start` to `end`) quiet: their own sentence, one
    beside them or the heading above them says so (see the module text)."""
    said = said.replace(CURLY, "'")  # one letter for another, so every place stays
    before, after = None, None
    first, last = start, end
    for sentence in _sentences(said):
        if sentence[1] <= start:
            before = sentence
        elif sentence[0] >= end:
            after = sentence
            break
        else:
            first, last = min(first, sentence[0]), max(last, sentence[1])
    own = said[max(first, start - NEAR) : min(last, end + NEAR)]
    return (
        _QUIET.search(own) is not None
        or any(_says_only_that(part) for part in _MARKS.split(own))
        or (after is not None and _says_only_that(said[slice(*after)]))
        or (
            before is not None
            and _says_only_that(said[slice(*before)])
            and _keeps_the_next_quiet(said, *before)
        )
        or _under_a_private_heading(said, end)
    )


# What a note says not to mention: "the delay" in "Don't mention the delay on level 4", and in "We
# haven't told them about the delay". Not what they didn't mention to us.
_NOT_TO_MENTION: Final = re.compile(
    rf"(?:\b{_DONT}(?:(?:mention(?:ing)?|rais(?:e|ing)|bring(?:ing)?\s+up|discuss(?:ing)?"
    r"|talk(?:ing)?\s+about|say(?:ing)?\s+anything\s+about)"
    r"(?:\s+to\s+(?:the\s+)?\S+)?|tell(?:ing)?\s+(?:\S+\s+){0,2}?\S+(?=\s+(?:about|that)\b)"
    rf"|tell(?:ing)?\s+{_THEM})"
    rf"|(?:(?:^|[.!?\n])[\s*-]{{0,9}}|\b(?:we|i|we've|i've)\s+){_NOT_YET}"
    rf"(?:mention(?:ed)?|(?:told|tell)\s+{_THEM}|said\s+anything(?=\s+about\b))"
    r"|\b(?:they|client|staff|team)\s+(?:don't|doesn't|do\s+not|does\s+not)\s+know"
    r"(?=\s+(?:about|that)\b))"
    r"(?:\s+(?:about|that(?!\s+(?:to|with|yet|until|till|and|or|in|for)\b)))?"
    rf"\s+(?!{_IT}\b)(?P<what>[^.!?\n,;:]{{1,80}})",
    re.IGNORECASE,
)


def not_to_mention(said: str) -> frozenset[str]:
    """The things a note says not to mention, one word each: "delay" in "Don't mention the delay on
    level 4". `note_words.about` has a line's words in the same form."""
    things: set[str] = set()
    for told in _NOT_TO_MENTION.finditer(said.replace(CURLY, "'")):
        thing = ""
        for word in words_in(told["what"]):
            if word.text not in _SMALL:
                thing = word.text  # the last of them says what: "carpet" in "the new carpet"
            elif thing:
                break
        things |= about(thing).every
    return frozenset(things)
