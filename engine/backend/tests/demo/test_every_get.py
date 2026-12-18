"""Every page's read answers on the filled demo (PLAN-V39 T4-3).

What the browser run found: Admin → HubSpot was a red error, because one sample row could not be
read back (`GET /hubspot/writes` answered 500). No test had asked for that list on the filled
demo. So this one asks for every list: each `GET` route the app has that needs no id in its
path, taken from the app's own route list, as the Platform admin. A new route is covered the day
it is added, and a new sample that a page can't read fails here.

A read may refuse (a field it needs is missing, or the feature is off): that is the page's own
plain answer. It may never fail on our side (a 5xx), it must answer, and it never holds
Microsoft's sign-in address: nothing on the demo sends a browser there.

The second test hides each project in turn. Only that project's own reads go (404, as a path no
route has). Every list that more than one project fills keeps answering, so Admin's tabs stay
whole. Two of the Lead Finder's own reads sit on Admin's pages, and the website leaves their
cards out while it is hidden: the round on Schedules (`/schedules/lead-finder`) and "Why leads
were rejected" on Runs and cost (`/lead-finder/leads/reject-reasons`).

Integration: the test database and the memory model.
"""

import asyncio

import pytest

from core import demo
from core.api.routes import api_routes
from tests.demo.conftest import API, Site

pytestmark = pytest.mark.integration

ANSWER_SECONDS = 30
# Where each project's own reads are. The Assistant's are under Companies' address, and the
# Lead Finder's round is the one read of a project kept under another address.
OWN_ADDRESS = {"assistant": "/companies/"}
ALSO_OWN = {"lead_finder": (f"{API}/schedules/lead-finder",)}


def id_free_gets(site: Site) -> list[str]:
    """Each `GET` route of the app with no `{id}` in its path, by the app's own list."""
    return sorted(
        {
            route.path
            for route in api_routes(site.app)
            if "GET" in route.methods and "{" not in route.path
        }
    )


async def read(site: Site, path: str) -> tuple[int, str]:
    """One read: its status and its text. A read that never answers, or that breaks inside the
    app, is a failure on our side, said as one."""
    try:
        answer = await asyncio.wait_for(site.browser.get(path), ANSWER_SECONDS)
    except TimeoutError:
        return 599, f"no answer in {ANSWER_SECONDS} seconds"
    except Exception as error:
        return 599, f"it broke inside the app: {type(error).__name__}"
    return answer.status_code, answer.text


async def test_every_read_that_needs_no_id_answers_on_the_filled_demo(demo_site: Site) -> None:
    paths = id_free_gets(demo_site)
    assert len(paths) > 90  # the app's routes were found

    failed: list[str] = []
    to_microsoft: list[str] = []
    refused = 0
    for path in paths:
        status, text = await read(demo_site, path)
        if status >= 500:
            failed.append(f"{path}: {status} {text[:200]}")
        elif status >= 400:
            refused += 1
        if "microsoftonline.com" in text:
            to_microsoft.append(path)

    assert failed == []
    assert to_microsoft == []
    # Most reads answer with their list: the test did sign in, and the routes are the demo's.
    assert refused < len(paths) / 4


async def test_a_hidden_project_takes_only_its_own_reads_away(demo_site: Site) -> None:
    paths = id_free_gets(demo_site)
    shown = {path: (await read(demo_site, path))[0] for path in paths}

    for project in demo.PROJECTS:
        switch = demo.switch_of(project.id)
        own = API + OWN_ADDRESS.get(project.id, "/" + project.id.replace("_", "-"))
        await demo_site.ok("PATCH", "/settings", json={"values": {switch: False}})
        changed = {
            path: status
            for path in paths
            if (status := (await read(demo_site, path))[0]) != shown[path]
        }
        await demo_site.ok("PATCH", "/settings", json={"values": {switch: True}})

        assert changed, project.id  # hiding it did take its reads away
        assert set(changed.values()) == {404}, (project.id, changed)
        others = [
            path
            for path in changed
            if not path.startswith(own) and path not in ALSO_OWN.get(project.id, ())
        ]
        assert others == [], project.id  # each one is its own, by its address

    back = {path: (await read(demo_site, path))[0] for path in paths}
    assert back == shown  # every project shows again, as it did
