"""The minutes' email to one person (PLAN-V38 T4-4, choices 22 and 27), in Contour HQ's own look
(`core/email/frame.py`, as the invite email).

- **Their own actions first** (what, the project and by when), then the summary of the meeting,
  and a button to every action in Contour HQ. Someone with no action gets the summary only.
- **Who came, who didn't:** a person who came reads "Here's what you agreed to do at today's
  strategy meeting." (or "No new actions for you from today's meeting."). A person who missed
  it reads "You missed today's strategy meeting, so here's what happened.", with any action of
  theirs first all the same. A day after the meeting, "today's" becomes the meeting's day.
- **Project names** go in the emails while `strategy_meeting_project_names_in_emails` is on (as
  today's team email). Off: the actions leave the project out, and the summary gives counts and
  the link instead, since its points may name a project. An action's own words still go as
  written, so they may name one: the setting's words say so.
- Only a Contour address gets it: the sender checks (`send.py`). The email holds no address of
  anyone else, and no phone number.

Pure: no database, no settings. The caller gives the words and the website's address.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final

from apps.strategy_meeting.meeting_context import first_name
from apps.strategy_meeting.meeting_order import plural, short_day
from core.email import frame

BUTTON: Final = "See every action in Contour HQ"
SUMMARY_HEADING: Final = "Summary of the meeting"
YOURS_HEADING: Final = "Your actions"


@dataclass(frozen=True)
class EmailAction:
    what: str
    project: str | None  # the deal's name, while names may go in emails
    due_on: date


@dataclass(frozen=True)
class Counts:
    """The meeting in numbers, for an email that names no project."""

    projects: int
    discussed: int
    actions: int
    changes: int


@dataclass(frozen=True)
class MinutesEmail:
    subject: str
    preview: str
    text: str
    html: str


def action_line(action: EmailAction, *, names_on: bool = True) -> str:
    """ "Send the test fit · Northwind fit-out · by Fri 19 Dec". The project only while names may
    go in emails."""
    parts = [action.what, *([action.project] if action.project and names_on else [])]
    return f"{' · '.join(parts)} · by {short_day(action.due_on)}"


def counts_lines(counts: Counts) -> list[str]:
    return [
        f"{counts.discussed} of {plural(counts.projects, 'project')} discussed.",
        f"{plural(counts.actions, 'action')} and {plural(counts.changes, 'HubSpot change')} "
        "agreed.",
    ]


def subject(meeting_on: date, actions: int) -> str:
    """ "Strategy meeting, Tue 16 Dec: your 2 actions", or ": summary"."""
    what = f"your {plural(actions, 'action')}" if actions else "summary"
    return f"Strategy meeting, {short_day(meeting_on)}: {what}"


def build(
    *,
    name: str,
    to: str,
    meeting_on: date,
    sent_on: date,
    came: bool,
    actions: Sequence[EmailAction],
    summary: Sequence[str],
    counts: Counts,
    names_on: bool,
    link: str,
    site: str,
) -> MinutesEmail:
    """One person's email (see the module text). `to` is their address, said only under the
    card; `sent_on` is the day it goes (Melbourne's), `link` the Actions page."""
    which = (
        "today's strategy meeting"
        if sent_on == meeting_on
        else f"the strategy meeting on {short_day(meeting_on)}"
    )
    if not came:
        lead = f"You missed {which}, so here's what happened."
    elif actions:
        lead = f"Here's what you agreed to do at {which}."
    else:
        lead = f"No new actions for you from {which}."
    first = first_name(name)
    pieces: list[frame.Piece] = [
        frame.title(f"Strategy meeting, {short_day(meeting_on)}"),
        frame.paragraph(f"Hi {first}," if first else "Hi,", top=24),
        frame.paragraph(lead),
    ]
    if actions:
        if not came:
            pieces.append(frame.heading(YOURS_HEADING, top=24))
        pieces.append(frame.bullets([action_line(a, names_on=names_on) for a in actions]))
    points = list(summary) if names_on else counts_lines(counts)
    pieces.append(frame.heading(SUMMARY_HEADING))
    pieces.append(frame.bullets(points or ["Nothing was recorded."]))
    pieces.append(frame.button(BUTTON, link))
    title = subject(meeting_on, len(actions))
    preview = (
        f"Your {plural(len(actions), 'action')} from the strategy meeting, then its summary."
        if actions
        else f"What happened at the strategy meeting on {short_day(meeting_on)}."
    )
    return MinutesEmail(
        subject=title,
        preview=preview,
        text=frame.plain(pieces),
        html=frame.page(pieces, subject=title, preview=preview, to=to, site=site),
    )
