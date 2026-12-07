"""Which deal stages mean "won", by their words, and the two sales pipelines' names (PLAN-V30
T4-2; in core since PLAN-V35 T4-2, so Reporting's Sales pipeline and Ops read "won" one way).

Our copy has each stage's label (`core.hubspot_deals.stage`) and its pipeline's label, but no
"won" flag: HubSpot's closed flag covers won and lost alike. So a stage counts by the words in
its label, in lower case with single spaces (`words_of`):

- **Won** is "contract signed": the Sales Pipeline's "Ordered - Contract Signed" and the Whales
  Pipeline's "Contract Signed - transfer to main pipeline" (TBC with Levi, PLAN-V30's L2).
- **The sales pipelines** are the Sales Pipeline and the Whales Pipeline. A whale that is signed
  is moved to the Sales Pipeline as a new deal, so Ops makes a job from the Sales Pipeline's
  deals only (PLAN-V35 choice 26).

The same rule in SQL (`words_sql`, `won_stage_sql`), for a query that filters in the database.
A test keeps the two the same.
"""

from typing import Any, Final

from sqlalchemy import func, or_

SALES_PIPELINE: Final = "sales pipeline"
WHALES_PIPELINE: Final = "whales pipeline"
SALES_PIPELINES: Final = frozenset({SALES_PIPELINE, WHALES_PIPELINE})
WON_WORDS: Final = ("contract signed",)


def words_of(label: str | None) -> str:
    """A label in lower case with single spaces, for comparing."""
    return " ".join((label or "").lower().split())


def is_won_stage(stage: str | None) -> bool:
    """The stage's words say the deal is won."""
    words = words_of(stage)
    return any(found in words for found in WON_WORDS)


def is_main_pipeline(pipeline: str | None) -> bool:
    """The Sales Pipeline itself (the main pipeline), not the Whales Pipeline."""
    return words_of(pipeline) == SALES_PIPELINE


def words_sql(column: Any) -> Any:
    """`words_of`, in SQL."""
    return func.lower(func.btrim(func.regexp_replace(column, r"\s+", " ", "g")))


def won_stage_sql(column: Any) -> Any:
    """`is_won_stage`, in SQL."""
    words = words_sql(column)
    return or_(*(words.contains(found, autoescape=True) for found in WON_WORDS))
