"""What each project needs from HubSpot, and whether it has it (PLAN-V5 B3).

A project lists the scopes it reads and writes with in its `AppSpec` (`hubspot_needs`). The core
joins those with the connection check, so the Admin page can say, for example: "Lead Finder:
reading ready. Sending waits for crm.objects.companies.write."

A write that one part of a project needs on its own is a `WritePart` (PLAN-V29 T5-4): while its
scope is missing, only that part waits, and the summary says so ("Filling deal fields waits for
crm.objects.deals.write."). The project's sending doesn't wait for it: the Companies page's call
notes go on while the key can't write deals. A part may be needed only while a setting is on
(`needed`): the Lead Finder's Save to HubSpot reads contacts only while Get email and Get phone
are on (PLAN-V34 T5-4), so Admin's check doesn't ask for it while they are off.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from typing import Literal

from pydantic import BaseModel, Field

from core.config import Settings
from core.hubspot.check import ConnectionCheck

ReadState = Literal["ready", "waiting", "unknown"]
WriteState = Literal["ready", "waiting", "off", "unknown", "not_needed"]


@dataclass(frozen=True)
class WritePart:
    """A scope one part of a project's sending needs on its own (a write's, or a read the write
    does first), and what it lets the project do, in plain words for the Admin page, like
    "Filling deal fields". `needed`: asked only while it says so, like a switch being on; None
    for always."""

    scope: str
    what: str
    needed: Callable[[Settings], bool] | None = None


@dataclass(frozen=True)
class HubSpotNeeds:
    """The scopes a project needs. `uses` says why, in plain words, for the Admin page. `parts`:
    the writes one part needs on its own, which never hold up the project's other sending."""

    read: tuple[str, ...] = ()
    write: tuple[str, ...] = ()
    uses: str = ""
    parts: tuple[WritePart, ...] = ()


class ProjectReadiness(BaseModel):
    app: str = Field(description="The project's folder name, like lead_finder")
    title: str = Field(description="The project's name, like Lead Finder")
    uses: str = Field(description="What the project uses HubSpot for")
    reading: ReadState
    sending: WriteState
    waiting_for: list[str] = Field(
        description="The scopes still missing: reads first, then writes, then a part's own"
    )
    summary: str = Field(description="One line for a person, like 'reading ready'")


def needs_now(needs: HubSpotNeeds, settings: Settings) -> HubSpotNeeds:
    """The needs with only the parts these settings need now (`WritePart.needed`)."""
    parts = tuple(part for part in needs.parts if part.needed is None or part.needed(settings))
    return needs if parts == needs.parts else replace(needs, parts=parts)


def readiness(
    app: str,
    title: str,
    needs: HubSpotNeeds,
    check: ConnectionCheck,
    *,
    write_enabled: bool,
) -> ProjectReadiness:
    missing_reads = [s for s in needs.read if check.state_of(s) == "no"]
    unknown_reads = [s for s in needs.read if check.state_of(s) == "unknown"]
    missing_writes = [s for s in needs.write if check.state_of(s) == "no"]
    unknown_writes = [s for s in needs.write if check.state_of(s) == "unknown"]
    missing_parts = [part for part in needs.parts if check.state_of(part.scope) == "no"]

    reading: ReadState = (
        "waiting" if missing_reads else "unknown" if unknown_reads or not check.key_set else "ready"
    )
    sending: WriteState
    if not needs.write:
        sending = "not_needed"
    elif missing_writes:
        sending = "waiting"
    elif unknown_writes or not check.key_set:
        sending = "unknown"
    elif not write_enabled:
        sending = "off"
    else:
        sending = "ready"

    sentences = [_reading_words(reading, missing_reads, check)]
    if sending != "not_needed":
        words = _sending_words(sending, missing_writes)
        sentences.append(words[:1].upper() + words[1:])  # a new sentence
    sentences += [f"{part.what} waits for {part.scope}" for part in missing_parts]
    return ProjectReadiness(
        app=app,
        title=title,
        uses=needs.uses,
        reading=reading,
        sending=sending,
        waiting_for=[*missing_reads, *missing_writes, *(part.scope for part in missing_parts)],
        summary=f"{title}: {'. '.join(sentences)}.",
    )


def _reading_words(state: ReadState, missing: Sequence[str], check: ConnectionCheck) -> str:
    if state == "ready":
        return "reading ready"
    if state == "waiting":
        return f"reading waits for {', '.join(missing)}"
    return "reading not known yet" if check.key_set else "reading needs the HubSpot key"


def _sending_words(state: WriteState, missing: Sequence[str]) -> str:
    if state == "ready":
        return "sending ready"
    if state == "waiting":
        return f"sending waits for {', '.join(missing)}"
    if state == "off":
        return "sending is switched off on the server"
    return "sending not known yet"
