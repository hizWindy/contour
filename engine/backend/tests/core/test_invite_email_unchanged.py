"""The invite email stays byte for byte what it was (PLAN-V38 choice 22, T4-4).

Its frame moved to `core/email/frame.py` so the Remind and minutes emails can share it. The files
in `invite_samples/` were written by the invite code before the move (`plan-v38` at bc59dec), one
HTML and one text file for each case below. A change to the frame that changes the invite fails
here. To change the invite's look on purpose, write the files again from `build(**CASES[name])`
and look at them first. Every name and address is made up. No database.
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import TypedDict

import pytest

from core.auth import invite_email

SAMPLES = Path(__file__).with_name("invite_samples")


class Case(TypedDict):
    name: str
    added_by: str | None
    link: str
    login: str
    to: str
    ends_at: datetime
    site: str
    can_reply: bool


CASES: dict[str, Case] = {
    # Someone added them, and a reply reaches the Platform admin. Summer time in Melbourne.
    "usual": {
        "name": "Jo Sample",
        "added_by": "Pat Sample",
        "link": "https://hq.example.com/welcome#a-made-up-code_0123456789",
        "login": "jo.sample",
        "to": "jo.sample@contourinteriors.com.au",
        "ends_at": datetime(2026, 12, 16, 22, 0, tzinfo=UTC),
        "site": "https://hq.example.com",
        "can_reply": True,
    },
    # Nobody signed in added them, no reply address, no name, and the site ends with a slash.
    # Winter time in Melbourne.
    "nobody": {
        "name": "",
        "added_by": None,
        "link": "https://hq.example.com/welcome#another-made-up-code_987654",
        "login": "sam.sample@contourinteriors.com.au",
        "to": "sam.sample@contourinteriors.com.au",
        "ends_at": datetime(2027, 6, 30, 13, 59, tzinfo=UTC),
        "site": "https://hq.example.com/",
        "can_reply": False,
    },
    # Every value needs escaping. The tile has one letter.
    "escaped": {
        "name": 'Jo <b>"Sample"</b>',
        "added_by": "Pat & <i>Co</i>",
        "link": 'https://hq.example.com/welcome#a"b<c&d',
        "login": "jo<script>",
        "to": "jo&co@example.com",
        "ends_at": datetime(2026, 12, 31, 12, 30, tzinfo=UTC),
        "site": "https://hq.example.com",
        "can_reply": True,
    },
    # A one-word name with a letter outside ASCII, and someone whose first word starts with a
    # bracket, so the tile has one letter, from the word after it.
    "odd": {
        "name": "Zoë",
        "added_by": "(Platform admin)",
        "link": "https://contour.example.test/welcome#c0de-made-up",
        "login": "zoe",
        "to": "zoe.sample@contourinteriors.com.au",
        "ends_at": datetime(2027, 4, 4, 15, 30, tzinfo=UTC),
        "site": "https://contour.example.test",
        "can_reply": False,
    },
    # Someone whose name has no word that starts with a letter or a number, so there is no tile.
    "no_tile": {
        "name": "Sam Sample",
        "added_by": "(IT)",
        "link": "https://hq.example.com/welcome#yet-another-made-up-code",
        "login": "sam.sample",
        "to": "sam.sample@contourinteriors.com.au",
        "ends_at": datetime(2027, 1, 1, 0, 0, tzinfo=UTC),
        "site": "https://hq.example.com",
        "can_reply": True,
    },
}

SUBJECTS = {
    "usual": "Pat Sample added you to Contour HQ",
    "nobody": "You were added to Contour HQ",
    "escaped": "Pat & <i>Co</i> added you to Contour HQ",
    "odd": "(Platform admin) added you to Contour HQ",
    "no_tile": "(IT) added you to Contour HQ",
}


@pytest.mark.parametrize("case", sorted(CASES))
def test_the_invite_email_is_byte_for_byte_what_it_was(case: str) -> None:
    email = invite_email.build(**CASES[case])
    assert email.subject == SUBJECTS[case]
    for suffix, made in (("html", email.html), ("txt", email.text)):
        # The email has no carriage return, so reading the file as text, which turns a Windows
        # checkout's CRLF back into LF, can't hide a change.
        assert "\r" not in made
        saved = (SAMPLES / f"{case}.{suffix}").read_text(encoding="utf-8")
        assert made == saved, f"invite_samples/{case}.{suffix} changed"


def test_every_case_has_its_two_files() -> None:
    names = {path.name for path in SAMPLES.iterdir()}
    assert names == {f"{case}.{suffix}" for case in CASES for suffix in ("html", "txt")}
