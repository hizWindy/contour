"""PLAN-V35 T4-1: the stages route, and who may ask Ops anything.

Someone with no Ops tick is refused in the project's own words, and a Viewer with the tick can
look. Every name is made up.
"""

import pytest

from core.auth.models import User
from tests.core.auth_world import World, make_platform_admin
from tests.ops.helpers import API, BOSS, as_person, person

pytestmark = pytest.mark.integration


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


async def test_the_stages_come_in_order_with_the_words_on_screen(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    async with as_person(world, "jones") as browser:
        answer = await browser.get(f"{API}/stages")
        assert answer.status_code == 200, answer.text
        assert answer.json() == {
            "stages": [
                {"key": "design_approvals", "label": "Design and approvals", "open": True},
                {"key": "ordering", "label": "Ordering", "open": True},
                {"key": "on_site", "label": "On site", "open": True},
                {"key": "handover", "label": "Handover", "open": True},
                {"key": "done", "label": "Done", "open": False},
            ]
        }


async def test_without_the_ops_tick_ops_is_refused_in_plain_words(world: World, boss: User) -> None:
    await person(world, "patty", ["companies.companies", "dashboards.ops"])
    async with as_person(world, "patty") as browser:
        answer = await browser.get(f"{API}/stages")
        assert answer.status_code == 403, answer.text
        body = answer.json()
        assert body["code"] == "feature_not_allowed"
        assert body["detail"] == f"You don't have access to Ops. Ask {BOSS} to turn it on."


async def test_a_viewer_with_the_tick_can_look_and_nobody_signed_in_cant(
    world: World, boss: User
) -> None:
    await person(world, "veena", ["ops.jobs"], role="viewer")
    async with as_person(world, "veena") as browser:
        assert (await browser.get(f"{API}/stages")).status_code == 200
    async with world.browser() as stranger:
        assert (await stranger.get(f"{API}/stages")).status_code == 401
