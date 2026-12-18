"""Without demo mode nothing of the demo's switches is there (PLAN-V39 T3-1 and T3-2).

On live: the Settings page lists no switch of the demo's, a save of one is refused as any name
that isn't a setting, no project is ever hidden (whatever a row in the database or the app
holds), `demo` is false in the health answer and in sign-in's, and the route behind Settings →
Demo answers 404 like a path no route has. The demo's side is in `tests/demo/test_projects.py`.
"""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from core.api.app import create_app
from core.config import DEMO_SWITCHES, get_settings
from core.prefs.models import Setting
from core.prefs.service import NO_SUCH_SETTING
from tests.core.auth_world import Factory, build_world, make_account, make_platform_admin, me
from tests.core.auth_world import sign_in as sign_in_as

API = "/api/v1"
DEMO = f"{API}/demo"
NO_ROUTE = f"{API}/demo-nothing-here"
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


async def test_without_demo_mode_the_settings_demo_route_answers_like_one_that_doesnt_exist(
    app: FastAPI, client: httpx.AsyncClient
) -> None:
    app.state.demo_night = object()  # even when something put the demo's night on the app
    answer, unknown = await client.get(DEMO), await client.get(NO_ROUTE)
    assert answer.status_code == unknown.status_code == 404
    assert what_it_says(answer) == what_it_says(unknown)
    assert what_it_says(answer)["title"] == "Not Found"


@pytest.mark.integration
async def test_without_demo_mode_there_is_no_switch_and_no_project_is_ever_hidden(
    session_factory: Factory,
) -> None:
    world = build_world(session_factory)
    await make_platform_admin(world)
    await make_account(world, email="jo@example.test", username="josample", name="Jo Sample")
    loaded = [spec.name for spec in world.app.state.apps]
    # A row someone left in the database, and a set an app might hold: neither hides anything.
    async with session_factory() as db:
        db.add(Setting(key="demo_show_ops", value=False))
        await db.commit()
    world.app.state.demo_hidden = frozenset({"ops", "companies", "assistant", "finance"})

    async with world.browser() as browser:
        health = (await browser.get(f"{API}/health")).json()
        assert health["demo"] is False and health["apps"] == loaded

        login = await sign_in_as(browser)
        assert login.status_code == 200
        assert (login.json()["demo"], login.json()["hidden_projects"]) == (False, [])
        mine = (await me(browser)).json()
        assert (mine["demo"], mine["hidden_projects"]) == (False, [])
        assert mine["open_apps"] == [
            spec.name for spec in world.app.state.apps if getattr(spec, "open_to_all", False)
        ]

        # The Settings page: no switch of the demo's, and a save of one is refused as any
        # name that isn't a setting.
        listed = (await browser.get(f"{API}/settings")).json()
        keys = [field["key"] for field in listed["fields"]]
        assert not set(keys) & set(DEMO_SWITCHES)
        assert not [key for key in keys if key.startswith("demo_show")]
        for name in ("demo_show_ops", "no_such_thing"):
            saved = await browser.patch(f"{API}/settings", json={"values": {name: False}})
            assert saved.status_code == 422, name
            assert saved.json()["errors"] == [
                {"field": f"body.values.{name}", "message": NO_SUCH_SETTING}
            ]
            back = await browser.delete(f"{API}/settings/{name}")
            assert (back.status_code, back.json()["code"]) == (404, "setting_not_found")

        # Every project's routes answer as they always did.
        for path in ("/ops/jobs", "/finance/claims", "/companies", "/companies/weekly-reports"):
            assert (await browser.get(f"{API}{path}")).status_code == 200, path
        assert len((await browser.get(f"{API}/data/tables")).json()) > 0

        answer, unknown = await browser.get(DEMO), await browser.get(NO_ROUTE)
        assert answer.status_code == unknown.status_code == 404
        assert what_it_says(answer) == what_it_says(unknown)

    async with world.browser() as jo:  # an Admin: every project's tab, as before
        assert (await sign_in_as(jo, login="josample")).status_code == 200
        assert (await me(jo)).json()["hidden_projects"] == []
        assert (await jo.get(f"{API}/ops/jobs")).status_code == 200
