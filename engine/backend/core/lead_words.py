"""The words a person reads for a lead's result and tier (PLAN-V36 T3-2, choice 10).

One list for the backend, as `src/lib/labels.ts` is for the website. "Drop" shows as "Not now",
the Discard tier as "D", and its action ("Do not list" in Levi's words) as "Not now". Only the
words change: the stored values (`drop`, `discard`) stay, so filters, old runs and the rules are
untouched. The values sent to HubSpot stay too: `apps/lead_finder/hubspot_send.py` keeps
HubSpot's own words, so its field and its notes don't change under the team.

Emails, the "What changed" lines, the Data tab's choices, Companies' result labels, call prep's
facts and the Assistant's research card read it. In core, so Companies needn't import the Lead
Finder.
"""

import re
from typing import Final

RESULT_WORDS: Final = {
    "pass": "Pass",
    "director_review": "Director review",
    "watch": "Watch",
    "drop": "Not now",
}

TIER_WORDS: Final = {"A": "A", "B": "B", "C": "C", "discard": "D"}

# "Research, 27 Nov: a B lead." and "rated it Watch, a C lead".
LEAD_TIER_WORDS: Final = {"A": "an A lead", "B": "a B lead", "C": "a C lead", "discard": "a D lead"}

# A card saved before PLAN-V36 ends its "why" with "Result: Drop."; read out, it says the word
# of today. Only that one sentence changes, and the stored card stays as it was.
_OLD_DROP = re.compile(r"(?<!\S)Result: Drop\.(?=\s|$)")


def why_in_words(text: str) -> str:
    """`why_it_fits` as a person reads it: an old card's "Result: Drop." says "Result: Not now."."""
    return _OLD_DROP.sub(f"Result: {RESULT_WORDS['drop']}.", text)
