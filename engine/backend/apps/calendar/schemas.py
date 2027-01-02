"""What Calendar's routes send and take (PLAN-V35 T6-2 and T6-3). Never a token, and never a
guest's email."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from core.api.models import OutModel, optional_in_types

ConnectionState = Literal["off", "not_connected", "connected", "reconnect"]


class ConnectionOut(OutModel):
    """One person's Outlook calendar, as a screen shows it."""

    # Added later (PLAN-V35 T6-4, PLAN-V41 T2-8): the API always sends them; the website's types
    # leave them optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("saved", "teams_ok"))

    state: ConnectionState = Field(
        description=(
            "off: Calendar isn't set up on this server. not_connected: show \"Connect Outlook "
            'calendar". connected: show "Outlook connected". reconnect: Microsoft refused the '
            "saved sign-in, so the person connects again"
        ),
        examples=["connected"],
    )
    email: str | None = Field(
        description="Who they are at Microsoft: their own work address", examples=[None]
    )
    connected_at: datetime | None = Field(description="Since when")
    time_zone: str | None = Field(
        description="Their time zone, from Outlook, else Melbourne's",
        examples=["Australia/Melbourne"],
    )
    error: str | None = Field(description="The last thing that went wrong, in plain words")
    saved: bool = Field(
        description=(
            "A sign-in is still saved on this server (its locked tokens), whatever `state` "
            "says: true for connected, and for off when the person connected before Calendar "
            "was switched off (then `email` and `connected_at` say whose and since when). False "
            "for reconnect: Microsoft refused the saved sign-in, so it was deleted. Show "
            "Disconnect while it is true: it deletes the saved sign-in for good"
        ),
        examples=[True],
    )
    teams_ok: bool | None = Field(
        None,
        description=(
            "Whether this Outlook account can make Microsoft Teams meetings. false: it can't, so "
            "the booking card says so before the person picks Teams, and they can still book, with "
            "no link. null: not known yet, so say nothing. Outlook is asked when the person "
            "connects and once a day after that, in the background"
        ),
        examples=[True],
    )


class ConnectStartOut(OutModel):
    address: str = Field(
        description=(
            "Microsoft's sign-in page for this person. Send the browser there (a full page "
            "load). It comes back to the Calendar tab with ?outlook=connected, cancelled, "
            "refused, failed or off"
        ),
        examples=["https://login.microsoftonline.com/…/oauth2/v2.0/authorize?…"],
    )


class Slot(OutModel):
    """A free time."""

    starts_at: datetime = Field(description="UTC")
    ends_at: datetime = Field(description="UTC")
    day: str = Field(description="The day in the person's own time zone", examples=["2026-12-08"])
    label: str = Field(
        description="In the person's own time zone, ready to show", examples=["Tue 8 Dec, 10:00 am"]
    )


class FreeTimesOut(OutModel):
    state: ConnectionState = Field(
        description="Anything but connected: there are no slots, and the screen says why"
    )
    time_zone: str = Field(examples=["Australia/Melbourne"])
    minutes: int = Field(description="The meeting's length these fit", examples=[60])
    slots: list[Slot] = Field(description="The best 3: the first good slot on three days")
    error: str | None = Field(description="Why there are none, in plain words")


class WeekEvent(OutModel):
    """One event of the week view: only what the view needs."""

    # Added with PLAN-V35 T6-4: the API always sends it; the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("outlook_link"))

    id: str = Field(description="Outlook's id for the event")
    title: str
    starts_at: datetime = Field(description="UTC")
    ends_at: datetime = Field(description="UTC")
    all_day: bool
    place: str | None
    busy: bool = Field(description="False when Outlook shows the time as free")
    tentative: bool
    booked_here: bool = Field(description="A client meeting booked in Contour HQ")
    booking_id: uuid.UUID | None = Field(description="Its booking here, when booked here")
    company_name: str | None = Field(description="The client, when booked here")
    outlook_link: str | None = Field(
        description=(
            "The event's own page in Outlook on the web, as Microsoft sent it: always an https "
            "address on one of Outlook's own hosts. null when Microsoft sent none, or anything "
            "else"
        ),
        examples=["https://outlook.office365.com/owa/?itemid=AAMk"],
    )


class WeekOut(OutModel):
    state: ConnectionState
    time_zone: str = Field(examples=["Australia/Melbourne"])
    starts_at: datetime = Field(description="The window's start, UTC")
    ends_at: datetime = Field(description="The window's end, UTC")
    day_start: str = Field(description="The working day's start", examples=["08:30"])
    day_end: str = Field(examples=["17:30"])
    events: list[WeekEvent]
    error: str | None


class ClashIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    starts_at: datetime = Field(description="With its time zone", examples=["2026-12-08T23:00:00Z"])
    ends_at: datetime = Field(examples=["2026-12-09T00:00:00Z"])
    place_kind: Literal["their_office", "our_office", "online", "other"] = Field(
        "their_office", description="Where the new meeting would be: travel time depends on it"
    )
    booking_id: uuid.UUID | None = Field(
        None,
        description=(
            "A move: my booking being moved, so its own event never clashes with it. One that "
            "isn't mine, or isn't there, changes nothing in the answer"
        ),
    )
    ignore_event_id: str | None = Field(
        None,
        max_length=400,
        description="Outlook's id for an event to leave out, where the booking isn't known",
    )


class Clash(OutModel):
    title: str
    starts_at: datetime
    ends_at: datetime
    travel: bool = Field(
        description="True when only the travel time before or after it overlaps, not the event"
    )


class ClashOut(OutModel):
    state: ConnectionState = Field(
        description=(
            "Anything but connected: the time couldn't be checked, and `error` says why. "
            "reconnect: Microsoft refused the saved sign-in, so the person connects again"
        )
    )
    clashes: list[Clash] = Field(description="Empty, with `state` connected: the time is free")
    outside_hours: bool = Field(description="The time is outside the working day")
    in_past: bool
    error: str | None
