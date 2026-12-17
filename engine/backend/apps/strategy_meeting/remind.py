"""Remind (PLAN-V38 choice 21, T3-4): one email that asks a teammate to update their key projects
before the next strategy meeting.

- **Who may press it:** anyone on the team who may write (the route's guard: a tick, and not a
  Viewer). Never for themselves: their own row says "Check yours".
- **Who gets it:** a person who owns a project on the list that isn't ready.
- **At most once a day:** one email a person and Melbourne day (`reminders`), whoever presses it.
  The day is claimed in one statement before the email goes, so two presses at once send one
  email, and a second press the same day is refused in plain words. If the email doesn't go, the
  claim is let go, so Remind can be pressed again.
- **Only a Contour address** (`only_internal`, choice 22). Anything else is refused, and nothing
  is sent.
- **No client or project name anywhere in it,** so never in its subject: who asked, how many of
  their projects aren't ready, when the meeting is, and one button to their drafts.
- **The log:** the sender masks the address, and this module logs ids only.

No connection waits on the email service: the claim is committed first. The email service's key
is the claim's id, so the sender's own retries never send twice.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import reminder_store, team_store
from apps.strategy_meeting.now import read_standing, read_week
from apps.strategy_meeting.schemas import StrategyPersonOut, StrategyRemindOut
from apps.strategy_meeting.today import UPDATES_PAGE, clock_words
from core.api.errors import Problem
from core.auth.invites import app_url
from core.auth.users import first_name
from core.config import Settings
from core.email import frame
from core.email.internal import only_internal
from core.email.sender import EmailError, EmailNotSetUp, EmailSender, get_sender, send

log = logging.getLogger(__name__)

KEY_PREFIX: Final = "strategy-remind"  # the email service's key: strategy-remind:<claim id>
BUTTON: Final = "Update now"
DRAFTS: Final = "Each one has a draft waiting. Check it, change it if you need to, and save it."
READY_NOTE: Final = (
    "You get this because you have key projects. "
    "Ready means updated, or nothing new since the last update."
)


# --- Plain words for what can't be done ----------------------------------------------------------


def _first(name: str) -> str:
    return first_name(name) or name


def not_on_team() -> Problem:
    return Problem(
        404,
        "Not on the team",
        "That person isn't on the team any more, so there's nobody to remind.",
        code="remind_not_on_team",
    )


def not_yourself() -> Problem:
    return Problem(
        409,
        "That's you",
        "Your own drafts are under Your updates.",
        code="remind_yourself",
    )


def nothing_to_remind(name: str) -> Problem:
    return Problem(
        409,
        "Nothing to remind",
        f"{_first(name)} has no key projects waiting for an update.",
        code="nothing_to_remind",
    )


def not_internal(name: str) -> Problem:
    return Problem(
        409,
        "Not a Contour address",
        f"Remind only sends to Contour email addresses, and {_first(name)}'s isn't one. "
        "Nothing was sent.",
        code="remind_not_internal",
    )


def already_reminded(name: str) -> Problem:
    return Problem(
        409,
        "Already reminded today",
        f"{_first(name)} was reminded today already. You can remind them again tomorrow.",
        code="already_reminded",
    )


def email_not_set_up() -> Problem:
    return Problem(
        409,
        "Email isn't set up",
        "Email isn't set up yet, so nobody was reminded. Ask your Platform admin.",
        code="email_not_set_up",
    )


def email_failed(name: str) -> Problem:
    return Problem(
        502,
        "The email didn't go",
        f"The email service didn't take it, so {_first(name)} wasn't reminded. "
        "Try again in a minute.",
        code="email_failed",
    )


# --- The email -----------------------------------------------------------------------------------


def short_day(day: date) -> str:
    """ "Tue 16 Dec"."""
    return f"{day:%a} {day.day} {day:%b}"


def meeting_words(meeting_on: date, today: date) -> str:
    """The meeting as the subject says it: "tomorrow's strategy meeting", "Tuesday's strategy
    meeting", or "the strategy meeting on Tue 23 Dec" a week or more ahead."""
    days = (meeting_on - today).days
    if days == 0:
        return "today's strategy meeting"
    if days == 1:
        return "tomorrow's strategy meeting"
    if 1 < days < 7:
        return f"{meeting_on:%A}'s strategy meeting"
    return f"the strategy meeting on {short_day(meeting_on)}"


def waiting_words(waiting: int, total: int) -> str:
    """ "2 of your 4 key projects aren't ready yet."."""
    verb = "isn't" if waiting == 1 else "aren't"
    if waiting == total:
        if total == 1:
            return "Your key project isn't ready yet."
        return f"Your {total} key projects aren't ready yet."
    return f"{waiting} of your {total} key projects {verb} ready yet."


@dataclass(frozen=True)
class RemindEmail:
    subject: str
    text: str
    html: str


def build(
    *,
    asked_by: str | None,
    waiting: int,
    total: int,
    meeting_on: date,
    meeting_at: datetime,
    today: date,
    link: str,
    to: str,
    site: str,
) -> RemindEmail:
    """The email for one person. Pure, and it takes no project or company: none can reach it.
    `asked_by`: who pressed Remind (None while sign-in is off), `waiting` and `total`: their
    projects that aren't ready and all of theirs on the list, `link`: their drafts."""
    meeting = meeting_words(meeting_on, today)
    subject = f"Update your key projects for {meeting}"
    days = (meeting_on - today).days
    title = (
        f"Your key projects for {meeting_on:%A}"
        if 0 <= days < 7
        else f"Your key projects for {short_day(meeting_on)}"
    )
    under = waiting_words(waiting, total)
    pieces = [
        frame.title(title),
        (
            frame.person(asked_by, "asked for your update.", under=under)
            if asked_by
            else frame.paragraph(f"Your update is wanted for {meeting}. {under}")
        ),
        frame.paragraph(DRAFTS),
        frame.button(BUTTON, link),
        frame.facts(
            [
                ("Meeting", f"{short_day(meeting_on)}, {clock_words(meeting_at)}"),
                ("Your projects", f"{total - waiting} of {total} ready"),
            ]
        ),
        frame.note(READY_NOTE),
    ]
    return RemindEmail(
        subject=subject,
        text=frame.plain(pieces),
        html=frame.page(
            pieces,
            subject=subject,
            preview=f"{under} Update them before the meeting.",
            to=to,
            site=site,
            copy_link=link,
        ),
    )


def sender_of(app: FastAPI, settings: Settings) -> EmailSender:
    """The sender the settings ask for. A test puts its own in `app.state.email_sender`. Raises
    `EmailNotSetUp` while email isn't set up."""
    own: EmailSender | None = getattr(app.state, "email_sender", None)
    return own or get_sender(settings)


# --- Remind --------------------------------------------------------------------------------------


async def remind(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    person_id: uuid.UUID,
    *,
    app: FastAPI,
    user_id: uuid.UUID | None,
) -> StrategyRemindOut:
    """Sends `person_id` today's one Remind (see the module text). `user_id`: who pressed it
    (None while sign-in is off)."""
    if user_id is not None and person_id == user_id:
        raise not_yourself()
    week = await read_week(session, settings, now)
    standing = await read_standing(session, settings, week)
    theirs = [item for item in standing if person_id in item.owners]
    waiting = sum(1 for item in theirs if not item.ready)
    accounts = {
        account.id: account
        for account in await team_store.by_ids(
            session, {person_id, *([user_id] if user_id is not None else [])}
        )
    }
    person = accounts.get(person_id)
    if person is None:
        raise not_on_team()
    if not waiting:
        raise nothing_to_remind(person.name)
    allowed, _refused = only_internal([person.email], settings.internal_email_domains)
    if not allowed:
        raise not_internal(person.name)
    try:
        sender = sender_of(app, settings)
    except EmailNotSetUp:
        raise email_not_set_up() from None
    asker = accounts.get(user_id) if user_id is not None else None
    claimed = await reminder_store.claim(
        session,
        person_id=person_id,
        sent_by=asker.id if asker is not None else None,
        sent_on=week.today,
        meeting_on=week.meeting_on,
    )
    if claimed is None:
        raise already_reminded(person.name)
    await session.commit()  # the day is taken before the email goes; no connection waits on it
    site = app_url(settings)
    email = build(
        asked_by=asker.name if asker is not None else None,
        waiting=waiting,
        total=len(theirs),
        meeting_on=week.meeting_on,
        meeting_at=week.meeting_at,
        today=week.today,
        link=f"{site}{UPDATES_PAGE}",
        to=allowed[0],
        site=site,
    )
    try:
        await send(
            allowed,
            email.subject,
            email.text,
            email.html,
            sender=sender,
            key=f"{KEY_PREFIX}:{claimed}",
        )
    except EmailError as error:  # its title is plain words, and holds no address
        await _give_back(session, claimed)
        log.warning(
            "strategy_remind_not_sent", extra={"reminder_id": str(claimed), "why": error.title}
        )
        if isinstance(error, EmailNotSetUp):
            raise email_not_set_up() from None
        raise email_failed(person.name) from None
    except Exception:
        await _give_back(session, claimed)
        raise
    log.info(
        "strategy_remind_sent",
        extra={"reminder_id": str(claimed), "person_id": str(person_id)},
    )
    return StrategyRemindOut(
        person=StrategyPersonOut(id=person.id, name=person.name), reminded_on=week.today
    )


async def _give_back(session: AsyncSession, reminder_id: uuid.UUID) -> None:
    """The email didn't go: today's claim is let go, so Remind can be pressed again."""
    await reminder_store.let_go(session, reminder_id)
    await session.commit()
