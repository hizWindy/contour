"""What the pages see of the thank-you email, and its changes (PLAN-V41 T3-4, choices 30 and 36).

- **Where:** on the meeting, in Meetings and in Calendar's "How did it go?", for the one person
  whose draft it is: who sent the notes, or answered. Nobody else sees it, an admin included.
- **A person sends it.** The page has "Copy the email" and "Make it a task" (the app's own task
  form). Nothing here emails anybody, and the answer never has the guest's address: only their name.
- **Changing it** (`change`) saves the person's own words, and from then on nothing writes over
  them, a writing that is under way included. An email address or a phone number in them is kept as
  [email left out] or [number left out], as in a task and a call note: Contour HQ stores none.
- **"Try again"** (`try_again`) is there when the last writing failed, within 3 days of the meeting,
  and never for an email its person changed.
- **Switched off,** the helper shows nothing at all (choice 29).
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import thank_you_store as store
from apps.companies.facts import scrub
from apps.companies.helper_models import ThankYou
from apps.companies.schemas import MeetingItem, Out
from apps.companies.thank_you import BODY_MAX, SUBJECT_MAX, too_late
from apps.companies.thank_you_writer import STOPPED, ThankYouWriter, stuck_before, writer_of
from apps.companies.today import day_words
from core.ai_notes import MELBOURNE
from core.api.errors import Problem
from core.api.models import SafeText
from core.auth.models import User
from core.config import Settings

ThankYouState = Literal["none", "drafting", "ready", "failed"]

# What was taken out because the client must not read it, in words. The other reasons are AI's own
# mistakes: nothing of the notes is missing for them.
LEFT_OUT: Final[Mapping[str, str]] = {
    "price": "money",
    "other_client": "another client",
    "competitor": "a competitor",
    "our_view": "what we think of them",
    "private": "private notes",
}


class ThankYouOut(Out):
    """The thank-you email after one meeting."""

    state: ThankYouState = Field(
        description="none: show nothing at all, not even a heading (there is no draft, it is "
        "somebody else's, or the helper is switched off). drafting: it is being written, so show "
        "that and ask again every 2 seconds; when `body` is there already, new notes are going in, "
        "so keep showing the old words. ready: show the email with its buttons. failed: show "
        "`error`, and no email"
    )
    id: uuid.UUID | None = Field(
        None,
        description="The draft's id, for a change and for Try again. None while `none`, and "
        "in the first moment of `drafting`",
    )
    stage: int = Field(
        0,
        description="How many of the 2 steps are done while it is `drafting`: 0 reading the notes, "
        "1 writing the email",
    )
    person_name: str | None = Field(
        None,
        description="Who it greets, to show as 'To Jo Sample'. Never their address: the person "
        "picks it in Outlook. None: nobody was named, or several people came",
    )
    company_name: str | None = Field(None, description="The client, to show beside the name")
    company_key: str | None = Field(
        None, description="The company for 'Make it a task' (the task form's `company_key`)"
    )
    subject: str | None = Field(
        None, description="The email's subject, which the person can change. Also the task's"
    )
    body: str | None = Field(
        None,
        description="The whole email as plain text, from 'Hi Jo,' to the sign-off, with its line "
        "breaks. 'Copy the email' copies it as it stands, and 'Make it a task' puts it in the task",
    )
    edited: bool = Field(
        False, description="Its person changed it, so nothing writes over it any more"
    )
    ai_written: bool = Field(
        False,
        description="AI wrote at least one of its lines, so show the AI mark. False: code wrote "
        "all of it",
    )
    source: str | None = Field(
        None,
        description="One line to show under the heading: 'From your notes of the meeting on 5 Jan'",
    )
    left_out: str | None = Field(
        None,
        description="One line to show under the email when something in the notes was kept out of "
        "it, because the client would read it: 'Left out: money and a competitor.' None: nothing "
        "was",
    )
    error: str | None = Field(
        None,
        description="One plain line: why there is no email (`failed`), or why the newest notes "
        "aren't in it (`ready`). Show it with Try again when `can_try_again`",
    )
    can_try_again: bool = Field(
        False,
        description="Show 'Try again' beside `error`: the last writing failed, the meeting "
        "was no more than 3 days ago, and nobody changed the email",
    )


class ThankYouPatch(BaseModel):
    """The person's own words. What isn't given stays as it is."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    subject: SafeText | None = Field(None, min_length=1, max_length=SUBJECT_MAX)
    body: SafeText | None = Field(
        None,
        min_length=1,
        max_length=BODY_MAX,
        description="The whole email. An email address or a phone number in it is kept as [email "
        "left out] or [number left out]",
    )


NOTHING: Final = ThankYouOut(state="none")


def no_meeting_named() -> Problem:
    return Problem(
        422,
        "Which meeting is it?",
        "The thank-you email belongs to one meeting, and none was given. Open the meeting first.",
        code="thank_you_no_meeting",
    )


def not_found() -> Problem:
    return Problem(
        404,
        "We can't find that email",
        "It may have been removed, or it is somebody else's. Open the meeting again.",
        code="thank_you_not_found",
    )


def still_writing() -> Problem:
    return Problem(
        409,
        "The email is still being written",
        "You can change it in a moment, once it is here.",
        code="thank_you_drafting",
    )


def no_retry(why: str) -> Problem:
    return Problem(409, "This email can't be written again", why, code="thank_you_no_retry")


CHANGED: Final = "You changed it, so it stays as you left it. You can change it again yourself."
TOO_LATE: Final = "The meeting was more than 3 days ago. Write this one yourself."
NOT_FAILED: Final = "It is here already, or it is being written now. Open the meeting again."


# --- Saying one ----------------------------------------------------------------------------------


def _and(words: list[str]) -> str:
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"


def left_out_words(facts: Mapping[str, Any]) -> str | None:
    """What was kept out of the email, in one line."""
    counts = facts.get("left_out")
    found = [
        words for why, words in LEFT_OUT.items() if isinstance(counts, dict) and counts.get(why)
    ]
    return f"Left out: {_and(found)}." if found else None


def source_words(row: ThankYou, now: datetime) -> str:
    """Where the email is from, in one line."""
    held = day_words(row.held_at.astimezone(MELBOURNE).date(), now.astimezone(MELBOURNE).date())
    if row.ai_written or row.edited_at is not None:
        return f"From your notes of the meeting on {held}"
    return f"Your notes of the meeting on {held} had nothing for the client, so it only says thanks"


def _why_no_retry(row: ThankYou, *, failed: bool, now: datetime) -> str | None:
    """Why this draft can't be written again. None: it can."""
    if row.edited_at is not None:
        return CHANGED
    if not failed:
        return NOT_FAILED
    return TOO_LATE if too_late(row.held_at, None, now) else None


def shown(row: ThankYou, writer: ThankYouWriter, now: datetime) -> ThankYouOut:
    """The draft as its person sees it."""
    stuck = writer.is_stuck(row, datetime.now(UTC))
    failed = stuck or row.status == "failed"
    state: ThankYouState = "ready" if row.body is not None else "failed"
    if row.status == "drafting" and not stuck and row.edited_at is None:
        state = "drafting"
    written = row.body is not None
    return ThankYouOut(
        state=state,
        id=row.id,
        stage=row.stage if state == "drafting" else store.STEPS,
        person_name=row.person_name,
        company_name=row.company_name,
        company_key=row.company_key,
        subject=row.subject,
        body=row.body,
        edited=row.edited_at is not None,
        ai_written=written and row.ai_written,
        source=source_words(row, now) if written else None,
        left_out=left_out_words(row.facts or {}) if written and row.status == "ready" else None,
        error=(STOPPED if stuck else row.error) if failed and row.edited_at is None else None,
        can_try_again=_why_no_retry(row, failed=failed, now=now) is None,
    )


# --- Reading and changing it ---------------------------------------------------------------------


def _is_mine(row: ThankYou, user: User | None) -> bool:
    """With sign-in off, the ones nobody signed in made."""
    return row.user_id == (user.id if user is not None else None)


async def of_meeting(
    session: AsyncSession,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    *,
    meeting_id: str | None,
    booking_id: uuid.UUID | None,
    now: datetime,
) -> ThankYouOut:
    """The thank-you email of this meeting, for the person asking."""
    if meeting_id is None and booking_id is None:
        raise no_meeting_named()
    if not settings.ai_thank_you_enabled:
        return NOTHING
    writer = writer_of(app)
    row = await store.of_meeting(session, meeting_id, booking_id)
    if row is not None:
        return shown(row, writer, now) if _is_mine(row, user) else NOTHING
    # Its notes were sent a moment ago, and the draft's row isn't there yet.
    user_id = user.id if user is not None else None
    starting = await writer.is_starting(session, user_id, meeting_id, booking_id)
    return ThankYouOut(state="drafting") if starting else NOTHING


async def mark_thank_yous(
    session: AsyncSession, user: User | None, settings: Settings, items: Sequence[MeetingItem]
) -> None:
    """Sets `thank_you` on each meeting of a list: whether this person has an email for it."""
    if not settings.ai_thank_you_enabled:
        return
    meetings = {item.meeting.id for item in items if item.meeting.id}
    mine = await store.persons(session, user.id if user is not None else None, meetings)
    for item in items:
        item.thank_you = item.meeting.id in mine


async def _mine(
    session: AsyncSession, user: User | None, settings: Settings, row_id: uuid.UUID
) -> ThankYou:
    row = await store.get(session, row_id) if settings.ai_thank_you_enabled else None
    if row is None or not _is_mine(row, user):
        raise not_found()
    return row


async def change(
    session: AsyncSession,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    row_id: uuid.UUID,
    words: ThankYouPatch,
    now: datetime,
) -> ThankYouOut:
    """Saves the person's own words. The caller commits."""
    row = await _mine(session, user, settings, row_id)
    if row.body is None or row.subject is None:
        raise still_writing() if row.status == "drafting" else not_found()
    subject, body = row.subject, row.body
    if words.subject is not None:  # what stands in for a contact detail can be longer than it
        subject = " ".join(scrub(words.subject, keep_links=True).split())[:SUBJECT_MAX].rstrip()
    if words.body is not None:
        body = scrub(words.body, keep_links=True)[:BODY_MAX].strip()
    if (subject, body) != (row.subject, row.body):
        row.subject, row.body, row.edited_at = subject, body, now
        if row.status == "failed":  # the newest notes aren't in it, and now that is their choice
            row.status, row.error = "ready", None
        await session.flush()
    return shown(row, writer_of(app), now)


async def try_again(
    session: AsyncSession,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    row_id: uuid.UUID,
    now: datetime,
) -> ThankYouOut:
    """Writes a failed email again, in the background. Commits, so the writing sees its row."""
    row = await _mine(session, user, settings, row_id)
    writer, clock = writer_of(app), datetime.now(UTC)
    failed = row.status == "failed" or writer.is_stuck(row, clock)
    why = _why_no_retry(row, failed=failed, now=now)
    if why is not None:
        raise no_retry(why)
    held = store.again(row)
    taken = await store.take(
        session, held, trigger="person", notes=None, now=clock, stuck_before=stuck_before(clock)
    )
    if taken is None:
        raise no_retry(NOT_FAILED)
    await session.commit()
    writer.again(row.id, held, settings)
    await session.refresh(row)
    return shown(row, writer, now)
