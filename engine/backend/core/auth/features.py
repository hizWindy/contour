"""Roles and feature ticks (`features`): the four roles, the role ladder, and the 23 ticks across
the Lead Finder, Relationships, the Strategy meeting, the Dashboards, Finance, Ops and Calendar:
eight from PLAN-V19 (T1-3 and T1-4), Research and Deals from PLAN-V29 (choice 2), the three
dashboards from PLAN-V30 (choice 2), seven from PLAN-V35 (choice 2) and three from PLAN-V38
(choice 2).

Research (`companies.research`, which also opens My accounts) and Deals (`companies.deals`) are
ticked by hand: no role starts with them, and an old `apps` list never brings them. An Admin has
them, as every tick. Staff and Viewers get them only when a Platform admin ticks them (TBC with
Levi). A Viewer with Research may read reports, never start one (the routes' `write` guard).

The Dashboards' ticks (PLAN-V30 T3-1) are one for each module: Overview (`dashboards.overview`),
BD pipeline (`dashboards.bd`) and Sales pipeline (`dashboards.sales`), in their own group,
`dashboards`. They are ticked by hand too (`OPT_IN_FEATURES`): Admins have them, Staff and Viewers
only once a Platform admin ticks them (TBC with Levi, L3).

PLAN-V35's seven (T1-1, choice 2) are ticked by hand too, so they need no data migration: Finance's
`finance.approve` and `finance.card_coding`, Ops' `ops.jobs`, Calendar's `calendar.book`, and three
more dashboards, Claims (`dashboards.claims`), Card coding (`dashboards.card_coding`) and Ops
(`dashboards.ops`). The ticks are here before their projects are built: a tick whose project or
module isn't loaded opens nothing, and nothing here needs the project's folder. Finance also has a
page with no tick ("My claims": `AppSpec.open_to_all`, choice 4).

PLAN-V38's three (T1-1, choice 2) are ticked by hand too: the Strategy meeting's
`strategy_meeting.join` (see key projects and update your own) and `strategy_meeting.run` (run the
meeting and send the minutes; it opens the pages too), and Reporting's `dashboards.strategy` (the
report, Part 7). The Strategy meeting sits right after Relationships, the Assistant's project, in
every order here (choice 1).

Everything here is pure data and helpers with zero imports from any app module.
"""

from collections.abc import Iterable, Sequence
from typing import Literal

Role = Literal["platform_admin", "admin", "staff", "viewer"]
AssignableRole = Literal["admin", "staff", "viewer"]

# The full role list, kept in sync with core.users' ck_users_role check constraint.
ROLES: tuple[str, ...] = ("platform_admin", "admin", "staff", "viewer")

# Rank on the role ladder: platform_admin > admin > staff > viewer.
ROLE_RANK: dict[str, int] = {
    "viewer": 0,
    "staff": 1,
    "admin": 2,
    "platform_admin": 3,
}

Feature = Literal[
    "lead_finder.start_run",
    "lead_finder.results",
    "lead_finder.rules",
    "lead_finder.send_to_hubspot",
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.call_prep",
    "companies.research",
    "companies.deals",
    "strategy_meeting.join",
    "strategy_meeting.run",
    "dashboards.overview",
    "dashboards.bd",
    "dashboards.sales",
    "dashboards.claims",
    "dashboards.card_coding",
    "dashboards.ops",
    "dashboards.strategy",
    "finance.approve",
    "finance.card_coding",
    "ops.jobs",
    "calendar.book",
]

FEATURES: tuple[Feature, ...] = (
    "lead_finder.start_run",
    "lead_finder.results",
    "lead_finder.rules",
    "lead_finder.send_to_hubspot",
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.call_prep",
    "companies.research",
    "companies.deals",
    "strategy_meeting.join",
    "strategy_meeting.run",
    "dashboards.overview",
    "dashboards.bd",
    "dashboards.sales",
    "dashboards.claims",
    "dashboards.card_coding",
    "dashboards.ops",
    "dashboards.strategy",
    "finance.approve",
    "finance.card_coding",
    "ops.jobs",
    "calendar.book",
)

FEATURE_SET: frozenset[str] = frozenset(FEATURES)

FEATURE_LABELS: dict[str, str] = {
    "lead_finder.start_run": "Start a run",
    "lead_finder.results": "See results",
    "lead_finder.rules": "Rules",
    "lead_finder.send_to_hubspot": "Send to HubSpot",
    "companies.companies": "Companies",
    "companies.call_logs": "Call logs",
    "companies.meetings": "Meetings",
    "companies.call_prep": "Call prep",
    "companies.research": "Research",
    "companies.deals": "Deals",
    "strategy_meeting.join": "See key projects and update your own",
    "strategy_meeting.run": "Run the meeting and send the minutes",
    "dashboards.overview": "Overview",
    "dashboards.bd": "BD pipeline",
    "dashboards.sales": "Sales pipeline",
    "dashboards.claims": "Claims",
    "dashboards.card_coding": "Card coding",
    "dashboards.ops": "Ops",
    "dashboards.strategy": "Strategy meeting",
    "finance.approve": "Approve claims and mark them paid",
    "finance.card_coding": "Code the card statement",
    "ops.jobs": "See and update jobs",
    "calendar.book": "Book meetings in Outlook",
}

# Every project that has ticks, in the order `apps` lists them. Finance, Ops and Calendar
# (PLAN-V35) are named here before their folders exist: nothing here loads a project. The
# Strategy meeting (PLAN-V38 choice 1) comes right after Relationships, the Assistant's project.
APPS_ORDER: tuple[str, ...] = (
    "lead_finder",
    "companies",
    "strategy_meeting",
    "dashboards",
    "finance",
    "ops",
    "calendar",
)

# The Dashboards' modules, each behind its own tick (PLAN-V30 T3-1), in the modules' order.
# Claims, Card coding and Ops (PLAN-V35) open nothing until their modules are built, and the
# Strategy meeting's report (PLAN-V38 Part 7) nothing until it is.
DASHBOARD_FEATURES: tuple[Feature, ...] = (
    "dashboards.overview",
    "dashboards.bd",
    "dashboards.sales",
    "dashboards.claims",
    "dashboards.card_coding",
    "dashboards.ops",
    "dashboards.strategy",
)

# PLAN-V38 choice 2: Join reads the pages and changes only your own updates and actions; Run
# starts the meeting, sends the minutes, keeps the list and changes anyone's update.
STRATEGY_MEETING_FEATURES: tuple[Feature, ...] = ("strategy_meeting.join", "strategy_meeting.run")

FINANCE_FEATURES: tuple[Feature, ...] = ("finance.approve", "finance.card_coding")
OPS_FEATURES: tuple[Feature, ...] = ("ops.jobs",)
CALENDAR_FEATURES: tuple[Feature, ...] = ("calendar.book",)

APP_FEATURES: dict[str, tuple[Feature, ...]] = {
    "lead_finder": (
        "lead_finder.start_run",
        "lead_finder.results",
        "lead_finder.rules",
        "lead_finder.send_to_hubspot",
    ),
    "companies": (
        "companies.companies",
        "companies.call_logs",
        "companies.meetings",
        "companies.call_prep",
        "companies.research",
        "companies.deals",
    ),
    "strategy_meeting": STRATEGY_MEETING_FEATURES,
    "dashboards": DASHBOARD_FEATURES,
    "finance": FINANCE_FEATURES,
    "ops": OPS_FEATURES,
    "calendar": CALENDAR_FEATURES,
}

# PLAN-V29 choice 2: the ticks a Platform admin gives one person at a time. No role starts with
# them (`ROLE_DEFAULT_FEATURES`), and an old `apps` list never brings them (`features_from_apps`).
# PLAN-V30 choice 2 adds the three dashboards (TBC with Levi, L3). PLAN-V35 choice 2 adds three
# more dashboards and every tick of Finance, Ops and Calendar. PLAN-V38 choice 2 adds the Strategy
# meeting's two ticks and its report's.
OPT_IN_FEATURES: tuple[Feature, ...] = (
    "companies.research",
    "companies.deals",
    *STRATEGY_MEETING_FEATURES,
    *DASHBOARD_FEATURES,
    *FINANCE_FEATURES,
    *OPS_FEATURES,
    *CALENDAR_FEATURES,
)

# Starting ticks for each role (PLAN-V19 Question 2 and Contract 1). Staff and Viewers keep the
# same starting ticks after PLAN-V29, PLAN-V30, PLAN-V35 and PLAN-V38: never Research, Deals, a
# dashboard, or a tick of the Strategy meeting, Finance, Ops or Calendar.
ROLE_DEFAULT_FEATURES: dict[str, tuple[Feature, ...]] = {
    "platform_admin": FEATURES,
    "admin": FEATURES,
    "staff": (
        "lead_finder.start_run",
        "lead_finder.results",
        "lead_finder.send_to_hubspot",
        "companies.companies",
        "companies.call_logs",
        "companies.meetings",
        "companies.call_prep",
    ),
    "viewer": (
        "lead_finder.results",
        "companies.companies",
        "companies.call_logs",
        "companies.meetings",
    ),
}


def is_platform_admin(role: str) -> bool:
    return role == "platform_admin"


def is_admin(role: str) -> bool:
    """True for both Platform admin and Admin."""
    return ROLE_RANK.get(role, -1) >= ROLE_RANK["admin"]


def is_viewer(role: str) -> bool:
    return role == "viewer"


def at_least(role: str, minimum: Role) -> bool:
    return ROLE_RANK.get(role, -1) >= ROLE_RANK[minimum]


def feature_label(feature: str) -> str:
    return FEATURE_LABELS.get(feature, feature.replace(".", " ").replace("_", " "))


def feature_app(feature: str) -> str:
    return feature.split(".", 1)[0]


def normalize_features(values: Iterable[str]) -> list[str]:
    """Known feature names only, deduplicated and ordered canonically."""
    picked = set(values)
    return [feature for feature in FEATURES if feature in picked]


def default_features(role: str) -> list[str]:
    return list(ROLE_DEFAULT_FEATURES.get(role, ()))


def features_from_apps(apps: Iterable[str]) -> list[str]:
    """Expands legacy module-level `apps` into the ticks of each module (Choice 3): every tick it
    had then, never one of `OPT_IN_FEATURES` (PLAN-V29)."""
    selected = set(apps)
    return [
        feature
        for app in APPS_ORDER
        if app in selected
        for feature in APP_FEATURES[app]
        if feature not in OPT_IN_FEATURES
    ]


def apps_from_features(features: Sequence[str]) -> list[str]:
    """Derives `apps` from feature ticks so older readers keep working."""
    owned = set(features)
    return [app for app in APPS_ORDER if any(f.startswith(f"{app}.") for f in owned)]


def effective_features(role: str, features: Sequence[str] | None) -> list[str]:
    """What a user can use: Platform admin and Admin get every tick; others keep their own."""
    if is_admin(role):
        return list(FEATURES)
    return normalize_features(features or ())


# The Assistant's V key (PLAN-V22 choice 18): the Call logs or the Meetings tick, never a Viewer.
VOICE_FEATURES: tuple[Feature, ...] = ("companies.call_logs", "companies.meetings")


def can_talk(role: str, features: Sequence[str] | None) -> bool:
    """V's rule: not a Viewer, with the Call logs or the Meetings tick (Admins have every tick).
    Live voice (PLAN-V28) adds the person's own switch on top of it."""
    if is_viewer(role):
        return False
    owned = effective_features(role, features)
    return any(feature in owned for feature in VOICE_FEATURES)
