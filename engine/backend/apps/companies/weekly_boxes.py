"""The three boxes of a weekly report, and what AI may write in them (PLAN-V41 T3-6, choice 38).
Pure code: no database and no Claude. The daily fill (`weekly_fill.py`), Friday's draft
(`weekly_report.py`) and the person's own save (`weekly_service.py`) all go through it, so they
keep one rule.

- **The rule** (`untouched`): AI writes in a box only while the box holds AI's own last words. An
  empty box that AI never filled counts too. A box the person changed or cleared doesn't. So what
  a person wrote is never written over, and a box they cleared stays empty.
- **The other boxes:** AI's lines wait beside the box (`Box.waiting`) until the person adds them.
  Only a person moves a waiting line into a box.
- **The daily fill adds** (`add_lines`): its lines go under the ones AI wrote before.
- **The week's draft replaces** (`put_draft`): it reads the whole week again, so its lines take the
  place of the daily ones. A box it has nothing for keeps its daily lines.
- **A person's save** (`edited`): a waiting line that is in their words now stops waiting. A line AI
  wrote after their page was opened, which they never saw, isn't lost: it waits beside the box.

What a row keeps is `SoFar`, the `so_far` column. Its shape is at the top of `helper_models.py`.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date
from typing import Any, Final, Literal, cast

AnswerKey = Literal["wins", "help", "focus"]
KEYS: Final[tuple[AnswerKey, ...]] = ("wins", "help", "focus")
ANSWER_MAX: Final = 4000  # the most letters one answer may hold

type Answers = Mapping[AnswerKey, str]
type Lines = Mapping[AnswerKey, Sequence[str]]


# --- The answers, as a row keeps them ------------------------------------------------------------


def answers_of(saved: Sequence[Any] | None) -> dict[AnswerKey, str]:
    """The three answers a row keeps, each by its key. One that is missing is empty."""
    found: dict[AnswerKey, str] = dict.fromkeys(KEYS, "")
    for item in saved or ():
        if isinstance(item, Mapping) and item.get("key") in KEYS:
            found[cast(AnswerKey, item["key"])] = str(item.get("text") or "")
    return found


def answers_json(answers: Answers) -> list[dict[str, str]]:
    return [{"key": key, "text": answers.get(key, "")} for key in KEYS]


# --- What AI did with each box -------------------------------------------------------------------


@dataclass(frozen=True)
class Box:
    """What AI did with one box."""

    lines: tuple[str, ...] = ()  # AI's own lines in the box, as it last left them, oldest first
    put: str | None = None  # the same as one text. None: AI never wrote in it
    waiting: tuple[str, ...] = ()  # lines beside a box the person changed, oldest first


EMPTY: Final = Box()


def _strings(value: Any) -> tuple[str, ...]:
    return tuple(str(item) for item in value) if isinstance(value, list | tuple) else ()


@dataclass(frozen=True)
class SoFar:
    """What AI has done with a report so far this week."""

    boxes: Mapping[AnswerKey, Box] = field(default_factory=dict)
    read: tuple[str, ...] = ()  # the ids of the notes it has read
    added_on: date | None = None  # the day of the last fill that added something (Melbourne)
    added: int = 0  # how many lines it put in the boxes that day
    prompt: str | None = None  # the instructions' version, of the last fill

    def box(self, key: AnswerKey) -> Box:
        return self.boxes.get(key, EMPTY)

    @property
    def ai_wrote(self) -> bool:
        """Whether AI ever wrote in one of the boxes."""
        return any(box.put is not None for box in self.boxes.values())

    def added_today(self, today: date) -> int:
        """ "AI added 2 lines today." 0 when it added nothing today."""
        return self.added if self.added_on == today else 0

    def having_read(self, ids: Sequence[str]) -> "SoFar":
        """The same, with these notes read too. An id is kept once."""
        return replace(self, read=tuple(dict.fromkeys([*self.read, *ids])))

    @classmethod
    def of(cls, saved: Mapping[str, Any] | None, draft: Sequence[Any] | None = None) -> "SoFar":
        """What a row keeps (`so_far`). `draft`: the row's own draft. A report written before the
        boxes were kept has only that, and its lines are then AI's last words in each box."""
        saved = saved or {}
        boxes: dict[AnswerKey, Box] = {}
        kept = saved.get("boxes")
        if isinstance(kept, Mapping):
            for key in KEYS:
                one = kept.get(key)
                if isinstance(one, Mapping):
                    put = one.get("put")
                    boxes[key] = Box(
                        lines=_strings(one.get("lines")),
                        put=None if put is None else str(put),
                        waiting=_strings(one.get("waiting")),
                    )
        else:
            for item in draft or ():
                if isinstance(item, Mapping) and item.get("key") in KEYS:
                    lines = _strings(item.get("lines"))
                    if lines:
                        boxes[cast(AnswerKey, item["key"])] = Box(lines, "\n".join(lines))
        added = saved.get("added")
        day = added.get("day") if isinstance(added, Mapping) else None
        prompt = saved.get("prompt")
        return cls(
            boxes=boxes,
            read=_strings(saved.get("read")),
            added_on=date.fromisoformat(day) if isinstance(day, str) else None,
            added=int(added.get("lines") or 0) if isinstance(added, Mapping) else 0,
            prompt=None if prompt is None else str(prompt),
        )

    def as_json(self) -> dict[str, Any]:
        saved: dict[str, Any] = {
            "boxes": {
                key: {
                    "lines": list(self.box(key).lines),
                    "put": self.box(key).put,
                    "waiting": list(self.box(key).waiting),
                }
                for key in KEYS
            },
            "read": list(self.read),
        }
        if self.added_on is not None:
            saved["added"] = {"day": self.added_on.isoformat(), "lines": self.added}
        if self.prompt is not None:
            saved["prompt"] = self.prompt
        return saved


# --- The rule ------------------------------------------------------------------------------------


def untouched(answer: str, put: str | None) -> bool:
    """Whether AI may write in this box: it still holds the words AI last put there, or it is
    empty and AI never filled it (`put` is None). Spaces around the words don't count. A box the
    person changed is theirs, and so is one they cleared: AI's words were there and now aren't."""
    return answer.strip() == (put or "").strip()


def _same(line: str) -> str:
    """A line as it is compared: its words, whatever the spaces and the capitals."""
    return " ".join(line.split()).casefold()


def _lines_in(text: str) -> set[str]:
    return {_same(line) for line in text.splitlines()} - {""}


def _not_in(lines: Sequence[str], known: set[str]) -> list[str]:
    """The lines whose words aren't in `known`, each once, in their order."""
    found: dict[str, str] = {}
    for line in lines:
        words = _same(line)
        if words and words not in known:
            found.setdefault(words, line.strip())
    return list(found.values())


# --- AI writes -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Written:
    """The answers and the boxes after AI wrote."""

    answers: dict[AnswerKey, str]
    so_far: SoFar
    put: int = 0  # lines that are in a box now
    waiting: int = 0  # new lines that wait beside one


def add_lines(answers: Answers, so_far: SoFar, lines: Lines, *, day: date) -> Written:
    """The daily fill: each line under AI's own lines in an untouched box, and beside any other
    box. A line that is there already, or that the person took out, doesn't come again. One that
    would make the box longer than it may be waits beside it. `day`: the day it is (Melbourne)."""
    texts = {key: answers.get(key, "") for key in KEYS}
    boxes = dict(so_far.boxes)
    put = waiting = 0
    for key in KEYS:
        box, text = so_far.box(key), texts[key].strip()
        known = _lines_in(text) | {_same(line) for line in (*box.lines, *box.waiting)}
        fresh = _not_in(lines.get(key, ()), known)
        if not fresh:
            continue
        may_write = untouched(text, box.put)
        inside: list[str] = []
        beside: list[str] = []
        for line in fresh:
            longer = f"{text}\n{line}" if text else line
            if may_write and len(longer) <= ANSWER_MAX:
                text = longer
                inside.append(line)
            else:
                beside.append(line)
        if inside:
            box = replace(box, lines=(*box.lines, *inside), put=text)
            texts[key] = text
        boxes[key] = replace(box, waiting=(*box.waiting, *beside))
        put += len(inside)
        waiting += len(beside)
    after = replace(so_far, boxes=boxes)
    if put:
        after = replace(after, added_on=day, added=so_far.added_today(day) + put)
    return Written(texts, after, put, waiting)


def put_draft(answers: Answers, so_far: SoFar, lines: Lines, *, may_wait: bool) -> Written:
    """The week's draft, which read the whole week: its lines take the place of AI's daily ones in
    an untouched box. Beside a box the person changed they wait, in place of the daily ones there,
    when `may_wait` (the daily fill is switched on; while it is off, the page shows none). A box
    the draft has nothing for stays as it is."""
    texts = {key: answers.get(key, "") for key in KEYS}
    boxes = dict(so_far.boxes)
    put = waiting = 0
    for key in KEYS:
        box = so_far.box(key)
        drafted = _not_in(lines.get(key, ()), set())
        if not drafted:
            continue
        if untouched(texts[key], box.put):
            texts[key] = "\n".join(drafted)
            boxes[key] = Box(lines=tuple(drafted), put=texts[key])
            put += len(drafted)
        elif may_wait:
            beside = _not_in(drafted, _lines_in(texts[key]))
            boxes[key] = replace(box, waiting=tuple(beside))
            waiting += len(beside)
    after = replace(so_far, boxes=boxes)
    if put:  # "AI added 2 lines today" is about the daily lines, and they aren't there any more
        after = replace(after, added_on=None, added=0)
    return Written(texts, after, put, waiting)


# --- The person writes ---------------------------------------------------------------------------


def edited(answer: str, box: Box, text: str, *, based_on: str | None = None) -> Box:
    """The box once its person saved `text` in it. `answer` is what it held until now.

    `based_on` is what their page showed when they changed it, if the page says. When AI wrote in
    the box after that, the lines they never saw wait beside it. A waiting line that is in their
    words now, as a line of its own, stops waiting."""
    beside = list(box.waiting)
    if based_on is not None and untouched(answer, box.put):
        beside += _not_in(box.lines, _lines_in(based_on))
    return replace(box, waiting=tuple(_not_in(beside, _lines_in(text))))
