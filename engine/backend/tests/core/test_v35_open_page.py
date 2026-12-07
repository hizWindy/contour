"""PLAN-V35 T1-3's backend side, choice 4: a project can have a page that needs no tick, like
Finance's "My claims", proved with a made-up project (the real ones come with their lanes).

- A Staff user with no ticks, and a Viewer, reach the open routes, to read and to send their own.
  A route behind a tick still refuses them, in the usual words.
- Nobody signed in gets 401, as on every route.
- `GET /auth/me` and the sign-in answer list the open project (`open_apps`), so the website can
  show its tab.
- A project that isn't open stays closed to someone with none of its ticks, whatever its routes
  say, and the backend won't start while an open project has a route with no guard of its own.

Made-up people only (Pat Sample).
"""

import uuid
from collections.abc import Sequence
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from core.api import app as app_module
from core.api.access import (
    AppAccessDep,
    SignedInDep,
    check_open_projects,
    guards_of,
    need,
    open_page,
)
from core.api.app import create_app
from core.api.guard import PUBLIC
from core.api.routes import api_route_dependants
from core.apps import AppSpec, load_apps
from core.auth import admin
from core.auth.models import User
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, me, sign_in

API = "/api/v1"
FINANCE = f"{API}/finance"
OPS = f"{API}/ops"


class Mine(BaseModel):
    who: uuid.UUID | None


def route(name: str) -> Any:
    """A route's function that says who asked. Each has its own name, as the contract needs."""

    def whose(auth: SignedInDep) -> Mine:
        return Mine(who=auth.user.id if auth is not None else None)

    whose.__name__ = name
    return whose


def finance_router() -> APIRouter:
    """A made-up Finance: two routes anyone signed in may call, and two behind the approve tick."""
    router = APIRouter()
    mine = route("finance_my_claims")
    router.get("/claims/mine", response_model=Mine, dependencies=[Depends(open_page())])(mine)
    send = route("finance_send_claim")
    router.post("/claims", response_model=Mine, dependencies=[Depends(open_page())])(send)
    router.get(
        "/claims/to-approve",
        response_model=Mine,
        dependencies=[Depends(need("finance.approve"))],
    )(route("finance_to_approve"))
    router.post(
        "/claims/approve",
        response_model=Mine,
        dependencies=[Depends(need("finance.approve", write=True))],
    )(route("finance_approve"))
    return router


def ops_router() -> APIRouter:
    """A made-up Ops with no open page: `open_page()` on a route opens nothing by itself."""
    router = APIRouter()
    router.get("/jobs", response_model=Mine, dependencies=[Depends(open_page())])(route("ops_jobs"))
    return router


def project(name: str, router: APIRouter, *, open_to_all: bool) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=router,
        check_rules=lambda: None,
        open_to_all=open_to_all,
    )


def with_projects(monkeypatch: pytest.MonkeyPatch, *made: AppSpec) -> None:
    """The backend's own projects, and these made-up ones in place of any of the same name."""

    def load(names: Sequence[str]) -> list[AppSpec]:
        taken = {spec.name for spec in made}
        return [*load_apps([name for name in names if name not in taken]), *made]

    monkeypatch.setattr(app_module, "load_apps", load)


@pytest.fixture
def world(session_factory: Any, monkeypatch: pytest.MonkeyPatch) -> World:
    with_projects(
        monkeypatch,
        project("finance", finance_router(), open_to_all=True),
        project("ops", ops_router(), open_to_all=False),
    )
    return build_world(session_factory)


async def a_person(
    world: World, login: str, *, role: str = "staff", features: Sequence[str] = ()
) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role=role,
            features=list(features),
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


# --- Who reaches what ------------------------------------------------------------------------


@pytest.mark.integration
@pytest.mark.parametrize("role", ["staff", "viewer"])
async def test_someone_with_no_ticks_reaches_the_open_routes_and_not_the_ticked_ones(
    world: World, role: str
) -> None:
    await make_platform_admin(world, name="Jo Sample")
    pat = await a_person(world, "pat", role=role)
    async with world.browser() as client:
        assert (await sign_in(client, login="pat")).status_code == 200
        signed = (await me(client)).json()
        assert signed["user"]["features"] == [] and signed["user"]["apps"] == []

        mine = await client.get(f"{FINANCE}/claims/mine")
        assert mine.status_code == 200, mine.text
        assert mine.json() == {"who": str(pat.id)}
        sent = await client.post(f"{FINANCE}/claims")  # their own claim: a Viewer too
        assert sent.status_code == 200, sent.text

        for method, path in (("GET", "/claims/to-approve"), ("POST", "/claims/approve")):
            refused = await client.request(method, f"{FINANCE}{path}")
            assert refused.status_code == 403, path
            body = refused.json()
            if role == "viewer" and method == "POST":
                assert body["code"] == "viewer_read_only"
                continue
            assert body["code"] == "feature_not_allowed"
            assert body["detail"] == (
                "You don't have access to Approve claims and mark them paid. "
                "Ask Jo Sample to turn it on."
            )
        # A route that doesn't exist in the open project is a 404, not a way in.
        assert (await client.get(f"{FINANCE}/claims/everyone")).status_code == 404


@pytest.mark.integration
async def test_the_tick_opens_the_ticked_routes_and_a_viewer_with_it_only_reads(
    world: World,
) -> None:
    await make_platform_admin(world)
    await a_person(world, "approver", features=["finance.approve"])
    await a_person(world, "looker", role="viewer", features=["finance.approve"])
    await a_person(world, "coder", features=["finance.card_coding"])  # Finance's other tick
    async with world.browser() as client:
        await sign_in(client, login="approver")
        assert (await client.get(f"{FINANCE}/claims/to-approve")).status_code == 200
        assert (await client.post(f"{FINANCE}/claims/approve")).status_code == 200
    async with world.browser() as client:
        await sign_in(client, login="looker")
        assert (await client.get(f"{FINANCE}/claims/to-approve")).status_code == 200
        wrote = await client.post(f"{FINANCE}/claims/approve")
        assert (wrote.status_code, wrote.json()["code"]) == (403, "viewer_read_only")
        assert (await client.post(f"{FINANCE}/claims")).status_code == 200  # their own claim
    async with world.browser() as client:
        await sign_in(client, login="coder")
        other = await client.get(f"{FINANCE}/claims/to-approve")
        assert (other.status_code, other.json()["code"]) == (403, "feature_not_allowed")
    async with world.browser() as client:
        await sign_in(client)  # the Platform admin has every tick
        assert (await client.post(f"{FINANCE}/claims/approve")).status_code == 200


@pytest.mark.integration
async def test_nobody_signed_in_reaches_no_route_of_an_open_project(world: World) -> None:
    async with world.browser() as client:
        for method, path in (
            ("GET", "/claims/mine"),
            ("POST", "/claims"),
            ("GET", "/claims/to-approve"),
            ("GET", "/claims/everyone"),  # an unknown path says no more than a known one
        ):
            refused = await client.request(method, f"{FINANCE}{path}")
            assert (refused.status_code, refused.json()["code"]) == (401, "auth_required"), path


@pytest.mark.integration
async def test_a_project_that_isnt_open_stays_closed_whatever_its_routes_say(
    world: World,
) -> None:
    await make_platform_admin(world, name="Jo Sample")
    await a_person(world, "pat")
    await a_person(world, "manager", features=["ops.jobs"])
    async with world.browser() as client:
        await sign_in(client, login="pat")
        refused = await client.get(f"{OPS}/jobs")
        assert refused.status_code == 403
        assert refused.json()["detail"] == (
            "You don't have access to Ops. Ask Jo Sample to turn it on."
        )
        # The projects that exist today are as closed as before to someone with no ticks.
        assert (await client.get(f"{API}/lead-finder/rules")).status_code == 403
        assert (await client.get(f"{API}/dashboards")).status_code == 403
        assert (await client.get(f"{API}/companies/assistant/today")).status_code == 403
    async with world.browser() as client:
        await sign_in(client, login="manager")
        assert (await client.get(f"{OPS}/jobs")).status_code == 200


@pytest.mark.integration
async def test_with_sign_in_off_the_open_project_answers_like_every_other(world: World) -> None:
    world.settings(auth_required=False)
    async with world.browser() as client:
        mine = await client.get(f"{FINANCE}/claims/mine")
        assert mine.status_code == 200 and mine.json() == {"who": None}
        assert (await client.post(f"{FINANCE}/claims/approve")).status_code == 200
        assert (await me(client)).json()["open_apps"] == ["finance"]


# --- What the website reads ---------------------------------------------------------------------


@pytest.mark.integration
async def test_me_and_the_sign_in_answer_list_the_open_project(world: World) -> None:
    await a_person(world, "pat")
    async with world.browser() as client:
        signed = await sign_in(client, login="pat")
        assert signed.status_code == 200
        assert signed.json()["open_apps"] == ["finance"]  # Ops has no open page
        body = (await me(client)).json()
        assert body["open_apps"] == ["finance"]
        # The person's own projects still come from their ticks alone.
        assert body["user"]["apps"] == [] and body["user"]["features"] == []


@pytest.mark.integration
async def test_the_backend_as_it_is_lists_only_finance_as_open(session_factory: Any) -> None:
    plain = build_world(session_factory)  # the backend as it is: Finance is the one open project
    assert [spec.name for spec in plain.app.state.apps if spec.open_to_all] == ["finance"]
    await make_platform_admin(plain)
    async with plain.browser() as client:
        assert (await sign_in(client)).json()["open_apps"] == ["finance"]
        assert (await me(client)).json()["open_apps"] == ["finance"]


@pytest.mark.integration
async def test_with_no_open_project_loaded_the_list_is_empty(
    session_factory: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A made-up Finance with no open page, in place of the real one.
    with_projects(monkeypatch, project("finance", ops_router(), open_to_all=False))
    plain = build_world(session_factory)
    assert not [spec for spec in plain.app.state.apps if spec.open_to_all]
    await make_platform_admin(plain)
    async with plain.browser() as client:
        assert (await sign_in(client)).json()["open_apps"] == []
        assert (await me(client)).json()["open_apps"] == []


@pytest.mark.integration
async def test_signing_in_still_works_when_a_project_says_nothing_about_it(world: World) -> None:
    """Some tests, and any later stand-in, load a project that is not a whole `AppSpec`."""
    await make_platform_admin(world)
    world.app.state.apps = [SimpleNamespace(jobs=()), *world.app.state.apps]
    async with world.browser() as client:
        signed = await sign_in(client)
        assert signed.status_code == 200, signed.text
        assert signed.json()["open_apps"] == ["finance"]
        assert (await me(client)).json()["open_apps"] == ["finance"]


# --- The start-up check --------------------------------------------------------------------------


def guards_by_route(app: Any, prefix: str) -> dict[tuple[str, str], list[tuple[Any, ...]]]:
    return {
        (method, path.removeprefix(prefix)): guards_of(dependant)
        for path, methods, dependant in api_route_dependants(app)
        if path.startswith(prefix)
        for method in methods
    }


def test_each_route_of_an_open_project_names_its_own_guard(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with_projects(monkeypatch, project("finance", finance_router(), open_to_all=True))
    app = create_app()  # starts: every route names a guard
    assert guards_by_route(app, FINANCE) == {
        ("GET", "/claims/mine"): [("open_app", "finance"), ("open",)],
        ("POST", "/claims"): [("open_app", "finance"), ("open",)],
        ("GET", "/claims/to-approve"): [
            ("open_app", "finance"),
            ("feature", ("finance.approve",), False),
        ],
        ("POST", "/claims/approve"): [
            ("open_app", "finance"),
            ("feature", ("finance.approve",), True),
        ],
    }
    # Every project that isn't open keeps its own guard at the router, as before.
    for name in (spec.name for spec in app.state.apps if not spec.open_to_all):
        prefix = next(spec.route_prefix for spec in app.state.apps if spec.name == name)
        found = {
            route: guards
            for route, guards in guards_by_route(app, f"{API}{prefix}").items()
            # A route a browser reaches with no session (PLAN-V35 T6-2) has no guard at all:
            # the guard's own list names each one.
            if (route[0], f"{API}{prefix}{route[1]}") not in PUBLIC
        }
        assert found and all(guards[0] == ("app", name) for guards in found.values()), name


def test_the_backend_wont_start_with_a_bare_route_in_an_open_project(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    router = finance_router()
    router.get("/claims/everyone", response_model=Mine)(route("finance_everyone"))  # no guard
    router.delete("/claims/{claim_id}", response_model=Mine)(route("finance_delete"))

    # Asking for the access helper is not a guard: it refuses nobody until `.check()` is called.
    def helper_only(auth: SignedInDep, access: AppAccessDep) -> Mine:
        return Mine(who=auth.user.id if auth is not None else None)

    helper_only.__name__ = "finance_helper_only"
    router.get("/claims/helper", response_model=Mine)(helper_only)
    with_projects(monkeypatch, project("finance", router, open_to_all=True))
    with pytest.raises(RuntimeError) as told:
        create_app()
    words = str(told.value)
    assert "GET /api/v1/finance/claims/everyone" in words
    assert "DELETE /api/v1/finance/claims/{claim_id}" in words
    assert "GET /api/v1/finance/claims/helper" in words
    assert "/claims/mine" not in words and "/claims/approve" not in words

    # The same routes in a project that isn't open are behind its ticks, so it starts.
    closed = finance_router()
    closed.get("/claims/everyone", response_model=Mine)(route("finance_everyone"))
    with_projects(monkeypatch, project("finance", closed, open_to_all=False))
    started = create_app()
    assert guards_by_route(started, FINANCE)[("GET", "/claims/everyone")] == [("app", "finance")]
    check_open_projects(started)  # nothing to refuse
