"""PLAN-V35 T2-2: the approver's side of claims, on the real app and the test database.

- an approver never approves, sends back, marks paid or un-approves their own claim: one claim
  is a 403, and in a batch their own are left with the reason and the rest is done;
- the flags: no receipt, over the claim limit, waiting 8 Melbourne days, in the answer and as
  filters;
- the steps: approve, undo, send back, pay, each in the right step only, and a second click
  changes nothing and says why;
- a claim that was sent back is sent again by its person's fix;
- an approver decides only what they read: a claim its person changed after the approver opened
  it is left as it was (`changed`), on approve, send back, mark paid and undo, one or many;
- the pay run: one line a claim, a total a person, and the totals add up; a cell that could run
  as a formula is made safe.

Every name is made up.
"""

import asyncio
import csv
import io
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from itertools import pairwise
from typing import Any

import httpx
import pytest

from core.auth.models import User
from core.prefs.models import Setting
from tests.core.auth_world import World, make_platform_admin
from tests.finance.helpers import (
    API,
    APPROVE,
    NOW,
    PNG,
    as_person,
    as_read,
    claim_row,
    decide,
    mark_of,
    person,
    send_back,
    sent,
    set_claim,
)

pytestmark = pytest.mark.integration

LIST = f"{API}/approver/claims"


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


def problem(answer: httpx.Response) -> dict[str, Any]:
    assert answer.headers["content-type"].startswith("application/problem+json"), answer.text
    body: dict[str, Any] = answer.json()
    return body


async def post(browser: httpx.AsyncClient, what: str, *ids: str, **more: Any) -> httpx.Response:
    return await decide(browser, what, *ids, **more)


def skipped(answer: httpx.Response) -> dict[str, str]:
    assert answer.status_code == 200, answer.text
    return {item["id"]: item["reason"] for item in answer.json()["skipped"]}


def done(answer: httpx.Response) -> list[str]:
    assert answer.status_code == 200, answer.text
    return [item["id"] for item in answer.json()["done"]]


async def status_of(world: World, claim_id: str) -> str:
    return (await claim_row(world, claim_id)).status


# --- Never their own claim -----------------------------------------------------------------------


async def test_an_approver_cant_approve_send_back_pay_or_undo_their_own_claim(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "lee", APPROVE)
    async with as_person(world, "pat") as browser:
        own = await sent(browser)
        assert own["actions"] == ["edit", "withdraw"]  # nothing an approver does
        listed = (await browser.get(LIST)).json()["items"]
        assert [item["actions"] for item in listed] == [["edit", "withdraw"]]

        approve = await post(browser, "approve", own["id"])
        assert approve.status_code == 403
        body = problem(approve)
        assert body["code"] == "own_claim" and body["title"] == "That's your own claim"
        assert "Another approver" in body["detail"]
        back = await send_back(browser, own["id"])
        assert back.status_code == 403 and problem(back)["code"] == "own_claim"
        assert await status_of(world, own["id"]) == "sent"
    async with as_person(world, "lee") as browser:  # another approver approves it
        assert done(await post(browser, "approve", own["id"])) == [own["id"]]
    async with as_person(world, "pat") as browser:
        for what in ("pay", "undo-approve"):
            answer = await post(browser, what, own["id"])
            assert answer.status_code == 403 and problem(answer)["code"] == "own_claim", what
        mine = (await browser.get(f"{API}/claims/{own['id']}")).json()
        assert mine["status"] == "approved" and mine["actions"] == []
    row = await claim_row(world, own["id"])
    assert row.status == "approved" and row.decided_by != pat.id and row.paid_on is None


async def test_a_batch_leaves_the_approvers_own_claims_and_does_the_rest(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        first, second = await sent(browser), await sent(browser, what_for="Parking")
    async with as_person(world, "pat") as browser:
        own = await sent(browser, what_for="Pat's lunch")
        missing = str(uuid.uuid4())
        answer = await post(browser, "approve", first["id"], own["id"], second["id"], missing)
        assert done(answer) == [first["id"], second["id"]]
        assert skipped(answer) == {own["id"]: "own_claim", missing: "not_found"}
        words = {item["id"]: item["detail"] for item in answer.json()["skipped"]}
        assert words[own["id"]] == "It is your own claim. Another approver has to do this."
        assert {item["status"] for item in answer.json()["done"]} == {"approved"}
        assert answer.json()["done"][0]["decided_by"] == {"id": str(pat.id), "name": "Pat Sample"}
        assert answer.json()["done"][0]["actions"] == ["undo_approve", "mark_paid"]
    assert await status_of(world, own["id"]) == "sent"
    # An admin's own claim is the same: no role is above the rule.
    async with as_person(world, "alkhair") as browser:
        boss_own = await sent(browser, what_for="Boss's lunch")
        answer = await post(browser, "approve", boss_own["id"], own["id"])
        assert done(answer) == [own["id"]] and skipped(answer) == {boss_own["id"]: "own_claim"}
    assert await status_of(world, boss_own["id"]) == "sent"


async def test_only_an_approver_who_may_change_things_decides(world: World, boss: User) -> None:
    await person(world, "jo")
    await person(world, "sam")  # no tick
    await person(world, "vic", APPROVE, role="viewer")  # the tick, but a Viewer
    async with as_person(world, "jo") as browser:
        made = await sent(browser)
    async with as_person(world, "vic") as browser:
        listed = (await browser.get(LIST)).json()
        assert listed["total"] == 1 and listed["can_decide"] is False
        assert listed["items"][0]["actions"] == []
        assert (await browser.get(f"{API}/approver/pay-run.csv")).status_code == 200
        for answer in (
            await post(browser, "approve", made["id"]),
            await post(browser, "undo-approve", made["id"]),
            await post(browser, "pay", made["id"]),
            await send_back(browser, made["id"]),
        ):
            assert answer.status_code == 403 and problem(answer)["code"] == "viewer_read_only"
    for login in ("sam", "jo"):
        async with as_person(world, login) as browser:
            for answer in (
                await browser.get(LIST),
                await browser.get(f"{API}/approver/pay-run.csv"),
                await post(browser, "approve", made["id"]),
                await post(browser, "undo-approve", made["id"]),
                await post(browser, "pay", made["id"]),
                await send_back(browser, made["id"]),
            ):
                assert answer.status_code == 403, login
                assert problem(answer)["code"] == "feature_not_allowed"
                assert "Approve claims" in problem(answer)["detail"]
    assert await status_of(world, made["id"]) == "sent"


# --- The steps -----------------------------------------------------------------------------------


async def test_approve_undo_approve_and_pay_each_only_in_the_right_step(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, spent_on="2026-12-02")
    one = made["id"]
    async with as_person(world, "pat") as browser:
        # Not approved yet: it can't be paid or un-approved.
        for what in ("pay", "undo-approve"):
            assert skipped(await post(browser, what, one)) == {one: "not_approved"}
        assert await status_of(world, one) == "sent"

        assert done(await post(browser, "approve", one)) == [one]
        again = await post(browser, "approve", one)  # a second click
        assert done(again) == [] and skipped(again) == {one: "already_approved"}
        assert again.json()["skipped"][0]["detail"] == "It was approved already."
        back = await send_back(browser, one)
        assert back.status_code == 409 and problem(back)["code"] == "already_approved"

        # Undo: back to Sent, as it was, and it can be approved again.
        undone = await post(browser, "undo-approve", one)
        assert done(undone) == [one]
        claim = undone.json()["done"][0]
        assert (claim["status"], claim["decided_by"], claim["decided_at"]) == ("sent", None, None)
        assert claim["sent_at"] == made["sent_at"]
        assert skipped(await post(browser, "undo-approve", one)) == {one: "not_approved"}
        assert done(await post(browser, "approve", one)) == [one]

        # The pay date: never after today, never before the day of the spend.
        late = await post(browser, "pay", one, paid_on="2026-12-05")
        assert late.status_code == 422
        assert [error["field"] for error in problem(late)["errors"]] == ["body.paid_on"]
        early = await post(browser, "pay", one, paid_on="2026-12-01")
        assert skipped(early) == {one: "pay_date_before_claim"}
        assert await status_of(world, one) == "approved"

        paid = await post(browser, "pay", one)  # no date: today in Melbourne
        assert done(paid) == [one]
        claim = paid.json()["done"][0]
        assert (claim["status"], claim["paid_on"]) == ("paid", "2026-12-04")
        assert claim["paid_by"] == {"id": str(pat.id), "name": "Pat Sample"}
        assert claim["actions"] == [] and claim["days_waiting"] is None

        # Paid is the end: nothing moves it, and each answer says so.
        for what in ("pay", "undo-approve", "approve"):
            assert skipped(await post(browser, what, one)) == {one: "already_paid"}, what
        back = await send_back(browser, one)
        assert back.status_code == 409 and problem(back)["code"] == "already_paid"
        assert problem(back)["detail"] == "It was paid already."
    async with as_person(world, "jo") as browser:  # nor can its person change it now
        for answer in (
            await browser.patch(f"{API}/claims/{one}", json={"amount": "1.00"}),
            await browser.post(f"{API}/claims/{one}/withdraw"),
            await browser.put(f"{API}/claims/{one}/receipt", files={"file": ("a.png", PNG)}),
            await browser.delete(f"{API}/claims/{one}/receipt"),
        ):
            assert answer.status_code == 409 and problem(answer)["code"] == "already_paid"
    row = await claim_row(world, one)
    assert (row.status, row.amount_cents, str(row.paid_on)) == ("paid", 2740, "2026-12-04")


async def test_the_pay_date_can_be_an_earlier_day_and_is_melbournes_today_by_default(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    # Sent at 11:30 pm on 2 December in Melbourne (12:30 pm in UTC).
    world.clock.now = datetime(2026, 12, 2, 12, 30, tzinfo=UTC)
    async with as_person(world, "jo") as browser:
        first = await sent(browser, spent_on="2026-12-01")
        second = await sent(browser, spent_on="2026-12-01")
    # 9 pm on 3 December in UTC is 8 am on 4 December in Melbourne: the pay date is the 4th.
    world.clock.now = datetime(2026, 12, 3, 21, 0, tzinfo=UTC)
    async with as_person(world, "pat") as browser:
        assert len(done(await post(browser, "approve", first["id"], second["id"]))) == 2
        paid = await post(browser, "pay", first["id"])
        assert paid.json()["done"][0]["paid_on"] == "2026-12-04"
        # The day it was sent, in Melbourne, is the earliest pay date.
        chosen = await post(browser, "pay", second["id"], paid_on="2026-12-02")
        assert chosen.json()["done"][0]["paid_on"] == "2026-12-02"


async def test_a_pay_date_before_the_day_the_claim_was_sent_is_left_with_why(
    world: World, boss: User
) -> None:
    """Spent on 1 December, sent on 8 December: a pay date of 2 December would count 0 days to
    repay for a claim that waited. It is left, in a batch too, and the rest is paid."""
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    world.clock.now = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)
    async with as_person(world, "jo") as browser:
        early = (await sent(browser, spent_on="2026-12-01", what_for="Sent on the 1st"))["id"]
    # 8 am on 8 December in Melbourne, which is still 7 December in UTC.
    world.clock.now = datetime(2026, 12, 7, 21, 0, tzinfo=UTC)
    async with as_person(world, "jo") as browser:
        late = (await sent(browser, spent_on="2026-12-01", what_for="Sent on the 8th"))["id"]
    world.clock.now = datetime(2026, 12, 9, 1, 0, tzinfo=UTC)
    async with as_person(world, "pat") as browser:
        assert done(await post(browser, "approve", early, late)) == [early, late]
        answer = await post(browser, "pay", early, late, paid_on="2026-12-02")
        assert done(answer) == [early] and skipped(answer) == {late: "pay_date_before_sent"}
        assert answer.json()["skipped"][0]["detail"] == (
            "The pay date is before the day the claim was sent."
        )
        row = await claim_row(world, late)
        assert (row.status, row.paid_on) == ("approved", None)
        # The 7th is the day before it was sent in Melbourne (though the same day in UTC).
        day_before = await post(browser, "pay", late, paid_on="2026-12-07")
        assert skipped(day_before) == {late: "pay_date_before_sent"}
        # The day it was sent is early enough.
        paid = await post(browser, "pay", late, paid_on="2026-12-08")
        assert done(paid) == [late] and paid.json()["done"][0]["paid_on"] == "2026-12-08"


async def test_a_claim_sent_again_cant_be_paid_before_its_last_send(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    world.clock.now = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)
    async with as_person(world, "jo") as browser:
        one = (await sent(browser, spent_on="2026-12-01"))["id"]
    async with as_person(world, "pat") as browser:
        assert (await send_back(browser, one)).status_code == 200
    world.clock.now = datetime(2026, 12, 5, 3, 0, tzinfo=UTC)
    async with as_person(world, "jo") as browser:  # fixed on the 5th: sent again from then
        assert (await browser.patch(f"{API}/claims/{one}", json={})).json()["status"] == "sent"
    async with as_person(world, "pat") as browser:
        assert done(await post(browser, "approve", one)) == [one]
        early = await post(browser, "pay", one, paid_on="2026-12-03")
        assert skipped(early) == {one: "pay_date_before_sent"}
        assert done(await post(browser, "pay", one, paid_on="2026-12-05")) == [one]


async def test_a_claim_sent_back_needs_a_note_and_its_fix_sends_it_again(
    world: World, boss: User
) -> None:
    pat = await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=None)
    one, back_url = made["id"], f"{LIST}/{made['id']}/send-back"
    async with as_person(world, "pat") as browser:
        mark = {"updated_at": await mark_of(browser, one)}
        for body in (mark, {"note": "", **mark}, {"note": "   ", **mark}):
            refused = await browser.post(back_url, json=body)
            assert refused.status_code == 422, body
            assert [error["field"] for error in problem(refused)["errors"]] == ["body.note"]
        # The mark the approver read is needed: a note alone sends nothing back.
        blind = await browser.post(back_url, json={"note": "Please add the receipt."})
        assert blind.status_code == 422
        assert [error["field"] for error in problem(blind)["errors"]] == ["body.updated_at"]
        assert await status_of(world, one) == "sent"
        back = await send_back(browser, one, "Please add the receipt.")
        assert back.status_code == 200, back.text
        claim = back.json()
        assert (claim["status"], claim["status_word"]) == ("sent_back", "Sent back")
        assert claim["send_back_note"] == "Please add the receipt."
        assert claim["decided_by"] == {"id": str(pat.id), "name": "Pat Sample"}
        assert claim["actions"] == [] and claim["days_waiting"] is None
        again = await send_back(browser, one, "Again")  # a second click
        assert again.status_code == 409 and problem(again)["code"] == "already_sent_back"
        assert problem(again)["detail"] == "It was sent back already."
        # Sent back, it can't be approved or paid until its person fixes it.
        assert skipped(await post(browser, "approve", one)) == {one: "already_sent_back"}
        assert skipped(await post(browser, "pay", one)) == {one: "already_sent_back"}
        gone = await send_back(browser, str(uuid.uuid4()), "Fix")
        assert gone.status_code == 404 and problem(gone)["code"] == "claim_not_found"
    world.clock.advance(minutes=20)
    async with as_person(world, "jo") as browser:
        mine = (await browser.get(f"{API}/claims/{one}")).json()
        assert mine["actions"] == ["edit", "withdraw"]
        fixed = await browser.put(f"{API}/claims/{one}/receipt", files={"file": ("a.png", PNG)})
        assert fixed.status_code == 200, fixed.text
        claim = fixed.json()
        assert claim["status"] == "sent" and claim["decided_by"] is None  # sent again
        assert claim["sent_at"].startswith("2026-12-04T09:20:00")  # from now
        assert claim["send_back_note"] == "Please add the receipt."  # what was asked stays
    async with as_person(world, "pat") as browser:
        assert done(await post(browser, "approve", one)) == [one]


async def test_an_edit_of_a_sent_back_claim_sends_it_again_even_with_nothing_changed(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        first, second, third = await sent(browser), await sent(browser), await sent(browser)
    async with as_person(world, "pat") as browser:
        for claim in (first, second, third):
            back = await send_back(browser, claim["id"])
            assert back.status_code == 200
    world.clock.advance(minutes=5)
    async with as_person(world, "jo") as browser:
        edited = await browser.patch(f"{API}/claims/{first['id']}", json={"amount": "30.00"})
        assert (edited.json()["status"], edited.json()["amount"]) == ("sent", "30.00")
        assert edited.json()["sent_at"].startswith("2026-12-04T09:05:00")
        same = await browser.patch(f"{API}/claims/{second['id']}", json={})
        assert same.json()["status"] == "sent"
        gone = await browser.post(f"{API}/claims/{third['id']}/withdraw")
        assert gone.json()["status"] == "withdrawn"  # a sent-back claim can be withdrawn too
    async with as_person(world, "pat") as browser:
        answer = await post(browser, "approve", third["id"])
        assert skipped(answer) == {third["id"]: "withdrawn"}
        assert answer.json()["skipped"][0]["detail"] == "Its person withdrew it."


async def test_two_approvers_clicking_at_once_never_both_act(world: World, boss: User) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "lee", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        ids = [(await sent(browser, what_for=f"Taxi {number}"))["id"] for number in range(4)]
    async with as_person(world, "pat") as pat, as_person(world, "lee") as lee:
        answers = await asyncio.gather(post(pat, "approve", *ids), post(lee, "approve", *ids))
        changed = [claim_id for answer in answers for claim_id in done(answer)]
        assert sorted(changed) == sorted(ids)  # each claim approved once, by one of the two
        left = [reason for answer in answers for reason in skipped(answer).values()]
        assert left == ["already_approved"] * 4
        # Approve and send back at the same moment: one of the two lands.
        other = (await sent_by(world, "jo"))["id"]
        approve, back = await asyncio.gather(
            post(pat, "approve", other),
            send_back(lee, other),
        )
        landed = (len(done(approve)), back.status_code)
        assert landed in ((1, 409), (0, 200)), landed
    final = await status_of(world, other)
    assert final == ("approved" if landed == (1, 409) else "sent_back")


async def sent_by(world: World, login: str, **changes: Any) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        return await sent(browser, **changes)


async def test_a_batch_takes_100_claims_at_most_and_a_claim_once(world: World, boss: User) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    made = await sent_by(world, "jo")
    async with as_person(world, "pat") as browser:
        too_many = await post(browser, "approve", *[str(uuid.uuid4()) for _ in range(101)])
        assert too_many.status_code == 422
        assert (await post(browser, "approve")).status_code == 422  # none
        twice = await post(browser, "approve", made["id"], made["id"])
        assert done(twice) == [made["id"]] and skipped(twice) == {}
        read = await as_read(browser, made["id"])
        extra = await browser.post(
            f"{LIST}/approve", json={"claims": read, "decided_by": str(uuid.uuid4())}
        )
        assert extra.status_code == 422  # nothing but the claims
        # Ids alone, with no mark of what was read, decide nothing.
        for body in ({"ids": [made["id"]]}, {"claims": [{"id": made["id"]}]}):
            assert (await browser.post(f"{LIST}/approve", json=body)).status_code == 422, body
        naive = [{"id": made["id"], "updated_at": "2026-12-04T09:00:00"}]  # no time zone
        assert (await browser.post(f"{LIST}/approve", json={"claims": naive})).status_code == 422


# --- An approver decides what they read ----------------------------------------------------------


async def change_amount_and_drop_receipt(world: World, login: str, claim_id: str) -> None:
    """The claim's own person makes it A$5,000.00 and takes its receipt away."""
    async with as_person(world, login) as browser:
        edited = await browser.patch(f"{API}/claims/{claim_id}", json={"amount": "5000.00"})
        assert edited.status_code == 200, edited.text
        bare = await browser.delete(f"{API}/claims/{claim_id}/receipt")
        assert bare.status_code == 200 and bare.json()["receipt"] is None


async def test_approve_and_send_back_leave_a_claim_that_changed_after_it_was_read(
    world: World, boss: User
) -> None:
    """Alex opens Sam's claim at A$50.00 with a receipt. Sam makes it A$5,000.00 and takes the
    receipt away. Alex's Approve, and Alex's Send back, change nothing."""
    await person(world, "alex", APPROVE)
    await person(world, "sam")
    async with as_person(world, "sam") as browser:
        made = await sent(browser, amount="50.00")
    one = made["id"]
    async with as_person(world, "alex") as browser:
        (read,) = await as_read(browser, one)  # what Alex is looking at
        assert read["updated_at"] == made["updated_at"]
    await change_amount_and_drop_receipt(world, "sam", one)

    async with as_person(world, "alex") as browser:
        approve = await browser.post(f"{LIST}/approve", json={"claims": [read]})
        assert done(approve) == [] and skipped(approve) == {one: "changed"}
        assert approve.json()["skipped"][0]["detail"] == (
            "It changed since it was last read. Open it again."
        )
        stale = {"note": "Fix it", "updated_at": read["updated_at"]}
        back = await browser.post(f"{LIST}/{one}/send-back", json=stale)
        assert back.status_code == 409 and problem(back)["code"] == "changed"
        row = await claim_row(world, one)
        assert (row.status, row.amount_cents, row.decided_by) == ("sent", 500000, None)

        # Alex looks again, sees A$5,000.00 and no receipt, and may then decide.
        now = (await browser.get(f"{API}/claims/{one}")).json()
        assert (now["amount"], now["receipt"]) == ("5000.00", None)
        assert now["flags"] == ["no_receipt", "over_limit"]
        assert now["updated_at"] != read["updated_at"]
        assert done(await post(browser, "approve", one)) == [one]


async def test_every_change_its_person_makes_moves_the_claims_mark(
    world: World, boss: User
) -> None:
    """The clock stands still here, and the mark still moves each time: an edit, a new receipt,
    a swapped one, one taken away, and a withdrawal."""
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=None)
        url = f"{API}/claims/{made['id']}"
        marks = [made["updated_at"]]
        for answer in (
            await browser.patch(url, json={"note": "For the site visit"}),
            await browser.put(f"{url}/receipt", files={"file": ("a.png", PNG)}),
            await browser.put(f"{url}/receipt", files={"file": ("b.png", PNG + b"more")}),
            await browser.delete(f"{url}/receipt"),
            await browser.post(f"{url}/withdraw"),
        ):
            assert answer.status_code == 200, answer.text
            marks.append(answer.json()["updated_at"])
        times = [datetime.fromisoformat(mark) for mark in marks]
        assert len(times) == 6
        assert all(before < after for before, after in pairwise(times))  # each after the last
        # Nothing changed: the mark stays, so an approver who read it may still decide.
        other = await sent(browser)
        same = await browser.patch(f"{API}/claims/{other['id']}", json={"amount": "27.40"})
        bare = await sent(browser, file=None)
        none = await browser.delete(f"{API}/claims/{bare['id']}/receipt")
        assert same.json()["updated_at"] == other["updated_at"]
        assert none.json()["updated_at"] == bare["updated_at"]


@pytest.mark.parametrize("what", ["pay", "undo-approve"])
async def test_mark_paid_and_undo_leave_a_claim_that_changed_after_it_was_read(
    world: World, boss: User, what: str
) -> None:
    """Alex sees Sam's claim Approved at A$50.00. Lee undoes the approval, Sam makes it
    A$5,000.00 with no receipt, and Lee approves it again. Alex's Mark paid, and Alex's Undo,
    change nothing: the claim on Alex's screen isn't the claim any more."""
    await person(world, "alex", APPROVE)
    await person(world, "lee", APPROVE)
    await person(world, "sam")
    async with as_person(world, "sam") as browser:
        made = await sent(browser, amount="50.00")
    one = made["id"]
    async with as_person(world, "lee") as browser:
        assert done(await post(browser, "approve", one)) == [one]
    async with as_person(world, "alex") as browser:
        (read,) = await as_read(browser, one)  # Approved, A$50.00, with a receipt
    async with as_person(world, "lee") as browser:
        assert done(await post(browser, "undo-approve", one)) == [one]
    await change_amount_and_drop_receipt(world, "sam", one)
    async with as_person(world, "lee") as browser:
        assert done(await post(browser, "approve", one)) == [one]

    async with as_person(world, "alex") as browser:
        answer = await browser.post(f"{LIST}/{what}", json={"claims": [read]})
        assert done(answer) == [] and skipped(answer) == {one: "changed"}
        row = await claim_row(world, one)
        assert (row.status, row.amount_cents, row.paid_on) == ("approved", 500000, None)
        assert done(await post(browser, what, one)) == [one]  # read again, it goes through


@pytest.mark.parametrize(
    ("what", "approved_first"),
    [("approve", False), ("pay", True), ("undo-approve", True)],
)
async def test_a_batch_does_the_claims_as_read_and_leaves_the_one_that_changed(
    world: World, boss: User, what: str, approved_first: bool
) -> None:
    await person(world, "alex", APPROVE)
    await person(world, "lee", APPROVE)
    await person(world, "sam")
    async with as_person(world, "sam") as browser:
        first = (await sent(browser, what_for="Taxi"))["id"]
        stale = (await sent(browser, what_for="Lunch", amount="50.00"))["id"]
        last = (await sent(browser, what_for="Parking"))["id"]
    ids = [first, stale, last]
    async with as_person(world, "lee") as lee, as_person(world, "alex") as alex:
        if approved_first:
            assert done(await post(lee, "approve", *ids)) == ids
        read = await as_read(alex, *ids)  # the list on Alex's screen
        if approved_first:
            assert done(await post(lee, "undo-approve", stale)) == [stale]
        await change_amount_and_drop_receipt(world, "sam", stale)
        if approved_first:
            assert done(await post(lee, "approve", stale)) == [stale]

        answer = await alex.post(f"{LIST}/{what}", json={"claims": read})
        assert done(answer) == [first, last]
        assert skipped(answer) == {stale: "changed"}
    expected = "approved" if approved_first else "sent"
    row = await claim_row(world, stale)
    assert (row.status, row.amount_cents, row.paid_on) == (expected, 500000, None)
    final = {"approve": "approved", "pay": "paid", "undo-approve": "sent"}[what]
    assert await status_of(world, first) == final and await status_of(world, last) == final


# --- Flags and filters ---------------------------------------------------------------------------


async def test_with_no_step_picked_what_waits_comes_before_what_is_finished(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = {
            name: await sent(browser, what_for=name)
            for name in ("Withdrawn", "Paid", "Sent back", "Approved", "Sent old", "Sent new")
        }
        assert (
            await browser.post(f"{API}/claims/{made['Withdrawn']['id']}/withdraw")
        ).status_code == 200
    # The finished ones were sent first: by the wait alone they would lead the list.
    days = {"Withdrawn": 1, "Paid": 2, "Sent back": 3, "Approved": 4, "Sent old": 5}
    for name, day in days.items():
        await set_claim(world, made[name]["id"], sent_at=datetime(2026, 11, day, tzinfo=UTC))
    async with as_person(world, "pat") as browser:
        approved = await decide(browser, "approve", made["Paid"]["id"], made["Approved"]["id"])
        assert len(approved.json()["done"]) == 2
        assert len((await decide(browser, "pay", made["Paid"]["id"])).json()["done"]) == 1
        assert (await send_back(browser, made["Sent back"]["id"], "Fix it")).status_code == 200

        async def order(**params: Any) -> list[str]:
            answer = await browser.get(LIST, params=params)
            assert answer.status_code == 200, answer.text
            return [item["what_for"] for item in answer.json()["items"]]

        # No step picked: to approve, then to pay, then to fix, each the longest wait first;
        # then what is finished.
        assert await order() == [
            "Sent old",
            "Sent new",
            "Approved",
            "Sent back",
            "Withdrawn",
            "Paid",
        ]
        # A page starts where the last one ended.
        assert await order(limit=2, offset=2) == ["Approved", "Sent back"]
        # A picked step, as a link from Today or Reporting carries, is by the wait alone.
        assert await order(status=["paid", "sent"]) == ["Paid", "Sent old", "Sent new"]
        assert await order(status=["sent", "approved"]) == ["Approved", "Sent old", "Sent new"]
        # The newest first is by the time alone, whatever the step.
        assert await order(sort="newest") == [
            "Sent new",
            "Sent old",
            "Approved",
            "Sent back",
            "Paid",
            "Withdrawn",
        ]


async def test_the_flags_no_receipt_over_the_limit_and_waiting_8_melbourne_days(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        plain = await sent(browser, what_for="Plain")
        bare = await sent(browser, what_for="No receipt", file=None)
        at_limit = await sent(browser, what_for="At the limit", amount="500.00")
        over = await sent(browser, what_for="Over the limit", amount="500.01")
        seven = await sent(browser, what_for="Seven days")
        eight = await sent(browser, what_for="Eight days")
        all_three = await sent(browser, what_for="All three", amount="900.00", file=None)
    # Sent at 12:30 am on 27 November in Melbourne: 7 days on 4 December. An hour earlier, at
    # 11:30 pm on the 26th: 8 days.
    await set_claim(world, seven["id"], sent_at=datetime(2026, 11, 26, 13, 30, tzinfo=UTC))
    await set_claim(world, eight["id"], sent_at=datetime(2026, 11, 26, 12, 30, tzinfo=UTC))
    await set_claim(world, all_three["id"], sent_at=datetime(2026, 11, 1, 0, 0, tzinfo=UTC))

    async with as_person(world, "pat") as browser:

        async def names(**params: Any) -> list[str]:
            answer = await browser.get(LIST, params={"limit": 100, **params})
            assert answer.status_code == 200, answer.text
            return sorted(item["what_for"] for item in answer.json()["items"])

        listed = (await browser.get(LIST)).json()
        flags = {item["what_for"]: item["flags"] for item in listed["items"]}
        assert flags == {
            "Plain": [],
            "No receipt": ["no_receipt"],
            "At the limit": [],  # exactly the limit isn't over it
            "Over the limit": ["over_limit"],
            "Seven days": [],
            "Eight days": ["waiting"],
            "All three": ["no_receipt", "over_limit", "waiting"],
        }
        waits = {item["what_for"]: item["days_waiting"] for item in listed["items"]}
        assert (waits["Seven days"], waits["Eight days"], waits["Plain"]) == (7, 8, 0)
        words = {item["what_for"]: item["flag_words"] for item in listed["items"]}
        assert words["All three"] == ["No receipt", "Over the limit", "Waiting 8 days"]
        assert listed["claim_limit"] == "500.00" and listed["can_decide"] is True
        # The longest wait first.
        assert [item["what_for"] for item in listed["items"]][:3] == [
            "All three",
            "Eight days",
            "Seven days",
        ]
        assert await names(sort="newest")  # it still lists
        newest = (await browser.get(LIST, params={"sort": "newest"})).json()["items"]
        assert newest[-1]["what_for"] == "All three"

        # The filters count what the flags say.
        assert await names(flag="no_receipt") == ["All three", "No receipt"]
        assert await names(flag="over_limit") == ["All three", "Over the limit"]
        assert await names(flag="waiting") == ["All three", "Eight days"]
        assert await names(flag="any") == [
            "All three",
            "Eight days",
            "No receipt",
            "Over the limit",
        ]
        assert await names(age="8+") == ["All three", "Eight days"]
        assert await names(age="3-7") == ["Seven days"]
        assert await names(age="0-2") == ["At the limit", "No receipt", "Over the limit", "Plain"]
        assert await names(flag="waiting", age="0-2") == []  # the filters add up

        # Approved, it still waits (it isn't paid). Paid, it doesn't; the other flags stay.
        assert len(done(await post(browser, "approve", eight["id"], all_three["id"]))) == 2
        assert await names(flag="waiting") == ["All three", "Eight days"]
        assert len(done(await post(browser, "pay", eight["id"], all_three["id"]))) == 2
        assert await names(flag="waiting") == []
        assert await names(flag="no_receipt", status="paid") == ["All three"]
        paid = (await browser.get(f"{API}/claims/{all_three['id']}")).json()
        assert paid["flags"] == ["no_receipt", "over_limit"]

    # The limit is a setting: lower it, and more claims are over it at once.
    async with world.factory() as db:
        db.add(Setting(key="claim_limit_aud", value="27.39"))
        await db.commit()
    async with as_person(world, "pat") as browser:
        listed = (await browser.get(LIST, params={"flag": "over_limit", "limit": 100})).json()
        assert listed["total"] == 7 and listed["claim_limit"] == "27.39"
        assert "over_limit" in (await browser.get(f"{API}/claims/{plain['id']}")).json()["flags"]
    assert (
        bare["flags"] == ["no_receipt"]
        and at_limit["flags"] == []
        and over["flags"] == ["over_limit"]
    )


async def test_the_list_filters_by_step_person_category_and_month_and_adds_up(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    jo = await person(world, "jo")
    sam = await person(world, "sam")
    async with as_person(world, "jo") as browser:
        taxi = await sent(browser, what_for="Taxi", amount="20.00", spent_on="2026-11-30")
        lunch = await sent(browser, what_for="Lunch", amount="30.00", category="meals")
        gone = await sent(browser, what_for="Gone", amount="5.00")
        assert (await browser.post(f"{API}/claims/{gone['id']}/withdraw")).status_code == 200
    async with as_person(world, "sam") as browser:
        pens = await sent(
            browser, what_for="Pens", amount="50.00", category="office", spent_on="2026-12-02"
        )
    # Pens was sent on 2 December, so it can be paid on the 3rd.
    await set_claim(world, pens["id"], sent_at=datetime(2026, 12, 2, 3, 0, tzinfo=UTC))
    async with as_person(world, "pat") as browser:
        assert len(done(await post(browser, "approve", taxi["id"], pens["id"]))) == 2
        assert done(await post(browser, "pay", pens["id"], paid_on="2026-12-03")) == [pens["id"]]

        async def page(**params: Any) -> tuple[list[str], str]:
            answer = await browser.get(LIST, params=params)
            assert answer.status_code == 200, answer.text
            body = answer.json()
            assert body["total"] >= len(body["items"])
            return sorted(item["what_for"] for item in body["items"]), body["amount_total"]

        assert await page() == (["Gone", "Lunch", "Pens", "Taxi"], "105.00")  # every step
        assert await page(status="sent") == (["Lunch"], "30.00")
        assert await page(status=["sent", "approved"]) == (["Lunch", "Taxi"], "50.00")
        assert await page(status="paid") == (["Pens"], "50.00")
        assert await page(status="withdrawn") == (["Gone"], "5.00")
        assert await page(person=str(sam.id)) == (["Pens"], "50.00")
        assert await page(person=str(jo.id), status="approved") == (["Taxi"], "20.00")
        assert await page(category="meals") == (["Lunch"], "30.00")
        assert await page(month="2026-11") == (["Taxi"], "20.00")
        assert await page(month="2026-12", status=["sent", "paid"]) == (["Lunch", "Pens"], "80.00")
        assert await page(paid_month="2026-12") == (["Pens"], "50.00")
        assert await page(paid_month="2026-11") == ([], "0.00")
        # Paid in the last N Melbourne days, today (4 Dec) included: the Claims report's link.
        assert await page(paid_days=2) == (["Pens"], "50.00")
        assert await page(paid_days=1) == ([], "0.00")
        assert await page(paid_days=30, status="paid") == (["Pens"], "50.00")
        # The totals are for everything that matches, not only the page.
        first = (await browser.get(LIST, params={"limit": 1})).json()
        assert (len(first["items"]), first["total"], first["amount_total"]) == (1, 4, "105.00")
        assert [who["name"] for who in first["people"]] == ["Jo Sample", "Sam Sample"]
        for wrong in (
            {"month": "2026-13"},
            {"status": "lost"},
            {"flag": "odd"},
            {"age": "9"},
            {"paid_days": "0"},
            {"paid_days": "367"},
        ):
            assert (await browser.get(LIST, params=wrong)).status_code == 422, wrong
    assert lunch["status"] == "sent"


# --- The pay run ---------------------------------------------------------------------------------


def lines_of(answer: httpx.Response) -> list[list[str]]:
    assert answer.status_code == 200, answer.text
    text = answer.content.decode("utf-8-sig")
    return list(csv.reader(io.StringIO(text)))


async def test_the_pay_run_has_a_line_a_claim_a_total_a_person_and_adds_up(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    await person(world, "lee", APPROVE)
    await person(world, "jo")
    await person(world, "sam")
    async with as_person(world, "jo") as browser:
        taxi = await sent(browser, what_for="Taxi", amount="27.40", spent_on="2026-12-02")
        lunch = await sent(
            browser, what_for="Lunch", amount="110.00", category="meals", spent_on="2026-12-01"
        )
        waiting = await sent(browser, what_for="Not approved", amount="999.00")
    async with as_person(world, "sam") as browser:
        pens = await sent(browser, what_for="Pens", amount="12.05", gst="0", category="office")
        old = await sent(browser, what_for="Paid already", amount="40.00")
    async with as_person(world, "pat") as browser:
        own = await sent(browser, what_for="Pat's parking", amount="8.00")
        approved = await post(browser, "approve", taxi["id"], lunch["id"], pens["id"], old["id"])
        assert len(done(approved)) == 4
        assert done(await post(browser, "pay", old["id"])) == [old["id"]]
    async with as_person(world, "lee") as browser:
        assert done(await post(browser, "approve", own["id"])) == [own["id"]]
    async with as_person(world, "pat") as browser:
        answer = await browser.get(f"{API}/approver/pay-run.csv")
        assert answer.headers["content-type"] == "text/csv; charset=utf-8"
        assert answer.headers["content-disposition"] == (
            'attachment; filename="pay-run-2026-12-04.csv"'
        )
        assert "no-store" in answer.headers["cache-control"]
        assert answer.headers["x-content-type-options"] == "nosniff"
        lines = lines_of(answer)
    assert lines == [
        ["Person", "Date", "Category", "Amount", "GST", "Client job"],
        # By person, then by day. Sent and paid claims are not in it.
        [
            "Jo Sample",
            "2026-12-01",
            "Meals and entertainment",
            "110.00",
            "10.00",
            "No client (office cost)",
        ],
        [
            "Jo Sample",
            "2026-12-02",
            "Travel and parking",
            "27.40",
            "2.49",
            "No client (office cost)",
        ],
        # The approver's own approved claim is owed like anyone's.
        [
            "Pat Sample",
            "2026-12-04",
            "Travel and parking",
            "8.00",
            "0.73",
            "No client (office cost)",
        ],
        ["Sam Sample", "2026-12-04", "Office supplies", "12.05", "0.00", "No client (office cost)"],
        ["Jo Sample", "Total", "", "137.40", "12.49", ""],
        ["Pat Sample", "Total", "", "8.00", "0.73", ""],
        ["Sam Sample", "Total", "", "12.05", "0.00", ""],
        ["Everyone", "Total", "", "157.45", "13.22", ""],
    ]
    # It adds up: the people's totals are the lines', and everyone's is the people's.
    claims = [line for line in lines[1:] if line[1] != "Total"]
    totals = {line[0]: Decimal(line[3]) for line in lines if line[1] == "Total"}
    for name in ("Jo Sample", "Pat Sample", "Sam Sample"):
        assert totals[name] == sum(Decimal(line[3]) for line in claims if line[0] == name)
    assert totals["Everyone"] == sum(Decimal(line[3]) for line in claims)
    assert totals["Everyone"] == totals["Jo Sample"] + totals["Pat Sample"] + totals["Sam Sample"]
    assert waiting["status"] == "sent"


async def test_the_pay_run_with_nothing_approved_is_a_header_and_a_zero(
    world: World, boss: User
) -> None:
    await person(world, "pat", APPROVE)
    async with as_person(world, "pat") as browser:
        assert lines_of(await browser.get(f"{API}/approver/pay-run.csv")) == [
            ["Person", "Date", "Category", "Amount", "GST", "Client job"],
            ["Everyone", "Total", "", "0.00", "0.00", ""],
        ]


async def test_a_cell_that_could_run_as_a_formula_is_made_safe_in_the_pay_run(
    world: World, boss: User
) -> None:
    """A person's name and a job's name are words somebody typed."""
    from apps.finance.tables import Claim
    from core.hubspot.models import HubSpotCompany

    await person(world, "pat", APPROVE)
    jo = await person(world, "jo")
    async with world.factory() as db:
        db.add(
            HubSpotCompany(
                hubspot_id="301", name='=HYPERLINK("http://x","Northwind")', source="api"
            )
        )
        found = await db.get(User, jo.id)
        assert found is not None
        found.name = "@Jo Sample"
        await db.commit()
    made = await sent_by(world, "jo", job_kind="hubspot_company", job_id="301")
    async with as_person(world, "pat") as browser:
        assert done(await post(browser, "approve", made["id"])) == [made["id"]]
        answer = await browser.get(f"{API}/approver/pay-run.csv")
        lines = lines_of(answer)
    assert lines[1][0] == "'@Jo Sample"
    assert lines[1][5] == '\'=HYPERLINK("http://x","Northwind")'
    assert lines[1][3] == "27.40"  # money stays a number
    for line in lines:
        for cell in line:
            assert not cell.startswith(("=", "+", "-", "@", "\t", "\r")), cell
    async with world.factory() as db:
        assert (await db.get(Claim, uuid.UUID(made["id"]))) is not None
