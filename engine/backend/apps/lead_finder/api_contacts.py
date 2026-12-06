"""Get email, Get phone and Save to HubSpot on the lead card (PLAN-V34 T5-3 and T5-4, choices 37
and 38), under /lead-finder.

Off until Levi says yes (`contacts_on_click_ok`, env-only): while it is off, every click, poll and
save answers 403 `contacts_off`, and `GET /contacts` says `on: false`, so the buttons don't show.
A click needs the Results tick with write, and a save the Send to HubSpot tick with write (a
Viewer gets 403 `viewer_read_only`). The person is a row key on the lead's `people` list, never a
name or an id.

The work is in apps/lead_finder/contacts.py, core/contacts and core/hubspot/contacts.py. The email
and the phone are in the answers here, and in HubSpot once a person is saved, and nowhere else:
never kept, logged or sent to Claude.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status

from apps.lead_finder import contacts
from apps.lead_finder.contacts import (
    ContactSaveOut,
    ContactsOffer,
    ContactToSave,
    EmailOut,
    PersonPick,
    PhoneLookupOut,
)
from core.api.access import SignedInDep, can_feature, need
from core.api.deps import SessionDep, SettingsDep
from core.api.signalhire import PhoneInboxDep
from core.api.signin import NowDep
from core.auth.features import is_viewer
from core.contacts.service import PersonLookup
from core.coresignal.client import CoreSignal, get_coresignal
from core.signalhire.client import get_signalhire

router = APIRouter(tags=["contacts"])


async def contacts_coresignal_dependency(settings: SettingsDep) -> AsyncIterator[CoreSignal | None]:
    """Core Signal for Get email, closed after the answer; None without a key. Tests override
    it with the fake."""
    client = get_coresignal(settings)
    if client is None:
        yield None
        return
    async with client:
        yield client


async def contacts_signalhire_dependency(
    settings: SettingsDep,
) -> AsyncIterator[PersonLookup | None]:
    """Signal Hire's Person API for Get phone, closed after the answer; None without a key.
    Tests override it with the fake."""
    client = get_signalhire(settings)
    if client is None:
        yield None
        return
    async with client:
        yield client


CoreSignalDep = Annotated[CoreSignal | None, Depends(contacts_coresignal_dependency)]
SignalHireDep = Annotated[PersonLookup | None, Depends(contacts_signalhire_dependency)]


def _user_id(auth: SignedInDep) -> uuid.UUID | None:
    return auth.user.id if auth is not None else None


@router.get(
    "/contacts",
    response_model=ContactsOffer,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="Whether Get email, Get phone and Save to HubSpot show, and what they cost",
    description=(
        "For the lead card's Who to call (PLAN-V34 T5-3 and T5-4). `on` is the switch (Levi's "
        "OK): off, the buttons don't show. `can_click` is on, for someone who may click (not a "
        "Viewer). Each kind has its price in credits, whether this month's credits are used up "
        "(a cap of 0, the default, is always used up) and whether it is set up here. `save` says "
        "whether Save to HubSpot can go now, or what it waits for. With `lead_id`, Get email's "
        "`held_back` says why it can't be asked for that lead: its company is in HubSpot, or may "
        "be, and HubSpot companies don't go to Core Signal yet (PLAN-V29's L5). Free: no outside "
        "call. 404 `lead_not_found` for a lead that isn't there."
    ),
)
async def get_contacts_offer(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    lead_id: Annotated[
        uuid.UUID | None,
        Query(
            description="The lead whose Who to call shows the buttons: Get email says if it "
            "can be asked for it"
        ),
    ] = None,
) -> ContactsOffer:
    may_click = auth is None or not is_viewer(auth.user.role)
    return await contacts.offer(
        session,
        request.app,
        settings,
        may_click=may_click,
        may_send=can_feature(auth, "lead_finder.send_to_hubspot"),
        now=now,
        lead_id=lead_id,
    )


@router.post(
    "/leads/{lead_id}/contacts/email",
    response_model=EmailOut,
    dependencies=[Depends(need("lead_finder.results", write=True))],
    summary="Get email: one person's work email, on a click",
    description=(
        "Asks Core Signal's Contact Enrichment for the work email of one person on the lead's "
        "`people` list (`person`: the row's `key`), with its confidence. Costs 10 credits when "
        "Core Signal answers, found or not. The email is in this answer only: never kept, "
        "logged or sent to Claude. The click log keeps who asked, when, the company, the kind "
        "and the credits. 403 `contacts_off` while the switch is off; `viewer_read_only` for a "
        "Viewer. 404 `lead_not_found`, `person_not_found`. 409 `kept_from_core_signal` for a "
        "company in HubSpot, or that may be, while HubSpot companies don't go to Core Signal "
        "(PLAN-V29's L5): nothing is sent, booked or paid. 409 `cant_look_up` without the "
        "company's website or Core Signal's record of the person. 429 `credits_used_up` past "
        "this month's cap (0, the default, means off). 502 `lookup_failed` when Core Signal "
        "didn't answer well. 503 `contacts_not_set_up` without Core Signal's key."
    ),
)
async def post_email(
    lead_id: uuid.UUID,
    body: PersonPick,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    coresignal: CoreSignalDep,
) -> EmailOut:
    return await contacts.get_email(
        session,
        coresignal,
        settings,
        lead_id=lead_id,
        key=body.person,
        user_id=_user_id(auth),
        now=now,
    )


@router.post(
    "/leads/{lead_id}/contacts/phone",
    response_model=PhoneLookupOut,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(need("lead_finder.results", write=True))],
    summary="Get phone: ask for one person's phone, on a click",
    description=(
        "Asks Signal Hire's Person API for the phone of one person on the lead's `people` list "
        "(`person`: the row's `key`). Signal Hire answers later, at our callback address, so "
        "this answers 202 with a `request_id`: ask `GET /lead-finder/contacts/phone/"
        "{request_id}` until it isn't `looking_up`. The phone waits in memory for 10 minutes at "
        "most, for you only, and is never kept, logged or sent to Claude. 403 `contacts_off`, "
        "`viewer_read_only`. 404 `lead_not_found`, `person_not_found`. 409 `cant_look_up` "
        "without Signal Hire's record of the person. 429 `credits_used_up`. 502 "
        "`lookup_failed`. 503 `contacts_not_set_up` without Signal Hire's key or the live "
        "site's address."
    ),
)
async def post_phone(
    lead_id: uuid.UUID,
    body: PersonPick,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    signalhire: SignalHireDep,
    inbox: PhoneInboxDep,
) -> PhoneLookupOut:
    return await contacts.ask_phone(
        session,
        signalhire,
        inbox,
        settings,
        lead_id=lead_id,
        key=body.person,
        user_id=_user_id(auth),
        now=now,
    )


@router.post(
    "/leads/{lead_id}/contacts/hubspot",
    response_model=ContactSaveOut,
    dependencies=[Depends(need("lead_finder.send_to_hubspot", write=True))],
    summary="Save to HubSpot: one person, as a contact linked to the lead's company",
    description=(
        "Makes a contact in HubSpot with the person's name and job title (from the card) and the "
        "`email` and `phone` Get email and Get phone found (at least one), linked to the lead's "
        "company (PLAN-V34 T5-4). If HubSpot has the email already, that contact is linked "
        "instead and left as it was (`already_in_hubspot`). The website holds the click 5 "
        "seconds with Undo, then calls this once. Each save is one row in the HubSpot writes log; "
        "the email and the phone go to HubSpot only, never kept or logged here. A save HubSpot "
        "refuses or doesn't answer comes back `failed` or `uncertain` with plain words. 403 "
        "`contacts_off`, `viewer_read_only`. 404 `lead_not_found`, `person_not_found`. 409 "
        "`send_company_first` while the company isn't in HubSpot (a possible match isn't), "
        "`hubspot_write_off` while writing to HubSpot is off (nothing is sent), "
        "`hubspot_contacts_missing` while the key can't write contacts, or read them for the "
        "search by email. 422 without an email or a phone, or with one that isn't one. 503 "
        "`hubspot_key_missing`, `hubspot_unavailable`."
    ),
)
async def post_save_to_hubspot(
    request: Request,
    lead_id: uuid.UUID,
    body: ContactToSave,
    session: SessionDep,
    settings: SettingsDep,
) -> ContactSaveOut:
    return await contacts.save_to_hubspot(
        session, request.app, settings, lead_id=lead_id, body=body
    )


@router.get(
    "/contacts/phone/{request_id}",
    response_model=PhoneLookupOut,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="Where one Get phone lookup is",
    description=(
        "The lookup a Get phone click started, for the person who clicked only: `looking_up` "
        "(show Looking up…), `found` with the phone, `none` or `failed`. Free. 403 "
        "`contacts_off`. 404 `lookup_gone` after 10 minutes, or for someone else's lookup."
    ),
)
async def get_phone_lookup(
    request_id: uuid.UUID, settings: SettingsDep, auth: SignedInDep, inbox: PhoneInboxDep
) -> PhoneLookupOut:
    return contacts.phone_lookup(inbox, settings, request_id=request_id, user_id=_user_id(auth))
