"""The parts of a deal's verdict that code makes (PLAN-V40 choices 8 to 10 and 13). Free and
pure: no AI, no database and no HubSpot call.

- **The word** (`word_of`) comes from the checks' rating: on track, needs a look or off track.
  It is never AI's, so it is the same every time and the list sorts by it.
- **"Based on..."** (`based_on`) says what a review read, from the facts sent: "Based on 8 calls,
  2 meetings, HubSpot and a research report from 3 Dec."
- **Thin data** (`is_thin`): with no connected call, no held meeting and no fresh research report
  in the look-back (`scores.yaml`'s engagement days, 90), there is too little to judge. The
  verdict then says so in code's words (`thin_words`), never AI's guess.
- **A sentence that names another rating** (`names_another_word`): AI writes the verdict's
  sentence, never its word. A sentence that says "on track" on a deal the checks rate off track
  is left out.
- **The checks' version** (`checks_verdict`, choice 13): the word and the top flags as reasons,
  for a deal with no review yet, or with reviews off, so the verdict block is never blank.

Nothing here holds a name of a deal, a company or a person, or a deal's own text.
"""

import re
from collections.abc import Mapping
from datetime import date, timedelta
from typing import Final, Literal

from pydantic import Field

from apps.companies.deals.checks import CheckId, CheckResult, DealChecks, EngagementFacts, Rating
from core.api.models import OutModel

# The verdict's word, as the website reads it. On screen: On track, Needs a look, Off track.
VerdictWord = Literal["on_track", "needs_a_look", "off_track"]
WORDS: Final[Mapping[Rating, VerdictWord]] = {
    "green": "on_track",
    "amber": "needs_a_look",
    "red": "off_track",
}
MAX_REASONS: Final = 3
# Each word as a sentence may say it: "off track", "off-track", "Needs a look".
_SAYS: Final[Mapping[VerdictWord, re.Pattern[str]]] = {
    "on_track": re.compile(r"(?<!\w)on[\s-]+track(?!\w)", re.IGNORECASE),
    "needs_a_look": re.compile(r"(?<!\w)needs?[\s-]+a[\s-]+look(?!\w)", re.IGNORECASE),
    "off_track": re.compile(r"(?<!\w)off[\s-]+track(?!\w)", re.IGNORECASE),
}


def word_of(rating: Rating) -> VerdictWord:
    return WORDS[rating]


def thin_words(days: int) -> str:
    """What the verdict says when there is too little to judge (choice 10, TBC at the look)."""
    return f"Not enough to judge: no calls, meetings or research in {days} days."


def is_thin(engagement: EngagementFacts | None, *, report: bool, today: date, days: int) -> bool:
    """Too little to judge: no connected call and no held meeting in the last `days` days, and no
    fresh research report among the facts (`report`). `engagement` None, our copy holding no
    calls and no meetings at all, is no call and no meeting."""
    if report:
        return False
    if engagement is None:
        return True
    since = today - timedelta(days=days)
    called = engagement.last_call is not None and engagement.last_call >= since
    return not called and not engagement.meetings_since(since)


def short_day(value: date) -> str:
    """'3 Dec': a day with no year, for a line about something recent."""
    return f"{value.day} {value.strftime('%b')}"


def based_on(*, calls: int, meetings: int, report_on: date | None) -> str:
    """What a review read, in one line (choice 9): the calls sent, the meetings held in the
    look-back, HubSpot every time, and the research report with its day."""
    parts: list[str] = []
    if calls > 0:
        parts.append("1 call" if calls == 1 else f"{calls} calls")
    if meetings > 0:
        parts.append("1 meeting" if meetings == 1 else f"{meetings} meetings")
    parts.append("HubSpot")
    if report_on is not None:
        parts.append(f"a research report from {short_day(report_on)}")
    listed = parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"
    return f"Based on {listed}."


def names_another_word(text: str, word: VerdictWord) -> bool:
    """Whether a verdict's sentence names a rating other than the deal's own."""
    return any(says.search(text) for other, says in _SAYS.items() if other != word)


def top_flags(checks: DealChecks, most: int = MAX_REASONS) -> tuple[CheckResult, ...]:
    """The first `most` flags that have words, most important first."""
    flags = [result for result in checks.results if result.state == "flag" and result.words]
    return tuple(flags[:most])


class CheckReason(OutModel):
    """One of the checks' flags, as a reason under the verdict."""

    id: CheckId
    text: str = Field(description="The flag's words", examples=["No contact for 3 months"])


class ChecksVerdict(OutModel):
    """The verdict from the deal's free checks alone (PLAN-V40 choice 13): what the verdict block
    shows before a review, with reviews off, or when the review has no verdict of its own. Show
    it as "From the deal's checks", never as AI."""

    word: VerdictWord = Field(
        description="From the rating: on_track (green), needs_a_look (amber), off_track (red)"
    )
    thin: bool = Field(
        description=(
            "true: no connected call, held meeting or fresh research report in the look-back "
            "(90 days, TBC), so there is too little to judge, and `text` says so"
        )
    )
    text: str | None = Field(
        description=(
            "'Not enough to judge: no calls, meetings or research in 90 days.' when `thin`. "
            "null otherwise: the checks write no sentence"
        )
    )
    reasons: list[CheckReason] = Field(
        description="The top flags, most important first, 3 at most. Empty with no flag"
    )


def checks_verdict(checks: DealChecks, *, thin: bool, days: int) -> ChecksVerdict:
    return ChecksVerdict(
        word=word_of(checks.rating),
        thin=thin,
        text=thin_words(days) if thin else None,
        reasons=[
            CheckReason(id=result.id, text=result.words or "") for result in top_flags(checks)
        ],
    )
