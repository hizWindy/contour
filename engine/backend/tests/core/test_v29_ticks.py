"""PLAN-V29 T3-1, choice 2: two new ticks fixed in core, Research (`companies.research`, which also
opens My accounts) and Deals (`companies.deals`), and the eight old ones still work.

- Admins have both; Staff and Viewers start with neither, and an old `apps` list never brings
  them, so only a Platform admin's tick gives them (TBC with Levi);
- the route guard for Research: a Viewer may read but never start, and someone without the tick
  is told which tick to ask for;
- each of the eight old ticks still opens its own guard, and only its own.

Fast: the guard is called as FastAPI calls it, with the Platform admin's name read from a fake.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import pytest

from core.api.access import need
from core.api.errors import Problem
from core.auth import users
from core.auth.features import (
    APP_FEATURES,
    FEATURE_LABELS,
    FEATURES,
    OPT_IN_FEATURES,
    ROLE_DEFAULT_FEATURES,
    Feature,
    apps_from_features,
    can_talk,
    default_features,
    effective_features,
    features_from_apps,
    normalize_features,
)
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext

OLD_EIGHT: tuple[Feature, ...] = (
    "lead_finder.start_run",
    "lead_finder.results",
    "lead_finder.rules",
    "lead_finder.send_to_hubspot",
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.call_prep",
)
NEW_TWO: tuple[Feature, ...] = ("companies.research", "companies.deals")
# PLAN-V30 T3-1: the three dashboards came after, opt-in the same way.
DASHBOARDS: tuple[Feature, ...] = ("dashboards.overview", "dashboards.bd", "dashboards.sales")
# PLAN-V35 T1-1: three more dashboards, then Finance's, Ops' and Calendar's ticks, opt-in too
# (tests/core/test_v35_ticks.py).
V35_DASHBOARDS: tuple[Feature, ...] = (
    "dashboards.claims",
    "dashboards.card_coding",
    "dashboards.ops",
)
V35_PROJECTS: tuple[Feature, ...] = (
    "finance.approve",
    "finance.card_coding",
    "ops.jobs",
    "calendar.book",
)
# PLAN-V38 T1-1: the Strategy meeting's two, right after Relationships' ticks, and its report's
# tick after the other dashboards, opt-in too (tests/strategy_meeting/test_ticks.py).
V38_MEETING: tuple[Feature, ...] = ("strategy_meeting.join", "strategy_meeting.run")
V38_DASHBOARD: tuple[Feature, ...] = ("dashboards.strategy",)
STAFF_BEFORE = [feature for feature in OLD_EIGHT if feature != "lead_finder.rules"]
VIEWER_BEFORE = [
    "lead_finder.results",
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
]
BOSS = "Jo Sample"  # the Platform admin a refusal names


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


@pytest.fixture(autouse=True)
def boss_name(monkeypatch: pytest.MonkeyPatch) -> None:
    async def platform_admin_name(db: Any) -> str:
        return BOSS

    monkeypatch.setattr(users, "platform_admin_name", platform_admin_name)


async def refused(guard: Any, auth: AuthContext) -> Problem | None:
    """The guard's 403, or None when it lets the person through."""
    try:
        await guard(auth=auth, db=None)
    except Problem as problem:
        return problem
    return None


def test_the_ten_ticks_are_the_eight_old_ones_then_research_and_deals() -> None:
    # then PLAN-V38's Strategy meeting, PLAN-V30's dashboards, and PLAN-V35's seven
    assert (
        *OLD_EIGHT,
        *NEW_TWO,
        *V38_MEETING,
        *DASHBOARDS,
        *V35_DASHBOARDS,
        *V38_DASHBOARD,
        *V35_PROJECTS,
    ) == FEATURES
    assert (
        *NEW_TWO,
        *V38_MEETING,
        *DASHBOARDS,
        *V35_DASHBOARDS,
        *V38_DASHBOARD,
        *V35_PROJECTS,
    ) == OPT_IN_FEATURES
    assert APP_FEATURES["companies"][-2:] == NEW_TWO  # Companies' ticks, as the plan says
    assert (FEATURE_LABELS["companies.research"], FEATURE_LABELS["companies.deals"]) == (
        "Research",
        "Deals",
    )
    assert apps_from_features(["companies.research"]) == ["companies"]


def test_staff_and_viewers_start_without_them_and_admins_have_both() -> None:
    assert default_features("staff") == STAFF_BEFORE
    assert default_features("viewer") == VIEWER_BEFORE
    assert list(ROLE_DEFAULT_FEATURES["admin"]) == list(FEATURES)
    for role in ("admin", "platform_admin"):
        owned = effective_features(role, [])
        # with PLAN-V30's three, PLAN-V35's seven and PLAN-V38's three
        assert set(NEW_TWO) <= set(owned) and len(owned) == 23
    for role in ("staff", "viewer"):
        assert not set(NEW_TWO) & set(effective_features(role, default_features(role)))


def test_an_old_apps_list_brings_the_eight_old_ticks_only() -> None:
    assert features_from_apps(["lead_finder", "companies"]) == list(OLD_EIGHT)
    assert features_from_apps(["companies"]) == list(OLD_EIGHT[4:])


def test_a_tick_a_platform_admin_gives_is_kept_in_order() -> None:
    picked = ["companies.deals", "companies.companies", "companies.research", "nonsense"]
    assert normalize_features(picked) == [
        "companies.companies",
        "companies.research",
        "companies.deals",
    ]
    assert effective_features("staff", picked) == normalize_features(picked)
    # V's rule is the same: Research and Deals don't open the Assistant's voice.
    assert can_talk("staff", ["companies.research", "companies.deals"]) is False


async def test_a_viewer_may_read_research_but_never_start_one() -> None:
    viewer = signed_in("viewer", [*VIEWER_BEFORE, "companies.research"])
    assert await refused(need("companies.research"), viewer) is None
    started = await refused(need("companies.research", write=True), viewer)
    assert started is not None
    assert (started.status, started.code) == (403, "viewer_read_only")
    assert started.detail == f"Viewers can look but not change things. Ask {BOSS} if you need more."


async def test_without_the_research_tick_the_guard_says_which_tick_to_ask_for() -> None:
    staff = signed_in("staff", STAFF_BEFORE)
    for guard in (need("companies.research"), need("companies.research", write=True)):
        problem = await refused(guard, staff)
        assert problem is not None
        assert (problem.status, problem.code) == (403, "feature_not_allowed")
        assert problem.detail == f"You don't have access to Research. Ask {BOSS} to turn it on."
    deals = await refused(need("companies.deals"), staff)
    assert deals is not None and deals.detail == (
        f"You don't have access to Deals. Ask {BOSS} to turn it on."
    )
    ticked = signed_in("staff", [*STAFF_BEFORE, "companies.research"])
    assert await refused(need("companies.research", write=True), ticked) is None
    admin = signed_in("admin", [])
    for feature in NEW_TWO:
        assert await refused(need(feature, write=True), admin) is None


@pytest.mark.parametrize("feature", OLD_EIGHT)
async def test_each_old_tick_still_opens_its_own_guard_and_only_its_own(feature: Feature) -> None:
    only_this = signed_in("staff", [feature])
    assert await refused(need(feature), only_this) is None
    assert await refused(need(feature, write=True), only_this) is None
    for other in (*OLD_EIGHT, *NEW_TWO):
        if other != feature:
            problem = await refused(need(other), only_this)
            assert problem is not None and problem.code == "feature_not_allowed"
    # The new ticks open none of the old guards.
    research_only = signed_in("staff", list(NEW_TWO))
    problem = await refused(need(feature), research_only)
    assert problem is not None and problem.code == "feature_not_allowed"
