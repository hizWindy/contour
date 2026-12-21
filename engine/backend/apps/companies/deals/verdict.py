"""The parts of a deal's verdict that code makes (PLAN-V40 choices 8 to 10 and 13). Free and
pure: no AI, no database and no HubSpot call.

- **The word** (`word_of`) comes from the checks' rating: on track, needs a look or off track.
  It is never AI's, so it is the same every time and the list sorts by it.
- **"Based on..."** (`based_on`) says what a review read, from the facts sent: "Based on 8 calls,
  2 meetings, HubSpot and a research report from 3 Dec."
- **Thin data** (`is_thin`): with no connected call, no held meeting and no fresh research report
  in the look-back (`scores.yaml`'s engagement days, 90), there is too little to judge. The
  verdict then says so in code's words (`thin_words`), never AI's guess. The words name only
  what was read (T2-5): connected calls and meetings while our copy holds them, and research
  only when a research report was looked for (the Research tick), with its own 30 days.
- **A sentence that names another rating** (`names_another_word`): AI writes the verdict's
  sentence, never its word. A sentence that says "on track" on a deal the checks rate off track
  is left out, and so is a reason or an Ask {owner} question that does (T2-5). "On track" with
  no space or a hidden one counts, and so do the words that claim it, like "no risk" or "as good
  as won".
- **A line that moves the deal** (`moves_the_deal`, T2-5): any AI line that tells someone to mark
  the deal won or lost, close it or move its stage, or says it is won, lost or closed, is left
  out. Code and HubSpot decide a deal's stage, never an AI line.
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
# What only "on track" may claim (T2-5): on a deal the checks rate otherwise, a line that says
# one of these is left out as if it said "on track".
_SURE: Final = (
    r"as[\s-]+good[\s-]+as[\s-]+(?:won|signed|done|closed)"
    r"|no[\s-]+risks?"
    r"|(?:will|going[\s-]+to)[\s-]+close[\s-]+on[\s-]+time"
    r"|(?:sure|certain|guaranteed)[\s-]+to[\s-]+(?:close|win|sign)"
    r"|in[\s-]+the[\s-]+bag"
)
# Each word as a line may say it: "off track", "off-track", "offtrack", "Needs a look". The
# lines are cleaned first (`review._clean`), so a hidden space is gone by then.
_SAYS: Final[Mapping[VerdictWord, re.Pattern[str]]] = {
    "on_track": re.compile(rf"(?<!\w)(?:on[\s-]*track|{_SURE})(?!\w)", re.IGNORECASE),
    "needs_a_look": re.compile(r"(?<!\w)needs?[\s-]*a[\s-]*look(?!\w)", re.IGNORECASE),
    "off_track": re.compile(r"(?<!\w)off[\s-]*track(?!\w)", re.IGNORECASE),
}
# A line that moves the deal (T2-5): "Mark this deal won", "Move it to Closed Won", "Update the
# deal stage", "Close it in HubSpot", "Closed won: ...", "The deal is lost".
_VERB: Final = (
    r"(?:mark|set|move|change|update|put|flip|switch|push|advance|progress|bump|shift)\w*"
)
_MOVES: Final = re.compile(
    "|".join(
        (
            rf"\b{_VERB}\s+(?:the\s+|this\s+|its\s+|their\s+)?(?:deal|it|opportunity)\b"
            r"[^.?!]{0,30}?\b(?:won|lost|closed|stage)\b",
            rf"\b{_VERB}\s+(?:the\s+|this\s+|its\s+)?(?:deal'?s?\s+)?stage\b",
            r"\bclose\s+(?:it|the\s+deal|this\s+deal)\b[^.?!]{0,20}?\bin\s+hubspot\b",
            r"\bclosed[\s-]*(?:won|lost)\b",
            r"\b(?:the|this)\s+deal\s+(?:is|was|has\s+been)\s+(?:now\s+)?(?:won|lost|closed)\b",
        )
    ),
    re.IGNORECASE,
)


def word_of(rating: Rating) -> VerdictWord:
    return WORDS[rating]


def thin_reason(
    days: int, *, calls: bool = True, meetings: bool = True, research_days: int | None = None
) -> str:
    """Why there is too little to judge, naming only what was read (T2-5): connected calls and
    meetings while our copy holds them (`calls`, `meetings`), and research only when a research
    report was looked for, fresh for `research_days`. Like "no connected calls or meetings in 90
    days"."""
    read = [what for what, held in (("connected calls", calls), ("meetings", meetings)) if held]
    words = (
        f"no {' or '.join(read)} in {days} days"
        if read
        else "no calls or meetings copied from HubSpot yet"
    )
    if research_days is not None:
        words += f", and no research report from the last {research_days} days"
    return words


def thin_words(
    days: int, *, calls: bool = True, meetings: bool = True, research_days: int | None = None
) -> str:
    """What the verdict says when there is too little to judge (choice 10, TBC at the look), like
    "Not enough to judge: no connected calls or meetings in 90 days." (`thin_reason`)."""
    reason = thin_reason(days, calls=calls, meetings=meetings, research_days=research_days)
    return f"Not enough to judge: {reason}."


def read_of(engagement: EngagementFacts | None) -> tuple[bool, bool]:
    """Whether our copy holds calls, and meetings, for the thin words. None: neither."""
    if engagement is None:
        return False, False
    return engagement.calls_known, engagement.meetings_known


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
    """Whether a line names a rating other than the deal's own, or claims what only another
    rating may (`_SURE`, for on track)."""
    return any(says.search(text) for other, says in _SAYS.items() if other != word)


def moves_the_deal(text: str) -> bool:
    """Whether a line tells someone to mark the deal won or lost, close it or move its stage, or
    says it is won, lost or closed (T2-5)."""
    return _MOVES.search(text) is not None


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
            "When `thin`, what was read, like 'Not enough to judge: no connected calls or "
            "meetings in 90 days.' (research is named only for someone with the Research tick). "
            "null otherwise: the checks write no sentence"
        )
    )
    reasons: list[CheckReason] = Field(
        description="The top flags, most important first, 3 at most. Empty with no flag"
    )


def checks_verdict(
    checks: DealChecks,
    *,
    thin: bool,
    days: int,
    read: tuple[bool, bool] = (True, True),
    research_days: int | None = None,
) -> ChecksVerdict:
    """The checks' version. `read` (whether our copy holds calls, and meetings: `read_of`) and
    `research_days` (a research report was looked for) say what the thin words name."""
    calls, meetings = read
    return ChecksVerdict(
        word=word_of(checks.rating),
        thin=thin,
        text=thin_words(days, calls=calls, meetings=meetings, research_days=research_days)
        if thin
        else None,
        reasons=[
            CheckReason(id=result.id, text=result.words or "") for result in top_flags(checks)
        ],
    )
