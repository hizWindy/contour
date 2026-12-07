"""The "won" rule for deal stages, shared by Reporting's Sales pipeline and Ops (PLAN-V30 T4-2,
in core since PLAN-V35 T4-2): the Python rule and the SQL rule say the same for every label."""

from typing import Any

import pytest
from sqlalchemy import literal, select

from core.hubspot.deal_stages import (
    SALES_PIPELINE,
    SALES_PIPELINES,
    WON_WORDS,
    is_main_pipeline,
    is_won_stage,
    won_stage_sql,
    words_of,
    words_sql,
)

LABELS = [
    "Ordered - Contract Signed",
    "ordered -  contract   SIGNED",
    "Contract Signed - transfer to main pipeline",
    "  Contract\tSigned  ",
    "Contract Sent",
    "Contract not signed",
    "Closed Lost",
    "Proposal Sent",
    "100% contract_signed",
    "",
]
PIPELINES = ["Sales Pipeline", " sales   PIPELINE ", "Whales Pipeline", "Partner Pipeline", ""]


def test_won_is_contract_signed_and_the_main_pipeline_is_the_sales_pipeline() -> None:
    assert WON_WORDS == ("contract signed",)
    assert [is_won_stage(label) for label in LABELS] == [
        True,
        True,
        True,
        True,
        False,
        False,
        False,
        False,
        False,
        False,
    ]
    assert is_won_stage(None) is False
    assert [is_main_pipeline(name) for name in PIPELINES] == [True, True, False, False, False]
    assert is_main_pipeline(None) is False
    assert words_of("  Sales \n Pipeline ") == SALES_PIPELINE
    assert frozenset({"sales pipeline", "whales pipeline"}) == SALES_PIPELINES


@pytest.mark.integration
async def test_the_sql_rule_and_the_python_rule_agree(session_factory: Any) -> None:
    async with session_factory() as db:
        for label in LABELS:
            in_sql = await db.scalar(select(won_stage_sql(literal(label))))
            assert bool(in_sql) is is_won_stage(label), label
            assert await db.scalar(select(words_sql(literal(label)))) == words_of(label), label
        for name in PIPELINES:
            in_sql = await db.scalar(select(words_sql(literal(name)) == SALES_PIPELINE))
            assert bool(in_sql) is is_main_pipeline(name), name
