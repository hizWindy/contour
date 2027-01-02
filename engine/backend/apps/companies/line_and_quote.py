"""A line against the words of a note that it quotes (PLAN-V41 T3-9): does it say what they say? For
the thank-you email and What we promised. Pure code: no database, no AI.

Code can't tell whether two sentences mean the same. It can see the three ways a line goes wrong
that would hurt most (`says_the_same`), and then the line isn't used:

- **It is about something else.** It says a thing that the words don't, and shares fewer than two
  of theirs that count: "We'll rebuild the whole floor" for "We'll send the floor plan". A line
  that says nothing new needs only one: "You'll have the plan".
- **It says the opposite.** A word that both have stands after a "not" in only one of them: "We can
  start the works" for "We can't start the works". "Without", "instead of" and "avoid" are a "not"
  too, and "no rush" and "don't forget" aren't one.
- **It swaps who does it:** "You'll send us the plan" for "We'll send the plan". Only for what one
  side does for the other, like send, show and book. In a transcript, "we need two desks" can be
  the client speaking, so what somebody wants or has is never a swap.

Only the grammar may change: "I'll send it" is "We'll send you it".

And words that say we won't do it, or that they will, promise nothing of ours (`no_promise`): "We
can't start before March", "Jo will send us the plan". A "not" beside a promise loses nothing:
"They don't have the plan, so I'll send it".

Its limits: an opposite with no "not" in it ("cancel" for "book"), more than the note says about the
same thing ("we guarantee it" for "we hope so"), and who does it when the words name only a person,
who can be one of ours ("Sam will send the plan"). And a good line goes when it says a "not" in
other words: "You need more rooms" for "There aren't enough rooms".
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Final, Literal

from apps.companies.note_words import CURLY, NO_NOT, about, words_in

Side = Literal["ours", "theirs"]  # who does it: Contour, or the client


def _set_of(words: str) -> frozenset[str]:
    return frozenset(words.split())


# --- The words that count ------------------------------------------------------------------------

_ODD: Final = {
    "brought": "bring",
    "built": "build",
    "chose": "choose",
    "chosen": "choose",
    "drew": "draw",
    "drawn": "draw",
    "found": "find",
    "gave": "give",
    "given": "give",
    "gone": "go",
    "got": "get",
    "heard": "hear",
    "kept": "keep",
    "made": "make",
    "met": "meet",
    "paid": "pay",
    "said": "say",
    "saw": "see",
    "seen": "see",
    "sent": "send",
    "shown": "show",
    "spoke": "speak",
    "taken": "take",
    "told": "tell",
    "took": "take",
    "went": "go",
    "written": "write",
    "wrote": "write",
}


def _form(word: str) -> str:
    """One form for "show", "shows", "showed" and "showing"."""
    word = _ODD.get(word, word)
    for ending in ("ing", "ed", "es", "s"):
        if len(word) > len(ending) + 2 and word.endswith(ending) and not word.endswith("ss"):
            word = word.removesuffix(ending)
            if len(word) > 3 and word[-1] == word[-2] and word[-1] not in "ls":
                word = word[:-1]  # "fitted" is "fit"
            break
    return word.removesuffix("e") if len(word) > 3 else word


_NOTS: Final = _set_of(
    "avoid avoiding cannot declined doubt hardly neither never no nobody none nor not nothing"
    " refuse refused refuses unable unlikely without"
)
# They say nothing of what it is about.
_EMPTY: Final = _NOTS | _set_of(
    "able already because bit but enough ever just longer may moment now only possible quite really"
    " still stage thank thanks too very yet"
)
_ENDING: Final = re.compile(r"\b\w+n't\b|'(?:d|ll|m|re|s|ve)\b", re.IGNORECASE)  # "they're", "Jo's"
# One of these is as good as another: "want" and "like", "send" and "get".
_WANTS: Final = frozenset(
    map(
        _form,
        _set_of(
            "after ask asked chat discuss happy hope interested keen like look love maybe might"
            " need prefer see wait want wish"
        ),
    )
)


@dataclass(frozen=True)
class _Words:
    every: frozenset[str]
    what: frozenset[str]  # the ones that say what
    how: bool  # whether it has one that only says how, or that somebody wants it


def _words(text: str) -> _Words:
    found = about(_ENDING.sub("", text.replace(CURLY, "'")))
    every = {_form(word) for word in found.every if word not in _EMPTY}
    how = {_form(word) for word in found.every - found.what} | _WANTS
    return _Words(frozenset(every), what=frozenset(every - how), how=bool(every & how))


def says_what(text: str) -> frozenset[str]:
    """The words of a text that say what it is about, each in one form: "leave" for "leaving"."""
    return _words(text).what


def _shares_enough(line: str, quote: str) -> bool:
    """Whether a line is about what the quoted words are (see the module text)."""
    mine, theirs = _words(line), _words(quote)
    shared = mine.what & theirs.what
    if not mine.what:  # "We'll ring you back"
        return bool(mine.every & theirs.every)
    if mine.what <= theirs.what:
        return True
    counted = len(shared) + (mine.how and theirs.how)
    return bool(shared) and counted >= min(2, len(theirs.what) + theirs.how)


# --- How each word stands there ------------------------------------------------------------------

_NO_MARK: Final = re.compile(  # "dont", typed in a hurry
    r"\b(are|ca|could|did|does|do|had|has|have|is|must|should|was|were|wo|would)nt\b", re.IGNORECASE
)
_NOT_ONLY: Final = re.compile(r"\b(?:not|(\w+)n't)\s+(?:just|only)\b", re.IGNORECASE)
_AS_A_NOT: Final = re.compile(
    r"\b(?:instead\s+of|rather\s+than|hold(?:ing)?\s+off(?:\s+on)?|free\s+of|rul(?:ed?|ing)\s+out)\b",
    re.IGNORECASE,
)
_SENTENCES: Final = re.compile(r"[^.!?\n]*(?:\.(?=\d)[^.!?\n]*)*[.!?\n]?")
_PARTS: Final = re.compile(
    r"(?:(?<!\d)[,:]|[,:](?!\d)|[;()\[\]\u2013\u2014]|\s-\s)"
    r"|\b(?:and|because|but|instead|just|only|so|then)\b",
    re.IGNORECASE,
)
_NO_SUCH_NOT: Final = re.compile(r"\b(?:fewer|less|matter|more)\b")  # "no more than two"
_TAG: Final = re.compile(r"\s*\w+n't\s+(?:he|i|it|she|that|they|we|you)\s*", re.IGNORECASE)
# A part that only says no: "I said not now", "but we can't".
_ONLY_NO: Final = frozenset(map(_form, _set_of("afraid do say sorry tell think today")))

_ACT: Final = (  # what one side does for the other
    r"(?:arrang|ask|book|bring|build|call|chas|check|confirm|deliver|design|draft|draw|email|fitt?"
    r"|follow|forward|get\s+back|gett?ing\s+back|giv|install|mail|measur|organi[sz]|phon|prepar"
    r"|pric|provid|quot|ring|send|shar|show|sketch|updat)(?:e|ing)?\b"
)
_WILL: Final = (
    r"(?:'ll|'d|'(?:m|re|s)(?:\s+going\s+to)?"
    r"|\s+(?:can|shall|to|will|would|(?:am|are|is)(?:\s+going\s+to)?))\s+(?:also\s+|then\s+)?"
)
_US: Final = r"\b(?:contour|i|me|us|we)"
_THEM: Final = r"\b(?:he|her|him|she|them|they|the\s+(?:agent|builder|client|landlord|tenant))"
_SOMEBODY: Final = (  # a name, or its label
    r"(?:\{\w+\}|\b(?!(?:I|It|That|There|This|We|What|Who|You)\b)(?-i:[A-Z])[\w-]*)"
)
_WHO: Final = re.compile(
    rf"(?P<ours>{_US}{_WILL}(?={_ACT}|\w+\s+(?:her|him|them|you)\b))"
    rf"|(?P<theirs>{_THEM}{_WILL}(?={_ACT}|\w+\s+(?:me|us)\b)"
    rf"|{_SOMEBODY}{_WILL}(?=\w+\s+(?:me|us)\b))"
    rf"|(?P<you>\byou{_WILL}(?={_ACT}))"
    r"|\b(?:he|i|it|nobody|she|they|we|which|who|you)\b",
    re.IGNORECASE,
)
_WE_WILL: Final = re.compile(
    r"(?:\b(?:i|we)(?:'ll|\s+will|(?:'(?:m|re)|\s+(?:am|are))\s+going\s+to)|^\s*will|\blet\s+me"
    r"|\bto\s*do\s*$)\b(?!\s+(?:never|not)\b)",
    re.IGNORECASE,
)


_UNTIL: Final = re.compile(r"\b(?:till|until)\b", re.IGNORECASE)  # "we won't send it until March"


@dataclass
class _Part:
    """A piece of a sentence, and how its words stand there."""

    so: set[str] = field(default_factory=set)
    not_so: set[str] = field(default_factory=set)  # they stand after a "not"
    we_will: bool = False  # it says that we do something


@dataclass(frozen=True)
class _Said:
    so: frozenset[str]
    not_so: frozenset[str]  # only ever after a "not"
    we_will: bool
    who: dict[str, set[Side]]  # who does it, for the words where that is known


def _is_not(words: list[str], at: int) -> bool:
    """Whether this word turns what comes after it around: "no" does, and not in "no rush"."""
    after = " ".join(words[at + 1 : at + 4])
    return (words[at] in _NOTS or words[at].endswith("n't")) and not (
        NO_NOT.search(after)
        or _NO_SUCH_NOT.match(after)
        or (words[at] == "doubt" and words[at - 1 : at] in (["no"], ["without"]))
    )


def _part(text: str) -> tuple[_Part, bool]:
    """One part of a sentence, and whether it only says no, so the parts before it aren't so."""
    words = [word.text for word in words_in(text)]
    part = _Part(we_will=_WE_WILL.search(text) is not None)
    turned = False
    for at, word in enumerate(words):
        if _is_not(words, at):
            turned = True
        elif every := _words(word).every:
            (part.not_so if turned else part.so).update(every)
    if not turned or _TAG.fullmatch(text):
        return part, False
    if not part.not_so:  # "the permit isn't in yet"
        part = _Part(not_so=part.so)
    return part, part.not_so <= _ONLY_NO


def _parts(text: str) -> Iterator[_Part]:
    for sentence in _SENTENCES.findall(text):
        if sentence.rstrip().endswith("?"):  # a question says nothing of how it is
            continue
        found = [_part(piece) for piece in _PARTS.split(sentence)]
        last_no = max((n for n, (_, only_no) in enumerate(found) if only_no), default=0)
        for n, (part, _) in enumerate(found):
            yield _Part(not_so=part.so | part.not_so) if n < last_no else part


def _who_does_it(text: str, you: Side | None) -> dict[str, set[Side]]:
    """Who does what, for the words after "we'll send" or "they'll send", up to the next one who
    does something and no further than the sentence. `you`: who "you" is, where that is known."""
    who: dict[str, set[Side]] = {}
    sides: dict[str | None, Side | None] = {"ours": "ours", "theirs": "theirs", "you": you}
    for sentence in _SENTENCES.findall(text):
        found = list(_WHO.finditer(sentence))
        for n, one in enumerate(found):
            end = found[n + 1].start() if n + 1 < len(found) else len(sentence)
            side = sides.get(one.lastgroup)
            if side is not None:
                for word in words_in(sentence[one.end() : end]):
                    who.setdefault(_form(word.text), set()).add(side)
    return who


def _read(text: str, you: Side | None = None) -> _Said:
    text = _NO_MARK.sub(r"\1n't", text.replace(CURLY, "'"))
    text = _AS_A_NOT.sub("without", _NOT_ONLY.sub(r"\1", text))
    parts = list(_parts(text))
    so = frozenset(word for part in parts for word in part.so)
    not_so = frozenset(word for part in parts for word in part.not_so)
    return _Said(so, not_so - so, any(part.we_will for part in parts), _who_does_it(text, you))


# --- What the two checks ask ---------------------------------------------------------------------


def says_the_same(line: str, quote: str) -> bool:
    """Whether a line says what the quoted words say, as far as code can see (the module text). In
    the line, "you" is the client. In a note it can be either side."""
    if not _shares_enough(line, quote):
        return False
    mine, theirs = _read(line, you="theirs"), _read(quote)
    shared = (mine.so | mine.not_so) & (theirs.so | theirs.not_so)
    only_mine, only_theirs = mine.not_so & shared, theirs.not_so & shared
    if bool(only_mine) != bool(only_theirs) or (
        only_mine - only_theirs and only_theirs - only_mine
    ):
        return False
    both = [
        (mine.who[word], theirs.who[word]) for word in shared & mine.who.keys() & theirs.who.keys()
    ]
    return not both or any(one & other for one, other in both)


def no_promise(what: str, quote: str) -> bool:
    """Whether the quoted words say that we don't do it, or that they do it for us. Then it is no
    promise of ours, whatever Claude calls it."""
    mine, said = _read(what), _read(quote)
    if said.we_will:
        return False
    shared = (mine.so | mine.not_so) & (said.so | said.not_so) or said.so | said.not_so
    refused = shared <= said.not_so and not mine.not_so and _UNTIL.search(quote) is None
    who = [said.who[word] for word in shared & said.who.keys()]
    return bool(shared) and (refused or (bool(who) and all(sides == {"theirs"} for sides in who)))
