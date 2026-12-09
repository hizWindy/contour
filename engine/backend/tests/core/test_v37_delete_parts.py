"""PLAN-V37 T2-1, the parts with no database: who may be deleted, the 409's words, and a
deleted invite that can't sign in. Every name and address is made up."""

import uuid
from datetime import UTC, datetime

from core.api.people import restore_instead
from core.auth import deletion, invites, users
from core.auth.models import User

NOW = datetime(2026, 12, 9, 2, 0, tzinfo=UTC)  # 1pm on 9 Dec in Melbourne


def person(**values: object) -> User:
    chosen: dict[str, object] = {
        "id": uuid.uuid4(),
        "email": "jo.sample@contourinteriors.com.au",
        "username": "jo.sample",
        "name": "Jo Sample",
        "role": "staff",
        "active": True,
        **values,
    }
    return User(**chosen)


def test_nobody_may_delete_their_own_account_or_the_platform_admins() -> None:
    jo, boss = person(), person(role="platform_admin", name="Al-khair Pama")
    assert deletion.may_delete(jo, boss.id)
    assert deletion.may_delete(jo, None)  # sign-in off on this computer
    assert not deletion.may_delete(jo, jo.id)
    assert not deletion.may_delete(boss, None)
    assert not deletion.may_delete(boss, boss.id)


def test_a_deleted_person_cant_use_an_invite() -> None:
    jo = person()
    assert invites.can_sign_in(jo, NOW)
    jo.deleted_at = NOW
    assert users.is_deleted(jo)
    assert not invites.can_sign_in(jo, NOW)


def test_the_409_names_them_and_the_day_in_melbourne() -> None:
    late = datetime(2026, 12, 9, 14, 30, tzinfo=UTC)  # 1:30am on 10 Dec in Melbourne
    jo = person(deleted_at=late)
    problem = restore_instead(jo, "username")
    assert (problem.status, problem.code) == (409, "restore_instead")
    assert problem.detail == "Jo Sample had this username, and was deleted on 10 Dec."
    assert problem.extra["person_id"] == str(jo.id)
    assert problem.extra["errors"] == [{"field": "body.username", "message": problem.detail}]
