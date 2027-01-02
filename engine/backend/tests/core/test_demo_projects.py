"""The demo site's switches and "the projects shown now", with no database (PLAN-V39 T3-1).

What these show:

- the eight switches are settings only on the demo site: on live each reads as on, whatever the
  server holds, the Settings page doesn't list one and a save of one is refused as any unknown
  name is;
- one helper answers which projects are shown, by what the app holds, and on live it answers
  "all of them" whatever the app holds;
- where two projects of the menu share a backend project (Companies and the Assistant), the
  route's path says whose it is, and each route under it has one owner;
- a link into a hidden project's pages is told apart, for the lists one project fills with
  another's;
- the access check answers a hidden project as a project this backend doesn't run;
- the switches are in the menu's order, the website's own.

The same on a database, with the demo's samples, is in `tests/demo/test_projects.py`.
"""

import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import HTTPException

from core import demo
from core.api.access import AppAccess, not_here
from core.api.app import API_PREFIX, create_app
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.config import (
    DEMO_SWITCHES,
    EDITABLE_KEYS,
    Settings,
    editable_keys,
    get_settings,
)
from core.prefs import service

EVERY = ("lead_finder", "companies", "strategy_meeting", "dashboards", "finance", "ops", "calendar")
FRONTEND = Path(__file__).resolve().parents[3] / "frontend" / "src"


def an_app(*hidden: str, apps: tuple[str, ...] = EVERY) -> Any:
    """What the helper reads of an app: its loaded projects, and the hidden ones it holds."""
    state = SimpleNamespace(
        apps=[SimpleNamespace(name=name) for name in apps], demo_hidden=frozenset(hidden)
    )
    return SimpleNamespace(state=state)


def signed_in(role: str, features: list[str]) -> AuthContext:
    person = User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=features,
        password_hash="$argon2id$not-a-real-hash",
    )
    return AuthContext(user=person, session=UserSession(user_id=person.id))


@pytest.fixture
def on_the_demo(server_env: Callable[..., None]) -> None:
    server_env(DEMO_MODE="true")


# --- The switches -------------------------------------------------------------------------------


def test_there_is_one_switch_for_each_project_in_the_menus_order() -> None:
    assert [project.id for project in demo.PROJECTS] == [
        "dashboards",
        "companies",
        "assistant",
        "strategy_meeting",
        "calendar",
        "lead_finder",
        "ops",
        "finance",
    ]
    assert tuple(demo.switch_of(project.id) for project in demo.PROJECTS) == DEMO_SWITCHES
    for project in demo.PROJECTS:
        field = Settings.model_fields[demo.switch_of(project.id)]
        assert field.default is True  # every project shows until someone hides it
        label, words = service.TEXT[demo.switch_of(project.id)]
        assert label == project.label
        assert words.startswith(f"Show {project.label} in the demo.")
    # Research and Deals have no switch of their own: they go with Companies, and it says so.
    assert "Research and Deals go with it." in service.TEXT["demo_show_companies"][1]
    # Admin, Home and Settings are no projects: nothing can hide them.
    assert not {"admin", "home", "settings"} & {project.id for project in demo.PROJECTS}


def test_the_menus_order_is_the_websites_own() -> None:
    """The switches are listed as the website's menu lists its projects (`MODULES`)."""
    modules = FRONTEND / "modules.ts"
    if not modules.is_file():
        pytest.skip("the website's folder isn't on this computer")
    text = modules.read_text(encoding="utf-8")
    listed = re.search(r"export const MODULES[^=]*=\s*\[(.*?)\]", text, re.DOTALL)
    assert listed is not None
    ids = []
    for name in re.findall(r"\b[A-Z_]+\b", listed.group(1)):
        found = re.search(
            rf"import \{{[^}}]*\b{name}\b[^}}]*\}} from '@/(apps/[\w-]+/module)'", text
        )
        assert found is not None, name
        module = (FRONTEND / f"{found.group(1)}.tsx").read_text(encoding="utf-8")
        own = re.search(r"^  id: '([\w-]+)',$", module, re.MULTILINE)
        assert own is not None, name
        ids.append(own.group(1).replace("-", "_"))
    # Research and Deals are tabs of their own on the website, and go with Companies here.
    assert [one for one in ids if one not in ("research", "deals")] == [
        project.id for project in demo.PROJECTS
    ]


def test_on_live_no_switch_is_a_setting_and_each_reads_as_on(
    server_env: Callable[..., None],
) -> None:
    server_env(DEMO_SHOW_OPS="false", DEMO_SHOW_COMPANIES="false")
    live = get_settings()
    assert live.demo_mode is False
    assert all(getattr(live, switch) is True for switch in DEMO_SWITCHES)
    assert demo.hidden_in(live) == frozenset()
    assert editable_keys(live) == EDITABLE_KEYS
    assert not set(DEMO_SWITCHES) & set(EDITABLE_KEYS)
    # A row someone left in the database changes nothing either.
    resolved = service.resolve_settings(live, {"demo_show_ops": False}).settings
    assert resolved.demo_show_ops is True and demo.hidden_in(resolved) == frozenset()
    # And a save of one is refused as any name that isn't a setting.
    parsed, errors = service._parse_patch({"demo_show_ops": False, "no_such_thing": 1}, live)
    assert parsed == {}
    assert [(error.field, error.message) for error in errors] == [
        ("body.values.demo_show_ops", service.NO_SUCH_SETTING),
        ("body.values.no_such_thing", service.NO_SUCH_SETTING),
    ]


def test_on_the_demo_the_switches_are_settings_the_page_saves(on_the_demo: None) -> None:
    base = get_settings()
    keys = editable_keys(base)
    assert keys[: len(EDITABLE_KEYS)] == EDITABLE_KEYS  # live's settings first, as on live
    assert tuple(keys[len(EDITABLE_KEYS) :]) == DEMO_SWITCHES
    parsed, errors = service._parse_patch({"demo_show_ops": False}, base)
    assert (parsed, errors) == ({"demo_show_ops": False}, [])
    _, errors = service._parse_patch({"demo_show_ops": "no"}, base)  # a yes or a no, exactly
    assert [error.field for error in errors] == ["body.values.demo_show_ops"]
    rows = {"demo_show_ops": False, "demo_show_assistant": False}
    assert demo.hidden_in(service.resolve_settings(base, rows).settings) == {"ops", "assistant"}
    assert demo.hidden_in(base) == frozenset()


# --- The helper ---------------------------------------------------------------------------------


def test_the_app_remembers_what_is_hidden_only_on_the_demo(on_the_demo: None) -> None:
    app = an_app()
    saved = service.resolve_settings(get_settings(), {"demo_show_ops": False}).settings
    assert demo.remember_hidden(app, saved) == {"ops"}
    assert demo.hidden_now(app) == {"ops"}
    assert demo.hidden_list(an_app("finance", "dashboards", "ops")) == [
        "dashboards",
        "ops",
        "finance",
    ]  # the menu's order
    assert demo.shows(app, "ops") is False and demo.shows(app, "finance") is True
    assert [spec.name for spec in demo.shown_apps(app)] == [name for name in EVERY if name != "ops"]
    back = service.resolve_settings(get_settings(), {"demo_show_ops": True}).settings
    assert demo.remember_hidden(app, back) == frozenset()
    assert demo.shown_apps(app) is app.state.apps  # nothing hidden: the app's own list


def test_on_live_nothing_is_ever_hidden_whatever_the_app_holds() -> None:
    app = an_app("ops", "companies", "assistant")
    assert get_settings().demo_mode is False
    assert demo.hidden_now(app) == frozenset()
    assert demo.hidden_list(app) == []
    assert demo.shown_apps(app) is app.state.apps
    assert demo.shows(app, "ops") is True
    assert demo.app_hidden(app, "companies") is False
    assert demo.route_hidden(app, "companies", "/assistant/today") is False
    assert demo.link_hidden(app, "/ops/jobs") is False
    kept = an_app()
    demo.remember_hidden(kept, get_settings())
    assert kept.state.demo_hidden == frozenset()  # and live's start writes nothing new


def test_a_backend_project_is_hidden_when_every_menu_project_it_holds_is(
    on_the_demo: None,
) -> None:
    assert demo.app_hidden(an_app("ops"), "ops") is True
    assert demo.app_hidden(an_app("ops"), "finance") is False
    # Companies holds two of the menu's projects: it stays loaded while either shows.
    assert demo.app_hidden(an_app("companies"), "companies") is False
    assert demo.app_hidden(an_app("assistant"), "companies") is False
    assert demo.app_hidden(an_app("companies", "assistant"), "companies") is True
    assert [spec.name for spec in demo.shown_apps(an_app("assistant"))] == list(EVERY)
    both = demo.shown_apps(an_app("companies", "assistant", "calendar"))
    assert [spec.name for spec in both] == [
        "lead_finder",
        "strategy_meeting",
        "dashboards",
        "finance",
        "ops",
    ]
    assert demo.app_hidden(an_app("ops"), "a_project_with_no_switch") is False


ASSISTANTS: tuple[str, ...] = (
    "/assistant",
    "/assistant/today",
    "/assistant/voice/session",
    "/meetings",
    "/meetings/12/transcript",
    "/call-notes",
    "/call-notes/confirm",
    "/weekly-reports",
)
COMPANIES: tuple[str, ...] = (
    "",
    "/",
    "/990001",
    "/facets",
    "/accounts",
    "/deals/5/review",
    "/research/reports",
    "/preps",
    "/script-style",
    "/script-edits",
    "/meetings-of-another-kind",
)
SHARED: tuple[str, ...] = ("/search", "/team")


def test_a_routes_path_says_whose_it_is_where_two_share_a_backend_project(
    on_the_demo: None,
) -> None:
    def hidden(app: Any, paths: tuple[str, ...]) -> set[bool]:
        return {demo.route_hidden(app, "companies", path) for path in paths}

    no_assistant = an_app("assistant")
    assert hidden(no_assistant, ASSISTANTS) == {True}
    assert hidden(no_assistant, COMPANIES) == {False}
    assert hidden(no_assistant, SHARED) == {False}
    no_companies = an_app("companies")
    assert hidden(no_companies, ASSISTANTS) == {False}
    assert hidden(no_companies, COMPANIES) == {True}
    assert hidden(no_companies, SHARED) == {False}  # a call log still finds its company
    neither = an_app("companies", "assistant")
    assert hidden(neither, ASSISTANTS + COMPANIES + SHARED) == {True}
    assert hidden(an_app("ops"), ASSISTANTS + COMPANIES + SHARED) == {False}
    # A project with a backend project of its own: every route, whatever the path.
    assert demo.route_hidden(an_app("ops"), "ops", "/jobs") is True
    assert demo.route_hidden(an_app("ops"), "finance", "/claims") is False


# Each first part of a path under /api/v1/companies, and the menu project it belongs to. A new
# route there gets an owner on purpose: add its first part here, and to `PROJECTS` when it is the
# Assistant's.
COMPANIES_ROUTES = {
    "": "companies",
    "{key}": "companies",
    "facets": "companies",
    "accounts": "companies",
    "deals": "companies",
    "research": "companies",
    "preps": "companies",
    "script-style": "companies",
    "script-edits": "companies",
    "assistant": "assistant",
    "meetings": "assistant",
    "call-notes": "assistant",
    "weekly-reports": "assistant",
    "try-again": "assistant",
    "call-tips": "assistant",
    "day-plan": "assistant",
    "promises": "assistant",
    "week-summary": "assistant",
    "search": "both",
    "team": "both",
}


def test_every_companies_route_has_one_owner(server_env: Callable[..., None]) -> None:
    start = f"{API_PREFIX}/companies"
    paths = [
        path for path in create_app().openapi()["paths"] if (path + "/").startswith(start + "/")
    ]
    assert len(paths) > 60
    assert {path[len(start) :].strip("/").split("/")[0] for path in paths} == set(COMPANIES_ROUTES)
    server_env(DEMO_MODE="true")
    for first, owner in COMPANIES_ROUTES.items():
        path = f"/{first}" if first else ""
        assert demo.route_hidden(an_app("assistant"), "companies", path) is (owner == "assistant")
        assert demo.route_hidden(an_app("companies"), "companies", path) is (owner == "companies")


@dataclass(frozen=True)
class Item:
    link: str | None


def test_a_link_into_a_hidden_projects_pages_is_told_apart(on_the_demo: None) -> None:
    no_assistant = an_app("assistant")
    assert demo.link_hidden(no_assistant, "/assistant/weekly-report") is True
    assert demo.link_hidden(no_assistant, "/assistant?week=3#top") is True
    assert demo.link_hidden(no_assistant, "/assistants") is False  # another page's name
    assert demo.link_hidden(no_assistant, "/companies/990001") is False
    assert demo.link_hidden(no_assistant, None) is False
    no_companies = an_app("companies")
    for link in ("/companies/990001", "/deals/501", "/research/7", "/deals?sort=rating"):
        assert demo.link_hidden(no_companies, link) is True
    assert demo.link_hidden(no_companies, "/assistant/call-logs") is False
    no_leads = an_app("lead_finder")
    for link in ("/runs/5", "/results?result=pass", "/leads/9", "/start", "/rules", "/test-set"):
        assert demo.link_hidden(no_leads, link) is True
    assert demo.link_hidden(an_app("dashboards"), "/reporting/bd?scope=me") is True
    assert demo.link_hidden(an_app("strategy_meeting"), "/strategy-meeting/updates") is True
    # Admin, Home and Settings are never hidden, whatever is off.
    everything = an_app(*(project.id for project in demo.PROJECTS))
    for link in ("/", "/admin/people", "/admin/settings", "/settings", "/admin/schedules"):
        assert demo.link_hidden(everything, link) is False

    items = [Item("/ops/jobs?job=1"), Item("/finance/claims"), Item(None)]
    assert demo.shown_links(an_app("ops"), items) == items[1:]
    assert demo.shown_links(an_app(), items) is items  # nothing hidden: the same list


def test_every_project_names_the_pages_the_website_gives_it() -> None:
    """Each start of a page is one project's only, so a link has one owner."""
    starts = [start for project in demo.PROJECTS for start in project.pages]
    assert len(starts) == len(set(starts))
    assert all(project.pages for project in demo.PROJECTS)
    assert all(start.startswith("/") and not start.endswith("/") for start in starts)


# --- The access check ---------------------------------------------------------------------------


def test_a_hidden_project_answers_as_one_this_backend_doesnt_run() -> None:
    refusal = not_here()
    assert isinstance(refusal, HTTPException)
    assert (refusal.status_code, refusal.detail) == (404, "Not Found")
    for person in (None, signed_in("platform_admin", []), signed_in("staff", ["ops.jobs"])):
        access = AppAccess(auth=person, every=("finance",), hidden=frozenset({"ops"}))
        with pytest.raises(HTTPException) as told:
            access.check("ops")
        assert told.value.status_code == 404
        with pytest.raises(HTTPException):
            access.check_feature("ops.jobs")
    # A project that shows is checked as on live, for the Platform admin too.
    admin = AppAccess(
        auth=signed_in("platform_admin", []), every=("finance",), hidden=frozenset({"ops"})
    )
    admin.check("finance")
    assert admin.open is False  # each run's own project is looked at while one is hidden
    assert admin.allowed() == ["finance"]
    live = AppAccess(auth=signed_in("platform_admin", []), every=("finance", "ops"))
    assert live.open is True and live.allowed() is None  # as before, with nothing hidden


def test_what_a_feature_with_no_stand_in_says(server_env: Callable[..., None]) -> None:
    assert demo.no_stand_in("Ask an admin.", "Not in the demo.") == "Ask an admin."
    server_env(DEMO_MODE="true")
    assert demo.no_stand_in("Ask an admin.", "Not in the demo.") == "Not in the demo."
