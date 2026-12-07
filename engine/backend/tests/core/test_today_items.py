"""Today's hook (PLAN-V35 T1-4, choice 7) as pure code: made-up projects, no database, no HubSpot
and no Claude.

- The order: Next up's items, then Waiting's, each the soonest due first, one with no due time
  after those, then the heaviest, then by id.
- Kept short: 5 from one project, 5 in each place; the heaviest stay.
- The person's ticks: an item that names a tick shows only to someone who has it.
- A project whose reader raises, or gives something that isn't a list of items, is left out with
  one log line, and the others still show. A bad item is left out on its own.
- No log line holds an item's words.

Made-up names only (Northwind, Pat Sample).
"""

import logging
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import APIRouter
from sqlalchemy.ext.asyncio import AsyncSession

from core import today_items
from core.apps import AppSpec
from core.auth.models import User
from core.today_items import (
    NEXT_UP_MOST,
    PER_PROJECT,
    WAITING_MOST,
    BadItem,
    TodayAsk,
    TodayItem,
    TodayItemOut,
    TodayReader,
    gather,
    in_order,
    shown,
)

NOW = datetime(2026, 12, 7, 1, 0, tzinfo=UTC)  # noon on Monday 7 Dec 2026 in Melbourne


class Savepoints:
    """A session that only counts its savepoints: how many began, and how many were undone."""

    def __init__(self) -> None:
        self.began = 0
        self.undone = 0

    @asynccontextmanager
    async def begin_nested(self) -> AsyncIterator[None]:
        self.began += 1
        try:
            yield
        except BaseException:
            self.undone += 1
            raise


def session(points: Savepoints | None = None) -> AsyncSession:
    return cast(AsyncSession, points or Savepoints())


def person(role: str = "staff", features: Sequence[str] = ()) -> User:
    return User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=list(features),
        password_hash="$argon2id$not-a-real-hash",
    )


def ask(user: User | None = None, *ticks: str) -> TodayAsk:
    return TodayAsk(user=user, now=NOW, may=lambda tick: tick in ticks)


def item(key: str, place: str = "next_up", **more: Any) -> TodayItem:
    values: dict[str, Any] = {
        "key": key,
        "kind": "claim_sent_back",
        "title": "Fix your claim",
        "link": "/finance/claims",
        "place": place,
        **more,
    }
    return TodayItem(**values)


def gives(*items: Any) -> TodayReader:
    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        return list(items)

    return read


def project(name: str, reader: TodayReader | None) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        today_items=reader,
    )


def ids(items: Sequence[TodayItemOut]) -> list[str]:
    return [one.id for one in items]


# --- One item, as the website gets it -----------------------------------------------------------


def test_an_item_as_the_api_sends_it() -> None:
    due = datetime(2026, 12, 7, 16, 0, tzinfo=timezone(timedelta(hours=11)))  # 4 pm in Melbourne
    made = shown(
        "finance",
        TodayItem(
            key="claims_to_approve",
            kind="claims_to_approve",
            title="Claims to approve",
            line="The oldest has waited 8 days",
            link="/finance/approve",
            place="waiting",
            due_at=due,
            weight=70,
            count=4,
            button="Approve",
            needs=("finance.approve",),
        ),
    )
    assert made.model_dump(mode="json") == {
        "id": "finance:claims_to_approve",
        "app": "finance",
        "kind": "claims_to_approve",
        "title": "Claims to approve",
        "line": "The oldest has waited 8 days",
        "link": "/finance/approve",
        "place": "waiting",
        "due_at": "2026-12-07T05:00:00Z",  # in UTC, whatever zone the project used
        "weight": 70,
        "count": 4,
        "button": "Approve",
    }  # `needs` stays on the server
    plain = shown("ops", item("handover:42", link="/ops/jobs/42"))
    assert (plain.line, plain.due_at, plain.weight, plain.count, plain.button) == (
        None,
        None,
        50,
        None,
        None,
    )


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"key": ""}, "key"),
        ({"key": "has a space"}, "key"),
        ({"key": "k" * 121}, "key"),
        ({"kind": "Claim"}, "kind"),
        ({"kind": "claim-sent-back"}, "kind"),
        ({"link": "https://example.test/finance"}, "link"),
        ({"link": "//example.test/finance"}, "link"),
        ({"link": "/\\example.test"}, "link"),
        ({"link": "finance/claims"}, "link"),
        ({"link": "/finance/my claims"}, "link"),
        ({"link": "javascript:alert(1)"}, "link"),
        ({"link": "/" + "x" * 300}, "link"),
        ({"title": ""}, "title"),
        ({"title": "   "}, "title"),
        ({"title": "Two\nlines"}, "title"),
        ({"line": ""}, "line"),
        ({"button": "b" * 25}, "button"),
        ({"place": "worth_a_call"}, "place"),
        ({"due_at": datetime(2026, 12, 7, 9, 0)}, "due_at"),  # no time zone: which 9 am?
        ({"weight": -1}, "weight"),
        ({"weight": 101}, "weight"),
        ({"count": 0}, "count"),  # nothing to do is no item, never a 0
        ({"count": -3}, "count"),
        ({"needs": "finance.approve"}, "needs"),  # one tick as text, not a list of ticks
    ],
)
def test_an_item_that_breaks_a_rule_is_refused_by_its_field_only(
    change: dict[str, Any], field: str
) -> None:
    secret = "Northwind owes Pat Sample"
    wrong = replace(item("claim:1", title=secret), **change)
    with pytest.raises(BadItem) as told:
        shown("finance", wrong)
    assert str(told.value) == field
    assert "Northwind" not in str(told.value)


def test_what_isnt_an_item_is_refused() -> None:
    with pytest.raises(BadItem):
        shown("finance", cast(TodayItem, {"key": "claim:1"}))


# --- The order, and how many --------------------------------------------------------------------


async def test_next_up_comes_first_then_waiting_each_soonest_due_first() -> None:
    hour = timedelta(hours=1)
    finance = gives(
        item("approve", "waiting", weight=40),
        item("sent_back", "next_up", weight=60),
        item("statement", "next_up", due_at=NOW + 30 * hour, weight=10),
    )
    calendar = gives(
        item("how_did_it_go:9", "next_up", due_at=NOW - hour, weight=20),  # late: the soonest
        item("brief:10", "next_up", due_at=NOW + hour, weight=90),
        item("brief:11", "next_up", due_at=NOW + hour, weight=95),  # same time: the heavier
        item("variations", "waiting", due_at=NOW + 2 * hour),
        item("quiet", "waiting", weight=40),  # same weight as finance's: by id
    )
    found = await gather(
        session(), [project("finance", finance), project("calendar", calendar)], ask()
    )
    assert [(one.place, one.id) for one in found] == [
        ("next_up", "calendar:how_did_it_go:9"),
        ("next_up", "calendar:brief:11"),
        ("next_up", "calendar:brief:10"),
        ("next_up", "finance:statement"),
        ("next_up", "finance:sent_back"),  # no due time: after every item that has one
        ("waiting", "calendar:variations"),
        ("waiting", "calendar:quiet"),
        ("waiting", "finance:approve"),
    ]
    # The order doesn't depend on which project was read first.
    turned = await gather(
        session(), [project("calendar", calendar), project("finance", finance)], ask()
    )
    assert ids(turned) == ids(found)


async def test_no_project_adds_anything_gives_an_empty_list() -> None:
    assert await gather(session(), [], ask()) == []
    points = Savepoints()
    nothing = [project("lead_finder", None), project("finance", gives())]
    assert await gather(session(points), nothing, ask()) == []
    assert points.began == 1  # a project with no reader isn't asked


async def test_one_project_adds_at_most_five_the_heaviest(
    caplog: pytest.LogCaptureFixture,
) -> None:
    many = gives(*(item(f"claim:{n}", weight=n * 10) for n in range(8)))
    with caplog.at_level(logging.INFO, logger="core.today_items"):
        found = await gather(session(), [project("finance", many)], ask())
    assert PER_PROJECT == 5
    assert sorted(ids(found)) == [f"finance:claim:{n}" for n in (3, 4, 5, 6, 7)]
    cut = [record for record in caplog.records if record.getMessage() == "today_items_cut"]
    assert [(r.__dict__["app"], r.__dict__["given"], r.__dict__["kept"]) for r in cut] == [
        ("finance", 8, 5)
    ]
    one = gives(item("claim:1"))
    assert ids(await gather(session(), [project("finance", one)], ask())) == ["finance:claim:1"]


async def test_each_place_holds_at_most_five_from_all_projects_the_heaviest_stay() -> None:
    assert (NEXT_UP_MOST, WAITING_MOST) == (5, 5)
    hour = timedelta(hours=1)
    specs = [
        project(
            name,
            gives(
                item("light", "next_up", weight=5, due_at=NOW + 5 * hour),  # due today, but light
                item("heavy", "next_up", weight=80 + n),
                item("mid", "next_up", weight=50 + n, due_at=NOW + (3 - n) * hour),
                item("wait", "waiting", weight=30),
            ),
        )
        for n, name in enumerate(("finance", "ops", "calendar"))
    ]
    found = await gather(session(), specs, ask())
    next_up = [one for one in found if one.place == "next_up"]
    # 9 were given. The two mids due within 2 hours stay first, then the heaviest: the three
    # light ones go, and finance's mid (50, due in 3 hours). The five that stay are in due
    # order: the mids by time, then the ones with no due time by weight.
    assert ids(next_up) == [
        "calendar:mid",
        "ops:mid",
        "calendar:heavy",
        "ops:heavy",
        "finance:heavy",
    ]
    assert ids([one for one in found if one.place == "waiting"]) == [
        "calendar:wait",
        "finance:wait",
        "ops:wait",
    ]  # under the limit: all three stay


def test_in_order_is_the_same_whatever_order_it_is_given() -> None:
    made = [
        shown("finance", item("b", weight=50)),
        shown("finance", item("a", weight=50)),
        shown("ops", item("a", "waiting", due_at=NOW)),
        shown("ops", item("z", due_at=NOW)),
    ]
    assert (
        ids(in_order(made, NOW))
        == ids(in_order(made[::-1], NOW))
        == [
            "ops:z",
            "finance:a",
            "finance:b",
            "ops:a",
        ]
    )
    assert in_order([], NOW) == []


async def test_a_late_item_is_never_cut_by_heavier_ones_with_no_due_time() -> None:
    late = item("sent_back", weight=10, due_at=NOW - timedelta(days=2))
    soon = item("statement", weight=10, due_at=NOW + timedelta(hours=2))  # the edge: still soon
    later = item("later", weight=10, due_at=NOW + timedelta(hours=2, seconds=1))
    heavy = [item(f"heavy:{n}", weight=90) for n in range(6)]
    # In one project (5 a project) and across projects (5 a place), the late two stay.
    found = await gather(session(), [project("finance", gives(*heavy, later, soon, late))], ask())
    assert ids(found) == [
        "finance:sent_back",
        "finance:statement",
        "finance:heavy:0",
        "finance:heavy:1",
        "finance:heavy:2",
    ]
    specs = [
        project("finance", gives(late, soon, later)),
        project("ops", gives(*heavy[:5])),
    ]
    assert ids(await gather(session(), specs, ask())) == [
        "finance:sent_back",
        "finance:statement",
        "ops:heavy:0",
        "ops:heavy:1",
        "ops:heavy:2",
    ]


async def test_a_long_title_or_line_is_cut_not_left_out() -> None:
    name = "Sample Logistics Pty Ltd " * 8
    long = item("handover", title=f"Hand over {name}".strip(), line=name * 2)
    (found,) = await gather(session(), [project("ops", gives(long))], ask())
    assert len(found.title) == 80 and found.title.endswith("…")
    assert found.title.startswith("Hand over Sample Logistics Pty Ltd")
    assert found.line is not None and len(found.line) == 140 and found.line.endswith("…")
    short = item("ok", title="x" * 80)
    (kept,) = await gather(session(), [project("ops", gives(short))], ask())
    assert kept.title == "x" * 80  # exactly at the limit: as it is


async def test_one_key_twice_shows_once() -> None:
    twice = gives(item("approve", "waiting", count=4), item("approve", "waiting", count=9))
    found = await gather(session(), [project("finance", twice)], ask())
    assert [(one.id, one.count) for one in found] == [("finance:approve", 4)]
    # Of the two, the one that would stay first is kept: the late one, then the heavier.
    late = gives(item("fix", weight=90), item("fix", weight=10, due_at=NOW - timedelta(days=1)))
    found = await gather(session(), [project("finance", late)], ask())
    assert [(one.id, one.weight) for one in found] == [("finance:fix", 10)]
    heavier = gives(item("fix", weight=10), item("fix", weight=90))
    found = await gather(session(), [project("finance", heavier)], ask())
    assert [(one.id, one.weight) for one in found] == [("finance:fix", 90)]
    # The same key in two projects is two items: the project's name is part of the id.
    both = [project("finance", gives(item("due"))), project("ops", gives(item("due")))]
    assert ids(await gather(session(), both, ask())) == ["finance:due", "ops:due"]


# --- The person's ticks -------------------------------------------------------------------------


async def test_an_item_that_names_a_tick_shows_only_with_it() -> None:
    reader = gives(
        item("approve", "waiting", needs=("finance.approve",)),
        item("either", "waiting", needs=("finance.approve", "finance.card_coding")),
        item("mine"),  # no tick named: everyone, like their own claim sent back
    )
    specs = [project("finance", reader)]
    assert ids(await gather(session(), specs, ask(person()))) == ["finance:mine"]
    coder = ask(person(), "finance.card_coding")
    assert ids(await gather(session(), specs, coder)) == ["finance:mine", "finance:either"]
    approver = ask(person(), "finance.approve")
    assert len(await gather(session(), specs, approver)) == 3


async def test_the_reader_is_told_who_asks() -> None:
    seen: list[TodayAsk] = []

    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        seen.append(who)
        return [item("approve", "waiting")] if who.may("finance.approve") else []

    pat = person("viewer", ["finance.approve"])
    asked = ask(pat, "finance.approve")
    found = await gather(session(), [project("finance", read)], asked)
    assert ids(found) == ["finance:approve"]
    assert seen == [asked]
    assert (asked.user_id, asked.viewer, asked.now) == (pat.id, True, NOW)
    nobody = ask(None)  # sign-in off: nobody is "me"
    assert (nobody.user_id, nobody.viewer) == (None, False)
    assert await gather(session(), [project("finance", read)], nobody) == []


# --- A broken project ---------------------------------------------------------------------------


async def test_a_reader_that_raises_is_left_out_and_the_others_still_show(
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def broken(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        raise RuntimeError("Northwind's claim by pat@example.test couldn't be read")

    points = Savepoints()
    specs = [
        project("finance", gives(item("sent_back"))),
        project("ops", broken),
        project("calendar", gives(item("brief:10"))),
    ]
    with caplog.at_level(logging.INFO, logger="core.today_items"):
        found = await gather(session(points), specs, ask())
    assert ids(found) == ["calendar:brief:10", "finance:sent_back"]
    assert (points.began, points.undone) == (3, 1)  # its read was undone, the others kept
    failed = [r for r in caplog.records if r.getMessage() == "today_items_failed"]
    assert [(r.levelname, r.__dict__["app"], r.__dict__["error"]) for r in failed] == [
        ("WARNING", "ops", "RuntimeError")
    ]  # one line: the project and the error's type
    assert len(caplog.records) == 1
    everything = " ".join(str(record.__dict__) for record in caplog.records)
    assert "Northwind" not in everything and "pat@" not in everything


@pytest.mark.parametrize("given", [None, "claims", 7, {"key": "claim:1"}])
async def test_a_reader_that_gives_no_list_of_items_is_left_out(
    given: Any, caplog: pytest.LogCaptureFixture
) -> None:
    async def wrong(db: AsyncSession, who: TodayAsk) -> Any:
        return given

    specs = [project("finance", wrong), project("ops", gives(item("handover:42")))]
    with caplog.at_level(logging.WARNING, logger="core.today_items"):
        found = await gather(session(), specs, ask())
    assert ids(found) == ["ops:handover:42"]
    assert [r.getMessage() for r in caplog.records] in (
        ["today_items_failed"],
        ["today_items_left_out"],  # a dict is a list of its keys: none of them is an item
    )


async def test_a_bad_item_is_left_out_on_its_own_with_one_log_line(
    caplog: pytest.LogCaptureFixture,
) -> None:
    reader = gives(
        item("good"),
        item("elsewhere", link="https://example.test/claims", title="Northwind's claim"),
        item("no_zone", due_at=datetime(2026, 12, 7, 9, 0), title="Pat Sample's claim"),
        "not an item",
        item("also_elsewhere", link="//example.test"),
    )
    with caplog.at_level(logging.WARNING, logger="core.today_items"):
        found = await gather(session(), [project("finance", reader)], ask())
    assert ids(found) == ["finance:good"]
    assert len(caplog.records) == 1
    record = caplog.records[0]
    assert (record.getMessage(), record.__dict__["app"], record.__dict__["count"]) == (
        "today_items_left_out",
        "finance",
        4,
    )
    assert record.__dict__["error"] == "due_at; link; not a TodayItem"
    assert "Northwind" not in str(record.__dict__) and "Pat Sample" not in str(record.__dict__)


async def test_a_project_with_a_name_that_isnt_a_plain_word_is_never_asked() -> None:
    points = Savepoints()
    odd = replace(project("finance", gives(item("due"))), name="Finance: claims")
    assert await gather(session(points), [odd], ask()) == []
    assert points.began == 0


async def test_a_project_that_says_nothing_about_today_adds_nothing() -> None:
    """Some tests, and any later stand-in, load a project that is not a whole `AppSpec`."""
    points = Savepoints()
    specs = cast(
        Sequence[AppSpec],
        [SimpleNamespace(jobs=()), SimpleNamespace(today_items=gives(item("due")))],
    )
    assert await gather(session(points), specs, ask()) == []
    assert points.began == 0


def test_the_hook_is_in_core_and_names_no_project() -> None:
    """Core never imports from apps: the hook only reads `AppSpec.today_items`."""
    source = today_items.__file__
    assert source is not None
    with open(source, encoding="utf-8") as file:
        text = file.read()
    assert "from apps" not in text and "import apps" not in text
