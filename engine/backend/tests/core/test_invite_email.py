"""The invite email in Contour HQ's own look (12 Dec 2026, `core/auth/invite_email.py`): its
subject, its plain words and its HTML. No database. Every name and address is made up."""

import struct
from datetime import UTC, datetime
from pathlib import Path

from core.auth import invite_email

ENGINE = Path(__file__).resolve().parents[3]
PICTURES = ENGINE / "frontend" / "public" / "email"
LINK = "https://hq.example.com/welcome#a-made-up-code_0123456789"
# 22:00 in London on 16 Dec is 09:00 on 17 Dec in Melbourne (summer time, UTC+11).
ENDS = datetime(2026, 12, 16, 22, 0, tzinfo=UTC)


def made(**values: object) -> invite_email.InviteEmail:
    chosen: dict[str, object] = {
        "name": "Jo Sample",
        "added_by": "Pat Sample",
        "link": LINK,
        "login": "jo.sample",
        "to": "jo.sample@contourinteriors.com.au",
        "ends_at": ENDS,
        "site": "https://hq.example.com",
        "can_reply": True,
        **values,
    }
    return invite_email.build(**chosen)  # type: ignore[arg-type]


def test_the_subject_says_who_added_them() -> None:
    assert made().subject == "Pat Sample added you to Contour HQ"
    assert made(added_by=None).subject == "You were added to Contour HQ"


def test_the_text_greets_them_says_who_the_link_the_login_and_the_day_it_ends() -> None:
    assert made().text == (
        "Welcome to Contour HQ, Jo.\n\n"
        "Pat Sample added you. Set your password here:\n"
        f"{LINK}\n\n"
        "You'll sign in with jo.sample.\n"
        "The link works once, until Thursday 17 December.\n\n"
        "Questions, or not expecting this? Reply to this email.\n"
    )


def test_with_nobody_adding_and_no_reply_address_the_text_says_so() -> None:
    text = made(added_by=None, can_reply=False, name="").text
    assert text.startswith("Welcome to Contour HQ.\n\nYou were added to Contour HQ. Set your")
    assert text.endswith("Not expecting this? You can ignore this email.\n")
    assert "Reply to this email" not in text


def test_the_day_is_contours_own_not_the_servers() -> None:
    assert invite_email.until(ENDS) == "Thursday 17 December"
    assert invite_email.until(datetime(2026, 12, 16, 12, 59, tzinfo=UTC)) == "Wednesday 16 December"


def test_initials_for_the_tile() -> None:
    assert invite_email.initials("Al-khair Pama") == "AP"
    assert invite_email.initials("  jo   m.  sample ") == "JS"
    assert invite_email.initials("Jo") == "J"
    assert invite_email.initials("") == ""


def test_the_html_has_the_greeting_one_button_the_facts_and_the_link_to_copy() -> None:
    page = made().html
    assert page.startswith("<!DOCTYPE html>")
    assert "Welcome to Contour HQ, Jo." in page
    assert ">PS</td>" in page  # the initials tile
    assert '<strong style="font-weight:600;">Pat Sample</strong> added you.' in page
    # One button, the Welcome page's link, and the same link to copy under the button.
    assert page.count('class="button-link"') == 1
    assert page.count(f'href="{LINK}"') == 2
    assert f">{LINK}</a>" in page
    assert ">Set your password</a>" in page
    assert ">jo.sample</td>" in page
    assert ">Once, until Thursday 17 December</td>" in page
    assert "Questions, or not expecting this? Reply to this email." in page
    assert "Sent to jo.sample@contourinteriors.com.au." in page
    # The preview a mail app shows beside the subject.
    assert "Set your password to get started. The link works once, until Thursday" in page


def test_the_header_pictures_come_from_the_website_and_say_contour_hq_when_off() -> None:
    page = made(site="https://hq.example.com/").html
    assert 'src="https://hq.example.com/email/invite-band.png?v=1"' in page
    assert 'src="https://hq.example.com/email/invite-curve.png?v=1"' in page
    assert 'alt="Contour HQ"' in page
    assert 'bgcolor="#233a56"' in page  # the band is Navy with pictures off too


def test_the_pictures_are_in_the_website_at_twice_their_size() -> None:
    for name, height in (
        ("invite-band.png", invite_email.BAND_HEIGHT),
        ("invite-curve.png", invite_email.CURVE_HEIGHT),
    ):
        head = (PICTURES / name).read_bytes()[:24]
        assert head[:8] == b"\x89PNG\r\n\x1a\n", name
        assert struct.unpack(">II", head[16:24]) == (invite_email.HEADER_WIDTH * 2, height * 2)


def test_every_value_is_escaped() -> None:
    page = made(
        name='Jo <b>"Sample"</b>',
        added_by="Pat & <i>Co</i>",
        login="jo<script>",
        to="jo&co@example.com",
        link='https://hq.example.com/welcome#a"b<c',
    ).html
    for raw in ("<b>", "<i>Co", "<script>", 'a"b<c', "jo&co@"):
        assert raw not in page
    assert "Pat &amp; &lt;i&gt;Co&lt;/i&gt;" in page
    assert "jo&lt;script&gt;" in page
    assert 'href="https://hq.example.com/welcome#a&quot;b&lt;c"' in page


def test_with_nobody_adding_there_is_no_tile_and_no_reply_line() -> None:
    page = made(added_by=None, can_reply=False).html
    assert 'class="tile"' not in page
    assert "You were added to Contour HQ. Set your password to get started." in page
    assert "Not expecting this? You can ignore this email." in page
    assert "Reply to this email" not in page


def test_never_a_password_and_no_dash_the_design_bans() -> None:
    email = made()
    for words in (email.subject, email.text, email.html):
        assert "—" not in words  # no em dash (DESIGN.md)
        assert "password:" not in words.lower().replace("set your password here:", "")
