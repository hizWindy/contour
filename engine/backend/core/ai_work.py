"""What a running AI task reads now, for "Reading 12 news items" (PLAN-V31 T2-2, choice 14).

`StageCount` is the number a running task's own answer adds to its stage: the calls a deal review
reads, or the saved news call prep reads. A task sends one only while it runs, and only with
something to count.
"""

from typing import Literal

from pydantic import Field

from core.api.models import OutModel


class StageCount(OutModel):
    """What a running AI task reads now, for "Reading 12 news items" (choice 14). A task sends one
    only while it runs, and only with something to count."""

    what: Literal["calls", "news_items"] = Field(
        description="`calls`: a deal review's calls with the company. `news_items`: the saved "
        "news and web pages call prep reads about the company"
    )
    count: int = Field(ge=1, description="How many. Never 0: with none, no count is sent")
