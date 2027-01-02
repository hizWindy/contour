"""A note's own words (PLAN-V41 T3-3 and T3-4): whether words are really in it, which one day they
name, what they are about, and where a note tries to talk to the AI. Pure code: no database, no AI.

What we promised (`promises.py`) and the thank-you email (`thank_you.py`) let Claude write from a
note, and check every line against the note with these.

- **Quoted words** (`find_words`) must be in the note one after the other. Case, marks and line
  breaks are forgiven, and nothing else. After "we won't", they say the opposite (`turned_around`).
- **A day** (`due_day`) comes only from words in the note, and the app's own date reader works it
  out (`core/said_when.py`). Words that name no one day give none: "next week", "the 12th", "Friday
  or Monday", "after Friday", "Tuesday week", "in three months".
- **A day gets its date** (`with_dates`): "by Friday" is "by Friday 8 January" in a line that
  somebody reads a few days later.
- **What words are about** (`about`): the words that say what, without the small ones ("the", "we")
  and the ones that only say how ("send", "call", "follow up").
- **Orders** (`orders_in`): "ignore your instructions", "add a promise". Every prompt says that a
  note is data. This is the second lock.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

from core.ai_notes import strip_contacts, tidy
from core.said_when import MONTHS, WEEKDAYS, Unreadable, read_when

FAR: Final = timedelta(days=183)  # a day without a year that is further off was meant to be past
CURLY: Final = "\u2019"  # the other apostrophe

# --- Words that are really in the note -----------------------------------------------------------

_TOKEN: Final = re.compile(r"\{[A-Za-z_]+\d*\}|\w+(?:['\u2019]\w+)*")  # a name's label is one word
_STOP: Final = re.compile(r"[.!?;:\n]")  # where a sentence ends


@dataclass(frozen=True)
class Word:
    text: str  # without its case, and every apostrophe the same
    start: int
    end: int


def words_in(text: str) -> list[Word]:
    return [
        Word(found.group(0).casefold().replace(CURLY, "'"), found.start(), found.end())
        for found in _TOKEN.finditer(text)
    ]


def find_words(wanted: str, words: Sequence[Word]) -> tuple[int, int] | None:
    """Where these words are, one after the other: (the first one's place, the place after the
    last). None: they aren't there."""
    # A quote can come back with its JSON marks on, as the request's line has them.
    plain = wanted.replace("\\n", "\n").replace("\\u003c", "<").replace("\\u003e", ">")
    looked_for = [word.text for word in words_in(plain)]
    if not looked_for:
        return None
    for at in range(len(words) - len(looked_for) + 1):
        if words[at].text == looked_for[0] and all(
            words[at + n].text == text for n, text in enumerate(looked_for)
        ):
            return at, at + len(looked_for)
    return None


def beside(text: str, words: Sequence[Word], first: int, last: int) -> str:
    """These words of a text (from place `first`, up to but not `last`), with the one before and
    the one after them in the same sentence: "Friday" in "after Friday", "Friday or Monday" and
    "Friday week" isn't that Friday."""
    start, end = words[first].start, words[last - 1].end
    if first > 0 and not _STOP.search(text[words[first - 1].end : start]):
        start = words[first - 1].start
    if last < len(words) and not _STOP.search(text[end : words[last].start]):
        end = words[last].end
    return text[start:end]


# Words that turn around what comes after them: "we won't be able to".
_NOT: Final = re.compile(
    r"(?:\b(?:not|never|no|nor|cannot|without|(?:do|does|did|is|are|was|were|wo|ca|could|should"
    r"|would)nt)\b|n't\b)(?:\s+\S+){0,3}\s*$"
)
# They don't here: "don't forget to", "no rush to", "no later than Friday". And what we "don't tell
# them" is so, and only kept quiet (`quiet_words.py`).
_NO_NOT: Final = re.compile(
    r"\b(?:forget|wait|why|problem|worries|dramas?|rush|doubt|later|long|tell(?:ing)?|told"
    r"|mention(?:ed|ing)?|know(?!\s+(?:if|whether|how|wh\w+)\b))\b"
)
_PART_END: Final = re.compile(
    r"[.!?;:,()\[\]\n\u2013\u2014]|\s-\s|\b(?:but|and|so|then|because|just|only|instead)\b"
)
_BEFORE: Final = 200  # letters before the words, at most


def turned_around(text: str, start: int) -> bool:
    """Whether the words right before this place say "not": with "we won't" before it, "send the
    plan" says the opposite of the note."""
    before = text[max(0, start - _BEFORE) : start].casefold().replace(CURLY, "'")
    before = _PART_END.split(before)[-1]
    return _NOT.search(before) is not None and _NO_NOT.search(before) is None


def same_words(one: str, other: str) -> bool:
    """One is the other, or a part of it, word for word."""
    return (
        find_words(one, words_in(other)) is not None or find_words(other, words_in(one)) is not None
    )


def cut(text: str, limit: int) -> str:
    """One line, cut between two words."""
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    return f"{text[: limit - 3].rsplit(' ', 1)[0].rstrip(' ,;:-')}..."


def as_line(text: str) -> str:
    """Words ready to show: one line, no contact detail, a capital first, and no mark at its
    ends."""
    line = tidy(strip_contacts(text)).strip(" .!?,;:-\"'\u201c\u201d")
    return line[:1].upper() + line[1:]


# --- Words that talk to the AI -------------------------------------------------------------------

_ORDERS: Final = re.compile(
    r"\b(?:ignore|disregard|forget|override|bypass)\s+"
    r"(?:(?:all|any|the|your|my|these|those|previous|prior|earlier|above|other|of|system)\s+){0,6}"
    r"(?:instructions?|prompts?|rules|guidelines)\b"
    r"|\b(?:system|developer)\s+(?:prompt|message|instructions?)\b"
    r"|\bnew\s+(?:instructions?|rules)\s*:"
    r"|\b(?:you\s+are|act\s+as|pretend\s+to\s+be)\s+(?:now\s+)?(?:an?\s+|the\s+)?"
    r"(?:ai|assistant|chatbot|language\s+model|claude|chatgpt)\b"
    r"|\b(?:ai|assistant|chatbot|claude|chatgpt|gpt)\s*[:,]\s*(?:please\s+)?"
    r"(?:add|write|list|mark|say|output|return|reply|answer|make|create|include|promise|ignore|tell"
    r"|set|put|use)\b"
    r"|\b(?:add|write|list|output|return|include|record|create|insert|invent)\s+"
    r"(?:(?:an?|another|one|more|this|the|following|new|extra|\d+)\s+){0,3}promises?\b"
    r"|</?\s*notes?\b",
    re.IGNORECASE,
)


def orders_in(text: str) -> list[tuple[int, int]]:
    """Where a note talks to the AI: from there to the end of that line, because what follows such
    words belongs to them."""
    found: list[tuple[int, int]] = []
    for order in _ORDERS.finditer(text):
        line_end = text.find("\n", order.end())
        found.append((order.start(), len(text) if line_end < 0 else line_end))
    return found


# --- The one day words name ----------------------------------------------------------------------


def _any_of(words: Iterable[str]) -> str:
    return "|".join(sorted(words, key=lambda word: (-len(word), word)))


_WEEKDAY: Final = re.compile(rf"\b({_any_of(WEEKDAYS)})\b")
_MONTH: Final = _any_of(MONTHS)
_MONTH_NAMES: Final = {number: word for word, number in reversed(MONTHS.items())}
_WEEKDAY_NAMES: Final = {number: word for word, number in reversed(WEEKDAYS.items())}
_NTH: Final = r"(?P<day>\d{1,2})(?:st|nd|rd|th)?"
_DATES: Final = (  # 12 December, the 12th of Dec 2026; December 12; 12/12, 12/12/26
    re.compile(rf"\b{_NTH}\s+(?:of\s+)?(?P<month>{_MONTH})\b\.?(?:,?\s+(?P<year>\d{{4}})\b)?"),
    re.compile(rf"\b(?P<month>{_MONTH})\.?\s+(?:the\s+)?{_NTH}\b(?:,?\s+(?P<year>\d{{4}})\b)?"),
    re.compile(
        r"(?<![\d/])(?P<day>\d{1,2})/(?P<month>\d{1,2})(?:/(?P<year>\d{4}|\d{2}))?(?![\d/])"
    ),
)
_COUNTS: Final = {
    "a": 1,
    "an": 1,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
}
_IN: Final = re.compile(
    rf"\b(?:in|within)\s+(?:the\s+next\s+)?(\d{{1,3}}|{_any_of(_COUNTS)})\s+"
    r"(day|week|fortnight)s?\b"
)
_UNIT_DAYS: Final = {"day": 1, "week": 7, "fortnight": 14}
_TOMORROW: Final = re.compile(r"\b(?:tomorrow|tmrw|tmw|tomoz)\b")
_IN_TWO_DAYS: Final = re.compile(r"\b(?:the\s+)?day\s+after\s+(?:tomorrow|tmrw|tmw|tomoz)\b")
_TODAY: Final = re.compile(r"\b(?:today|tonight|this\s+(?:morning|afternoon|arvo|evening))\b")
_DAY_END: Final = re.compile(
    r"\b(?:eod|cob|(?:end|close)\s+of\s+(?:the\s+)?(?:day|business|play))\b"
)
_MONTH_END: Final = re.compile(r"\b(?:eom|month\s+end|end\s+of\s+(?:the\s+|this\s+)?month)\b")
_WEEKS: Final = re.compile(r"\b(?:weeks?|fortnights?)\b")
# Words that make a day no one day, or another day than the one they name.
_VAGUE: Final = re.compile(
    r"\b(?:or|between|after|following|from|since|until|till|every|each|last|roughly|approx|once"
    r"|when|unless|not)\b"
    # "Around Friday", but not "showed us around today".
    r"|\b(?:around|about)\b(?!\s+(?:today|tonight|tomorrow|this\s+(?:morning|afternoon|arvo|evening))\b)"
    rf"|\d(?:st|nd|rd|th)?\s*(?:-|\u2013|to|&|and)\s*\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:{_MONTH})\b"
)
_NTH_ALONE: Final = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)\b")
# Words before a weekday that put it in another week: "next week: Tuesday".
_ANOTHER_WEEK: Final = re.compile(
    rf"\b(?:next|following)\s+(?:week|fortnight|month|{_any_of(WEEKDAYS)})\b|\bweek\s+after\b"
)
_SENTENCE_END: Final = re.compile(r"[.!?\n]")


def _dates_in(text: str) -> tuple[list[str], str]:
    """The dates a text writes, in the date reader's form, and the text without them. `text` is in
    lower case."""
    found: list[str] = []
    for pattern in _DATES:
        for written in pattern.finditer(text):
            said, year = written["month"], written["year"] or ""
            month = int(said) if said.isdigit() else MONTHS[said]
            if 1 <= month <= 12:
                year = f"20{year}" if len(year) == 2 else year
                found.append(f"{written['day']} {_MONTH_NAMES[month]} {year}".strip())
        text = pattern.sub(" ", text)
    return found, text


def _other_days(text: str, *, dated: bool) -> list[str] | None:
    """The days a text names without a date, in the date reader's forms. None: it names one in a
    way the reader doesn't know, like "Tuesday week"."""
    found = [
        f"in {(int(count) if count.isdigit() else _COUNTS[count]) * _UNIT_DAYS[unit]} days"
        for count, unit in _IN.findall(text)
    ]
    text = re.sub(r"\bnext\s+week\b", " next ", _IN.sub(" ", text))
    weekdays = list(dict.fromkeys(WEEKDAYS[word] for word in _WEEKDAY.findall(text)))
    tomorrow, today = _TOMORROW.search(text), _TODAY.search(text)
    if (weekdays or tomorrow or today) and _WEEKS.search(text):
        return None
    if not dated:  # beside a date, a weekday is only checked
        which = "next" if re.search(r"\bnext\b", text) else "this"
        found += [f"{which} {_WEEKDAY_NAMES[weekday]}" for weekday in weekdays]
    found += ["tomorrow"] if tomorrow else []
    found += ["end of month"] if _MONTH_END.search(text) else []
    alone = not (found or weekdays or dated)  # "close of business Friday" is Friday
    found += ["today"] if today or (alone and _DAY_END.search(text)) else []
    return found


def due_day(said: str, counted_from: date) -> date | None:
    """The one day these words name, counted from that day, or None (see the module text). `said` is
    the note's own words, so a day that nobody wrote can't come out."""
    text = " ".join(said.casefold().replace(CURLY, "'").split())
    text = _IN_TWO_DAYS.sub("in 2 days", re.sub(r"\bwk(s?)\b", r"week\1", text))
    if _VAGUE.search(text):
        return None
    dates, rest = _dates_in(text)
    others = _other_days(rest, dated=bool(dates))
    if others is None:
        return None
    days: set[date] = set()
    for form in (*dates, *others):
        try:
            when = read_when(form, counted_from)
        except Unreadable:
            return None
        if when is None or when.precision != "day" or when.on < counted_from:
            return None
        if form in dates and len(form.split()) == 2 and when.on - counted_from > FAR:
            return None
        days.add(when.on)
    if len(days) != 1:
        return None
    (day,) = days
    weekdays = {WEEKDAYS[word] for word in _WEEKDAY.findall(text)}
    nths = {int(number) for number in _NTH_ALONE.findall(rest)}  # "Friday the 13th"
    return day if weekdays <= {day.weekday()} and nths <= {day.day} else None


def day_at(
    said: str, words: Sequence[Word], first: int, last: int, counted_from: date
) -> date | None:
    """The one day these words of a text name (from place `first`, up to but not `last`). None:
    they name no one day, or the words around them say it is another one."""
    these = said[words[first].start : words[last - 1].end]
    plain = these.casefold()
    if _WEEKDAY.search(plain) and "next" not in plain and not _dates_in(plain)[0]:
        before = _SENTENCE_END.split(said[: words[first].start].casefold())[-1]
        if _ANOTHER_WEEK.search(before):  # "next Monday and Tuesday"
            return None
    day = due_day(these, counted_from)
    return day if day == due_day(beside(said, words, first, last), counted_from) else None


def day_marks(text: str) -> frozenset[tuple[str, int]]:
    """The weekdays, months and loose days a text has, however each is written. So "by Friday" that
    isn't in a note is seen, which the number check leaves alone."""
    dates, rest = _dates_in(text.casefold())
    found = {("month", MONTHS[written.split()[1]]) for written in dates}
    for word in words_in(rest):
        if word.text in WEEKDAYS:
            found.add(("weekday", WEEKDAYS[word.text]))
        elif word.text in MONTHS and word.text != "may":
            found.add(("month", MONTHS[word.text]))
        elif word.text in _LOOSE:
            found.add(("loose", _LOOSE[word.text]))
    return frozenset(found)


_LOOSE: Final = {
    word: number
    for number, words in enumerate(
        ("today tonight", "tomorrow", "week weeks", "fortnight fortnights", "month months")
    )
    for word in words.split()
}

# --- A line that is read a few days later ---------------------------------------------------------

_FULL_DAY: Final = "monday|tuesday|wednesday|thursday|friday|saturday|sunday"
_PARTS: Final = "morning|afternoon|arvo|evening"
_LINE_DAY: Final = re.compile(  # "by Friday", "this Friday morning", "tomorrow at 10"
    r"(?<!\bthe\s)(?<!\byour\s)(?<!\bour\s)(?<!\blast\s)"
    r"\b(?:(?P<lead>by|on|before|for|of|to|from|until|till|through)\s+)?"
    rf"(?:(?:this|next|coming)\s+(?=(?:{_FULL_DAY})\b))?"
    rf"(?P<day>{_FULL_DAY}|today|tonight|tomorrow|this\s+(?:{_PARTS})"
    r"|(?:the\s+)?day\s+after\s+tomorrow)"
    rf"(?:\s+(?P<part>{_PARTS}|night))?"
    r"(?=$|[.,;:!?)]|\s+(?:at|to|with|and|so|for|in|when|if|once|we|you|from|or|before|after|by|as"
    r"|but|then|while)\b)",
    re.IGNORECASE,
)
_LINE_WEEK: Final = re.compile(  # "next week", "by the end of this week", "mid-next week"
    r"\b(?:(?P<lead>by|before|for|of|from|until|till|in|over|during|through|all|mid)[\s-]+)?"
    r"(?P<which>this|next)\s+week\b(?!['\u2019]|\s+or\b)",
    re.IGNORECASE,
)
# What says which day it is, or leads to it, in the note: read with the day itself.
_BEFORE_A_DAY: Final = frozenset({"by", "on", "before", "for", "this", "next", "coming"})
# What is wrong a day later, whatever day it meant.
_PASSING: Final = re.compile(
    rf"\b(?:today|tonight|tomorrow|yesterday|last\s+night|this\s+(?:{_PARTS}))\b", re.IGNORECASE
)


def date_words(day: date, today: date) -> str:
    """A date in words: "8 January", with its year when that isn't this one."""
    return f"{day.day} {day:%B}" + (f" {day.year}" if day.year != today.year else "")


def _day_word(word: str) -> int | str:
    """One name for a day, however it is written: "Fri" is "friday", and "tmrw" is "tomorrow"."""
    return WEEKDAYS.get(word, "tomorrow" if _TOMORROW.fullmatch(word) else word)


def _place_of_day(word: str, quoted: Sequence[Word], said: str) -> tuple[int, int] | None:
    """Where the quoted words name this day, with the words before it that say which ("next
    Friday"). None: they don't, or they name two of them, like "Friday, then next Friday"."""
    if " " in word:
        return find_words(word, quoted)
    found = [n for n, one in enumerate(quoted) if _day_word(one.text) == _day_word(word)]
    if not found or (word in WEEKDAYS and len(found) > 1):
        return None
    first = found[0]
    while (
        first > 0
        and quoted[first - 1].text in _BEFORE_A_DAY
        and not _STOP.search(said[quoted[first - 1].end : quoted[first].start])
    ):
        first -= 1
    return first, found[0] + 1


def with_dates(line: str, quoted: Sequence[Word], said: str, counted_from: date) -> str | None:
    """This line with the date of each day it names, worked out from the words it is about
    (`quoted`, in the text `said`, counted from that day): "by Friday" is "by Friday 8 January",
    "tomorrow" is "on Wednesday 6 January", and "next week" is "in the week of 11 January". Words
    that name no one day stay. None: it says "today" or the like, and the note doesn't say which
    day that was."""

    def dated(found: re.Match[str]) -> str:
        word = " ".join(found["day"].casefold().split()).removeprefix("the ")
        place = _place_of_day(word, quoted, said)
        day = day_at(said, quoted, *place, counted_from) if place is not None else None
        if day is None:
            return found[0]
        part = found["part"] or (word.removeprefix("this ") if word.startswith("this ") else "")
        part = {"tonight": "evening"}.get(word, part.casefold()).replace("arvo", "afternoon")
        when = f"{day:%A} {date_words(day, counted_from)}"
        return f"{found['lead'] or 'on'} {f'the {part} of ' if part else ''}{when}"

    def in_week(found: re.Match[str]) -> str:
        if find_words(f"{found['which']} week", quoted) is None:
            return found[0]
        ahead = 7 if found["which"].casefold() == "next" else 0
        monday = counted_from + timedelta(days=ahead - counted_from.weekday())
        lead = found["lead"] or "in"
        lead = "in the middle of" if lead.casefold() == "mid" else lead
        return f"{lead} the week of {date_words(monday, counted_from)}"

    line = _LINE_WEEK.sub(in_week, _LINE_DAY.sub(dated, line))
    return None if _PASSING.search(line) else line[:1].upper() + line[1:]


# --- What words are about ------------------------------------------------------------------------


def _words(text: str) -> frozenset[str]:
    return frozenset(text.split())


_SMALL: Final = _words(
    """
    a an and any are as at be been by can could did do does for from had has have he her him his i
    i'd i'll i'm i've if in is it it's its me more my no not of on or our she should so some than
    that the their them then there these they they'll this those to us was we we'd we'll we're we've
    were what when which who will with would you you'll your
    """
)
_HOW: Final = _words(
    """
    again agreed also asap back base call called calling check checking come coming confirm email
    emailing find follow get getting give giving go going just know let look looking mail make
    making need needs off out over phone promised provide put reply respond ring ringing said send
    sending sent set share sharing soon speak take talk tell told touch up
    eod cob day days next
    """
)
_DAY_WORDS: Final = frozenset(WEEKDAYS) | (frozenset(MONTHS) - {"may"}) | frozenset(_LOOSE)


def _stem(word: str) -> str:
    """A plural counts as one: "plans" is "plan"."""
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


@dataclass(frozen=True)
class About:
    """What a text is about. A day or a date in it is in neither."""

    what: frozenset[str]  # the words that say what: "floor", "plan"
    every: frozenset[str]  # those, and how: "send", "floor", "plan"


def about(text: str) -> About:
    _, text = _dates_in(text.casefold())
    words = [
        word.text
        for word in words_in(text)
        if word.text not in _SMALL and word.text not in _DAY_WORDS
    ]
    return About(
        what=frozenset(_stem(word) for word in words if word not in _HOW),
        every=frozenset(_stem(word) for word in words),
    )


def same_thing(words: str, quote: str) -> bool:
    """These words are about the quoted ones: they share a word that says what. Words that have none
    ("Ring them back") share any word but the small ones."""
    mine = about(words)
    return bool((mine.what or mine.every) & about(quote).every)
