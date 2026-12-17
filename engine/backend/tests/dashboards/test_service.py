"""PLAN-V30 T3-1: which modules each person sees, Overview first, the module that opens first, Just
me, the module checks, and the 5-minute memory. PLAN-V31 T3-2: each module's headline on the
list. Fast: no database (the routes are in test_api.py).

`stand_in` makes a module whose answer is fixed, so these tests count nothing; the Overview's own
gathering is in test_overview.py.
"""

import asyncio
import uuid
from datetime import timedelta
from typing import Any

import pytest

from apps.dashboards import bd, sales, service
from apps.dashboards.cache import DashboardCache
from apps.dashboards.facts import team_who, whole_team
from apps.dashboards.modules import BD, MODULES, BuildContext, ModuleSpec, check_modules, ordered
from apps.dashboards.schemas import AnswerOut, DashboardOut, ModuleKey
from core.api.access import AppAccess
from core.api.errors import Problem
from core.auth.features import DASHBOARD_FEATURES, OPT_IN_FEATURES, default_features
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.config import Settings
from tests.dashboards.samples import NOW, settings
from tests.dashboards.test_bd import PIPELINE
from tests.dashboards.test_sales import SALES


def stand_in(key: ModuleKey, *, scopes: Any = ("team", "me")) -> ModuleSpec:
    async def build(context: BuildContext) -> DashboardOut:
        return dashboard(key)

    return ModuleSpec(
        key=key,
        title=key.title(),
        question="A question?",
        feature=f"dashboards.{key}",  # type: ignore[arg-type]
        scopes=scopes,
        settings_used=(),
        build=build,
    )


def dashboard(key: ModuleKey = "bd") -> DashboardOut:
    return DashboardOut(
        key=key,
        title="BD pipeline",
        question="A question?",
        scope="team",
        scopes=["team", "me"],
        answer=AnswerOut(verdict=None, line="Nothing yet."),
        status=None,
        status_word=None,
        amber=0,
        kpis=[],
        charts=[],
        do_next=[],
        notices=[],
        counted_at=NOW,
    )


ALL_THREE = (stand_in("sales"), BD, stand_in("overview"))


def person(role: str, features: list[str], **more: Any) -> AuthContext:
    user = User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=features,
        password_hash="$argon2id$not-a-real-hash",
        no_hubspot_user=False,
        **more,
    )
    return AuthContext(user=user, session=UserSession(user_id=user.id))


def access(auth: AuthContext | None) -> AppAccess:
    return AppAccess(auth=auth, every=("dashboards",), platform_admin_name="Jo Sample")


def keys(modules: list[ModuleSpec]) -> list[str]:
    return [module.key for module in modules]


# --- Which modules, in which order ----------------------------------------------------------------


def test_each_tick_shows_only_its_own_module() -> None:
    built = {module.key for module in ALL_THREE}
    for feature in DASHBOARD_FEATURES:
        key = feature.removeprefix("dashboards.")
        # PLAN-V35 T1-1: Claims, Card coding and Ops have their ticks before their modules are
        # built, and a tick whose module isn't built opens nothing. PLAN-V38 T1-1 adds the
        # Strategy meeting's report tick the same way: its module comes in Part 6.
        expected = [key] if key in built else []
        assert keys(service.visible(person("staff", [feature]), ALL_THREE)) == expected
    assert built == {"overview", "bd", "sales"}
    assert len(DASHBOARD_FEATURES) == 7


def test_a_person_with_no_dashboards_tick_sees_no_module() -> None:
    staff = person("staff", default_features("staff"))
    assert service.visible(staff, ALL_THREE) == []
    assert service.visible(person("viewer", default_features("viewer")), ALL_THREE) == []


def test_overview_comes_first_then_bd_then_sales() -> None:
    both = person("staff", ["dashboards.sales", "dashboards.overview"])
    assert keys(service.visible(both, ALL_THREE)) == ["overview", "sales"]
    assert keys(service.visible(person("admin", []), ALL_THREE)) == ["overview", "bd", "sales"]
    assert keys(ordered(ALL_THREE)) == ["overview", "bd", "sales"]
    assert keys(service.visible(None, ALL_THREE)) == ["overview", "bd", "sales"]  # sign-in off


def test_the_built_modules_are_overview_bd_sales_claims_card_coding_ops_and_strategy() -> None:
    every = ["overview", "bd", "sales", "claims", "card_coding", "ops", "strategy"]
    assert keys(ordered(MODULES)) == every
    assert keys(service.visible(person("admin", []))) == every
    seller = person("staff", ["dashboards.overview", "dashboards.sales"])
    assert keys(service.visible(seller)) == ["overview", "sales"]
    payer = person("staff", ["dashboards.claims"])  # PLAN-V35 T2-5: its own tick
    assert keys(service.visible(payer)) == ["claims"]
    coder = person("staff", ["dashboards.card_coding"])  # PLAN-V35 T3-5: its own tick
    assert keys(service.visible(coder)) == ["card_coding"]
    chair = person("staff", ["dashboards.strategy"])  # PLAN-V38 T7-1: its own tick
    assert keys(service.visible(chair)) == ["strategy"]
    assert [module.gathers for module in ordered(MODULES)] == [True, *[False] * 6]
    # Claims, Card coding, Ops and the Strategy meeting are whole team only (PLAN-V35 T2-5, T3-5,
    # T4-4, PLAN-V38 T7-1): the Overview gathers them for Whole team, not Just me.
    overview = ordered(MODULES)[0]
    team = keys(service.gathered_by(overview, every, "team", MODULES))
    assert team == ["bd", "sales", "claims", "card_coding", "ops", "strategy"]
    assert keys(service.gathered_by(overview, every, "me", MODULES)) == ["bd", "sales"]


def test_the_dashboards_ticks_are_opt_in() -> None:
    assert set(DASHBOARD_FEATURES) <= set(OPT_IN_FEATURES)
    for role in ("staff", "viewer"):
        assert not set(DASHBOARD_FEATURES) & set(default_features(role))
    assert set(DASHBOARD_FEATURES) <= set(default_features("admin"))


# --- The module that opens first ---------------------------------------------------------------


def test_the_star_opens_first_while_it_is_shown_else_the_first_module() -> None:
    shown = ordered(ALL_THREE)
    assert service.opens_of(shown, "sales") == "sales"
    assert service.opens_of(shown, None) == "overview"
    assert service.opens_of(shown[1:], "overview") == "bd"  # a star taken away: the first
    assert service.opens_of([], "bd") is None


# --- Just me --------------------------------------------------------------------------------------


def test_just_me_needs_a_hubspot_user_and_says_why_not() -> None:
    linked = access(person("staff", ["dashboards.bd"], hubspot_owner_id="o1"))
    assert service.just_me_note(linked) is None
    assert service.owner_for("me", linked) == "o1"
    assert service.owner_for("team", linked) is None
    unlinked = access(person("staff", ["dashboards.bd"]))
    assert service.just_me_note(unlinked) == (
        "Your account isn't linked to a HubSpot user yet, so Just me can't pick out your "
        "numbers. Ask Jo Sample to link it in People. Whole team still shows."
    )
    with pytest.raises(Problem) as refused:
        service.owner_for("me", unlinked)
    assert (refused.value.status, refused.value.code) == (409, "no_hubspot_link")
    marked = access(person("staff", ["dashboards.bd"]))
    assert marked.auth is not None
    marked.auth.user.no_hubspot_user = True
    assert service.just_me_note(marked) == service.NO_HUBSPOT_USER_WORDS
    assert service.just_me_note(access(None)) == service.NO_ACCOUNT_WORDS
    with pytest.raises(Problem):
        service.owner_for("me", access(None))


# --- The checks at start-up ----------------------------------------------------------------------


def test_the_modules_are_checked_when_the_backend_starts() -> None:
    check_modules()
    check_modules(ALL_THREE)
    with pytest.raises(RuntimeError, match="share a key"):
        check_modules((BD, BD))
    wrong = ModuleSpec(**{**BD.__dict__, "feature": "companies.deals"})
    with pytest.raises(RuntimeError, match="Dashboards tick"):
        check_modules((wrong,))
    unknown = ModuleSpec(**{**BD.__dict__, "settings_used": ("no_such_setting",)})
    with pytest.raises(RuntimeError, match="unknown settings"):
        check_modules((unknown,))


# --- The 5-minute memory ------------------------------------------------------------------------


async def test_a_dashboard_is_counted_once_in_5_minutes() -> None:
    cache = DashboardCache()
    made: list[int] = []

    async def build() -> DashboardOut:
        made.append(1)
        await asyncio.sleep(0)
        return dashboard()

    first, second = await asyncio.gather(
        cache.get(("bd", "team"), NOW, build), cache.get(("bd", "team"), NOW, build)
    )
    assert first is second and len(made) == 1  # two asks at once count once
    await cache.get(("bd", "team"), NOW + timedelta(minutes=4, seconds=59), build)
    assert len(made) == 1
    await cache.get(("bd", "me", "o1"), NOW, build)  # another key counts on its own
    assert len(made) == 2
    await cache.get(("bd", "team"), NOW + timedelta(minutes=5), build)
    assert len(made) == 3 and cache.builds == 3


async def test_the_memory_keeps_the_newest_answers_only() -> None:
    cache = DashboardCache(size=2)

    async def build() -> DashboardOut:
        return dashboard()

    for minute in range(3):
        await cache.get(("bd", minute), NOW + timedelta(seconds=minute), build)
    assert cache.builds == 3
    await cache.get(("bd", 0), NOW + timedelta(seconds=3), build)  # the oldest was dropped
    assert cache.builds == 4


# --- Every route has its access guard ----------------------------------------------------------


def test_every_dashboards_route_has_its_access_guard() -> None:
    """The project's guard (at least one Dashboards tick) on all three, and the person's own
    access, checked inside: each module's tick, and the star's (`app_access`, a write guard that
    lets a Viewer star)."""
    from core.api.app import create_app
    from tests.core.test_v19_access_passwords import api_route_guards

    found = {
        (method, path): guards
        for path, methods, guards in api_route_guards(create_app())
        for method in methods - {"HEAD"}
        if path.startswith("/api/v1/dashboards")
    }
    assert set(found) == {
        ("GET", "/api/v1/dashboards"),
        ("GET", "/api/v1/dashboards/{module}"),
        ("PUT", "/api/v1/dashboards/star"),
        ("GET", "/api/v1/dashboards/bd/weekly-reports"),  # PLAN-V35 T5-2
        ("GET", "/api/v1/dashboards/bd/leads-worked"),  # PLAN-V35 T5-6
        ("GET", "/api/v1/dashboards/ask"),  # PLAN-V35 T5-5
        ("POST", "/api/v1/dashboards/ask"),
    }
    # Everyone's weekly reports and Leads that worked name their one tick themselves: BD
    # pipeline's.
    for under_bd in ("weekly-reports", "leads-worked"):
        guards = found.pop(("GET", f"/api/v1/dashboards/bd/{under_bd}"))
        assert ("app", "dashboards") in guards
        assert ("feature", ("dashboards.bd",), False) in guards
    for guards in found.values():
        assert ("app", "dashboards") in guards
        assert ("app_access",) in guards


async def test_a_scope_a_module_doesnt_offer_is_refused_before_anything_is_counted() -> None:
    """Overview may show the whole team only (T4-3): Just me then says so, and nothing is read."""
    team_only = stand_in("overview", scopes=("team",))
    nowhere: Any = None  # no database: the refusal comes first
    with pytest.raises(Problem) as refused:
        await service.read_dashboard(
            "overview",
            access=access(person("admin", [], hubspot_owner_id="o1")),
            session=nowhere,
            specs=(),
            settings=nowhere,
            now=NOW,
            scope="me",
            cache=DashboardCache(),
            modules=(team_only,),
        )
    assert (refused.value.status, refused.value.code) == (409, "scope_not_offered")


async def test_a_module_whose_count_fails_still_shows_on_the_list_with_no_status() -> None:
    """The failure is logged (with the module's key, never as the log's own `module` field) and
    the read rolled back; the other modules still count."""

    class Session:
        rollbacks = 0

        async def rollback(self) -> None:
            Session.rollbacks += 1

    async def fails(context: BuildContext) -> DashboardOut:
        raise RuntimeError("a made-up failure")

    broken = ModuleSpec(**{**stand_in("sales").__dict__, "build": fails})
    found: Any = Session()
    listed = await service.list_dashboards(
        access=access(None),
        session=found,
        specs=(),
        settings=Settings(_env_file=None),
        now=NOW,
        scope="team",
        cache=DashboardCache(),
        modules=(stand_in("bd"), broken),
    )
    assert [(module.key, module.status) for module in listed.modules] == [
        ("bd", None),
        ("sales", None),
    ]
    assert Session.rollbacks == 1
    assert [(module.headline_name, module.headline_value) for module in listed.modules] == [
        (None, None),  # no KPI
        (None, None),  # not counted just now
    ]


async def test_each_module_on_the_list_has_its_headline_kpis_name_and_value() -> None:
    """PLAN-V31 T3-2: Home's Reporting card shows each module's status word and headline number,
    as its own page has them."""

    def answering(key: ModuleKey, made: DashboardOut) -> ModuleSpec:
        async def build(context: BuildContext) -> DashboardOut:
            return made

        return ModuleSpec(**{**stand_in(key).__dict__, "build": build})

    found: Any = object()  # nobody is signed in, so no star is read
    listed = await service.list_dashboards(
        access=access(None),
        session=found,
        specs=(),
        settings=Settings(_env_file=None),
        now=NOW,
        scope="team",
        cache=DashboardCache(),
        modules=(
            answering("bd", bd.build(PIPELINE, team_who(PIPELINE), "team", settings())),
            answering("sales", sales.build(SALES, whole_team(), "team", settings())),
        ),
    )
    assert [
        (module.key, module.status_word, module.headline_name, module.headline_value)
        for module in listed.modules
    ] == [
        ("bd", "Behind", "First meetings booked", "2"),
        ("sales", "Watch", "Won this quarter", "A$900K"),
    ]


def test_my_own_hubspot_owner_is_my_accounts_link() -> None:
    assert service.my_owner(access(person("staff", ["dashboards.bd"], hubspot_owner_id="o1"))) == (
        "o1"
    )
    assert service.my_owner(access(person("staff", ["dashboards.bd"]))) is None  # not linked
    assert service.my_owner(access(None)) is None  # sign-in off


# --- Core's lists with no project open (`AppAccess.allowed`) ----------------------------------


def test_a_lists_refusal_never_names_a_project_with_no_list_tick() -> None:
    """Core's runs and searches lists refuse someone with no project's list open, named by the
    first project whose tick would open it. The Dashboards have no runs or searches, so their
    list of such ticks is empty: were they first among the projects, that refusal once looked
    for their first tick and broke (an IndexError, so a 500). Now it names the next project."""
    staff = person("staff", ["dashboards.bd"])
    for every in (("dashboards", "lead_finder", "companies"), ("lead_finder", "dashboards")):
        found = AppAccess(auth=staff, every=every, platform_admin_name="Jo Sample")
        with pytest.raises(Problem) as refused:
            found.allowed()
        assert (refused.value.status, refused.value.code) == (403, "feature_not_allowed")
        assert refused.value.detail == (  # the Lead Finder's results tick
            "You don't have access to See results. Ask Jo Sample to turn it on."
        )
    alone = AppAccess(auth=staff, every=("dashboards",), platform_admin_name="Jo Sample")
    with pytest.raises(Problem) as refused:
        alone.allowed()  # no project with a list at all: the project's own name
    assert (
        refused.value.detail == "You don't have access to Reporting. Ask Jo Sample to turn it on."
    )
    assert AppAccess(auth=None, every=("dashboards", "lead_finder")).allowed() is None  # all open


# --- Whose leads the Overview's big move may show ------------------------------------------


def test_the_overviews_big_move_shows_a_lead_only_with_its_projects_tick() -> None:
    """As Today has them: the projects that list their own companies on the Companies page, whose
    tick the person has. A HubSpot company's move needs no project tick."""
    from core.apps import load_apps

    specs = load_apps(["lead_finder", "companies", "dashboards"])
    assert service.projects_of(person("staff", ["dashboards.overview"]), specs) == ()
    finder = person("staff", ["dashboards.overview", "lead_finder.results"])
    assert service.projects_of(finder, specs) == ("lead_finder",)
    assert service.projects_of(person("admin", []), specs) == ("lead_finder",)
    assert service.projects_of(None, specs) == ("lead_finder",)  # sign-in off: every one
