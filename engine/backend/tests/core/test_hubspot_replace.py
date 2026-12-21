"""The second way to write a deal (PLAN-V38 T1-3, choice 12): replace, for a named list only, on
the fake HubSpot and the test database.

- it changes a field HubSpot has a value in, once, and its plan keeps the old value (a text's
  emails and phone numbers left out);
- the named list: the close date, the amount and the Strategy meeting's mapped fields, never
  description or location, never any other field, and never a deal's stage;
- a field changed in HubSpot since the preview is held, and a field the field map dropped since
  the preview isn't written;
- each writer refuses the other's rows, and the fill still writes only an empty field;
- each save is its own subject: a corrected update writes its new words, and new words under a
  subject written already are refused, never shown as saved (T1-6);
- writing off writes nothing;
- our copy has the fields at once, and each aged field it changed last changed now, as a
  fill's does (PLAN-V40 T2-5, finding 8): a field held back, or not changed, keeps its age.

Made-up deals only (Northwind).
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.errors import Problem
from core.config import Settings
from core.hubspot import fills
from core.hubspot.client import HubSpotWritesOff
from core.hubspot.mapping import read_field_ages
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotWrite
from core.hubspot.writer import WriteNotFound
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions, deal_field

db = pytest.mark.integration

DEAL, COMPANY = "501", "101"
CLOSE, AMOUNT, STAGE, PIPELINE = "closedate", "amount", "dealstage", "pipeline"
NOTES = "sales_meeting_notes"  # the status update, once the field map names it (S2)
ACTION = "sales_meeting_action_item"
DESCRIPTION = "description"
OTHER = "hs_priority"


def mapped(**values: Any) -> Settings:
    """The field map with the status update and the next action in HubSpot, and description."""
    return Settings(
        _env_file=None,
        strategy_meeting_field_status=NOTES,
        strategy_meeting_field_next_action=ACTION,
        strategy_meeting_field_description=DESCRIPTION,
        **values,
    )


def a_hubspot(**fields: str | None) -> FakeHubSpot:
    fake = FakeHubSpot(
        deal_fields=[
            *deal_definitions(leave_out=(CLOSE, AMOUNT)),
            deal_field(CLOSE, "date", "date"),
            deal_field(AMOUNT, "number", "number"),
            deal_field(NOTES, "string", "textarea"),
            deal_field(ACTION, "string", "text"),
            deal_field(DESCRIPTION, "string", "textarea"),
            deal_field(OTHER, "string", "text"),
        ]
    )
    fake.grant_deal_writes()
    fake.add_deal(DEAL, COMPANY, dealname="Northwind - Fitout").properties.update(fields)
    return fake


def ask(*fields: tuple[str, str], subject: str = "strategy_update:test") -> fills.ReplaceRequest:
    return fills.ReplaceRequest(
        app="strategy_meeting",
        subject=subject,
        deal_id=DEAL,
        company_id=COMPANY,
        company_name="Northwind",
        fields=[
            fills.ReplaceField(property=name, label=name.replace("_", " "), value=value)
            for name, value in fields
        ],
    )


def updates(fake: FakeHubSpot) -> list[str]:
    return [call for call in fake.calls if call.startswith("update_")]


def change(write: Any, name: str) -> Any:
    (found,) = [item for item in write.plan.fields if item.property == name]
    return found


def test_the_named_list_is_the_close_date_the_amount_and_the_mapped_fields() -> None:
    assert fills.replaceable(Settings(_env_file=None)) == {CLOSE, AMOUNT}
    assert fills.replaceable(mapped()) == {CLOSE, AMOUNT, NOTES, ACTION}  # never description
    assert STAGE in fills.NEVER_REPLACED and PIPELINE in fills.NEVER_REPLACED
    # The field map never names the deal's own fields; the list leaves one out even unchecked.
    unchecked = Settings.model_construct(strategy_meeting_field_status="hubspot_owner_id")
    assert fills.replaceable(unchecked) == {CLOSE, AMOUNT}


@db
async def test_replace_changes_a_named_field_once_and_keeps_the_old_value(
    session: AsyncSession,
) -> None:
    fake = a_hubspot(**{NOTES: "Layout agreed. Call Jo on 0412 345 678.", CLOSE: "2027-03-31"})
    settings = mapped()
    previewed = await fills.preview_replace(
        session,
        fake,
        settings,
        ask((NOTES, "Test fit sent. Pricing next week."), (CLOSE, "2027-06-30")),
    )
    assert previewed.status == "previewed" and previewed.plan.kind == "deal_replace"
    notes = change(previewed, NOTES)
    assert (notes.write, notes.reason) == (True, None)
    assert notes.current == "Layout agreed. Call Jo on [number left out]."  # the old value, kept
    assert (change(previewed, CLOSE).write, change(previewed, CLOSE).current) == (
        True,
        "2027-03-31",
    )
    assert updates(fake) == []  # a preview writes nothing

    written = await fills.apply_replace(session, fake, settings, previewed.id)
    assert written.status == "done"
    [step] = written.steps
    assert (step.step, step.status, step.detail, step.held) == (
        "fields",
        "done",
        "Changed 2 fields.",
        [],
    )
    assert updates(fake) == ["update_deals"]  # one change for both
    record = fake.deals[DEAL].properties
    assert (record[NOTES], record[CLOSE]) == ("Test fit sent. Pricing next week.", "2027-06-30")
    # The log keeps the old value (never the phone number), and nothing raw of it.
    row = await session.get(HubSpotWrite, previewed.id, populate_existing=True)
    assert row is not None
    assert "0412" not in str(row.plan)
    assert change(written, CLOSE).current == "2027-03-31"

    again = await fills.apply_replace(session, fake, settings, previewed.id)
    assert again.status == "done" and updates(fake) == ["update_deals"]  # never twice


@db
async def test_replace_refuses_any_other_field_and_a_deals_stage(session: AsyncSession) -> None:
    fake = a_hubspot(**{OTHER: "high", DESCRIPTION: "Two floors.", STAGE: "appointmentscheduled"})
    previewed = await fills.preview_replace(
        session,
        fake,
        mapped(),
        ask(
            (OTHER, "low"),
            (DESCRIPTION, "Three floors."),  # read only, even when mapped
            (STAGE, "closedwon"),
            (PIPELINE, "default"),
            (AMOUNT, "2600000"),
        ),
    )
    assert change(previewed, OTHER).reason == fills.NOT_NAMED_DETAIL
    assert change(previewed, DESCRIPTION).reason == fills.NOT_NAMED_DETAIL
    assert change(previewed, STAGE).reason == fills.STAGE_DETAIL
    assert change(previewed, PIPELINE).reason == fills.STAGE_DETAIL
    assert [item.property for item in previewed.plan.fields if item.write] == [AMOUNT]
    written = await fills.apply_replace(session, fake, mapped(), previewed.id)
    assert written.status == "done"
    record = fake.deals[DEAL].properties
    assert (record[OTHER], record[DESCRIPTION], record[STAGE]) == (
        "high",
        "Two floors.",
        "appointmentscheduled",
    )
    assert record[AMOUNT] == "2600000"


@db
async def test_a_field_changed_in_hubspot_since_the_preview_is_held(session: AsyncSession) -> None:
    fake = a_hubspot(**{NOTES: "Layout agreed.", CLOSE: "2027-03-31"})
    previewed = await fills.preview_replace(
        session, fake, mapped(), ask((NOTES, "Test fit sent."), (CLOSE, "2027-06-30"))
    )
    fake.deals[DEAL].properties[NOTES] = "Jo changed it in HubSpot."
    written = await fills.apply_replace(session, fake, mapped(), previewed.id)
    [step] = written.steps
    assert (step.status, step.held) == ("done", [NOTES])
    assert step.detail == (
        "Changed 1 field. Changed in HubSpot since the preview, so not written: "
        "sales meeting notes."
    )
    assert fake.deals[DEAL].properties[NOTES] == "Jo changed it in HubSpot."  # theirs stays
    assert fake.deals[DEAL].properties[CLOSE] == "2027-06-30"
    held = change(written, NOTES)
    assert (held.write, held.current, held.changed_since) == (
        False,
        "Jo changed it in HubSpot.",
        True,
    )


@db
async def test_a_field_the_field_map_dropped_since_the_preview_isnt_written(
    session: AsyncSession,
) -> None:
    fake = a_hubspot(**{NOTES: "Layout agreed."})
    previewed = await fills.preview_replace(session, fake, mapped(), ask((NOTES, "Sent.")))
    written = await fills.apply_replace(session, fake, Settings(_env_file=None), previewed.id)
    assert updates(fake) == []
    assert fake.deals[DEAL].properties[NOTES] == "Layout agreed."
    assert change(written, NOTES).reason == fills.NOT_NAMED_DETAIL
    [step] = written.steps
    assert (step.status, step.detail) == ("skipped", fills.NOTHING_TO_CHANGE_DETAIL)


@db
async def test_each_writer_refuses_the_others_rows_and_fill_still_keeps_a_value(
    session: AsyncSession,
) -> None:
    fake = a_hubspot(**{CLOSE: "2027-03-31"})
    replaced = await fills.preview_replace(session, fake, mapped(), ask((CLOSE, "2027-06-30")))
    filled = await fills.preview_fill(
        session,
        fake,
        fills.FillRequest(
            app="strategy_meeting",
            subject="deal_fill:test",
            deal_id=DEAL,
            company_name="Northwind",
            fields=[fills.FillField(property=CLOSE, label="Close date", value="2027-06-30")],
        ),
    )
    kept = change(filled, CLOSE)
    assert (kept.write, kept.reason) == (False, fills.KEPT_DETAIL)  # the old way: only empty
    with pytest.raises(WriteNotFound):
        await fills.apply_fill(session, fake, replaced.id)
    with pytest.raises(WriteNotFound):
        await fills.apply_replace(session, fake, mapped(), filled.id)
    with pytest.raises(WriteNotFound):  # a subject the fill uses
        await fills.preview_replace(
            session, fake, mapped(), ask((CLOSE, "2027-06-30"), subject="deal_fill:test")
        )
    assert updates(fake) == []


@db
async def test_each_save_is_its_own_subject_and_new_words_under_a_written_one_are_refused(
    session: AsyncSession,
) -> None:
    """A rep corrects a saved update. The second save, under a new subject, writes the new
    words. The first subject sent again with other words is refused, so it never shows "saved"
    while HubSpot keeps the first words. With the same words, it gets its write back."""
    fake = a_hubspot(**{NOTES: "Layout agreed."})
    settings = mapped()
    first = await fills.preview_replace(
        session, fake, settings, ask((NOTES, "Pricing sent."), subject="strategy_update:7:1")
    )
    assert (await fills.apply_replace(session, fake, settings, first.id)).status == "done"
    assert fake.deals[DEAL].properties[NOTES] == "Pricing sent."

    second = await fills.preview_replace(
        session,
        fake,
        settings,
        ask((NOTES, "Pricing sent and agreed."), subject="strategy_update:7:2"),
    )
    assert second.id != first.id
    assert change(second, NOTES).current == "Pricing sent."  # the old value: the first save's
    assert (await fills.apply_replace(session, fake, settings, second.id)).status == "done"
    assert fake.deals[DEAL].properties[NOTES] == "Pricing sent and agreed."

    with pytest.raises(Problem) as refused:
        await fills.preview_replace(
            session, fake, settings, ask((NOTES, "Something else."), subject="strategy_update:7:1")
        )
    assert (refused.value.status, refused.value.code) == (409, "hubspot_write_sent")
    assert refused.value.title == "This change was sent to HubSpot already"
    same = await fills.preview_replace(
        session, fake, settings, ask((NOTES, "Pricing sent."), subject="strategy_update:7:1")
    )
    assert (same.id, same.status) == (first.id, "done")  # its write back, as it was
    assert updates(fake) == ["update_deals", "update_deals"]
    assert fake.deals[DEAL].properties[NOTES] == "Pricing sent and agreed."


@db
async def test_writing_off_writes_nothing(session: AsyncSession) -> None:
    fake = a_hubspot(**{NOTES: "Layout agreed."})
    previewed = await fills.preview_replace(session, fake, mapped(), ask((NOTES, "Sent.")))
    fake.writes_allowed = False
    with pytest.raises(HubSpotWritesOff):
        await fills.apply_replace(session, fake, mapped(), previewed.id)
    assert updates(fake) == []
    row = await session.get(HubSpotWrite, previewed.id, populate_existing=True)
    assert row is not None and row.status == "previewed"


@db
async def test_our_copy_has_the_changes_and_each_aged_field_changed_last_changed_now(
    session: AsyncSession,
) -> None:
    """PLAN-V40 T2-5, finding 8: the Strategy meeting's saves reach our copy through the same
    save as a fill (`fills._save_copy`), and a close date changed there must never read "not
    updated for a while" until the next sync. Only what HubSpot took is stamped."""
    session.add(HubSpotCompany(hubspot_id=COMPANY, name="Northwind", source="api"))
    await session.flush()
    old = {
        "next_step": "2026-10-01T00:00:00+00:00",
        "amount": "2026-08-01T00:00:00+00:00",
        "close_date": "2026-06-01T00:00:00+00:00",
    }
    session.add(
        HubSpotDeal(
            hubspot_deal_id=DEAL,
            hubspot_company_id=COMPANY,
            name="Northwind - Fitout",
            close_date=date(2027, 3, 31),
            amount_aud=Decimal("2500000"),
            field_changed_at=old,
            imported_at=datetime(2026, 12, 1, tzinfo=UTC),
            source="api",
        )
    )
    await session.commit()
    fake = a_hubspot(**{CLOSE: "2027-03-31", AMOUNT: "2500000", NOTES: "Layout agreed."})
    settings = mapped()
    previewed = await fills.preview_replace(
        session,
        fake,
        settings,
        ask((CLOSE, "2027-06-30"), (AMOUNT, "2600000"), (NOTES, "Test fit sent.")),
    )
    fake.deals[DEAL].properties[AMOUNT] = "2700000"  # Jo changed it in HubSpot meanwhile
    before = datetime.now(UTC)

    written = await fills.apply_replace(session, fake, settings, previewed.id)

    [step] = written.steps
    assert (step.status, step.held) == ("done", [AMOUNT])
    deal = await session.get(HubSpotDeal, DEAL, populate_existing=True)
    assert deal is not None
    assert deal.close_date == date(2027, 6, 30)  # the change, in our copy at once
    assert deal.amount_aud == Decimal("2500000")  # held back: not written, not saved
    ages = read_field_ages(deal.field_changed_at)
    assert before <= ages["close_date"] <= datetime.now(UTC)  # changed now
    assert ages["amount"] == datetime(2026, 8, 1, tzinfo=UTC)  # held back: as it was
    assert ages["next_step"] == datetime(2026, 10, 1, tzinfo=UTC)  # not on the list
    assert set(deal.field_changed_at) == {"next_step", "amount", "close_date"}
    assert before <= deal.imported_at  # so a sync that began before keeps it (finding 7)
