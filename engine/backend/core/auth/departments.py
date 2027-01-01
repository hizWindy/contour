"""Departments (1 Jan 2027, Al-khair's ask): where a person works at Contour, and the ticks each
department starts with.

Picking a department on the People tab gives a Staff user or a Viewer that department's ticks. The
ticks decide what opens: every route checks them (`core.api.access`), and the menu and Home follow
them. So a department opens nothing by itself, and one person's ticks can still be changed by hand.
For an Admin, who has every tick, it is only a label. The role still decides what a person may do:
a Viewer with the same ticks reads, and never changes anything.

- **The Lead Finder is in no department.** Who may use it goes by person (Levi, 5 Nov 2026), so its
  ticks are given by hand.
- **Design, Pre-construction and Other start with no tick:** nothing is built for them yet.
  Everyone can still send their own claims (`AppSpec.open_to_all`).
- **The list isn't final** (TBC: Contour's staff list is still to come). So the table has no check
  on the value, and a new department needs no migration: add it here and in the website's copy,
  `frontend/src/auth/departments.ts`. `tests/core/test_departments.py` compares the two.

Pure data and helpers, like `core.auth.features`.
"""

from typing import Literal

from core.auth.features import (
    DASHBOARD_FEATURES,
    FINANCE_FEATURES,
    OPS_FEATURES,
    STRATEGY_MEETING_FEATURES,
    Feature,
    default_features,
    is_admin,
    normalize_features,
)

Department = Literal[
    "management",
    "bd_sales",
    "finance",
    "ops",
    "design",
    "pre_construction",
    "other",
]

# In the order the People tab lists them.
DEPARTMENT_LABELS: dict[Department, str] = {
    "management": "Management",
    "bd_sales": "BD and Sales",
    "finance": "Finance",
    "ops": "Ops",
    "design": "Design",
    "pre_construction": "Pre-construction",
    "other": "Other",
}

DEPARTMENT_FEATURES: dict[Department, tuple[Feature, ...]] = {
    "management": (*STRATEGY_MEETING_FEATURES, *DASHBOARD_FEATURES),
    "bd_sales": (
        "companies.companies",
        "companies.call_logs",
        "companies.meetings",
        "companies.call_prep",
        "companies.deals",
    ),
    "finance": ("dashboards.claims", "dashboards.card_coding", *FINANCE_FEATURES),
    "ops": ("dashboards.ops", *OPS_FEATURES),
    "design": (),
    "pre_construction": (),
    "other": (),
}


def known_department(value: str | None) -> Department | None:
    """The department a saved name means. A name this code doesn't know (one added later, read
    after a rollback) is none, so the People tab still opens."""
    return next((name for name in DEPARTMENT_LABELS if name == value), None)


def starting_features(role: str, department: str | None) -> list[str]:
    """The ticks an account starts with: an Admin's every one, else its department's, else its
    role's."""
    known = known_department(department)
    if is_admin(role) or known is None:
        return default_features(role)
    return normalize_features(DEPARTMENT_FEATURES[known])
