"""What My accounts says, in plain words (PLAN-V15's words for errors): no setting names, no
commands, no file names."""

from datetime import date
from typing import Final

# Why a person's list is empty
NO_SIGN_IN: Final = "Nobody is signed in, so there are no accounts of your own to show."
NO_HUBSPOT_USER: Final = (
    "Your account has no HubSpot user, so it owns no HubSpot companies to pick from."
)
NOT_LINKED: Final = (
    "Your account isn't linked to a HubSpot user yet, so it has no accounts to pick from. An "
    "admin can link you in Admin, People."
)
SCAN_OFF: Final = (
    "Your accounts are picked once a month, and the monthly scan is off for now. Your Platform "
    "admin can switch it on in Admin, Schedules."
)
NOT_IN_SCAN: Final = "Your accounts weren't in this month's scan. They join the next one."
PICKING: Final = "Your accounts are being picked now. The list shows here when it's ready."
NO_CHANGE: Final = "None of your HubSpot companies showed a change this month."

# What a list says about its news checks
NEWS_WORDS: Final[dict[str, str]] = {
    "names_off": (
        "Ranked from our own data only. The news isn't checked while HubSpot names may not go "
        "to Claude."
    ),
    "cap": "The news checks stopped at this month's limit, so some companies weren't checked.",
    "daily_limit": (
        "The news checks stopped at the daily limit for Claude, so some companies weren't checked."
    ),
    "claude_off": "The news checks couldn't reach Claude, so the list is ranked from our own data.",
}


def unknown_news(count: int) -> str:
    """Some companies' news couldn't be read: Claude's answer didn't fit its form, twice."""
    companies = "1 company" if count == 1 else f"{count} companies"
    return f"The news of {companies} couldn't be read, so the next start asks again."


# Why a scan ended early
STOPPED: Final = "The scan stopped when the backend restarted. It carries on at its next start."
FAILED: Final = (
    "The scan stopped because of a problem on our side. It tries again at its next start."
)

# The Schedules page
STILL_RUNNING: Final = "This month's scan is still running."
DESCRIBE: Final = (
    "Once a month, on the first Monday, ranks each person's HubSpot companies for free, checks "
    "the news of the best of them within the month's limit, and keeps those most worth a call."
)
NO_CHOICES: Final = "The monthly scan has no choices here. Its limits are on Admin, Settings."


def day_words(day: date, today: date) -> str:
    """'3 Nov', or '3 Nov 2025' in another year."""
    return f"{day.day} {day:%b}" if day.year == today.year else f"{day.day} {day:%b %Y}"


def waiting(on: date, today: date) -> str:
    return f"Your accounts are picked once a month. The first list comes on {day_words(on, today)}."


def done_already(done_on: date, next_month: date) -> str:
    return (
        f"This month's accounts were picked on {day_words(done_on, done_on)}. The next scan is "
        f"on the first Monday of {next_month:%B}."
    )
