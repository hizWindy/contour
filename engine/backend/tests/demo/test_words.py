"""What the demo site says where live would send someone to a key, on a database (PLAN-V39
T3-2).

The demo holds no key and no login, on purpose, so nothing on a screen there may tell a person
to add one. With the demo's samples, behind the block on outside hosts:

- Admin's Health tab says what stands in for each outside service, with nothing to do next;
- the Assistant's command has no stand-in: it says in plain words that it isn't part of the
  demo, with the status and code it has on live;
- call prep is written by the demo's own stand-in (T4-3, `demo/claude.py`), and no Anthropic
  client is ever made for it.

The same with no database is in `tests/core/test_demo_words.py`.

Integration: the test database and the memory model.
"""

import asyncio
from typing import Any

import anthropic
import pytest

from apps.companies import assistant
from core.health.checks import DEMO_FINDINGS
from tests.demo.conftest import API, Site

pytestmark = pytest.mark.integration

SENDS_TO_A_KEY = ("Add ", ".env", "_KEY", "Claude key", "isn't set up", "ask an admin", "An admin")


async def test_nothing_on_the_demo_sends_a_person_to_a_key(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    def never(*args: Any, **named: Any) -> Any:
        """PLAN-V39 T4-3: a feature with no stand-in still makes no Anthropic client, so no
        login saved on the computer is ever read. One made would fail the feature another way."""
        raise AssertionError("The demo site made an Anthropic client")

    monkeypatch.setattr(anthropic, "AsyncAnthropic", never)
    # Admin's Health tab: what stands in for each outside service, with nothing to do next.
    details = await demo_site.get("/health/details")
    rows = {check["id"]: check for check in details["checks"]}
    for name in DEMO_FINDINGS:
        row = rows[name]
        assert row["state"] in ("ok", "off") and row["next_step"] is None, name
        assert not [word for word in SENDS_TO_A_KEY if word in row["sentence"]], row["sentence"]
    assert {name: rows[name]["state"] for name in ("claude", "hubspot", "outlook")} == {
        "claude": "ok",
        "hubspot": "ok",
        "outlook": "ok",
    }
    for row in rows.values():
        assert not [word for word in SENDS_TO_A_KEY if word in (row["next_step"] or "")]

    # Call prep is on from the start, written by the demo's own stand-in: no client is made.
    companies = await demo_site.get("/companies", params={"limit": 1})
    started = await demo_site.post(
        "/companies/preps", json={"company_key": companies["items"][0]["key"]}
    )
    made = started
    for _ in range(100):
        if made["status"] in ("failed", "ready"):
            break
        await asyncio.sleep(0.1)
        made = await demo_site.get(f"/companies/preps/{started['id']}")
    assert (made["status"], made["error"]) == ("ready", None)
    assert made["script"]["opener"]

    # And the Assistant's command, with call notes on: the same code as on live, other words.
    await demo_site.ok(
        "PATCH",
        "/settings",
        json={"values": {"call_notes_ai_enabled": True}},
    )
    told = await demo_site.browser.post(
        f"{API}/companies/assistant/command",
        json={"text": "Add a task to call Northwind tomorrow", "source": "typed"},
    )
    assert (told.status_code, told.json()["code"]) == (409, "assistant_off")
    assert told.json()["detail"] == assistant.NOT_IN_DEMO
