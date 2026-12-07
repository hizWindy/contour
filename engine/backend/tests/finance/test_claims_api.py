"""PLAN-V35 T2-2: a person's own claims, on the real app and the test database.

- anyone signed in sends a claim, a Viewer too, with or without a receipt;
- the file rules: its kind by its first bytes, 2 MB at most, refused in plain words;
- who may open a claim and its receipt: its person and the approvers, nobody else, and the
  refusal says nothing about whether the claim exists;
- the receipt is served so it can never run as a page;
- the steps a person may take: change, withdraw, swap the receipt, each in the right step only;
- sign-in off: no "me", so no claim can be sent.

Every name is made up.
"""

import asyncio
import hashlib
import uuid
from typing import Any

import httpx
import pytest

from apps.finance import files
from apps.finance.tables import RECEIPT_MAX_BYTES
from apps.ops.tables import Job as OpsJob
from core.auth.models import User
from core.hubspot.models import HubSpotCompany
from tests.core.auth_world import World, make_platform_admin
from tests.finance.helpers import (
    API,
    APPROVE,
    JPEG,
    NOW,
    PAGE,
    PDF,
    PNG,
    as_person,
    claim_row,
    decide,
    fields,
    person,
    receipt_rows,
    send,
    sent,
)

pytestmark = pytest.mark.integration


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


def problem(answer: httpx.Response) -> dict[str, Any]:
    assert answer.headers["content-type"].startswith("application/problem+json"), answer.text
    body: dict[str, Any] = answer.json()
    body.pop("request_id", None)  # each request has its own
    return body


# --- Sending -------------------------------------------------------------------------------------


async def test_anyone_signed_in_sends_a_claim_with_its_receipt(world: World, boss: User) -> None:
    jo = await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, note="Client visit", file=JPEG)
        assert made["person"] == {"id": str(jo.id), "name": "Jo Sample"}
        assert made["mine"] is True
        assert (made["status"], made["status_word"]) == ("sent", "Sent")
        assert (made["amount"], made["gst"]) == ("27.40", "2.49")  # GST: the amount / 11
        assert made["category"] == {"key": "travel", "name": "Travel and parking", "active": True}
        assert made["job"] == {"kind": "none", "id": None, "label": "No client (office cost)"}
        assert made["note"] == "Client visit"
        assert made["receipt"]["content_type"] == "image/jpeg"
        assert made["receipt"]["size_bytes"] == len(JPEG)
        assert made["receipt"]["url"] == f"{API}/claims/{made['id']}/receipt"
        assert made["flags"] == [] and made["days_waiting"] == 0
        assert made["actions"] == ["edit", "withdraw"]
        assert made["sent_at"].startswith("2026-12-04T09:00:00")

        mine = (await browser.get(f"{API}/claims")).json()
        assert [item["id"] for item in mine["items"]] == [made["id"]] and mine["total"] == 1
    row = await claim_row(world, made["id"])
    assert (row.amount_cents, row.gst_cents, row.person_id) == (2740, 249, jo.id)
    (kept,) = await receipt_rows(world)
    assert kept.sha256 == hashlib.sha256(JPEG).hexdigest() and kept.size_bytes == len(JPEG)


async def test_a_viewer_with_no_tick_sends_a_claim_too(world: World, boss: User) -> None:
    await person(world, "vic", role="viewer")
    async with as_person(world, "vic") as browser:
        form = (await browser.get(f"{API}/claims/form")).json()
        assert form["can_send"] is True and form["can_approve"] is False
        assert [item["key"] for item in form["categories"]][:2] == ["travel", "meals"]
        assert len(form["categories"]) == 8
        assert form["claim_limit"] == "500.00" and form["file_max_bytes"] == RECEIPT_MAX_BYTES
        made = await sent(browser, file=PDF, name="receipt.pdf")
        assert made["receipt"]["content_type"] == "application/pdf"
        # A Viewer may not approve, whatever they send.
        for answer in (
            await browser.get(f"{API}/approver/claims"),
            await decide(browser, "approve", made["id"]),
            await browser.get(f"{API}/approver/pay-run.csv"),
        ):
            assert answer.status_code == 403
            assert problem(answer)["code"] in ("feature_not_allowed", "viewer_read_only")


async def test_a_claim_with_no_receipt_is_taken_and_flagged(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=None, gst="0")
        assert made["receipt"] is None
        assert made["flags"] == ["no_receipt"] and made["flag_words"] == ["No receipt"]
        assert made["gst"] == "0.00"
    assert await receipt_rows(world) == []


async def test_nobody_sends_a_claim_without_signing_in(world: World, boss: User) -> None:
    async with world.browser() as browser:
        answer = await send(browser)
        assert answer.status_code == 401
        assert (await browser.get(f"{API}/claims")).status_code == 401
    assert await receipt_rows(world) == []


async def test_with_sign_in_off_there_is_no_me_so_no_claim_is_sent(
    world: World, boss: User
) -> None:
    world.settings(auth_required=False)
    async with world.browser() as browser:
        answer = await send(browser)
        assert answer.status_code == 409 and problem(answer)["code"] == "no_account"
        assert (await browser.get(f"{API}/claims")).json()["items"] == []
        assert (await browser.get(f"{API}/claims/form")).json()["can_send"] is False
        assert (await browser.get(f"{API}/approver/claims")).status_code == 200
        approve = await decide(browser, "approve", str(uuid.uuid4()))
        assert approve.status_code == 409 and problem(approve)["code"] == "no_account"


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"spent_on": "2026-12-05"}, "body.spent_on"),  # tomorrow in Melbourne
        ({"category": "yachts"}, "body.category"),
        ({"amount": "0"}, "body.amount"),
        ({"amount": "-5.00"}, "body.amount"),
        ({"amount": "12.345"}, "body.amount"),
        ({"amount": "100000.01"}, "body.amount"),
        ({"amount": "20.00", "gst": "20.01"}, "body.gst"),
        ({"what_for": "   "}, "body.what_for"),
        ({"what_for": None}, "body.what_for"),
        ({"job_kind": "hubspot_company"}, "body.job_id"),  # a kind with no id
        ({"job_kind": "hubspot_company", "job_id": "999"}, "body.job_id"),  # not in our copy
        ({"job_kind": "ops_job", "job_id": "7"}, "body.job_id"),  # not one of Ops' ids
        ({"job_kind": "none", "job_id": "301"}, "body.job_id"),
        ({"job_kind": "deal", "job_id": "301"}, "body.job_kind"),
    ],
)
async def test_a_claim_with_a_wrong_field_is_refused_with_the_field(
    world: World, boss: User, changes: dict[str, Any], field: str
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        answer = await send(browser, **changes)
        assert answer.status_code == 422, answer.text
        assert field in [error["field"] for error in problem(answer)["errors"]]
        assert (await browser.get(f"{API}/claims")).json()["total"] == 0
    assert await receipt_rows(world) == []


# --- The same send twice -------------------------------------------------------------------------


async def test_the_same_send_twice_makes_one_claim(world: World, boss: User) -> None:
    """Two identical posts (the website sends once; a retry or a script might not): the second
    answers with the first claim, 200 in place of 201, and makes nothing."""
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        first = await send(browser, note="For the site visit")
        assert first.status_code == 201
        world.clock.advance(minutes=9)
        again = await send(browser, note="For the site visit")
        assert again.status_code == 200, again.text
        assert again.json()["id"] == first.json()["id"]
        assert again.json()["sent_at"] == first.json()["sent_at"]  # the first one, as it is
        assert (await browser.get(f"{API}/claims")).json()["total"] == 1
        assert len(await receipt_rows(world)) == 1

        # Past 10 minutes it is a new claim: the same cost can come up twice.
        world.clock.advance(minutes=2)
        later = await send(browser, note="For the site visit")
        assert later.status_code == 201 and later.json()["id"] != first.json()["id"]
        assert (await browser.get(f"{API}/claims")).json()["total"] == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"amount": "27.41"},
        {"spent_on": "2026-12-03"},
        {"what_for": "Taxi back"},
        {"category": "meals"},
        {"note": "Half for another job"},
        {"gst": "0"},
        {"file": PNG, "name": "receipt.png"},  # another file
        {"file": None},  # no receipt: nothing proves it is the same one
    ],
)
async def test_a_send_that_differs_in_anything_is_a_new_claim(
    world: World, boss: User, changes: dict[str, Any]
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        first = await send(browser)
        second = await send(browser, **changes)
        assert (first.status_code, second.status_code) == (201, 201), second.text
        assert second.json()["id"] != first.json()["id"]
        if changes.get("file", JPEG) is None:  # two claims with no receipt are two claims too
            third = await send(browser, file=None)
            assert third.status_code == 201 and third.json()["id"] != second.json()["id"]


async def test_the_same_send_is_new_for_another_person_a_withdrawn_claim_or_another_job(
    world: World, boss: User
) -> None:
    async with world.factory() as db:
        db.add(HubSpotCompany(hubspot_id="301", name="Northwind", source="api"))
        await db.commit()
    await person(world, "jo")
    await person(world, "sam")
    async with as_person(world, "jo") as browser:
        first = await sent(browser)
        # Half of one receipt for a client job: the same file and amount, another job.
        split = await send(browser, job_kind="hubspot_company", job_id="301")
        assert split.status_code == 201 and split.json()["id"] != first["id"]
        assert (await send(browser, job_kind="hubspot_company", job_id="301")).status_code == 200
        # Withdrawn, then sent anew: that is a new claim, as Withdraw's own words say.
        assert (await browser.post(f"{API}/claims/{first['id']}/withdraw")).status_code == 200
        anew = await send(browser)
        assert anew.status_code == 201 and anew.json()["id"] != first["id"]
    async with as_person(world, "sam") as browser:  # someone else's send is their own claim
        theirs = await send(browser)
        assert theirs.status_code == 201 and theirs.json()["person"]["name"] == "Sam Sample"


async def test_two_identical_sends_at_once_make_one_claim(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as one, as_person(world, "jo") as two:
        answers = await asyncio.gather(send(one), send(two), send(one))
        assert sorted(answer.status_code for answer in answers) == [200, 200, 201]
        assert len({answer.json()["id"] for answer in answers}) == 1
        assert (await one.get(f"{API}/claims")).json()["total"] == 1
    assert len(await receipt_rows(world)) == 1


async def test_the_client_job_is_a_hubspot_company_from_our_copy_with_our_label(
    world: World, boss: User
) -> None:
    async with world.factory() as db:
        db.add_all(
            [
                HubSpotCompany(hubspot_id="301", name="Northwind", city="Melbourne", source="api"),
                HubSpotCompany(hubspot_id="302", name="Great Northwind Co", source="api"),
                HubSpotCompany(hubspot_id="303", name="Sample Logistics Pty Ltd", source="api"),
            ]
        )
        await db.commit()
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        picks = (await browser.get(f"{API}/jobs", params={"q": "northw"})).json()
        assert [(pick["kind"], pick["id"], pick["label"]) for pick in picks["picks"]] == [
            ("hubspot_company", "301", "Northwind"),  # starts with the word: first
            ("hubspot_company", "302", "Great Northwind Co"),
            ("none", None, "No client (office cost)"),  # always last
        ]
        assert picks["picks"][0]["detail"] == "Melbourne" and picks["more"] is False
        first = (await browser.get(f"{API}/jobs", params={"q": "northw", "limit": 1})).json()
        assert [pick["id"] for pick in first["picks"]] == ["301", None] and first["more"] is True
        second = await browser.get(f"{API}/jobs", params={"q": "northw", "limit": 1, "offset": 1})
        assert [pick["id"] for pick in second.json()["picks"]] == ["302"]
        # No word: no company is listed, only "No client".
        assert [pick["kind"] for pick in (await browser.get(f"{API}/jobs")).json()["picks"]] == [
            "none"
        ]
        # A % in the word is a %, not "anything".
        assert len((await browser.get(f"{API}/jobs", params={"q": "%%"})).json()["picks"]) == 1

        made = await sent(browser, job_kind="hubspot_company", job_id="301")
        assert made["job"] == {"kind": "hubspot_company", "id": "301", "label": "Northwind"}


async def test_the_client_job_is_an_ops_job_first_with_the_label_ops_gives(
    world: World, boss: User
) -> None:
    """The join of Finance and Ops (PLAN-V35 choice 14): Ops' jobs come through core's hook
    (`AppSpec.job_picks`), before the HubSpot companies, for someone with no Ops tick too."""
    live = OpsJob(
        id=uuid.uuid4(),
        client_name="Northwind",
        site_address="Level 3, 1 Sample Street",
        stage="on_site",
        source="hand",
    )
    done = OpsJob(id=uuid.uuid4(), client_name="Northwind Health", stage="done", source="hand")
    gone = OpsJob(
        id=uuid.uuid4(),
        client_name="Northwind Old",
        stage="on_site",
        source="hand",
        deleted_at=NOW,
    )
    async with world.factory() as db:
        db.add_all(
            [live, done, gone, HubSpotCompany(hubspot_id="301", name="Northwind", source="api")]
        )
        await db.commit()
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        picks = (await browser.get(f"{API}/jobs", params={"q": "northw"})).json()
        assert [(pick["kind"], pick["id"], pick["label"]) for pick in picks["picks"]] == [
            ("ops_job", str(live.id), "Northwind, Level 3, 1 Sample Street"),  # live jobs first
            ("ops_job", str(done.id), "Northwind Health"),  # a Done job can still take a cost
            ("hubspot_company", "301", "Northwind"),
            ("none", None, "No client (office cost)"),
        ]  # the deleted job is never offered

        # From 2 letters: with none, or one, no job and no company is listed, only "No client".
        for word in ("", " ", "n", " n "):
            short = (await browser.get(f"{API}/jobs", params={"q": word})).json()
            assert [pick["kind"] for pick in short["picks"]] == ["none"], word
            assert short["more"] is False
        no_word = (await browser.get(f"{API}/jobs")).json()
        assert [pick["label"] for pick in no_word["picks"]] == ["No client (office cost)"]
        later = (await browser.get(f"{API}/jobs", params={"q": "n", "offset": 1})).json()
        assert later == {"picks": [], "more": False}
        # Two letters are enough, and spaces around them don't count.
        two = (await browser.get(f"{API}/jobs", params={"q": " no "})).json()
        assert [pick["kind"] for pick in two["picks"]][:1] == ["ops_job"]

        made = await sent(browser, job_kind="ops_job", job_id=str(live.id))
        assert made["job"] == {
            "kind": "ops_job",
            "id": str(live.id),
            "label": "Northwind, Level 3, 1 Sample Street",
        }
        # A deleted job, a job that never was, and an id that isn't one of Ops' are refused.
        for wrong in (str(gone.id), str(uuid.uuid4()), "301"):
            answer = await send(browser, job_kind="ops_job", job_id=wrong)
            assert answer.status_code == 422, wrong
            assert "body.job_id" in [error["field"] for error in problem(answer)["errors"]]
        assert (await browser.get(f"{API}/claims")).json()["total"] == 1

    # The claim keeps its label when the job is deleted later.
    async with world.factory() as db:
        kept = await db.get(OpsJob, live.id)
        assert kept is not None
        kept.deleted_at = NOW
        await db.commit()
    async with as_person(world, "jo") as browser:
        again = (await browser.get(f"{API}/claims/{made['id']}")).json()
        assert again["job"]["label"] == "Northwind, Level 3, 1 Sample Street"


async def test_words_a_person_typed_are_kept_without_an_email_address(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(
            browser,
            what_for="Lunch with pat.sample@example.test",
            note="Invoice 20261204, ask pat.sample@example.test",
        )
    assert "pat.sample" not in made["what_for"] and "pat.sample" not in made["note"]
    assert made["what_for"].startswith("Lunch with ")
    assert "20261204" in made["note"]  # an invoice number stays
    row = await claim_row(world, made["id"])
    assert "pat.sample" not in f"{row.what_for} {row.note}"


# --- The file rules ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("content", "kind"),
    [(JPEG, "image/jpeg"), (PNG, "image/png"), (PDF, "application/pdf")],
)
async def test_a_photo_or_a_pdf_is_taken_by_its_first_bytes_whatever_its_name(
    world: World, boss: User, content: bytes, kind: str
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=content, name="notes.txt")
        assert made["receipt"]["content_type"] == kind
        got = await browser.get(made["receipt"]["url"])
        assert got.status_code == 200 and got.content == content
        assert got.headers["content-type"] == kind


@pytest.mark.parametrize(
    "content",
    [PAGE, b"GIF89a" + b"0" * 40, b"PK\x03\x04" + b"0" * 40, b"\xff\xd8" + b"0" * 40, b"MZ" * 30],
)
async def test_any_other_kind_of_file_is_refused_in_plain_words_even_named_jpg(
    world: World, boss: User, content: bytes
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        answer = await send(browser, file=content, name="receipt.jpg")
        assert answer.status_code == 422
        body = problem(answer)
        assert body["code"] == "receipt_type"
        assert body["title"] == "That file can't be used as a receipt"
        assert body["detail"] == "Send a photo (JPEG or PNG) or a PDF."
        assert (await browser.get(f"{API}/claims")).json()["total"] == 0  # no claim either
    assert await receipt_rows(world) == []


async def test_a_file_of_exactly_2_mb_is_taken_and_one_byte_more_is_refused(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    most = JPEG[:4] + b"0" * (RECEIPT_MAX_BYTES - 4)
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=most)
        assert made["receipt"]["size_bytes"] == RECEIPT_MAX_BYTES
        answer = await send(browser, file=most + b"0")
        assert answer.status_code == 413
        body = problem(answer)
        assert body["code"] == "receipt_too_big" and body["title"] == "That file is too big"
        assert "2 MB" in body["detail"]
        assert (await browser.get(f"{API}/claims")).json()["total"] == 1
    assert len(await receipt_rows(world)) == 1


async def test_a_huge_request_is_refused_before_it_is_read_in(world: World, boss: User) -> None:
    """The request says it is 50 MB and sends almost nothing: refused from its header alone.
    And one that says nothing about its length is cut off as it passes the limit."""
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        said = await browser.post(
            f"{API}/claims",
            content=b"x",
            headers={
                "content-type": "multipart/form-data; boundary=x",
                "content-length": str(50 * 1024 * 1024),
            },
        )
        assert said.status_code == 413 and problem(said)["code"] == "receipt_too_big"

        read = 0

        async def endless() -> Any:
            nonlocal read
            yield b'--x\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\n'
            for _ in range(400):  # 400 pieces of 64 KB: 25 MB, if anyone read it all
                read += 1
                yield b"\xff" * 65536

        streamed = await browser.post(
            f"{API}/claims",
            content=endless(),
            headers={"content-type": "multipart/form-data; boundary=x"},
        )
        assert streamed.status_code == 413 and problem(streamed)["code"] == "receipt_too_big"
        assert read < 60  # it stopped a little past 2 MB, not at 25 MB
        assert (await browser.get(f"{API}/claims")).json()["total"] == 0


async def test_an_empty_file_is_refused(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        answer = await send(browser, file=b"", name="receipt.jpg")
        assert answer.status_code == 422 and problem(answer)["code"] == "receipt_empty"


# --- Who may open a claim and its receipt --------------------------------------------------------


async def test_a_receipt_opens_to_its_person_and_the_approvers_and_nobody_else(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    await person(world, "sam")  # no tick
    await person(world, "pat", APPROVE)
    await person(world, "vic", APPROVE, role="viewer")  # looks, never decides
    await person(world, "kim", ["finance.card_coding", "dashboards.claims"])  # other ticks
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=JPEG)
        url, one = made["receipt"]["url"], f"{API}/claims/{made['id']}"
        assert (await browser.get(url)).content == JPEG
    for login in ("pat", "vic", "alkhair"):  # the approvers: the tick, or an admin
        async with as_person(world, login) as browser:
            got = await browser.get(url)
            assert got.status_code == 200 and got.content == JPEG, login
            claim = (await browser.get(one)).json()
            assert claim["mine"] is False and claim["person"]["name"] == "Jo Sample"
    missing = f"{API}/claims/{uuid.uuid4()}"
    for login in ("sam", "kim"):
        async with as_person(world, login) as browser:
            refused = await browser.get(url)
            assert refused.status_code == 403, login
            assert JPEG not in refused.content
            body = problem(refused)
            assert body["code"] == "claim_not_yours"
            # The same answer for a claim that doesn't exist: a guess at an id learns nothing.
            for path in (one, missing, f"{missing}/receipt"):
                other = await browser.get(path)
                assert other.status_code == 403 and problem(other) == body
            # Nor may they change it, withdraw it, or touch its receipt.
            for answer in (
                await browser.patch(one, json={"amount": "1.00"}),
                await browser.post(f"{one}/withdraw"),
                await browser.delete(f"{one}/receipt"),
                await browser.put(f"{one}/receipt", files={"file": ("a.png", PNG)}),
                await browser.patch(missing, json={"amount": "1.00"}),
            ):
                assert answer.status_code == 403 and problem(answer)["code"] == "claim_not_yours"
            assert (await browser.get(f"{API}/claims")).json()["items"] == []
    async with world.browser() as browser:  # not signed in
        assert (await browser.get(url)).status_code == 401
    row = await claim_row(world, made["id"])
    assert (row.amount_cents, row.status) == (2740, "sent")
    assert [kept.sha256 for kept in await receipt_rows(world)] == [hashlib.sha256(JPEG).hexdigest()]


async def test_an_approver_cant_change_someone_elses_claim_only_decide_on_it(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    await person(world, "pat", APPROVE)
    async with as_person(world, "jo") as browser:
        made = await sent(browser)
    one = f"{API}/claims/{made['id']}"
    async with as_person(world, "pat") as browser:
        for answer in (
            await browser.patch(one, json={"amount": "1.00"}),
            await browser.post(f"{one}/withdraw"),
            await browser.delete(f"{one}/receipt"),
            await browser.put(f"{one}/receipt", files={"file": ("a.png", PNG)}),
        ):
            assert answer.status_code == 403 and problem(answer)["code"] == "claim_not_yours"
        gone = await browser.get(f"{API}/claims/{uuid.uuid4()}")
        assert gone.status_code == 404 and problem(gone)["code"] == "claim_not_found"
    assert (await claim_row(world, made["id"])).amount_cents == 2740
    assert len(await receipt_rows(world)) == 1


async def test_a_receipt_is_served_so_it_can_never_run_as_a_page(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        photo = await sent(browser)
        page = await sent(browser, file=PDF + PAGE, name="x.html", spent_on="2026-12-01")
        got = await browser.get(photo["receipt"]["url"])
        assert got.headers["content-type"] == "image/jpeg"
        assert got.headers["x-content-type-options"] == "nosniff"
        assert "no-store" in got.headers["cache-control"]
        assert got.headers["content-disposition"] == 'inline; filename="receipt-2026-12-04.jpg"'
        assert "sandbox" in got.headers["content-security-policy"]
        # A PDF downloads, under a name the server made: never the name that was sent.
        got = await browser.get(page["receipt"]["url"])
        assert got.headers["content-type"] == "application/pdf"
        assert got.headers["content-disposition"] == (
            'attachment; filename="receipt-2026-12-01.pdf"'
        )
        assert got.headers["x-content-type-options"] == "nosniff"
        assert "no-store" in got.headers["cache-control"]
        assert "x.html" not in str(got.headers)


def test_the_headers_of_a_receipt_say_its_stored_type_and_nothing_runs() -> None:
    from datetime import date

    sent_with = files.headers("image/png", date(2026, 12, 1))
    assert sent_with["X-Content-Type-Options"] == "nosniff"
    assert sent_with["Cache-Control"] == "no-store, private"
    assert sent_with["Content-Disposition"] == 'inline; filename="receipt-2026-12-01.png"'
    assert files.headers("application/pdf", date(2026, 12, 1))["Content-Disposition"].startswith(
        "attachment;"
    )


# --- What a person may do with their own claim ---------------------------------------------------


async def test_a_person_changes_their_claim_while_it_is_sent(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, note="First words")
        one = f"{API}/claims/{made['id']}"
        world.clock.advance(minutes=30)
        changed = await browser.patch(
            one, json={"amount": "110.00", "what_for": "Taxi and tolls", "note": ""}
        )
        assert changed.status_code == 200, changed.text
        claim = changed.json()
        assert (claim["amount"], claim["gst"]) == ("110.00", "10.00")  # GST follows the amount
        assert claim["what_for"] == "Taxi and tolls" and claim["note"] is None
        assert claim["status"] == "sent" and claim["sent_at"] == made["sent_at"]  # not sent again
        only_gst = (await browser.patch(one, json={"gst": "0"})).json()
        assert (only_gst["amount"], only_gst["gst"]) == ("110.00", "0.00")
        for body, field in (
            ({"gst": "110.01"}, "body.gst"),
            ({"spent_on": "2026-12-05"}, "body.spent_on"),
            ({"category": "yachts"}, "body.category"),
            ({"job_id": "301"}, "body.job_id"),
            ({"person_id": str(uuid.uuid4())}, "body.person_id"),  # not a field of a change
            ({"status": "paid"}, "body.status"),
        ):
            refused = await browser.patch(one, json=body)
            assert refused.status_code == 422, body
            assert field in [error["field"] for error in problem(refused)["errors"]]
    row = await claim_row(world, made["id"])
    assert (row.amount_cents, row.gst_cents, row.status) == (11000, 0, "sent")


async def test_a_person_swaps_and_removes_the_receipt_of_their_claim(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, file=None)
        one = f"{API}/claims/{made['id']}"
        added = await browser.put(f"{one}/receipt", files={"file": ("a.png", PNG)})
        assert added.status_code == 200, added.text
        assert added.json()["receipt"]["content_type"] == "image/png"
        assert added.json()["flags"] == []
        swapped = await browser.put(f"{one}/receipt", files={"file": ("b.pdf", PDF)})
        assert swapped.json()["receipt"]["content_type"] == "application/pdf"
        assert (await browser.get(f"{one}/receipt")).content == PDF
        assert len(await receipt_rows(world)) == 1  # one receipt a claim
        # The file rules hold here too.
        wrong = await browser.put(f"{one}/receipt", files={"file": ("c.jpg", PAGE)})
        assert wrong.status_code == 422 and problem(wrong)["code"] == "receipt_type"
        big = await browser.put(
            f"{one}/receipt", files={"file": ("d.jpg", JPEG + b"0" * RECEIPT_MAX_BYTES)}
        )
        assert big.status_code == 413 and problem(big)["code"] == "receipt_too_big"
        assert (await browser.get(f"{one}/receipt")).content == PDF  # the old one stays
        removed = await browser.delete(f"{one}/receipt")
        assert removed.json()["receipt"] is None and removed.json()["flags"] == ["no_receipt"]
        again = await browser.delete(f"{one}/receipt")  # a second click: nothing to remove
        assert again.status_code == 200 and again.json()["receipt"] is None
        gone = await browser.get(f"{one}/receipt")
        assert gone.status_code == 404 and problem(gone)["code"] == "receipt_not_found"
    assert await receipt_rows(world) == []


async def test_a_person_withdraws_their_claim_once(world: World, boss: User) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser)
        one = f"{API}/claims/{made['id']}"
        gone = await browser.post(f"{one}/withdraw")
        assert gone.status_code == 200
        assert (gone.json()["status"], gone.json()["actions"]) == ("withdrawn", [])
        again = await browser.post(f"{one}/withdraw")  # a second click
        assert again.status_code == 409
        assert problem(again)["code"] == "withdrawn"
        assert problem(again)["detail"] == "It was withdrawn already."
        # A withdrawn claim can't change any more.
        for answer in (
            await browser.patch(one, json={"amount": "1.00"}),
            await browser.put(f"{one}/receipt", files={"file": ("a.png", PNG)}),
            await browser.delete(f"{one}/receipt"),
        ):
            assert answer.status_code == 409 and problem(answer)["code"] == "withdrawn"
        mine = (await browser.get(f"{API}/claims", params={"status": "withdrawn"})).json()
        assert mine["total"] == 1
        assert (await browser.get(f"{API}/claims", params={"status": "sent"})).json()["total"] == 0
    row = await claim_row(world, made["id"])
    assert (row.status, row.amount_cents) == ("withdrawn", 2740)


async def test_my_claims_are_paged_the_newest_first_and_only_mine(world: World, boss: User) -> None:
    await person(world, "jo")
    await person(world, "sam")
    async with as_person(world, "sam") as browser:
        await sent(browser, what_for="Sam's lunch")
    async with as_person(world, "jo") as browser:
        for number in range(3):
            world.clock.advance(minutes=1)
            await sent(browser, what_for=f"Taxi {number}")
        first = (await browser.get(f"{API}/claims", params={"limit": 2})).json()
        assert [item["what_for"] for item in first["items"]] == ["Taxi 2", "Taxi 1"]
        assert (first["total"], first["limit"], first["offset"]) == (3, 2, 0)
        rest = (await browser.get(f"{API}/claims", params={"limit": 2, "offset": 2})).json()
        assert [item["what_for"] for item in rest["items"]] == ["Taxi 0"]
        assert (await browser.get(f"{API}/claims", params={"limit": 101})).status_code == 422


def test_the_form_fields_helper_sends_text() -> None:
    assert fields(amount="1.00")["amount"] == "1.00"
