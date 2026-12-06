"""Save a person to HubSpot as a contact, linked to a company (PLAN-V34 T5-4, choice 38).

A project names the person (the name and job title, with the email and the phone a click found)
and the company HubSpot has. Like a task's status (`tasks.py`), a save goes through the writer's
parts, so each is one row in `core.hubspot_writes` (its plan's kind `contact`), claimed before
anything is written, with one step:
1. Writing must be on (`HubSpotWritesOff`, before anything is asked), and the key must be able to
   write contacts: one free probe first (`HubSpotMissingScope` when HubSpot says no). Nothing is
   saved then.
2. With an email, HubSpot is searched for it (free). HubSpot keeps one contact an email, so one
   it has is linked to the company and left as it is (step `link`: Already in HubSpot).
3. Otherwise a new contact is made (step `contact`) with the name, job title, email and phone,
   linked to the company in the same request.
4. Never sent twice blind. A make HubSpot refused because it has the email now (someone saved the
   person meanwhile) is searched again and linked instead. A make that timed out is looked for by
   its email: there, done; not there, uncertain ("Check HubSpot before trying again"), since
   HubSpot's search lags behind a new record. A link that timed out is read back: a link made
   twice changes nothing, so one that isn't there can be saved again.

**Never kept:** the email and the phone go to HubSpot and nowhere else. Not in the row (its plan
names the person and says whether an email or a phone went with them), a log line or an error:
HubSpot's refusals are repeated by their category only, and a search asks for the contact's id
only. Our copy of HubSpot isn't changed here: the next sync brings the contact in like any other
(PLAN-V10 C1). The contact gets no owner (TBC with Levi).
"""

import logging
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.check import CONTACTS_WRITE_SCOPE
from core.hubspot.client import (
    Filter,
    HubSpot,
    HubSpotError,
    HubSpotMissingScope,
    HubSpotObject,
    HubSpotRejected,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    Link,
)
from core.hubspot.models import HubSpotWrite
from core.hubspot.writer import (
    Claim,
    StepResult,
    WriteNotFound,
    WriteOut,
    WritePlan,
    claim_write,
    error_of,
    failed_step,
    save_preview,
    status_of,
    steps_json,
    write_out,
)

log = logging.getLogger(__name__)

KIND: Final = "contact"
SUBJECT: Final = "contact"  # the write's subject: contact:<the project's reference>:<a fresh key>
REF_CHARS: Final = 90  # the reference's most, so the subject fits its 120 characters
CONTACT_STEP: Final = "contact"
LINK_STEP: Final = "link"
NAME_CHARS: Final = 120  # a first or last name's most, as our copy of HubSpot keeps them
TITLE_CHARS: Final = 200
SEARCH_FIELDS: Final = ("hs_object_id",)  # a search asks for the id only, never the email back

MADE_DETAIL: Final = "Made the contact and linked it to the company."
ALREADY_DETAIL: Final = (
    "Already in HubSpot: linked that contact to the company and left its details as they were."
)
FOUND_DETAIL: Final = (
    "HubSpot didn't answer in time, but the contact is there now, linked to the company."
)
LINK_UNREAD_DETAIL: Final = (
    "HubSpot didn't answer, so the link may or may not be there. Saving again is safe: a link "
    "made twice changes nothing."
)
LINK_NOT_THERE_DETAIL: Final = "HubSpot didn't make the link. Saving again is safe."
ALREADY_WARNING: Final = (
    "HubSpot has a contact with this email already, so that one is linked to the company instead."
)

Outcome = Literal["saved", "already_in_hubspot", "failed", "uncertain"]


@dataclass(frozen=True)
class NewContact:
    """A person to save. The email and the phone are left out of `repr`, so they never reach a
    log line or an error by accident."""

    name: str
    title: str | None
    email: str | None = field(default=None, repr=False)
    phone: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class ContactSaved:
    """A save: its row in the log, how it went, and the contact in HubSpot when there is one."""

    write: WriteOut
    outcome: Outcome
    contact_id: str | None
    contact_url: str | None


async def save_contact(
    session: AsyncSession,
    hubspot: HubSpot,
    *,
    app: str,
    ref: str,
    company_id: str,
    company_name: str,
    person: NewContact,
) -> ContactSaved:
    """Saves `person` to HubSpot, linked to the company `company_id` (HubSpot's id). `ref` is the
    project's own reference, like a lead and a person on it. The caller holds no database
    connection: this commits as it goes.

    Raises `HubSpotWritesOff` while writing is off, `HubSpotMissingScope` when the key can't write
    contacts (a free probe) or can't read them for the search by email (`CONTACTS_READ_SCOPE`,
    which Admin's check asks for while contacts are on), `ValueError` for a company id that isn't
    HubSpot's (digits), and any other `HubSpotError` from the search, each before anything is
    saved. A make or a link HubSpot refuses or doesn't answer is the write's failed or uncertain
    step, never raised."""
    if not getattr(hubspot, "writes_allowed", False):
        raise HubSpotWritesOff
    company = company_id.strip()
    if not company.isdigit():
        raise ValueError("not a HubSpot company id")
    if await hubspot.probe_write_scope("contacts") is False:
        raise HubSpotMissingScope([CONTACTS_WRITE_SCOPE])
    found = await find_contact(hubspot, person.email) if person.email else None
    row = await save_preview(
        session,
        None,
        app=app,
        subject=f"{SUBJECT}:{ref[:REF_CHARS]}:{uuid.uuid4().hex[:12]}",
        plan=_plan(company, company_name, person, found),
        company_id=company,
        url=None,
    )
    claimed = await claim_write(session, row)
    claim = Claim.of(claimed)
    if found is not None:
        step, url = await _link_step(hubspot, found, company, LINK_STEP, ALREADY_DETAIL)
    else:
        step, url = await _make_step(hubspot, person, company)
    await claim.save(
        session,
        {
            "result": steps_json([step]),
            "status": status_of([step]),
            "error": error_of([step]),
            "finished_at": datetime.now(UTC),
            "hubspot_url": url,
        },
    )
    saved = await session.get(HubSpotWrite, claimed.id, populate_existing=True)
    if saved is None:  # pragma: no cover - a write is never removed
        raise WriteNotFound(str(claimed.id))
    log.info(
        "hubspot_contact_saved",
        extra={"write_id": str(saved.id), "step": step.step, "status": step.status},
    )
    return ContactSaved(
        write=write_out(saved),
        outcome=outcome_of(step),
        contact_id=step.hubspot_id,
        contact_url=url,
    )


async def find_contact(hubspot: HubSpot, email: str) -> HubSpotObject | None:
    """The contact HubSpot has with this email, the oldest when it has several. Free: one search,
    which asks for the contact's id only. An email HubSpot keeps as a contact's second one isn't
    searched (TBC)."""
    page = await hubspot.search_objects(
        "contacts",
        filters=[Filter("email", "EQ", email.strip())],
        properties=SEARCH_FIELDS,
        limit=10,
    )
    if not page.results:
        return None
    return min(page.results, key=lambda record: int(record.id))


def contact_fields(person: NewContact) -> dict[str, str]:
    """HubSpot's fields for a new contact: the first name (the name's first word), the last name
    (the rest), the job title, the email and the phone. An empty one is left out."""
    first, _, last = " ".join(person.name.split()).partition(" ")
    fields = {
        "firstname": first[:NAME_CHARS],
        "lastname": last[:NAME_CHARS],
        "jobtitle": " ".join((person.title or "").split())[:TITLE_CHARS],
        "email": (person.email or "").strip(),
        "phone": (person.phone or "").strip(),
    }
    return {name: value for name, value in fields.items() if value}


def person_words(person: NewContact) -> str:
    """The person in the log's words: the name and job title, and whether an email or a phone
    went with them. Never the email or the phone."""
    words = " ".join(person.name.split())
    title = " ".join((person.title or "").split())
    if title:
        words += f", {title}"
    sent = (("an email", person.email), ("a phone", person.phone))
    given = [what for what, value in sent if value]
    if given:
        words += f", with {' and '.join(given)}"
    return words


def outcome_of(step: StepResult) -> Outcome:
    """saved (a new contact), already_in_hubspot (one HubSpot had, linked), failed or uncertain."""
    if step.status == "done":
        return "already_in_hubspot" if step.step == LINK_STEP else "saved"
    return "uncertain" if step.status == "uncertain" else "failed"


def _plan(
    company_id: str, company_name: str, person: NewContact, found: HubSpotObject | None
) -> dict[str, Any]:
    """What the log keeps: the company, the person in words, and the contact HubSpot had."""
    plan = WritePlan(
        kind=KIND,
        action="update" if found is not None else "create",
        company_id=company_id,
        company_name=company_name,
        company_url=None,
        domain=None,
        fields=[],
        list_name=None,
        list_id=None,
        contact_id=found.id if found is not None else None,
        person=person_words(person),
        warnings=[ALREADY_WARNING] if found is not None else [],
    )
    return plan.model_dump(mode="json")


async def _make_step(
    hubspot: HubSpot, person: NewContact, company_id: str
) -> tuple[StepResult, str | None]:
    """Makes the contact, linked to the company in the same request."""
    try:
        made = await hubspot.create_object(
            "contacts", contact_fields(person), links=[Link("companies", company_id)]
        )
    except HubSpotWriteUncertain as error:  # it may have landed: never sent again
        found = await _found_quietly(hubspot, person)
        if found is None:
            return failed_step(CONTACT_STEP, error), None
        return await _link_step(hubspot, found, company_id, CONTACT_STEP, FOUND_DETAIL)
    except HubSpotRejected as error:
        found = await _found_quietly(hubspot, person)
        if found is None:
            return failed_step(CONTACT_STEP, error), None
        # HubSpot has the email now (someone saved the person meanwhile): link that one.
        return await _link_step(hubspot, found, company_id, LINK_STEP, ALREADY_DETAIL)
    except HubSpotError as error:
        return failed_step(CONTACT_STEP, error), None
    done = StepResult(step=CONTACT_STEP, status="done", detail=MADE_DETAIL, hubspot_id=made.id)
    return done, made.url


async def _found_quietly(hubspot: HubSpot, person: NewContact) -> HubSpotObject | None:
    """The contact with the person's email, after a make that failed. None without an email, or
    when the search fails too."""
    if not person.email:
        return None
    try:
        return await find_contact(hubspot, person.email)
    except HubSpotError:
        return None


async def _link_step(
    hubspot: HubSpot, contact: HubSpotObject, company_id: str, step: str, detail: str
) -> tuple[StepResult, str | None]:
    """Links a contact HubSpot has to the company. A link that timed out is read back."""
    try:
        await hubspot.add_link("contacts", contact.id, Link("companies", company_id))
    except HubSpotWriteUncertain:
        return await _link_checked(hubspot, contact, company_id, step, detail), contact.url
    except HubSpotError as error:
        failed = failed_step(step, error)
        failed.hubspot_id = contact.id
        return failed, contact.url
    return StepResult(step=step, status="done", detail=detail, hubspot_id=contact.id), contact.url


async def _link_checked(
    hubspot: HubSpot, contact: HubSpotObject, company_id: str, step: str, detail: str
) -> StepResult:
    """After a link that timed out: the contact's links are read. The company there: done. Not
    there, or unread: failed, and saving again is safe."""
    try:
        links = await hubspot.linked("contacts", "companies", [contact.id])
    except HubSpotError:
        return StepResult(
            step=step, status="failed", detail=LINK_UNREAD_DETAIL, hubspot_id=contact.id
        )
    if any(link.id == company_id for link in links.get(contact.id, ())):
        return StepResult(step=step, status="done", detail=detail, hubspot_id=contact.id)
    return StepResult(
        step=step, status="failed", detail=LINK_NOT_THERE_DETAIL, hubspot_id=contact.id
    )
