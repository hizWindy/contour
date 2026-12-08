"""The company claims the run engine keeps (PLAN-V36 T1-2, choice 2), on their own: no database.

A claim is taken with no await, so two runs can't both take one company; it ends once, with the
lead its research made or none; and a run that waits for it can be stopped without touching it.
"""

import asyncio
import uuid

from core.runs.claims import CompanyClaims

FIRST, SECOND = uuid.UUID(int=1), uuid.UUID(int=2)
LEAD = uuid.UUID(int=10)


async def test_the_first_run_takes_the_claim_and_a_second_waits_for_its_lead() -> None:
    claims = CompanyClaims()
    mine, took = claims.take("domain:northwind.com.au", FIRST)
    held, second_took = claims.take("domain:northwind.com.au", SECOND)
    assert (took, second_took) == (True, False)
    assert held is mine and claims.holder("domain:northwind.com.au") == FIRST

    waiting = asyncio.create_task(held.ended())
    await asyncio.sleep(0)
    assert not waiting.done()
    claims.end(mine, LEAD)
    assert await waiting == LEAD
    assert claims.holder("domain:northwind.com.au") is None and len(claims) == 0


async def test_a_claim_that_made_no_lead_frees_the_company_for_the_next_run() -> None:
    claims = CompanyClaims()
    mine, _ = claims.take("name:northwind|perth", FIRST)
    claims.end(mine, None)  # its research failed or stopped
    assert await mine.ended() is None
    again, took = claims.take("name:northwind|perth", SECOND)
    assert took and again is not mine and again.run_id == SECOND


async def test_a_claim_ends_once_and_a_run_holds_its_own_claim_once() -> None:
    claims = CompanyClaims()
    mine, _ = claims.take("name:northwind|perth", FIRST)
    same, took = claims.take("name:northwind|perth", FIRST)
    assert (same, took) == (mine, False)  # the same company twice in one run: no new claim
    claims.end(mine, LEAD)
    claims.end(mine, None)  # a second end changes nothing
    assert mine.lead_id == LEAD and mine.over


async def test_a_run_stopped_while_it_waits_leaves_the_claim_alone() -> None:
    claims = CompanyClaims()
    mine, _ = claims.take("name:northwind|perth", FIRST)
    waiting = asyncio.create_task(mine.ended())
    await asyncio.sleep(0)
    waiting.cancel()
    await asyncio.gather(waiting, return_exceptions=True)
    assert not mine.over and claims.holder("name:northwind|perth") == FIRST
