"""What Ops' API tests share: people, a signed-in browser and rows. Every name is made up."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx

from core.auth import admin
from core.auth.models import User
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from tests.core.auth_world import FAST, GOOD, World, sign_in

API = "/api/v1/ops"
BOSS = "Al-khair Pama"  # the Platform admin a refusal names


async def person(
    world: World,
    login: str,
    features: list[str],
    *,
    role: str = "staff",
    owner: str | None = None,
) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role=role,
            features=features,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
            hubspot_owner_id=owner,
        )


@asynccontextmanager
async def as_person(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login)).status_code == 200
        yield browser


async def add(world: World, *rows: object) -> None:
    async with world.factory() as db:
        db.add_all(rows)
        await db.commit()


def company(hubspot_id: str, name: str, **values: Any) -> HubSpotCompany:
    """A company in our HubSpot copy."""
    return HubSpotCompany(hubspot_id=hubspot_id, name=name, source="api", **values)


def deal(
    deal_id: str,
    company_id: str,
    name: str,
    *,
    pipeline: str | None = "Sales Pipeline",
    stage: str | None = "Ordered - Contract Signed",
    **values: Any,
) -> HubSpotDeal:
    """A deal in our HubSpot copy: a won Sales Pipeline deal unless said otherwise."""
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id=company_id,
        name=name,
        pipeline=pipeline,
        stage=stage,
        source="api",
        **values,
    )
