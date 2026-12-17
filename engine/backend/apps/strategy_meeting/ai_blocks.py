"""How a request for a text AI writes ahead says its facts (PLAN-V38 Part 6: the win plan, the
handover note and news). Pure.

- `json_line`: one JSON line that can't close the block it sits in (its angle brackets are
  escaped), so the words of a page, a report or a note stay data.
- `cut`: a text on one line, cut to a length.
- `Said`: what one request says, kept for the number check (`core.ai_notes.Facts`): each text
  with its email addresses and phone numbers cut out, and names hidden when they must be.
"""

import json
from collections.abc import Mapping
from datetime import date, datetime
from typing import Any

from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.names import Hider
from core.ai_notes import day_words
from core.scrub import scrub


def json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def cut(text: str, limit: int) -> str:
    """The text on one line, cut to `limit` characters with "..." when it is longer."""
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def melbourne_day(moment: datetime) -> date:
    return moment.astimezone(MELBOURNE).date()


class Said:
    """Collects the facts one request says, for the number check."""

    def __init__(self, hider: Hider) -> None:
        self.hider = hider
        self.texts: list[str] = []
        self.days: set[date] = set()

    def clean(self, text: str | None, limit: int) -> str:
        """Words as they may go to Claude: no email or phone, names hidden when they must be."""
        return cut(self.hider.text(scrub(text or "")), limit)

    def say(self, text: str | None, limit: int) -> str | None:
        """A text that goes, kept as a fact. None when it is empty."""
        clean = self.clean(text, limit)
        if not clean:
            return None
        self.texts.append(clean)
        return clean

    def day(self, day: date) -> str:
        """A whole day that goes, in words, kept as a fact."""
        self.days.add(day)
        return day_words(day)
