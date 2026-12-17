"""PLAN-V38 T1-1, choices 1 and 2: the Strategy meeting's three ticks and its project.

- Three new ticks, 23 in all, each ticked by hand: Admins have them, Staff and Viewers start with
  none, and an old `apps` list never brings them.
- Either of the project's ticks opens its pages; the Run tick alone does. A change needs its own
  tick, and a Viewer with a tick reads and never changes.
- Someone with neither tick is refused by the tab's own name.
- The project is loaded right after Relationships, the Assistant's project.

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
    require_app,
)
from core.api.errors import Problem
from core.apps import load_apps
from core.auth import users
from core.auth.features import (
    APP_FEATURES,
    APPS_ORDER,
    DASHBOARD_FEATURES,
    FEATURE_LABELS,
    FEATURES,
    OPT_IN_FEATURES,
    STRATEGY_MEETING_FEATURES,
    Feature,
    apps_from_features,
    can_talk,
    default_features,
    effective_features,
    feature_app,
    features_from_apps,
)
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.config import Settings

BOSS = "Jo Sample"  # the Platform admin a refusal names
JOIN: Feature = "strategy_meeting.join"
RUN: Feature = "strategy_meeting.run"
REPORT: Feature = "dashboards.strategy"
NEW_THREE: dict[Feature, tuple[str, str]] = {
    JOIN: ("strategy_meeting", "See key projects and update your own"),
    RUN: ("strategy_meeting", "Run the meeting and send the minutes"),
    REPORT: ("dashboards", "Strategy meeting"),
}
READ = need(JOIN, RUN)  # what every page of the tab names to read
CHANGE_OWN = need(JOIN, RUN, write=True)  # a change to your own update or action
RUN_ONLY = need(RUN, write=True)  # Start meeting, sending, the list, anyone's update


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


# --- The lists -----------------------------------------------------------------------------------


def test_there_are_23_ticks_and_the_new_three_have_their_projects_and_labels() -> None:
    assert len(FEATURES) == len(set(FEATURES)) == 23
    for feature, (app, label) in NEW_THREE.items():
        assert feature in FEATURES and feature in OPT_IN_FEATURES
        assert feature_app(feature) == app and feature in APP_FEATURES[app]
        assert FEATURE_LABELS[feature] == label
        assert apps_from_features([feature]) == [app]
    assert APP_FEATURES["strategy_meeting"] == STRATEGY_MEETING_FEATURES == (JOIN, RUN)
    assert DASHBOARD_FEATURES[-1] == REPORT  # after the other dashboards


def test_the_tab_comes_right_after_relationships_in_every_order() -> None:
    assert APPS_ORDER.index("strategy_meeting") == APPS_ORDER.index("companies") + 1
    assert FEATURES.index(JOIN) == FEATURES.index("companies.deals") + 1
    assert FEATURES.index(RUN) == FEATURES.index(JOIN) + 1
    loaded = Settings(_env_file=None).apps
    assert loaded.index("strategy_meeting") == loaded.index("companies") + 1


def test_an_admin_has_every_tick_and_staff_and_viewers_start_with_none_of_the_new_ones() -> None:
    for role in ("admin", "platform_admin"):
        owned = effective_features(role, [])
        assert len(owned) == 23 and set(NEW_THREE) <= set(owned)
        assert can_use(signed_in(role, []), "strategy_meeting") is True
    for role in ("staff", "viewer"):
        starting = default_features(role)
        assert not set(NEW_THREE) & set(effective_features(role, starting))
        assert "strategy_meeting" not in apps_from_features(starting)
        # so the tab isn't theirs, and its project isn't in their apps
        assert can_use(signed_in(role, starting), "strategy_meeting") is False
    assert not set(NEW_THREE) & set(features_from_apps(APPS_ORDER))  # never from an old list
    assert features_from_apps(["strategy_meeting"]) == []
    assert can_talk("staff", list(NEW_THREE)) is False  # none of them opens the V key


def test_the_project_has_its_title_and_is_refused_by_its_own_name() -> None:
    assert APP_TITLES["strategy_meeting"] == "Strategy meeting"
    assert APP_DEFAULT_FEATURES["strategy_meeting"] == ()  # no run or search list
    assert "strategy_meeting" in REFUSED_BY_NAME
    problem = not_allowed("strategy_meeting", BOSS)
    assert (problem.status, problem.code) == (403, "feature_not_allowed")
    assert problem.detail == f"You don't have access to Strategy meeting. Ask {BOSS} to turn it on."


def test_the_project_loads_with_its_address_and_schema() -> None:
    (spec,) = load_apps(["strategy_meeting"])
    assert (spec.title, spec.route_prefix, spec.db_schema) == (
        "Strategy meeting",
        "/strategy-meeting",
        "strategy_meeting",
    )
    assert spec.open_to_all is False  # every page needs a tick


# --- The guards ----------------------------------------------------------------------------------


async def test_either_tick_opens_the_pages_and_the_run_tick_alone_does() -> None:
    gate = require_app("strategy_meeting")
    for ticks in ([JOIN], [RUN], [JOIN, RUN]):
        person = signed_in("staff", ticks)
        assert await refused(gate, person) is None
        assert await refused(READ, person) is None
    report_only = signed_in("staff", [REPORT])  # Reporting's tick opens Reporting, not the tab
    told = await refused(gate, report_only)
    assert told is not None
    assert told.detail == f"You don't have access to Strategy meeting. Ask {BOSS} to turn it on."


async def test_someone_with_neither_tick_is_refused_by_the_tabs_name() -> None:
    for ticks in ([], default_features("staff"), ["finance.approve"]):
        told = await refused(require_app("strategy_meeting"), signed_in("staff", ticks))
        assert told is not None and (told.status, told.code) == (403, "feature_not_allowed")
        assert (
            told.detail == f"You don't have access to Strategy meeting. Ask {BOSS} to turn it on."
        )


async def test_only_the_run_tick_runs_the_meeting() -> None:
    join_only = signed_in("staff", [JOIN])
    assert await refused(CHANGE_OWN, join_only) is None  # your own update
    told = await refused(RUN_ONLY, join_only)
    assert told is not None and told.code == "feature_not_allowed"
    assert await refused(RUN_ONLY, signed_in("staff", [RUN])) is None
    assert await refused(RUN_ONLY, signed_in("admin", [])) is None


async def test_a_viewer_with_a_tick_reads_and_never_changes() -> None:
    for ticks in ([JOIN], [RUN], [JOIN, RUN]):
        viewer = signed_in("viewer", ticks)
        assert await refused(READ, viewer) is None
        for guard in (CHANGE_OWN, RUN_ONLY):
            told = await refused(guard, viewer)
            assert told is not None and (told.status, told.code) == (403, "viewer_read_only")


def test_the_tabs_ticks_open_no_run_or_search_list() -> None:
    chair = signed_in("staff", [RUN])
    with pytest.raises(Problem):
        AppAccess(auth=chair, every=APPS_ORDER, platform_admin_name=BOSS).allowed()
