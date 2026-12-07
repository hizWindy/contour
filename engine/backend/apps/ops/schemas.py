"""What Ops' routes take and give (PLAN-V35 Part 4). Every answer field is always sent
(`OutModel`). Money is whole cents, as integers: never a float. Days are Melbourne dates."""

from pydantic import Field

from apps.ops.rules import Stage
from core.api.models import OutModel


class StageOut(OutModel):
    """One stage a job moves through."""

    key: Stage
    label: str = Field(description="The words on screen", examples=["Design and approvals"])
    open: bool = Field(description="A job at this stage is still open. False for Done only")


class StagesOut(OutModel):
    stages: list[StageOut] = Field(description="In the order a job moves through them")
