"""A test of the run email (PLAN-V37 T4-1, choice 23): "Send a test" in Admin → Settings → Runs.

- **To the saved list:** the list in use now (`lead_finder_notify_emails`, the Settings page's over
  the server's), never one the page sends. An empty list sends nothing and says so (409
  `run_email_list_empty`).
- **Once a minute at most** (429 `run_email_test_too_soon`, with `Retry-After`), for the whole
  backend: only the Platform admin may send one. The time of the last test is kept in memory
  (`app.state.run_email_test`), so it starts again when the backend restarts. A test that didn't go
  still counts, so a failing email service isn't asked again and again.
- **Plain words:** no sender set up is a 409 `email_not_set_up` with the sender's own words; an
  email that didn't go is a 502 `email_failed` with the email's own plain title.
- **The log masks every address** (domain only), as the sender does. The email holds no client
  data: a few lines on what the run email is, and who sent the test.
- No database connection waits on the email service.
"""

import html
import logging
import math
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.errors import Problem
from core.auth.sessions import AuthContext
from core.email.sender import EmailError, EmailNotSetUp, EmailSender, get_sender, masked, send
from core.prefs.schemas import RunEmailTestOut
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)

GAP = timedelta(minutes=1)
SUBJECT = "Contour: a test of the run email"

Clock = Callable[[], datetime]


def _now() -> datetime:
    return datetime.now(UTC)


class SendGate:
    """When the last test went. One for the whole app, on `app.state.run_email_test`; a test puts
    its own, with its own clock."""

    def __init__(self, clock: Clock = _now, gap: timedelta = GAP) -> None:
        self.clock = clock
        self.gap = gap
        self.last: datetime | None = None

    def wait_seconds(self) -> int:
        """Seconds until the next test may go: 0 when it may go now."""
        if self.last is None:
            return 0
        left = (self.last + self.gap - self.clock()).total_seconds()
        return max(0, math.ceil(left))

    def take(self) -> None:
        self.last = self.clock()


def gate_of(app: FastAPI) -> SendGate:
    gate: SendGate | None = getattr(app.state, "run_email_test", None)
    if gate is None:
        gate = SendGate()
        app.state.run_email_test = gate
    return gate


def list_empty() -> Problem:
    return Problem(
        409,
        "No one gets the run email",
        "The list is empty, so there's no one to send a test to. Add an email and save it first.",
        code="run_email_list_empty",
    )


def not_set_up(error: EmailNotSetUp) -> Problem:
    return Problem(
        409,
        "Email isn't set up",
        f"Nothing was sent. {error.detail}",
        code="email_not_set_up",
    )


def too_soon(wait: int) -> Problem:
    seconds = "1 second" if wait == 1 else f"{wait} seconds"
    return Problem(
        429,
        "One test a minute",
        f"A test email went less than a minute ago. Try again in {seconds}.",
        code="run_email_test_too_soon",
        headers={"Retry-After": str(wait)},
    )


def failed(error: EmailError) -> Problem:
    return Problem(
        502,
        "The test email didn't go",
        f"{error.title}. Check the list, then try again in a minute.",
        code="email_failed",
    )


def email_words(count: int, sender_name: str | None) -> tuple[str, str]:
    """The test's text and HTML: what the run email is, and who sent the test. No client data."""
    people = "1 address" if count == 1 else f"{count} addresses"
    lines = [
        "This is a test of the run email from Contour.",
        "When a scheduled Lead Finder run ends, this list gets an email with its good leads, its "
        "cost and a link to review them.",
        f"The list has {people}. Change it in Admin, Settings, Runs.",
    ]
    if sender_name:
        lines.append(f"Sent by {sender_name}.")
    text = "\n\n".join(lines)
    body = "".join(f"<p>{html.escape(line)}</p>" for line in lines)
    page = (
        '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;'
        f'color:#26231B">{body}</div>'
    )
    return text, page


async def send_test(
    session: AsyncSession,
    app: FastAPI,
    auth: AuthContext | None,
) -> RunEmailTestOut:
    """Sends a short test email to the saved list now. See the module text for the answers."""
    settings = await effective_settings(session)
    await session.commit()  # no connection waits on the email service
    to = list(settings.lead_finder_notify_emails)
    if not to:
        raise list_empty()
    try:
        own: EmailSender | None = getattr(app.state, "email_sender", None)
        sender = own or get_sender(settings)
    except EmailNotSetUp as error:
        raise not_set_up(error) from None
    gate = gate_of(app)
    wait = gate.wait_seconds()
    if wait > 0:
        raise too_soon(wait)
    gate.take()
    text, page = email_words(len(to), auth.user.name if auth is not None else None)
    try:
        sent = await send(
            to,
            SUBJECT,
            text,
            page,
            sender=sender,
            key=f"run-email-test-{uuid.uuid4().hex}",
        )
    except EmailNotSetUp as error:  # like a key the email service refused
        log.warning("run_email_test_failed", extra={"why": error.title})
        raise not_set_up(error) from None
    except EmailError as error:  # its title is plain words, and holds no address
        log.warning("run_email_test_failed", extra={"why": error.title})
        raise failed(error) from None
    log.info(
        "run_email_test_sent",
        extra={"to": [masked(address) for address in to], "provider": sent.provider},
    )
    return RunEmailTestOut(sent_to=sent.to_count, logged_only=sent.provider == "log")
