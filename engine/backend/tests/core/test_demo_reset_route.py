"""`POST /api/v1/demo/reset` on a backend that isn't the demo site (PLAN-V39 T2-3).

The route is in core, and the reset it calls is the demo's own code, which live's image leaves
out. So on live the route answers 404, like a path no route has: with sign-in off, with a
session, and even when something put a reset on the app. Without a session it answers 401, as
every path does. The demo's side is in `tests/demo/test_reset.py`.
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from core.api.app import create_app
from core.config import get_settings
from core.demo import DemoResetDone
from tests.core.auth_world import Factory, build_world, make_account, make_platform_admin, sign_in

RESET = "/api/v1/demo/reset"
NO_ROUTE = "/api/v1/demo/nothing-here"
SAME = ("type", "title", "status", "detail", "code")


def what_it_says(answer: httpx.Response) -> dict[str, Any]:
    body = answer.json()
    return {key: body.get(key) for key in SAME}


@pytest.fixture
def app() -> FastAPI:
    assert get_settings().demo_mode is False
    return create_app()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as browser:
        yield browser


async def test_without_demo_mode_the_route_answers_like_one_that_doesnt_exist(
    client: httpx.AsyncClient,
) -> None:
    answer = await client.post(RESET)
    unknown = await client.post(NO_ROUTE)

    assert answer.status_code == unknown.status_code == 404
    assert answer.headers["content-type"].startswith("application/problem+json")
    assert what_it_says(answer) == what_it_says(unknown)
    assert what_it_says(answer)["title"] == "Not Found"


async def test_without_demo_mode_a_reset_on_the_app_is_never_called(
    app: FastAPI, client: httpx.AsyncClient
) -> None:
    called = 0

    async def a_reset() -> DemoResetDone:
        nonlocal called
        called += 1
        return DemoResetDone(finished_at=datetime.now(UTC), groups=14)

    app.state.demo_reset = a_reset

    assert (await client.post(RESET)).status_code == 404
    assert called == 0


@pytest.mark.integration
async def test_with_sign_in_on_it_answers_401_without_a_session_and_404_with_one(
    session_factory: Factory,
) -> None:
    world = build_world(session_factory)
    await make_platform_admin(world)
    await make_account(world, email="jo@example.test", username="josample", name="Jo Sample")

    async with world.browser() as nobody:
        unsigned, unknown = await nobody.post(RESET), await nobody.post(NO_ROUTE)
        assert unsigned.status_code == unknown.status_code == 401
        assert what_it_says(unsigned) == what_it_says(unknown)

    for login in ("alkhair", "josample"):  # the Platform admin, and an Admin
        async with world.browser() as browser:
            assert (await sign_in(browser, login=login)).status_code == 200
            answer, unknown = await browser.post(RESET), await browser.post(NO_ROUTE)
            assert answer.status_code == unknown.status_code == 404, login
            assert what_it_says(answer) == what_it_says(unknown)
