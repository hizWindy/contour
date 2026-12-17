"""PLAN-V35 T1-1, choices 2 to 4: seven new ticks, all ticked by hand, for projects that aren't
built yet.

- An Admin has every tick (23 since PLAN-V38). Staff and Viewers start with none of the new
  seven, and an old `apps` list never brings them.
- Each tick belongs to the right project, and each has its label.
- A Staff user given `finance.approve` keeps it after a save through the People API, and the API
  refuses a tick it doesn't know.
- The ticks work with no project folder: the backend starts, the guards answer, and a project
  that isn't loaded opens no list.

Made-up people only (Jo Sample, Pat Sample).
"""

import uuid
from collections.abc import Sequence
from typing import Any

import pytest

from core.api.access import (
    APP_DEFAULT_FEATURES,
    APP_TITLES,
    REFUSED_BY_NAME,
    AppAccess,
    can_use,
    need,
    not_allowed,
)
from core.api.app import create_app
from core.api.errors import Problem
from core.api.people import FEATURES_MAX
from core.auth import admin, users
from core.auth.features import (
    APP_FEATURES,
    APPS_ORDER,
    DASHBOARD_FEATURES,
    FEATURE_LABELS,
    FEATURES,
    OPT_IN_FEATURES,
    ROLE_DEFAULT_FEATURES,
    Feature,
    apps_from_features,
    can_talk,
    default_features,
    effective_features,
    feature_app,
    features_from_apps,
    normalize_features,
)
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.config import Settings
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, me, sign_in

PEOPLE = "/api/v1/people"
BOSS = "Jo Sample"  # the Platform admin a refusal names

# Each new tick, its project and its label (choice 2).
NEW_SEVEN: dict[Feature, tuple[str, str]] = {
    "dashboards.claims": ("dashboards", "Claims"),
    "dashboards.card_coding": ("dashboards", "Card coding"),
    "dashboards.ops": ("dashboards", "Ops"),
    "finance.approve": ("finance", "Approve claims and mark them paid"),
    "finance.card_coding": ("finance", "Code the card statement"),
    "ops.jobs": ("ops", "See and update jobs"),
    "calendar.book": ("calendar", "Book meetings in Outlook"),
}
NEW_PROJECTS = ("finance", "ops", "calendar")


def signed_in(role: str, features: Sequence[str]) -> AuthContext:
    person = User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=list(features),
        password_hash="$argon2id$not-a-real-hash",
    )
    return AuthContext(user=person, session=UserSession(user_id=person.id))


@pytest.fixture
def boss_name(monkeypatch: pytest.MonkeyPatch) -> None:
    async def platform_admin_name(db: Any) -> str:
        return BOSS

    monkeypatch.setattr(users, "platform_admin_name", platform_admin_name)


async def refused(guard: Any, auth: AuthContext) -> Problem | None:
    try:
        await guard(auth=auth, db=None)
    except Problem as problem:
        return problem
    return None


# --- The lists -----------------------------------------------------------------------------------


def test_there_are_23_ticks_and_the_new_seven_keep_their_order() -> None:
    # PLAN-V38 adds three: the Strategy meeting's two, and its report's after the Ops dashboard.
    assert len(FEATURES) == len(set(FEATURES)) == 23
    assert tuple(feature for feature in FEATURES if feature in NEW_SEVEN) == tuple(NEW_SEVEN)
    assert FEATURES[-4:] == tuple(NEW_SEVEN)[-4:]  # Finance's, Ops' and Calendar's come last
    assert set(FEATURES) == set(FEATURE_LABELS)
    assert len(FEATURES) <= FEATURES_MAX == 40  # the People API takes a full list
    # every tick is listed under exactly one project, and the projects' lists hold every tick
    listed = [feature for app in APPS_ORDER for feature in APP_FEATURES[app]]
    assert listed == list(FEATURES)
    assert set(APP_FEATURES) == set(APPS_ORDER)


@pytest.mark.parametrize("feature", NEW_SEVEN)
def test_each_new_tick_has_its_project_and_its_label(feature: Feature) -> None:
    app, label = NEW_SEVEN[feature]
    assert feature_app(feature) == app
    assert feature in APP_FEATURES[app]
    assert [name for name, ticks in APP_FEATURES.items() if feature in ticks] == [app]
    assert FEATURE_LABELS[feature] == label
    assert apps_from_features([feature]) == [app]
    assert feature in OPT_IN_FEATURES


def test_the_three_new_dashboards_follow_the_three_built_ones() -> None:
    assert DASHBOARD_FEATURES == (
        "dashboards.overview",
        "dashboards.bd",
        "dashboards.sales",
        "dashboards.claims",
        "dashboards.card_coding",
        "dashboards.ops",
        "dashboards.strategy",  # PLAN-V38 Part 7: the Strategy meeting's report
    )
    assert APPS_ORDER == (
        "lead_finder",
        "companies",
        "strategy_meeting",  # PLAN-V38 choice 1: right after Relationships, the Assistant's
        "dashboards",
        "finance",
        "ops",
        "calendar",
    )


def test_an_admin_has_every_tick_and_staff_and_viewers_none_of_the_new_ones() -> None:
    for role in ("admin", "platform_admin"):
        assert effective_features(role, []) == list(FEATURES)
        assert len(effective_features(role, [])) == 23  # with PLAN-V38's three
        assert list(ROLE_DEFAULT_FEATURES[role]) == list(FEATURES)
    for role in ("staff", "viewer"):
        starting = default_features(role)
        assert not set(NEW_SEVEN) & set(starting)
        assert not set(NEW_SEVEN) & set(effective_features(role, starting))
        # no new project's name comes with the starting ticks
        assert not set(NEW_PROJECTS) & set(apps_from_features(starting))


def test_an_old_apps_list_never_brings_a_new_tick() -> None:
    assert features_from_apps(NEW_PROJECTS) == []
    everything = features_from_apps(APPS_ORDER)
    assert not set(OPT_IN_FEATURES) & set(everything) and len(everything) == 8


def test_a_new_tick_given_by_hand_is_kept_in_the_lists_order() -> None:
    picked = ["calendar.book", "finance.approve", "companies.companies", "dashboards.ops"]
    assert normalize_features(picked) == [
        "companies.companies",
        "dashboards.ops",
        "finance.approve",
        "calendar.book",
    ]
    assert effective_features("staff", picked) == normalize_features(picked)
    assert apps_from_features(picked) == ["companies", "dashboards", "finance", "calendar"]
    assert can_talk("staff", list(NEW_SEVEN)) is False  # none of them opens the V key


# --- The guards, with no project folder -----------------------------------------------------


@pytest.mark.parametrize("feature", NEW_SEVEN)
async def test_each_new_tick_opens_its_own_guard_and_only_its_own(
    feature: Feature, boss_name: None
) -> None:
    only_this = signed_in("staff", [feature])
    assert await refused(need(feature), only_this) is None
    assert await refused(need(feature, write=True), only_this) is None
    for other in FEATURES:
        if other != feature:
            problem = await refused(need(other), only_this)
            assert problem is not None and problem.code == "feature_not_allowed"
    # Staff's starting ticks open none of the new guards, and a Viewer never changes anything.
    staff = signed_in("staff", default_features("staff"))
    problem = await refused(need(feature), staff)
    assert problem is not None and (problem.status, problem.code) == (403, "feature_not_allowed")
    label = NEW_SEVEN[feature][1]
    assert problem.detail == f"You don't have access to {label}. Ask {BOSS} to turn it on."
    viewer = signed_in("viewer", [feature])
    assert await refused(need(feature), viewer) is None
    wrote = await refused(need(feature, write=True), viewer)
    assert wrote is not None and wrote.code == "viewer_read_only"
    assert await refused(need(feature, write=True), signed_in("admin", [])) is None


def test_the_new_projects_have_their_titles_and_are_refused_by_name() -> None:
    assert (APP_TITLES["finance"], APP_TITLES["ops"], APP_TITLES["calendar"]) == (
        "Finance",
        "Ops",
        "Calendar",
    )
    assert set(APP_TITLES) == set(APPS_ORDER) == set(APP_DEFAULT_FEATURES)
    for app in NEW_PROJECTS:
        assert app in REFUSED_BY_NAME
        problem = not_allowed(app, BOSS)
        assert (problem.status, problem.code) == (403, "feature_not_allowed")
        title = APP_TITLES[app]
        assert problem.detail == f"You don't have access to {title}. Ask {BOSS} to turn it on."


def test_a_new_projects_tick_opens_its_project_and_no_run_or_search_list() -> None:
    approver = signed_in("staff", ["finance.approve"])
    assert can_use(approver, "finance") is True
    assert can_use(approver, "ops") is False and can_use(approver, "lead_finder") is False
    assert all(APP_DEFAULT_FEATURES[app] == () for app in NEW_PROJECTS)
    # The lists core shares across projects (runs, searches): a new project's tick opens none,
    # whether its project is loaded or not.
    for every in (("lead_finder", "companies", "dashboards"), APPS_ORDER):
        access = AppAccess(auth=approver, every=tuple(every), platform_admin_name=BOSS)
        with pytest.raises(Problem) as told:
            access.allowed()
        assert (
            told.value.detail == f"You don't have access to See results. Ask {BOSS} to turn it on."
        )
    both = signed_in("staff", ["finance.approve", "lead_finder.results"])
    assert AppAccess(auth=both, every=APPS_ORDER).allowed() == ["lead_finder"]


def test_the_backend_starts_with_the_ticks_and_no_project_folder() -> None:
    """Finance, Ops and Calendar aren't in `apps` until their lanes add them: the ticks are."""
    loaded = Settings(_env_file=None).apps
    assert set(loaded) <= set(APPS_ORDER)
    app = create_app()
    assert [spec.name for spec in app.state.apps] == loaded


# --- Through the People API -----------------------------------------------------------------


@pytest.fixture
def world(session_factory: Any) -> World:
    return build_world(session_factory)


async def a_person(world: World, login: str, *, role: str = "staff") -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role=role,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


@pytest.mark.integration
async def test_a_staff_user_given_finance_approve_keeps_it_after_a_save(world: World) -> None:
    await make_platform_admin(world)
    pat = await a_person(world, "pat")
    starting = default_features("staff")
    async with world.browser() as boss, world.browser() as pats:
        await sign_in(boss)
        await sign_in(pats, login="pat")
        before = (await me(pats)).json()["user"]
        assert before["features"] == starting and "finance" not in before["apps"]

        given = await boss.patch(
            f"{PEOPLE}/{pat.id}", json={"features": [*starting, "finance.approve"]}
        )
        assert given.status_code == 200, given.text
        assert given.json()["features"] == [*starting, "finance.approve"]
        assert given.json()["apps"] == ["lead_finder", "companies", "finance"]

        # A save of something else (the form sends only what changed) keeps the tick.
        saved = await boss.patch(f"{PEOPLE}/{pat.id}", json={"position": "Office manager"})
        assert saved.status_code == 200, saved.text
        assert saved.json()["features"] == [*starting, "finance.approve"]
        # And a save that sends the same ticks again, in another order, keeps it too.
        again = await boss.patch(
            f"{PEOPLE}/{pat.id}", json={"features": ["finance.approve", *starting]}
        )
        assert again.json()["features"] == [*starting, "finance.approve"]

        listed = {row["email"]: row for row in (await boss.get(PEOPLE)).json()}
        assert listed["pat@example.test"]["features"] == [*starting, "finance.approve"]
        mine = (await me(pats)).json()["user"]
        assert mine["features"] == [*starting, "finance.approve"]
        assert mine["apps"] == ["lead_finder", "companies", "finance"]

    async with world.factory() as db:
        kept = await db.get(User, pat.id)
        assert kept is not None
        assert kept.features == [*starting, "finance.approve"]


@pytest.mark.integration
async def test_the_people_api_takes_every_tick_and_refuses_one_it_doesnt_know(
    world: World,
) -> None:
    await make_platform_admin(world)
    pat = await a_person(world, "pat")
    async with world.browser() as boss:
        await sign_in(boss)
        everything = await boss.patch(f"{PEOPLE}/{pat.id}", json={"features": list(FEATURES)})
        assert everything.status_code == 200, everything.text
        assert everything.json()["features"] == list(FEATURES)
        assert everything.json()["apps"] == list(APPS_ORDER)

        for wrong in ("finance.pay", "finance", "ops.*", "calendar.Book", ""):
            unknown = await boss.patch(
                f"{PEOPLE}/{pat.id}", json={"features": ["finance.approve", wrong]}
            )
            assert unknown.status_code == 422, wrong
            assert unknown.json()["errors"][0]["field"] == "body.features.1"
        added = await boss.post(
            PEOPLE,
            json={
                "name": "Sam Sample",
                "email": "sam@example.test",
                "features": ["ops.jobs", "ops.everything"],
                "no_hubspot_user": True,
            },
        )
        assert added.status_code == 422
        assert added.json()["errors"][0]["field"] == "body.features.1"
        too_many = await boss.patch(
            f"{PEOPLE}/{pat.id}", json={"features": ["finance.approve"] * (FEATURES_MAX + 1)}
        )
        assert too_many.status_code == 422
        repeats = await boss.patch(
            f"{PEOPLE}/{pat.id}", json={"features": ["calendar.book"] * FEATURES_MAX}
        )
        assert repeats.status_code == 200 and repeats.json()["features"] == ["calendar.book"]

        # Nothing a refused save sent was kept.
        listed = {row["email"]: row for row in (await boss.get(PEOPLE)).json()}
        assert listed["pat@example.test"]["features"] == ["calendar.book"]
        assert "sam@example.test" not in listed


@pytest.mark.integration
async def test_a_new_person_added_with_calendar_only_has_that_tick_only(world: World) -> None:
    await make_platform_admin(world)
    async with world.browser() as boss:
        await sign_in(boss)
        added = await boss.post(
            PEOPLE,
            json={
                "name": "Sam Sample",
                "email": "sam@example.test",
                "role": "viewer",
                "features": ["calendar.book"],
                "no_hubspot_user": True,
            },
        )
        assert added.status_code == 201, added.text
        assert (added.json()["features"], added.json()["apps"]) == (["calendar.book"], ["calendar"])
        password = added.json()["starting_password"]
    async with world.browser() as sams:
        assert (await sign_in(sams, login="sam@example.test", password=password)).status_code == 200
        # The tick is theirs, and nothing else opens: no project they have no tick in.
        assert (await me(sams)).json()["user"]["features"] == ["calendar.book"]
        assert (await sams.get("/api/v1/lead-finder/rules")).status_code == 403
        assert (await sams.get("/api/v1/dashboards")).status_code == 403
        assert (await sams.get("/api/v1/companies/assistant/today")).status_code == 403


@pytest.mark.integration
@pytest.mark.parametrize("role", ["staff", "viewer"])
async def test_an_admin_made_staff_or_viewer_keeps_no_tick_the_role_didnt_give(
    world: World, role: str
) -> None:
    """An Admin holds all 23 ticks by role. A role change with no ticks sent (the bare API; the
    screen sends the role's own) must not leave them the opt-in ones, like approving claims."""
    await make_platform_admin(world)
    alex = await a_person(world, "alex", role="admin")
    async with world.browser() as boss:
        await sign_in(boss)
        changed = await boss.patch(f"{PEOPLE}/{alex.id}", json={"role": role})
        assert changed.status_code == 200, changed.text
        assert changed.json()["features"] == default_features(role)
        assert "finance.approve" not in changed.json()["features"]

        # A role change that names its ticks keeps exactly those.
        back = await boss.patch(f"{PEOPLE}/{alex.id}", json={"role": "admin"})
        assert len(back.json()["features"]) == 23
        chosen = await boss.patch(
            f"{PEOPLE}/{alex.id}", json={"role": role, "features": ["finance.approve"]}
        )
        assert chosen.json()["features"] == ["finance.approve"]
        # And a later save of something else changes no tick.
        later = await boss.patch(f"{PEOPLE}/{alex.id}", json={"position": "Estimator"})
        assert later.json()["features"] == ["finance.approve"]
