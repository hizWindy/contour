"""Core's deal fill writer (PLAN-V29 T5-4, choice 34): a deal's empty fields, written once, on the
fake HubSpot and the test database.

- only empty fields are written, in one change, and only once;
- a field HubSpot filled since the preview is held;
- writing off or a key without the deals write scope writes nothing;
- the values HubSpot takes: a pick list or a yes/no by its label, a date, a date and time as
  midnight UTC, a number, and the reasons a field isn't written;
- a change that timed out is checked by reading the deal; a write left part way is taken over;
- our copy has the fields at once, and each aged field written last changed now (PLAN-V40
  T1-5), so a field just filled never reads "not updated for a while";
- the Companies project's deals scope is a part of its own, so call notes never wait for it, and
  the backend asks HubSpot about the scope at most once in 10 minutes.

Made-up deals only (Northwind).
"""

import time
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.app import HUBSPOT_NEEDS
from core.hubspot import fills
from core.hubspot.activities import NO_FIELD_DETAIL, NOT_A_CHOICE_DETAIL, NOT_A_DATE_DETAIL
from core.hubspot.check import DEALS_WRITE_SCOPE, KNOWN_SCOPES, PROBES, ConnectionCheck, ScopeOut
from core.hubspot.client import (
    MISSING_SCOPE_TITLE,
    Choice,
    HubSpotNotFound,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    PropertyInfo,
)
from core.hubspot.connection import learn_write_scope, write_scope_state
from core.hubspot.mapping import load_field_map, read_field_ages, stamp_field_ages
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotWrite
from core.hubspot.needs import readiness
from core.hubspot.writer import WriteInProgress, WriteNotFound, apply_write
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions, deal_field

db = pytest.mark.integration

DEAL, COMPANY = "501", "101"
SECOND = "have_you_talked_to_a_second_client_contact_"  # a yes/no HubSpot lists no choices for
INCUMBENT = "is_there_a_strong_incumbent_"  # a pick list: Yes, No, Not sure
LAST_CALL = "last_connected_call"  # a date and time
OVERVIEW = "deal_overview"
CLOSE, AMOUNT, NEXT = "closedate", "amount", "hs_next_step"
TIMED_OUT = HubSpotWriteUncertain("HubSpot didn't answer", "It timed out.")


def definitions() -> list[PropertyInfo]:
    """Every deal field the field map reads, with a real close date and amount."""
    return [
        *deal_definitions(leave_out=(CLOSE, AMOUNT)),
        deal_field(CLOSE, "date", "date"),
        deal_field(AMOUNT, "number", "number"),
    ]


def a_hubspot(**fields: str | None) -> FakeHubSpot:
    fake = FakeHubSpot(deal_fields=definitions())
    fake.grant_deal_writes()
    fake.add_deal(DEAL, COMPANY, dealname="Northwind - Fitout").properties.update(fields)
    return fake


def ask(*fields: tuple[str, str], subject: str = "deal_fill:test") -> fills.FillRequest:
    return fills.FillRequest(
        app="companies",
        subject=subject,
        deal_id=DEAL,
        company_id=COMPANY,
        company_name="Northwind",
        fields=[
            fills.FillField(property=name, label=name.replace("_", " "), value=value)
            for name, value in fields
        ],
    )


async def our_copy(session: AsyncSession) -> None:
    session.add(HubSpotCompany(hubspot_id=COMPANY, name="Northwind", source="api"))
    await session.flush()
    session.add(
        HubSpotDeal(
            hubspot_deal_id=DEAL,
            hubspot_company_id=COMPANY,
            name="Northwind - Fitout",
            custom_fields={"strong_incumbent": "Yes"},
            source="api",
        )
    )
    await session.commit()


def updates(fake: FakeHubSpot) -> list[str]:
    return [call for call in fake.calls if call.startswith("update_")]


def change(write: Any, name: str) -> Any:
    (found,) = [item for item in write.plan.fields if item.property == name]
    return found


# --- Only empty fields, once -------------------------------------------------------------------


@db
async def test_only_empty_fields_are_written_in_one_change_and_only_once(
    session: AsyncSession,
) -> None:
    await our_copy(session)
    fake = a_hubspot(**{INCUMBENT: "yes"})
    previewed = await fills.preview_fill(
        session, fake, ask((SECOND, "Yes"), (CLOSE, "2027-03-31"), (INCUMBENT, "No"))
    )
    assert previewed.status == "previewed" and previewed.plan.kind == "deal"
    assert previewed.plan.deal_id == DEAL and previewed.hubspot_company_id == COMPANY
    assert (change(previewed, SECOND).write, change(previewed, SECOND).value) == (True, "true")
    assert change(previewed, CLOSE).write is True
    kept = change(previewed, INCUMBENT)
    assert (kept.write, kept.current, kept.reason) == (False, "yes", fills.KEPT_DETAIL)
    assert updates(fake) == []  # a preview writes nothing

    written = await fills.apply_fill(session, fake, previewed.id)
    assert written.status == "done"
    [step] = written.steps
    assert (step.step, step.status, step.detail, step.held) == (
        "fields",
        "done",
        "Filled 2 fields.",
        [],
    )
    assert updates(fake) == ["update_deals"]  # one change for both
    record = fake.deals[DEAL].properties
    assert (record[SECOND], record[CLOSE], record[INCUMBENT]) == ("true", "2027-03-31", "yes")

    again = await fills.apply_fill(session, fake, previewed.id)
    assert again.status == "done" and updates(fake) == ["update_deals"]  # never twice
    asked_again = await fills.preview_fill(session, fake, ask((SECOND, "No")))
    assert asked_again.id == previewed.id and asked_again.status == "done"  # the sent write
    rows = (await session.scalars(select(HubSpotWrite))).all()
    assert len(rows) == 1 and rows[0].finished_at is not None


@db
async def test_our_copy_has_the_fields_at_once(session: AsyncSession) -> None:
    await our_copy(session)
    fake = a_hubspot()
    previewed = await fills.preview_fill(
        session,
        fake,
        ask(
            (SECOND, "yes"),
            (CLOSE, "2027-03-31"),
            (AMOUNT, "450000"),
            (NEXT, "Send the floor plan"),
            (OVERVIEW, "Two floors by March."),
        ),
    )
    await fills.apply_fill(session, fake, previewed.id)
    deal = await session.get(HubSpotDeal, DEAL, populate_existing=True)
    assert deal is not None
    assert (deal.close_date, deal.amount_aud, deal.next_step) == (
        date(2027, 3, 31),
        Decimal("450000.00"),
        "Send the floor plan",
    )
    assert deal.custom_fields == {
        "strong_incumbent": "Yes",  # what our copy had stays
        "second_contact_talked_to": "Yes",  # a yes/no as HubSpot's screen shows it
        "deal_overview": "Two floors by March.",
    }


def test_stamping_touches_only_the_aged_fields_written() -> None:
    names = load_field_map().deal_age_properties()
    assert names == {
        "next_step": NEXT,
        "deal_overview": OVERVIEW,
        "amount": AMOUNT,
        "close_date": CLOSE,
    }
    old = {"next_step": "2026-10-01T00:00:00+00:00", "amount": "2026-08-01T00:00:00+00:00"}
    at = datetime(2026, 12, 20, 3, 30, tzinfo=UTC)

    stamped = stamp_field_ages(old, [NEXT, SECOND, OVERVIEW], names, at)

    assert stamped == {
        "next_step": "2026-12-20T03:30:00+00:00",  # written now
        "deal_overview": "2026-12-20T03:30:00+00:00",  # written, and had no age before
        "amount": "2026-08-01T00:00:00+00:00",  # not written: as it was
    }  # the second-contact field has no age, so it adds nothing
    assert old["next_step"] == "2026-10-01T00:00:00+00:00"  # the saved one isn't changed in place
    assert stamp_field_ages(None, [SECOND], names, at) == {}
    assert stamp_field_ages(None, [CLOSE], names, at) == {"close_date": at.isoformat()}


@db
async def test_a_field_filled_through_contour_last_changed_now(session: AsyncSession) -> None:
    """PLAN-V40 T1-5, finding 3. A next step emptied on 1 Oct and filled through Contour on 20
    Dec read "The next step hasn't changed for 2 months" until the next sync read the deal:
    the copy got the value, and kept the old age."""
    await our_copy(session)
    old = {
        "next_step": "2026-10-01T00:00:00+00:00",
        "deal_overview": "2026-09-01T00:00:00+00:00",
        "amount": "2026-08-01T00:00:00+00:00",
    }
    await session.execute(
        update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == DEAL).values(field_changed_at=old)
    )
    await session.commit()
    fake = a_hubspot()
    before = datetime.now(UTC)

    previewed = await fills.preview_fill(
        session, fake, ask((NEXT, "Send the floor plan"), (SECOND, "yes"), (CLOSE, "2027-03-31"))
    )
    await fills.apply_fill(session, fake, previewed.id)

    deal = await session.get(HubSpotDeal, DEAL, populate_existing=True)
    assert deal is not None and deal.next_step == "Send the floor plan"
    ages = read_field_ages(deal.field_changed_at)
    assert before <= ages["next_step"] <= datetime.now(UTC)
    assert before <= ages["close_date"] <= datetime.now(UTC)  # written too, with no age before
    assert ages["deal_overview"] == datetime(2026, 9, 1, tzinfo=UTC)  # not written: as it was
    assert ages["amount"] == datetime(2026, 8, 1, tzinfo=UTC)
    assert set(deal.field_changed_at) == {"next_step", "deal_overview", "amount", "close_date"}


@db
async def test_a_field_held_back_keeps_its_age(session: AsyncSession) -> None:
    """Only what HubSpot took is stamped: a field it had filled since the preview isn't."""
    await our_copy(session)
    old = {"next_step": "2026-10-01T00:00:00+00:00"}
    await session.execute(
        update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == DEAL).values(field_changed_at=old)
    )
    await session.commit()
    fake = a_hubspot()
    previewed = await fills.preview_fill(
        session, fake, ask((NEXT, "Send the floor plan"), (OVERVIEW, "Two floors."))
    )
    fake.deals[DEAL].properties[NEXT] = "Someone typed this in HubSpot"

    await fills.apply_fill(session, fake, previewed.id)

    deal = await session.get(HubSpotDeal, DEAL, populate_existing=True)
    assert deal is not None
    assert deal.field_changed_at["next_step"] == "2026-10-01T00:00:00+00:00"
    assert "deal_overview" in deal.field_changed_at


# --- Held, and the values HubSpot takes ---------------------------------------------------------


@db
async def test_a_field_hubspot_filled_since_the_preview_is_held(session: AsyncSession) -> None:
    fake = a_hubspot()
    previewed = await fills.preview_fill(session, fake, ask((SECOND, "Yes"), (CLOSE, "2027-03-31")))
    fake.deals[DEAL].properties[CLOSE] = "2027-06-30"  # someone filled it in HubSpot meanwhile
    written = await fills.apply_fill(session, fake, previewed.id)
    [step] = written.steps
    assert (step.status, step.held) == ("done", [CLOSE])
    assert step.detail == (
        "Filled 1 field. Filled in HubSpot since the preview, so not written: closedate."
    )
    assert fake.deals[DEAL].properties[CLOSE] == "2027-06-30"  # theirs stays
    assert fake.deals[DEAL].properties[SECOND] == "true"
    held = change(written, CLOSE)
    assert (held.write, held.current, held.changed_since, held.reason) == (
        False,
        "2027-06-30",
        True,
        fills.HELD_DETAIL,
    )


@db
async def test_when_every_field_is_held_nothing_is_sent(session: AsyncSession) -> None:
    fake = a_hubspot()
    previewed = await fills.preview_fill(session, fake, ask((CLOSE, "2027-03-31")))
    fake.deals[DEAL].properties[CLOSE] = "2027-06-30"
    written = await fills.apply_fill(session, fake, previewed.id)
    assert written.status == "done" and updates(fake) == []
    [step] = written.steps
    assert (step.status, step.held) == ("skipped", [CLOSE])


@db
async def test_the_values_hubspot_takes_and_the_reasons_it_doesnt(session: AsyncSession) -> None:
    fake = a_hubspot(**{OVERVIEW: "Two floors."})
    fake.deal_fields = [
        *definitions(),
        deal_field("hs_priority", "enumeration", "select"),  # a pick list with no choices
    ]
    previewed = await fills.preview_fill(
        session,
        fake,
        ask(
            (INCUMBENT, "not sure"),  # a pick list's label, any case
            (LAST_CALL, "2026-11-25"),  # a date and time takes midnight UTC
            (CLOSE, "March 2027"),
            (AMOUNT, "lots"),
            (OVERVIEW, "Two floors."),  # HubSpot has it already
            ("hs_priority", "high"),
            ("no_such_field", "x"),
            (SECOND, "Yes"),
            (SECOND, "No"),  # the same field twice: the first only
        ),
    )
    found = {item.property: item for item in previewed.plan.fields[:-1]}
    assert (found[INCUMBENT].write, found[INCUMBENT].value) == (True, "not_sure")
    midnight = int(datetime(2026, 11, 25, tzinfo=UTC).timestamp()) * 1000
    assert (found[LAST_CALL].write, found[LAST_CALL].value) == (True, str(midnight))
    assert (found[CLOSE].write, found[CLOSE].reason) == (False, NOT_A_DATE_DETAIL)
    assert found[AMOUNT].write is False
    assert (found[OVERVIEW].write, found[OVERVIEW].reason) == (
        False,
        "HubSpot already has this value.",
    )
    assert (found["hs_priority"].write, found["hs_priority"].reason) == (False, NOT_A_CHOICE_DETAIL)
    assert (found["no_such_field"].write, found["no_such_field"].reason) == (False, NO_FIELD_DETAIL)
    assert found[SECOND].value == "true"
    twice = previewed.plan.fields[-1]
    assert (twice.property, twice.write) == (SECOND, False)
    written = await fills.apply_fill(session, fake, previewed.id)
    record = fake.deals[DEAL].properties
    assert (record[INCUMBENT], record[LAST_CALL], record[SECOND]) == (
        "not_sure",
        str(midnight),
        "true",
    )
    assert written.steps[0].detail == "Filled 3 fields."


@db
async def test_a_deal_hubspot_doesnt_have_is_not_in_hubspot(session: AsyncSession) -> None:
    fake = a_hubspot()
    del fake.deals[DEAL]
    with pytest.raises(HubSpotNotFound):
        await fills.preview_fill(session, fake, ask((SECOND, "Yes")))
    with pytest.raises(HubSpotNotFound):  # not even asked: HubSpot's ids are digits
        await fills.preview_fill(
            session, fake, ask((SECOND, "Yes")).model_copy(update={"deal_id": "abc"})
        )


# --- Writing off, the scope, and a change that timed out -----------------------------------------


@db
async def test_with_writing_off_nothing_is_claimed_or_sent(session: AsyncSession) -> None:
    fake = a_hubspot()
    fake.writes_allowed = False
    previewed = await fills.preview_fill(session, fake, ask((SECOND, "Yes")))  # works while off
    assert previewed.can_write is False
    with pytest.raises(HubSpotWritesOff):
        await fills.apply_fill(session, fake, previewed.id)
    row = await session.get(HubSpotWrite, previewed.id, populate_existing=True)
    assert row is not None and row.status == "previewed"
    assert updates(fake) == [] and fake.deals[DEAL].properties.get(SECOND) is None


@db
async def test_a_key_without_the_deals_scope_writes_nothing_and_says_why(
    session: AsyncSession,
) -> None:
    fake = a_hubspot()
    fake.scopes.discard(DEALS_WRITE_SCOPE)
    previewed = await fills.preview_fill(session, fake, ask((SECOND, "Yes")))
    written = await fills.apply_fill(session, fake, previewed.id)
    assert written.status == "failed" and fills.missing_scope(written)
    assert (written.steps[0].detail or "").startswith(MISSING_SCOPE_TITLE)
    assert fake.deals[DEAL].properties.get(SECOND) is None  # HubSpot refused it: nothing written


@db
async def test_a_change_that_timed_out_is_checked_by_reading_the_deal(
    session: AsyncSession,
) -> None:
    fake = a_hubspot()
    fake.fail_after["update_deals"] = [TIMED_OUT]  # it landed, then the answer was lost
    landed = await fills.apply_fill(
        session, fake, (await fills.preview_fill(session, fake, ask((SECOND, "Yes")))).id
    )
    assert landed.status == "done" and landed.steps[0].detail == "Filled 1 field."

    fake.fail["update_deals"] = [TIMED_OUT]  # it never landed
    lost = await fills.preview_fill(
        session, fake, ask((CLOSE, "2027-03-31"), subject="deal_fill:2")
    )
    failed = await fills.apply_fill(session, fake, lost.id)
    assert failed.status == "failed"
    assert (
        failed.steps[0].detail
        == "HubSpot didn't answer, and the change isn't there. Send it again."
    )
    again = await fills.apply_fill(session, fake, lost.id)  # safe: it reads first
    assert again.status == "done" and fake.deals[DEAL].properties[CLOSE] == "2027-03-31"


@db
async def test_a_write_left_part_way_is_taken_over_after_5_minutes(session: AsyncSession) -> None:
    fake = a_hubspot()
    previewed = await fills.preview_fill(session, fake, ask((SECOND, "Yes")))
    stopped = datetime.now(UTC) - timedelta(minutes=6)
    await session.execute(
        update(HubSpotWrite)
        .where(HubSpotWrite.id == previewed.id)
        .values(status="writing", applied_at=datetime.now(UTC))
    )
    await session.commit()
    with pytest.raises(WriteInProgress):  # still going
        await fills.apply_fill(session, fake, previewed.id)
    await session.execute(
        update(HubSpotWrite).where(HubSpotWrite.id == previewed.id).values(applied_at=stopped)
    )
    await session.commit()
    written = await fills.apply_fill(session, fake, previewed.id)
    assert written.status == "done" and fake.deals[DEAL].properties[SECOND] == "true"


@db
async def test_each_writer_refuses_the_others_rows(session: AsyncSession) -> None:
    fake = a_hubspot()
    previewed = await fills.preview_fill(session, fake, ask((SECOND, "Yes")))
    with pytest.raises(WriteNotFound):
        await apply_write(session, fake, previewed.id)  # the Lead Finder's writer
    other = HubSpotWrite(app="lead_finder", subject="lead:1", plan={"kind": "company"})
    session.add(other)
    await session.commit()
    with pytest.raises(WriteNotFound):
        await fills.apply_fill(session, fake, other.id)
    assert updates(fake) == []


# --- The scope, and the Companies project's readiness ---------------------------------------------


def a_check(**states: str) -> ConnectionCheck:
    return ConnectionCheck(
        key_set=True,
        connected=True,
        scopes=[
            ScopeOut(
                scope=p.scope, access=p.access, label=p.label, state=states.get(p.scope, "yes")
            )
            for p in PROBES
        ],
        checked_at=datetime.now(UTC),
    )


def test_call_notes_never_wait_for_the_deals_scope_and_the_summary_says_what_does() -> None:
    assert {part.scope for part in HUBSPOT_NEEDS.parts} == {DEALS_WRITE_SCOPE}
    assert set(HUBSPOT_NEEDS.read) | set(HUBSPOT_NEEDS.write) | {DEALS_WRITE_SCOPE} <= KNOWN_SCOPES
    ready = readiness(
        "companies",
        "Companies",
        HUBSPOT_NEEDS,
        a_check(**{DEALS_WRITE_SCOPE: "no"}),
        write_enabled=True,
    )
    assert ready.sending == "ready"  # call notes still send
    assert ready.waiting_for == [DEALS_WRITE_SCOPE]
    assert ready.summary == (
        "Companies: reading ready. Sending ready. Filling deal fields waits for "
        "crm.objects.deals.write."
    )
    with_it = readiness("companies", "Companies", HUBSPOT_NEEDS, a_check(), write_enabled=True)
    assert with_it.summary == "Companies: reading ready. Sending ready." and not with_it.waiting_for


async def test_the_scope_is_asked_once_and_the_newest_answer_wins() -> None:
    app = FastAPI()
    fake = FakeHubSpot()
    assert await write_scope_state(app, fake, DEALS_WRITE_SCOPE, "deals") == "no"
    assert await write_scope_state(app, fake, DEALS_WRITE_SCOPE, "deals") == "no"
    assert fake.calls.count("probe_deals") == 1  # kept: HubSpot is asked once in 10 minutes
    learn_write_scope(app, DEALS_WRITE_SCOPE, "yes")
    assert await write_scope_state(app, fake, DEALS_WRITE_SCOPE, "deals") == "yes"
    app.state.hubspot_check = (a_check(**{DEALS_WRITE_SCOPE: "no"}), 0.0)  # an old check
    assert await write_scope_state(app, fake, DEALS_WRITE_SCOPE, "deals") == "yes"
    fresh = FastAPI()
    fresh.state.hubspot_check = (a_check(), time.monotonic())  # a fresh check says yes
    assert await write_scope_state(fresh, fake, DEALS_WRITE_SCOPE, "deals") == "yes"
    assert fake.calls.count("probe_deals") == 1


def test_a_yes_no_with_no_choices_takes_hubspots_two() -> None:
    info = PropertyInfo(SECOND, "Second", "bool", "booleancheckbox", None, False)
    assert fills._with_choices(info).choices == (Choice("Yes", "true"), Choice("No", "false"))
    listed = deal_field(INCUMBENT, "enumeration", "select", (Choice("Yes", "yes"),))
    assert fills._with_choices(listed) is listed
    assert fills._midnight_ms("2026-11-25") == str(
        int(datetime(2026, 11, 25, tzinfo=UTC).timestamp()) * 1000
    )
