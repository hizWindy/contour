"""How a deal's stage counts on the Sales pipeline (PLAN-V30 T4-2, choice 25). Pure code. All TBC
with Levi (L2), and the laptop's check prints how each real stage counts (`engine dashboards
check`, T4-4).

Our copy has each stage's label, its place in its pipeline and HubSpot's closed flag
(`core.hubspot_deal_stages`), but no probability. So a stage counts by the words in its label:

- **Which deals:** the Sales Pipeline's and the Whales Pipeline's (`SALES_PIPELINES`). The Leads
  pipeline is BD's.
- **Won** (the plan's "What exists already"): "contract signed", so the Sales Pipeline's "Ordered -
  Contract Signed" and the Whales Pipeline's "Contract Signed - transfer to main pipeline". A whale
  that is then moved to the main pipeline as a new deal would count twice (TBC, T4-4).
- **Lost:** "closed lost" or "dissolved".
- **Open:** every other stage, while HubSpot doesn't mark it closed, as on the Deals tab
  (`core.hubspot.deals`). One HubSpot closes that isn't won or lost by its words isn't counted
  (`closed`), and neither is one our copy doesn't know (`unknown`, like an export's row).
- **An open stage's group, for the forecast's weights** (Admin settings): "on hold" is On hold,
  which counts nothing (a paused deal isn't expected to close); "design engagement", "loi" or
  "negotiat" is Negotiation; "proposal submitted" is Proposal; every other is Early, like
  "Qualified Deal", "Strategy Proposal Request" and "Handed Over to Client Relations" (HubSpot
  marks it open; the Companies page counts it won, PLAN-V29's L7).
- **A proposal to send:** a "proposal request" stage, like "Strategy Proposal Request".
"""

import re
from decimal import Decimal
from typing import Final, Literal, get_args

from core.config import Settings
from core.hubspot.deal_stages import SALES_PIPELINES as SALES_PIPELINES
from core.hubspot.deal_stages import WON_WORDS as WON_WORDS
from core.hubspot.deal_stages import is_won_stage
from core.hubspot.deal_stages import words_of as words_of

Bucket = Literal["early", "proposal", "negotiation", "on_hold", "won", "lost", "closed", "unknown"]
# The open groups, in the pipeline's order: the side chart's bars.
OpenBucket = Literal["early", "proposal", "negotiation", "on_hold"]
OPEN_BUCKETS: Final[tuple[OpenBucket, ...]] = get_args(OpenBucket)

# The two pipelines and the words for won are core's (`core/hubspot/deal_stages.py`), since Ops
# makes a job from a won deal by the same rule (PLAN-V35 T4-2).
LOST_WORDS: Final = ("closed lost", "dissolved")
ON_HOLD_WORDS: Final = ("on hold",)
NEGOTIATION_WORDS: Final = re.compile(r"design engagement|\bloi\b|negotiat")
PROPOSAL_WORDS: Final = ("proposal submitted",)
PROPOSAL_REQUEST_WORDS: Final = ("proposal request",)

BUCKET_LABELS: Final[dict[OpenBucket, str]] = {
    "early": "Early stages",
    "proposal": "Proposal",
    "negotiation": "Negotiation",
    "on_hold": "On hold",
}


def is_sales_pipeline(pipeline: str | None) -> bool:
    """The Sales Pipeline or the Whales Pipeline."""
    return words_of(pipeline) in SALES_PIPELINES


def bucket_of(stage: str | None, closed: bool | None) -> Bucket:
    """How a stage counts (see the module text). `closed` is HubSpot's flag for the stage, or None
    when our copy doesn't know the stage."""
    words = words_of(stage)
    if is_won_stage(stage):
        return "won"
    if any(found in words for found in LOST_WORDS):
        return "lost"
    if closed is None or not words:
        return "unknown"
    if closed:
        return "closed"
    if any(found in words for found in ON_HOLD_WORDS):
        return "on_hold"
    if NEGOTIATION_WORDS.search(words):
        return "negotiation"
    if any(found in words for found in PROPOSAL_WORDS):
        return "proposal"
    return "early"


def proposal_requested(stage: str | None) -> bool:
    """The client asked for a proposal, like "Strategy Proposal Request"."""
    words = words_of(stage)
    return any(found in words for found in PROPOSAL_REQUEST_WORDS)


def weight_of(bucket: Bucket, settings: Settings) -> Decimal:
    """How much of an open deal's amount counts toward the forecast, 0 to 100 (Admin settings):
    nothing for On hold, a closed deal or one whose stage our copy doesn't know."""
    if bucket == "early":
        return Decimal(settings.sales_weight_early_pct)
    if bucket == "proposal":
        return Decimal(settings.sales_weight_proposal_pct)
    if bucket == "negotiation":
        return Decimal(settings.sales_weight_negotiation_pct)
    return Decimal(0)
