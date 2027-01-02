"""The schedule jobs the demo holds back (PLAN-V39 Part 2).

Every schedule job runs in the demo as it does on live, on the stand-ins, except these. Each
would do one of two things the demo can't:

- **read a page outside the demo.** The block would refuse it, with a warning in the log each
  time. Property Daily's two jobs and Core Signal's tracking say so themselves (their switch is
  off, or there is no key), so they are not listed;
- **ask Claude for something the stand-in has no answer for.** The made-up Claude answers the
  Lead Finder, the deal reviews and Reporting's helpers, and the demo's own stand-in answers
  call prep, pre-reads, the weekly report and the team's summary, call tips, Plan my day, what we
  promised and the week's summary (`demo/claude.py`), so their jobs run: a pre-read is drafted
  ahead for a meeting that is coming up, and a weekly report fills itself in. It writes the
  thank-you email too, which has no job. First calls and the Strategy meeting's helpers have saved
  samples to show instead, and asking for new ones would only fail, with an error in the log.

A held job is skipped with a plain reason, on its time and on "Run now": the Schedules page
shows it as the last result. The scheduler asks through `app.state.job_hold`
(`core.schedules.jobs.held`), which `wire` sets.

`tests/demo/test_quiet.py` runs every schedule's job with every switch on: nothing may be
refused by the block and no error may be logged. A new plan's job that isn't quiet there gets a
stand-in, or a line here.
"""

from typing import Any, Final

READS_OUTSIDE: Final = (
    "This is the demo site. It reads nothing outside itself, so this job doesn't run here."
)
NO_SAVED_ANSWER: Final = (
    "This is the demo site. Its AI is a stand-in with no saved answer for this job, so it "
    "doesn't run here. The samples show what it writes."
)

HELD: Final[dict[str, str]] = {
    "sources.newsletters.read": READS_OUTSIDE,  # the news sites' feeds
    "companies.first_calls": NO_SAVED_ANSWER,  # who to call today
    "strategy_meeting.drafts": NO_SAVED_ANSWER,  # status updates, drafted the day before
    "strategy_meeting.honest": NO_SAVED_ANSWER,  # the honest check
    "strategy_meeting.list_check": NO_SAVED_ANSWER,  # the list check
}


def why_held(job: str) -> str | None:
    """Why this job doesn't run in the demo, or None when it runs."""
    return HELD.get(job)


def wire(app: Any) -> None:
    """Puts the demo's answer where the scheduler asks before it starts a job."""
    app.state.job_hold = why_held
