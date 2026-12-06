"""Save to HubSpot in core (PLAN-V34 T5-4, choice 38, `core/hubspot/contacts.py`): a person saved
as a contact linked to its company, through the writer's parts. Each save is one row in
`core.hubspot_writes` (kind `contact`); a contact HubSpot has with the email is linked instead
(Already in HubSpot); nothing goes while writing is off or the key can't write contacts; a make
or a link that timed out is never sent again; and the email and the phone are never in the row
or a log line. The fake HubSpot only, made-up people (Jo Sample at Northwind Advisory).
"""

import logging
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.check import CONTACTS_WRITE_SCOPE
from core.hubspot.client import (
    HubSpotMissingScope,
    HubSpotRejected,
    HubSpotUnavailable,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
)
from core.hubspot.contacts import (
    ALREADY_DETAIL,
    ALREADY_WARNING,
    FOUND_DETAIL,
    LINK_NOT_THERE_DETAIL,
    MADE_DETAIL,
    NewContact,
    contact_fields,
    person_words,
    save_contact,
)
from core.hubspot.models import HubSpotWrite
from core.hubspot.writer import WriteNotFound, apply_write
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration
APP = "lead_finder"
REF = "lead-1:0123456789abcdef"
COMPANY = "201"
EMAIL = "jo.sample@example.com"
PHONE = "+61 400 000 000"
JO = NewContact(name="Jo  Sample", title="Head of Workplace", email=EMAIL, phone=PHONE)
SLOW = HubSpotWriteUncertain(  # the client's own words for a write that timed out
    "HubSpot didn't answer",
    "The connection timed out or broke, so the change may or may not be saved. It was not sent "
    "again. Check HubSpot before trying again.",
)


def a_fake() -> FakeHubSpot:
    fake = FakeHubSpot()
    fake.grant_writes()
    fake.grant_people()  # the search by email reads contacts
    fake.add_company(COMPANY, name="Northwind Advisory")
    return fake


async def save(session: AsyncSession, fake: FakeHubSpot, person: NewContact = JO) -> Any:
    return await save_contact(
        session,
        fake,
        app=APP,
        ref=REF,
        company_id=COMPANY,
        company_name="Northwind Advisory",
        person=person,
    )


async def rows(session: AsyncSession) -> list[HubSpotWrite]:
    return list(await session.scalars(select(HubSpotWrite).order_by(HubSpotWrite.created_at)))


def as_text(row: HubSpotWrite) -> str:
    return f"{row.subject} {row.plan} {row.result} {row.error} {row.hubspot_url}"


async def test_a_new_person_is_made_linked_to_the_company_with_one_row_and_no_email_kept(
    session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    fake = a_fake()
    with caplog.at_level(logging.DEBUG):
        saved = await save(session, fake)

    assert fake.calls == ["probe_contacts", "search_contacts", "create_contacts"]
    [made] = fake.contacts.values()
    assert made.properties == {
        "firstname": "Jo",
        "lastname": "Sample",
        "jobtitle": "Head of Workplace",
        "email": EMAIL,
        "phone": PHONE,
    }
    assert made.companies == (COMPANY,)  # linked in the same request
    assert (saved.outcome, saved.contact_id) == ("saved", made.id)
    write = saved.write
    assert (write.app, write.status, write.hubspot_company_id) == (APP, "done", COMPANY)
    assert write.subject.startswith(f"contact:{REF}:")
    [step] = write.steps
    assert (step.step, step.status, step.detail, step.hubspot_id) == (
        "contact",
        "done",
        MADE_DETAIL,
        made.id,
    )
    plan = write.plan
    assert (plan.kind, plan.action, plan.company_id, plan.contact_id) == (
        "contact",
        "create",
        COMPANY,
        None,
    )
    assert plan.person == "Jo Sample, Head of Workplace, with an email and a phone"
    [row] = await rows(session)
    for secret in (EMAIL, PHONE):
        assert secret not in as_text(row)
        assert secret not in caplog.text + " ".join(str(r.__dict__) for r in caplog.records)


async def test_already_in_hubspot_links_the_contact_it_found_and_changes_nothing_else(
    session: AsyncSession,
) -> None:
    fake = a_fake()
    fake.add_contact("701", email="Jo.Sample@Example.com", firstname="Joanne", jobtitle="COO")
    saved = await save(session, fake)

    assert fake.calls == ["probe_contacts", "search_contacts", "link_contacts_companies"]
    assert list(fake.contacts) == ["701"]  # no second contact
    found = fake.contacts["701"]
    assert found.companies == (COMPANY,)
    assert found.properties == {  # its details as they were
        "email": "Jo.Sample@Example.com",
        "firstname": "Joanne",
        "jobtitle": "COO",
    }
    assert (saved.outcome, saved.contact_id) == ("already_in_hubspot", "701")
    [step] = saved.write.steps
    assert (step.step, step.status, step.detail) == ("link", "done", ALREADY_DETAIL)
    plan = saved.write.plan
    assert (plan.action, plan.contact_id, plan.warnings) == ("update", "701", [ALREADY_WARNING])
    assert len(await rows(session)) == 1
    # Saved again: HubSpot still has one Jo, linked once
    again = await save(session, fake)
    assert again.outcome == "already_in_hubspot" and fake.contacts["701"].companies == (COMPANY,)
    assert len(await rows(session)) == 2  # one row a save


async def test_nothing_goes_while_writing_is_off_or_the_key_cant_write_contacts(
    session: AsyncSession,
) -> None:
    off = a_fake()
    off.writes_allowed = False
    with pytest.raises(HubSpotWritesOff):
        await save(session, off)
    assert off.calls == []  # not even a probe or a search

    no_scope = a_fake()
    no_scope.scopes.discard(CONTACTS_WRITE_SCOPE)
    with pytest.raises(HubSpotMissingScope) as missing:
        await save(session, no_scope)
    assert missing.value.scopes == (CONTACTS_WRITE_SCOPE,)
    assert no_scope.calls == ["probe_contacts"]

    broken = a_fake()
    broken.fail["search_contacts"] = [HubSpotUnavailable("HubSpot had a problem", "Error 500.")]
    with pytest.raises(HubSpotUnavailable):
        await save(session, broken)

    with pytest.raises(ValueError, match="company id"):
        await save_contact(
            session, a_fake(), app=APP, ref=REF, company_id="not-an-id", company_name="X", person=JO
        )
    for fake in (off, no_scope, broken):
        assert fake.contacts == {}
    assert await rows(session) == []  # nothing saved either


async def test_someone_saved_the_email_meanwhile_so_that_contact_is_linked(
    session: AsyncSession,
) -> None:
    fake = a_fake()
    theirs = fake.add_contact("702", email=EMAIL, firstname="Jo")
    theirs.hidden_for = 1  # made a moment ago: the first search misses it
    saved = await save(session, fake)

    assert fake.calls == [
        "probe_contacts",
        "search_contacts",
        "create_contacts",  # refused: HubSpot keeps one contact an email
        "search_contacts",
        "link_contacts_companies",
    ]
    assert list(fake.contacts) == ["702"] and theirs.companies == (COMPANY,)
    assert saved.outcome == "already_in_hubspot"
    assert [step.step for step in saved.write.steps] == ["link"]


async def test_a_make_that_timed_out_is_never_sent_again(session: AsyncSession) -> None:
    landed = a_fake()
    landed.fail_after["create_contacts"] = [SLOW]  # made, then the answer was lost
    saved = await save(session, landed)
    [made] = landed.contacts.values()
    assert landed.calls.count("create_contacts") == 1
    assert (saved.outcome, saved.contact_id, made.companies) == ("saved", made.id, (COMPANY,))
    [step] = saved.write.steps
    assert (step.step, step.status, step.detail) == ("contact", "done", FOUND_DETAIL)

    lagging = a_fake()
    lagging.search_lag = 1  # HubSpot's search doesn't show it yet
    lagging.fail_after["create_contacts"] = [SLOW]
    unsure = await save(session, lagging)
    assert lagging.calls.count("create_contacts") == 1 and len(lagging.contacts) == 1
    assert (unsure.outcome, unsure.write.status) == ("uncertain", "uncertain")
    assert "Check HubSpot before trying again" in (unsure.write.steps[0].detail or "")

    no_email = a_fake()
    no_email.fail["create_contacts"] = [SLOW]  # without an email, nothing to look for
    by_phone = NewContact(name="Jo Sample", title=None, phone=PHONE)
    phone_only = await save(session, no_email, by_phone)
    assert phone_only.outcome == "uncertain"
    assert no_email.calls == ["probe_contacts", "create_contacts"]


async def test_a_link_that_timed_out_is_read_back(session: AsyncSession) -> None:
    fake = a_fake()
    fake.add_contact("703", email=EMAIL)
    fake.fail_after["link_contacts_companies"] = [SLOW]  # linked, then the answer was lost
    saved = await save(session, fake)
    assert fake.calls[-2:] == ["link_contacts_companies", "linked_contacts_companies"]
    assert (saved.outcome, saved.write.steps[0].detail) == ("already_in_hubspot", ALREADY_DETAIL)

    lost = a_fake()
    lost.add_contact("704", email=EMAIL)
    lost.fail["link_contacts_companies"] = [SLOW]  # never reached HubSpot
    failed = await save(session, lost)
    assert (failed.outcome, failed.write.status) == ("failed", "failed")
    assert failed.write.steps[0].detail == LINK_NOT_THERE_DETAIL
    assert lost.contacts["704"].companies == ()


async def test_a_refusal_is_the_rows_failed_step_in_hubspots_words(session: AsyncSession) -> None:
    fake = a_fake()
    fake.fail["create_contacts"] = [
        HubSpotRejected("HubSpot didn't accept the request", "It answered 400 VALIDATION_ERROR.")
    ]
    saved = await save(session, fake)
    assert (saved.outcome, saved.write.status, saved.contact_id) == ("failed", "failed", None)
    assert saved.write.error == (
        "contact: HubSpot didn't accept the request. It answered 400 VALIDATION_ERROR."
    )
    assert fake.contacts == {}


async def test_the_other_writers_refuse_a_contacts_row(session: AsyncSession) -> None:
    saved = await save(session, a_fake())
    with pytest.raises(WriteNotFound):
        await apply_write(session, a_fake(), saved.write.id)


def test_the_fields_split_the_name_and_leave_out_empty_ones() -> None:
    assert contact_fields(NewContact(name="Jo", title=None, email=EMAIL)) == {
        "firstname": "Jo",
        "email": EMAIL,
    }
    assert contact_fields(NewContact(name=" Mary  van der Sample ", title=" COO ")) == {
        "firstname": "Mary",
        "lastname": "van der Sample",
        "jobtitle": "COO",
    }
    assert person_words(NewContact(name="Jo Sample", title=None, phone=PHONE)) == (
        "Jo Sample, with a phone"
    )
    assert EMAIL not in repr(JO) and PHONE not in repr(JO)
