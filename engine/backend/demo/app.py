"""The demo's app: the real app, with a stand-in for each outside service (PLAN-V39 choice 8).

`build_app` is the only way the app is built in demo mode. It builds the real app inside the
guard's `building()` (so the settings, the database and the block on outside hosts have all
passed in this process), then gives it the fake backend's stand-ins:

- **Claude:** a made-up answer for a run, a Research, a deal review, Why now and Reporting's
  helpers, and the demo's own for call prep, a pre-read, the weekly report, call tips, Plan my
  day, what we promised, the week's summary and the thank-you email (`demo/claude.py`).
- **HubSpot:** a made-up HubSpot that takes reads and writes. The client's export is never
  loaded into it (choice 9). It holds the made-up companies the samples put in our copy. A
  sync and a read of the meetings change nothing (`demo/hubspot.py`): the samples are the copy.
- **Outlook:** the real Calendar client, answered by a made-up Microsoft and its made-up week.
  "Connect Outlook calendar" never leaves the site (`demo/outlook.py`).

Signal Hire, Core Signal, ABN Lookup and Gemini have no key, so they are off. Email goes to the
log. What reads real pages is switched off in the settings (`core.config.DEMO_OFF`), and the
schedule jobs the stand-ins can't answer are held back (`demo/jobs.py`).
"""

from datetime import date
from typing import TYPE_CHECKING, Any

from demo import claude as demo_claude
from demo import guard, hubspot, jobs, outlook, reset, switches

if TYPE_CHECKING:
    from fastapi import FastAPI


def build_app(today: date, *, delay_seconds: float | None = None) -> "FastAPI":
    """The demo's app, wired. `today` is the day the made-up answers and calendar are written
    for. `delay_seconds` is how long the stand-in for Claude waits before each answer (None: the
    fake backend's own short wait, so a run can be watched)."""
    from core.api.app import create_app

    with guard.building():
        app = create_app()
    app.state.demo_claude_delay = delay_seconds
    wire(app, today)
    hubspot.install(app)  # the stand-in takes in the copy, which looks synced (T4-3)
    demo_claude.install(app)  # the sample pre-reads are drafted (T4-3)
    reset.install(app)  # the gate, "Reset now" and the night's reset (choice 12)
    switches.install(app)  # which projects show, as Settings → Demo saved them (choice 10)
    return app


def wire(app: Any, today: date) -> None:
    """Gives the app its stand-ins, with every date counted from `today`: the made-up Claude's
    answers, the made-up HubSpot's records and the made-up Microsoft's week. A reset calls it
    again, so the stand-ins' dates move with the samples' (choice 12)."""
    from tests.e2e.serve import fake_claude, wire_fakes

    delay: float | None = app.state.demo_claude_delay
    claude = fake_claude(today) if delay is None else fake_claude(today, delay)
    wire_fakes(app, claude, export=False, made_up=True, today=today)
    demo_claude.wire(app, claude, wait_seconds=delay)  # call prep, pre-reads and the AI helpers
    hubspot.wire(app)
    outlook.wire(app, today)
    jobs.wire(app)
