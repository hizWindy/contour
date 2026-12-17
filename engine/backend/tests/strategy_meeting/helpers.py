"""What the Strategy meeting's API tests share: people, a signed-in browser and rows. Every name
and address is made up."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx

from core.auth import admin
from core.auth.models import User
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from tests.core.auth_world import FAST, GOOD, World, sign_in

API = "/api/v1/strategy-meeting"
JOIN = "strategy_meeting.join"
RUN = "strategy_meeting.run"
OURS = "contourinteriors.com.au"  # the setting's own default: Contour's address


async def person(
    world: World,
    login: str,
    features: list[str],
    *,
    role: str = "staff",
    owner: str | None = None,
    domain: str = OURS,
    name: str | None = None,
) -> User:
    """An account signing in as `login` (3 letters or more), at `login@domain`."""
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@{domain}",
            username=login,
            name=name or f"{login.split('.')[0].title()} Sample",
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
    return HubSpotCompany(hubspot_id=hubspot_id, name=name, source="api", **values)


def deal(deal_id: str, company_id: str, name: str, **values: Any) -> HubSpotDeal:
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id=company_id,
        name=name,
        pipeline="Whales Pipeline",
        stage="Qualified Deal",
        source="api",
        **values,
    )
