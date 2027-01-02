"""What a note keeps quiet (PLAN-V41 T3-4, choice 36): "Don't mention the delay", "Off the record",
and what stands under "Internal:". Pure code: no database, no request.

A line of the thank-you email says nothing of it, so code reads the note around the words that the
line comes from (`kept_quiet`). They are kept quiet when:

- **their own sentence** says so: "They move in May, but keep that between us."
- **a sentence beside them** says that and nothing else. "Don't tell them yet." is about the one
  before it. "Off the record." and "Jo told me in confidence." can be about the one after it too, so
  they keep both quiet.
- **a heading** above them does: "Internal:", "Not for the client:", "Note to self:". An empty line
  ends that, and so does the next heading.

What one note keeps quiet stays out of every other note of that meeting too:

- **a thing it says not to mention** (`not_to_mention`): with "Don't mention the delay", no line is
  about the delay.
- **what a private sentence says** (`private_facts`, `tells_it`): with "Off the record, they're
  leaving Collins Street" in one note, no line says so, also when the transcript has the plain fact.
  A line says so when it has most of that sentence's words, or is mostly made of them. A person's
  name doesn't count as one. So the same fact in quite other words isn't seen (a limit).

A line too few is fine in an email, and a line too many isn't. These are the usual ways to say it,
not every way, so the person checks last. "FYI only" is one of them, and "FYI" alone isn't. Each has
its case in `tests/companies/test_quiet_words.py`, beside the everyday words that say no such thing
("They want desks on the quiet side"): add yours there first.
"""

import re
from collections.abc import Iterable, Set
from itertools import pairwise
from typing import Final

from apps.companies.line_and_quote import says_what
from apps.companies.note_words import CURLY, about, words_in
from core.hidden_names import LABEL
from core.said_when import MONTHS, WEEKDAYS


def any_of(*words: str) -> str:
    """One of these, as whole words."""
    return rf"\b(?:{'|'.join(words)})\b"


# A room for these is what they want, and nothing that we keep from them: "a confidential printing
# room".
CONFIDENTIAL: Final = (
    r"confidential(?:ly)?(?!\s+(?:(?!(?:and|as|because|but|for|if|in|on|so|that|the|till|until|we"
    r"|with)\b)\w+\s+)?(?:areas?|bins?|calls?|chats?|conversations?|documents?|files?|interviews?"
    r"|meetings?|papers?|pods?|rooms?|spaces?|storage|talks?|waste|work)\b)"
)

_IT: Final = (
    r"(?:(?:this|that)(?:\s+(?:bit|info(?:rmation)?|news|one|part|stuff))?|it|these|those|so"
    r"|anything|(?:any|all)\s+of\s+(?:it|this|that))"
)
_THEM: Final = (
    r"(?:them|him|her|others|anyone|anybody|everyone|everybody"
    r"|(?:(?:the|their|her|his|any|\w+'s)\s+)?(?:board|boss|ceo|cfo|clients?|customers?|directors?"
    r"|execs?|leadership|managers?|others|partners?|people|staff|team))"
)
# A word between a "not" and what isn't done: "don't want to tell them". Not "don't forget to".
_ONE_MORE: Final = r"(?:(?!(?:forget|wait)\b)\w+\s+(?:to\s+)?)?"
_DONT: Final = (
    r"(?:don't|do\s+not|never|mustn't|must\s+not|shouldn't|should\s+not|let's\s+not"
    rf"|(?:best|better)\s+not(?:\s+to)?|avoid|hold\s+off(?:\s+on)?)\s+{_ONE_MORE}"
)
_CANT: Final = rf"(?:can't|cannot|can\s+not|won't|will\s+not|not\s+to)\s+{_ONE_MORE}"
_NOT_YET: Final = rf"(?:haven't|hasn't|have\s+not|has\s+not|didn't|did\s+not|not)\s+{_ONE_MORE}"
_NOT_WANT: Final = r"(?:don't|doesn't|didn't|do\s+not|does\s+not|did\s+not)\s+(?:really\s+)?want"
_ISNT: Final = r"(?:not|isn't|aren't|wasn't|weren't|hasn't\s+been)\s+(?:yet\s+)?"
_NOBODY: Final = r"(?:nobody|no[\s-]one)\s+(?:else\s+)?"
_NOT_US: Final = r"(?<!\bwe\s)(?<!\bi\s)"  # "we don't know" keeps nothing quiet
# They only don't know that: "Nobody knows how to book a room" keeps nothing quiet.
_KNOW: Final = r"knows?\b(?!\s+(?:how|if|what|when|where|whether|which|who|why)\b)"
# Nothing else is asked or heard: "can't find out the date" is something else.
_ABOUT_IT: Final = (
    r"(?=\s*(?:$|[^\w\s])|\s+(?:about|and|because|before|but|for|from|that|till|until|yet)\b)"
)
_OUR_EMAIL: Final = (
    r"(?:the|an|any|that|this|our|my)\s+(?:[\w-]+\s+){0,2}"
    r"(?:e-?mail|mail|message|letter|thank[\s-]you)"
)
_OUR_WORDS: Final = (
    rf"(?:{_OUR_EMAIL}|(?:the|any|our|my)\s+(?:follow[\s-]?up|minutes|notes?|recap|summary))"
)
_A_DAY: Final = rf"(?:{'|'.join((*WEEKDAYS, *MONTHS))})\b"

# Words that keep their whole sentence quiet.
_QUIET: Final = re.compile(
    any_of(
        # Don't say it, and don't write it.
        rf"{_DONT}(?:tell(?:ing)?(?!\s+(?:me|us)\b)|mention(?:ing)?|rais(?:e|ing)"
        rf"|bring(?:ing)?\s+(?:{_IT}\s+)?up|let(?:ting)?\s+(?:\w+\s+){{1,2}}know"
        rf"|let(?:ting)?\s+on(?:\s+(?:that\s+)?(?:we|i)\s+(?:know|heard))?"
        rf"|let(?:ting)?\s+{_IT}\s+(?:slip|out|get\s+(?:out|around))"
        rf"|(?:leak|spread(?:ing)?)(?:\s+{_IT})?(?:\s+around)?|(?:say|breathe)\s+a\s+word)",
        rf"(?:{_DONT}|{_CANT})(?:tell\s+{_THEM}"
        rf"|(?:mention|say|share|repeat|forward|discuss|circulate|disclose)\s+{_IT}"
        rf"|(?:share|discuss)\s+with\s+{_THEM}|talk\s+about\s+{_IT}"
        rf"|pass\s+{_IT}\s+(?:on|around|to\s+{_THEM})"
        r"|let\s+(?!(?:me|us)\b)(?:[\w']+\s+){1,2}know)",
        rf"{_DONT}say\s+(?:i|we|where|who)",
        r"(?:i|we)\s+(?:won't|wouldn't|will\s+not|would\s+not)\s+(?:say|tell|mention|repeat|share)"
        rf"(?:\s+(?:{_IT}|{_THEM}))?",
        r"(?:i|we)\s+(?:probably\s+|really\s+)?(?:shouldn't|should\s+not)\s+(?:really\s+)?say",
        rf"{_DONT}(?:e-?mail|send|show)\s+{_THEM}\s+{_IT}",
        rf"{_DONT}(?:put|include|write|add|use|have)\s+{_IT}\s+in(?:to)?\s+{_OUR_WORDS}",
        rf"{_DONT}(?:put\s+{_IT}\s+(?:in\s+writing|on\s+paper)|(?:log|minute|note|record|write)"
        rf"\s+{_IT}(?:\s+down)?)",
        rf"{_DONT}quote\s+(?:me|us)(?:\s+on\s+{_IT})?",
        rf"(?:leave|keep)\s+(?:{_IT}\s+)?(?:out\s+of|off)\s+{_OUR_WORDS}",
        rf"not\s+(?:for|in)\s+{_OUR_EMAIL}",
        r"not\s+a\s+word",
        r"(?:rather|prefer(?:s|red)?)\s+(?:that\s+|if\s+)?(?:we|i|you)\s+(?:didn't|don't|did\s+not"
        rf"|do\s+not)\s+(?:bring|discuss|mention|pass|raise|repeat|say|share|tell)(?:\s+{_IT})?",
        r"(?:best|better)\s+(?:left\s+)?unsaid",
        rf"(?:didn't|did\s+not|never)\s+hear\s+{_IT}\s+from\s+(?:me|us)",
        # Who doesn't know it, and mustn't.
        rf"{_NOT_YET}(?:(?:told|tell)\s+{_THEM}|let\s+(?!(?:me|us)\b)(?:[\w']+\s+){{1,2}}know)",
        rf"yet\s+to\s+(?:tell|inform)\s+{_THEM}",
        r"they\s+(?:don't|do\s+not)\s+know\s+(?:about|that|we)",
        rf"{_NOBODY}(?:(?:at|but|except|in|outside)\s+(?:[\w']+\s+){{1,3}})?"
        rf"(?:{_KNOW}|has\s+been\s+told)",
        rf"only\s+(?:(?!(?:so|things?|to)\b)[\w']+\s+){{1,4}}{_KNOW}",
        rf"{_NOT_US}(?:can't|cannot|can\s+not|mustn't|must\s+not|shouldn't|should\s+not)\s+"
        rf"(?:(?:know|find\s+out){_ABOUT_IT}|hear\s+(?:about|of)\s+{_IT})",
        rf"{_NOT_WANT}\s+(?:{_IT}|news|word)\s+(?:to\s+)?(?:be\s+)?(?:get(?:ting)?\s+(?:out|around)"
        r"(?!\s+of\b)|known|leak(?:ed|ing)?|mentioned|public|repeated|shared)",
        rf"{_NOT_WANT}\s+(?:[\w']+\s+){{1,3}}(?:to\s+)?"
        rf"(?:{_KNOW}|knowing|(?:find|finding)\s+out{_ABOUT_IT})",
        # We shouldn't know it ourselves.
        rf"(?:{_NOBODY}(?:is|was)|not|isn't|aren't|wasn't|weren't)\s+(?:meant|supposed)\s+to\s+"
        rf"(?:have\s+)?(?:{_KNOW}|known|heard|hear(?:{_ABOUT_IT}|\s+{_IT})"
        rf"|(?:say|tell)\s+(?:us|me|{_IT}|{_THEM}))",
        rf"(?:shouldn't|should\s+not)\s+(?:really\s+)?(?:{_KNOW}|have\s+(?:heard|mentioned|said"
        r"|told))",
        # It isn't out.
        rf"{_ISNT}(?:announced|public|official|(?:common|general|public)\s+knowledge"
        r"|(?:commonly|generally|publicly|widely)\s+known)",
        r"(?:news|word)\s+(?:isn't|is\s+not|hasn't|has\s+not)\s+(?:got(?:ten)?\s+)?out",
        r"unofficial(?:ly)?",
        r"(?:not|isn't|aren't)\s+(?:yet\s+)?ready\s+to\s+(?:announce|share|tell)",
        r"(?:under\s+)?embargo(?:ed)?",
        r"(?:under|signed)\s+(?:an?\s+)?nda",
        r"(?:is|it's|that's|very|highly|commercially)\s+sensitive",
        # It stays with us.
        r"hush[\s-]+hush",
        r"under\s+(?:wraps|(?:her|his|my|our|their|your)\s+hats?)",
        rf"a\s+lid\s+on\s+(?:{_IT}|things)",
        r"off[\s-]+(?:the[\s-]+)?record",
        r"on\s+the\s+(?:down[\s-]?low|qt|sly)",
        # Not "on the quiet side", which is where they want their desks.
        r"on\s+the\s+quiet(?!\s+(?:area|corner|end|floor|half|level|part|room|side|street|wing"
        r"|zone)s?\b)",
        r"(?:stays?\s+)?between\s+(?:us|ourselves|you,?\s+(?:and\s+)?(?:me|i)"
        r"(?:\s+and\s+the\s+\w*post)?)",
        r"(?:stays?\s+in|(?:doesn't|mustn't|can't|shouldn't|never)\s+leaves?)\s+this\s+room",
        rf"{_IT}\s+(?:stays?\s+in|(?:doesn't|mustn't|can't|never)\s+leaves?)\s+the\s+room",
        rf"{_IT}\s+goes\s+no\s+further",
        CONFIDENTIAL,
        r"in\s+(?:(?:the\s+)?(?:full|strict|strictest|total)\s+)?confidence",
        r"(?:mentioned|said|told)\s+(?:(?:it|me|that|this|us)\s+){0,2}in\s+private",
        r"lets?\s+slip",
        r"internal\s+(?:only|notes?|use|chat|talk)",
        r"(?:fyi|info(?:rmation)?|our\s+notes)\s+only",
        r"(?:just|only)\s+(?:fyi|for\s+your\s+info(?:rmation)?)",
        r"(?:just|only)\s+for\s+us",
        r"for\s+(?:us\s+only|(?:our|your|\w+'s)\s+(?:eyes|ears))",
        r"not\s+for\s+(?:(?:the\s+)?(?:client|customer)|them|(?:wider\s+)?(?:sharing|circulation"
        r"|distribution|publication)|external\s+use|public\s+(?:consumption|release)"
        r"|\S+\s+(?:eyes|ears))",
        rf"keep(?:ing)?\s+{_IT}\s+(?:quiet|internal|secret|private|between"
        r"|(?:close\s+)?to\s+(?:myself|ourselves|yourself|yourselves|(?:my|our|your)\s+chests?)"
        r"|(?:in|within)\s+the\s+team)",
        rf"kept\s+(?:{_IT}\s+)?(?:quiet|secret|private)",
        rf"(?:keep|keeping|hide|hiding)\s+{_IT}\s+from\s+{_THEM}",
        r"(?:keep(?:ing)?|kept|stay(?:ing)?)\s+(?:(?:quiet|silent)\s+about|mum|sch?tum)",
    ),
    re.IGNORECASE,
)
# Words that do so only when the sentence, or its part between two marks, says nothing else: "They
# don't know yet", and not "They don't know yet if they'll stay".
_QUIET_ALONE: Final = re.compile(
    any_of(
        r"internal|private(?:ly)?|sensitive|(?:top\s+)?secret|hush",
        r"(?:contour|team|us)\s+only",
        r"(?:our|your)\s+eyes\s+only",
        rf"not\s+for\s+(?!{_A_DAY})(?-i:[A-Z][\w']+)",  # "not for Jo"
        r"notes?\s+to\s+(?:self|myself)",
        rf"(?:{_DONT}|{_CANT})(?:share|repeat|forward|circulate"
        r"|be\s+(?:circulated|shared|repeated|passed\s+on))",
        # We didn't say it. What they didn't say to us is something else.
        rf"(?<!\bthey\s)(?<!\bhe\s)(?<!\bshe\s){_NOT_YET}(?:(?:said|say|mention(?:ed)?|raised?"
        rf"|shared?)\s+{_IT}|br(?:ing|ought)\s+{_IT}\s+up)",
        r"(?:say|saying)\s+nothing",
        # Somebody doesn't know it, and it isn't us: "Jo doesn't know".
        rf"(?:(?!(?:we|i)\b)[\w']+\s+)?{_NOT_US}"
        rf"(?:{_NOT_YET}been\s+told|(?:don't|doesn't|do\s+not|does\s+not)\s+know"
        r"|(?:not|isn't|aren't)\s+(?:yet\s+)?aware)",
        rf"(?:leave|keep)\s+{_IT}\s+out|{_DONT}include(?:\s+{_IT})?",
        r"(?:keep(?:ing)?|stay(?:ing)?)\s+(?:quiet|silent)",
        r"be\s+(?:\w+\s+)?discreet",
        r"mum's\s+the\s+word",
    ),
    re.IGNORECASE,
)
# The small words that can stand beside those, and say nothing of their own.
_SMALL: Final = frozenset(
    word.text
    for word in words_in(
        """
        a about agreed all also an and anyone anything are as ask asked asks at b be been being best
        better boss btw but by can careful client clients could course did do does either else ever
        for from fyi good had has have he he'd he's heard her him his i i'd i'll i'm i've in info is
        it it'll it's its just keep keeping know knows let's manager me must my n nb need needs no
        not note notes now of ok on one one's only or our over p people please pls points prefer
        prefers promised ps rather s said say says she she'd she's should since so staff still
        strictly stuff such team tell that that's the their them then they they'd they're they've
        things this though to told too us very want wants was we we'd we'll we're we've were what
        which while who will with would yet you your
        """
    )
)
# Somebody who starts a sentence: "Jo told me", "Jo Sample's boss doesn't know". What it is about
# can do so too, and that is no name: "Parking isn't public".
_SOMEBODY: Final = re.compile(
    r"(?!Nobody|No\s)(?P<name>[A-Z][\w-]*)(?:\s+(?:(?:and|&)\s+)?[A-Z][\w-]*){0,3}(?:'s\s+\w+)?\s*"
    r"(?='d\s|(?:asked|asks|said|says|told|wanted|wants|prefers?|preferred|knows"
    r"|would\s+(?:hate|like|prefer|rather)|(?:is|was)\s+yet|(?:doesn't|didn't|does\s+not|did\s+not)"
    r"|(?:hasn't|has\s+not)\s+(?:been\s+told|let|mentioned|said|shared|told)"
    r"|(?:isn't|is\s+not|wasn't|was\s+not)\s+(?:aware|meant|supposed|yet\s+aware)"
    r"|(?:can't|cannot|mustn't|must\s+not|shouldn't)\s+(?:find|hear|know))\b)"
)
# Until when, or why: it says nothing of what is kept quiet.
_UNTIL: Final = re.compile(
    r"\b(?:until|till|before|unless|because|in\s+case|(?<=\w\s)as\s+(?:he|i|it|she|the|they|we))"
    r"\b.*",
    re.DOTALL,
)
# "dont", "isnt": typed in a hurry.
_NO_MARK: Final = re.compile(
    r"\b(are|ca|could|did|does|do|had|has|have|is|must|should|was|were|wo|would)nt\b", re.IGNORECASE
)

NEAR: Final = 200  # a transcript can have no full stops: no more letters than this on each side
_SENTENCE_END: Final = re.compile(r"(?<![.!?])[.!?]+(?=\s|$)|\n")
_MARKS: Final = re.compile(r"[,;:()\[\]*\u2013\u2014]|\s-+\s")  # between the parts of a sentence
_POINTS_BACK: Final = re.compile(r"\b(?:that|that's|it|it's|yet)\b", re.IGNORECASE)
_POINTS_ON: Final = re.compile(r"\bthis\b", re.IGNORECASE)


def _says_so(text: str) -> bool:
    """Whether these words keep their whole sentence quiet."""
    return _QUIET.search(_NO_MARK.sub(r"\1n't", text)) is not None


def _says_only_that(text: str) -> bool:
    """Whether a sentence, a part of one or a heading says to keep something quiet, and nothing
    else. A name in it is somebody who mustn't know, or who told us: "Don't tell Jo yet"."""
    if len(text) > NEAR:
        return False
    text = re.sub(r"^\W+", "", LABEL.sub("Them", _NO_MARK.sub(r"\1n't", text)))
    somebody = _SOMEBODY.match(text)
    if somebody is not None and somebody["name"].casefold() not in _SMALL - {"them"}:
        text = f"they {text[somebody.end() :]}".replace("they 'd", "they'd")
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
    r"^\W*(?P<words>(?:internal|private|confidential|off\s+the\s+record|between\s+us|not\s+for"
    r"|fyi\s+only|just\s+fyi|notes?\s+to\s+(?:self|myself))\b[\w' ]{0,30})\W*$",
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
    return _says_so(heading) or _OUR_HEADING.match(heading) is not None or _says_only_that(heading)


def _still_private(line: str, private: bool) -> bool:
    """Whether this line stands after "Internal:", on its line or under it. `private`: whether the
    line before it does. An empty line ends that, and so does a heading of its own line, or one
    that is for them."""
    heading = _HEADING.match(line) or _HEADING_ALONE.match(line)
    if heading is not None and _is_private(heading["words"]):
        return True
    return private and not (
        not line.strip() or line.rstrip().endswith(":") or _OPEN_HEADING.match(line)
    )


def _under_a_private_heading(said: str, end: int) -> bool:
    private = False
    for line in said[:end].split("\n"):
        private = _still_private(line, private)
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
        _says_so(own)
        or any(_says_only_that(part) for part in _MARKS.split(own))
        or (after is not None and _says_only_that(said[slice(*after)]))
        or (
            before is not None
            and _says_only_that(said[slice(*before)])
            and _keeps_the_next_quiet(said, *before)
        )
        or _under_a_private_heading(said, end)
    )


# --- What is kept quiet in the meeting's other notes ----------------------------------------------

_WORD: Final = re.compile(r"\w+(?:'\w+)*")
_NAME: Final = re.compile(r"\b[A-Z]\w*(?:\s+[A-Z]\w*)*")  # "Jo Sample", and "Collins Street"
_PIECES: Final = re.compile(
    r"[,;:()\[\]\u2013\u2014]|\s-+\s|\b(?:and|as|because|but|so|which|while)\b", re.IGNORECASE
)


def _private_lines(said: str) -> list[tuple[int, bool]]:
    """Where each line ends, and whether it stands under a private heading."""
    found: list[tuple[int, bool]] = []
    private, at = False, 0
    for line in said.split("\n"):
        private = _still_private(line, private)
        at += len(line) + 1
        found.append((at, private))
    return found


def _facts_of(text: str, names: Set[str]) -> set[frozenset[str]]:
    """What a private sentence says: all of it, and each piece of it that says enough on its own."""

    def no_person(found: re.Match[str]) -> str:
        return " " if {word.text for word in words_in(found[0])} <= names else found[0]

    text = _QUIET_ALONE.sub(" ", _QUIET.sub(" ", _NO_MARK.sub(r"\1n't", text)))
    text = _WORD.sub(
        lambda word: " " if word[0].casefold() in _SMALL else word[0], _NAME.sub(no_person, text)
    )
    pieces = {says_what(piece) for piece in _PIECES.split(text)}
    return {says_what(text), *(piece for piece in pieces if len(piece) > 2)} - {frozenset()}


def private_facts(said: str, people: Iterable[str] = ()) -> frozenset[frozenset[str]]:
    """What the private sentences of a note say, as the words of each (see the module text).
    `people`: the names that somebody in it can have, whole or not."""
    names = {word.text for name in people for word in words_in(name)}
    said = said.replace(CURLY, "'")
    sentences = _sentences(said)
    only_that = [_says_only_that(said[first:last]) for first, last in sentences]
    lines = iter(_private_lines(said))
    line_end, headed = next(lines)
    facts: set[frozenset[str]] = set()
    for n, (first, last) in enumerate(sentences):
        while line_end < last and (line := next(lines, None)) is not None:
            line_end, headed = line
        if only_that[n]:
            continue
        text = said[first:last]
        if (
            headed
            or any(only_that[n + 1 : n + 2])
            or (n > 0 and only_that[n - 1] and _keeps_the_next_quiet(said, *sentences[n - 1]))
            or any(_says_only_that(part) for part in _MARKS.split(text))
        ):
            facts |= _facts_of(text, names)
            continue
        for found in _QUIET.finditer(_NO_MARK.sub(r"\1n't", text)):
            facts |= _facts_of(text[max(0, found.start() - NEAR) : found.end() + NEAR], names)
    return frozenset(facts)


def tells_it(line: str, facts: frozenset[frozenset[str]]) -> bool:
    """Whether a line says one of these: it has most of its words, or is mostly made of them. Two
    words at least, or the only one there is."""
    says = says_what(line)
    for fact in facts:
        shared = len(says & fact)
        if shared == len(fact) or (shared > 1 and 2 * shared > min(len(says), len(fact))):
            return True
    return False


# What a note says not to mention: "the delay" in "Don't mention the delay on level 4", and in "We
# haven't told them about the delay". Not what they didn't mention to us.
_NOT_TO_MENTION: Final = re.compile(
    rf"(?:\b{_DONT}(?:(?:mention(?:ing)?|rais(?:e|ing)|bring(?:ing)?\s+up|discuss(?:ing)?"
    r"|talk(?:ing)?\s+about|say(?:ing)?\s+anything\s+about)"
    r"(?:\s+to\s+(?:the\s+)?\S+)?|tell(?:ing)?\s+(?:\S+\s+){0,2}?\S+(?=\s+(?:about|that)\b)"
    rf"|tell(?:ing)?\s+{_THEM})"
    rf"|(?:(?:^|[.!?\n])[\s*-]{{0,9}}|\b(?:we|i|we've|i've)\s+){_NOT_YET}"
    rf"(?:mention(?:ed)?|(?:told|tell)\s+{_THEM}|said\s+anything(?=\s+about\b))"
    rf"|\b{_NOT_YET}(?:told|tell)\s+{_THEM}(?=\s+about\b)"
    r"|\b(?:they|client|staff|team)\s+(?:don't|doesn't|do\s+not|does\s+not)\s+know"
    r"(?=\s+(?:about|that)\b)"
    rf"|{_NOT_US}\b(?:don't|doesn't|do\s+not|does\s+not)\s+know(?=\s+about\b)"
    rf"|\b{_NOBODY}knows?(?=\s+(?:about|that)\b)"
    r"|\b(?:keep(?:ing)?|stay(?:ing)?)\s+(?:quiet|silent|mum|sch?tum)(?=\s+about\b))"
    r"(?:\s+(?:about|that(?!\s+(?:to|with|yet|until|till|and|or|in|for)\b)))?"
    rf"\s+(?!(?:{_IT}|as|because|before|if|till|unless|until|when)\b)"
    r"(?P<what>[^.!?\n,;:]{1,80})",
    re.IGNORECASE,
)


def not_to_mention(said: str) -> frozenset[str]:
    """The things a note says not to mention, one word each: "delay" in "Don't mention the delay on
    level 4". `note_words.about` has a line's words in the same form."""
    things: set[str] = set()
    for told in _NOT_TO_MENTION.finditer(_NO_MARK.sub(r"\1n't", said.replace(CURLY, "'"))):
        thing = ""
        for word in words_in(told["what"]):
            if word.text not in _SMALL:
                thing = word.text  # the last of them says what: "carpet" in "the new carpet"
            elif thing:
                break
        things |= about(thing).every
    return frozenset(things)
