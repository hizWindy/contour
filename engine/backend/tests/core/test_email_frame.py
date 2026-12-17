"""Contour HQ's own look for an email (PLAN-V38 choice 22, `core/email/frame.py`): the pieces,
their plain text, and the page around them. The invite email's own tests are in
`test_invite_email.py` and `test_invite_email_unchanged.py`. No database. Every name and address
is made up."""

import re
import struct
from pathlib import Path

from core.email import frame

ENGINE = Path(__file__).resolve().parents[3]
PICTURES = ENGINE / "frontend" / "public" / "email"
LINK = "https://hq.example.com/strategy-meeting/updates"
SITE = "https://hq.example.com"
TO = "jo.sample@contourinteriors.com.au"


def a_page(pieces: list[frame.Piece], **values: str | None) -> str:
    chosen: dict[str, str | None] = {
        "subject": "Your key projects for Tuesday",
        "preview": "Two of your projects need an update.",
        "to": TO,
        "site": SITE,
        "copy_link": LINK,
        **values,
    }
    return frame.page(pieces, **chosen)  # type: ignore[arg-type]


def rows_of(page: str) -> list[str]:
    """The opening tag of each row in the card's body, in order."""
    return re.findall(r'<tr><td class="pad(?: [^"]*)?"\s+style="[^"]*">', page)


# --- The plain text ---------------------------------------------------------------------------


def test_the_text_is_each_pieces_words_with_a_blank_line_between() -> None:
    pieces = [
        frame.title("Your key projects"),
        frame.paragraph("Two of your projects need an update before Tuesday."),
        frame.button("Update your projects", LINK),
        frame.note("You get this because you have key projects."),
    ]
    assert frame.plain(pieces) == (
        "Your key projects\n\n"
        "Two of your projects need an update before Tuesday.\n\n"
        f"Update your projects:\n{LINK}\n\n"
        "You get this because you have key projects.\n"
    )


def test_each_piece_says_its_own_words_in_the_text() -> None:
    assert frame.heading("Summary of the meeting").text == "Summary of the meeting"
    assert frame.button("Open", LINK).text == f"Open:\n{LINK}"  # the link on its own line
    assert frame.facts([("Meeting", "Tue 16 Dec"), ("Ready", "2 of 4")]).text == (
        "Meeting: Tue 16 Dec\nReady: 2 of 4"
    )
    asked = frame.person("Pat Sample", "asked for your update.", under="It takes 5 minutes.")
    assert asked.text == "Pat Sample asked for your update.\nIt takes 5 minutes."
    assert frame.person("Pat Sample", "").text == "Pat Sample"


def test_a_piece_can_say_other_words_in_the_text_or_none() -> None:
    pieces = [
        frame.paragraph("Pat Sample asked for your update.", text=f"Update them here:\n{LINK}"),
        frame.button("Update your projects", LINK, text=""),
    ]
    assert frame.plain(pieces) == f"Update them here:\n{LINK}\n"
    assert frame.plain([frame.button("Open", LINK, text="")]) == ""
    assert frame.plain([]) == ""


# --- The page ---------------------------------------------------------------------------------


def test_the_page_has_the_header_pictures_from_the_site_and_says_contour_hq_when_off() -> None:
    page = a_page([frame.title("Your key projects")], site="https://hq.example.com/")
    assert page.startswith("<!DOCTYPE html>")
    assert page.endswith("</html>\n")
    assert 'src="https://hq.example.com/email/invite-band.png?v=1"' in page
    assert 'src="https://hq.example.com/email/invite-curve.png?v=1"' in page
    assert 'alt="Contour HQ"' in page
    assert 'bgcolor="#233a56"' in page  # the band is Navy with pictures off too
    assert "<title>Your key projects for Tuesday</title>" in page
    assert ">Two of your projects need an update.&#847;" in page  # the hidden preview
    assert f"Contour HQ &middot; Contour Commercial Interiors<br>Sent to {TO}." in page


def test_the_pieces_go_in_order_each_in_its_own_row_with_space_under_the_last() -> None:
    page = a_page(
        [
            frame.title("Your key projects"),
            frame.paragraph("Two need an update."),
            frame.button("Update your projects", LINK),
            frame.note("You get this because you have key projects."),
        ]
    )
    rows = rows_of(page)
    assert len(rows) == 5  # four pieces and the link to copy
    tops = [int(re.findall(r"padding-top:(\d+)px;", row)[0]) for row in rows]
    assert tops == [8, 16, 32, 24, 24]  # each piece's own space; the link to copy's is last
    assert [row.count("padding-bottom:40px;") for row in rows[:4]] == [0, 0, 0, 1]
    assert rows[3].startswith('<tr><td class="pad muted"')  # a note's words sit in its row
    assert page.index("Your key projects</h1>") < page.index("Two need an update.")
    assert page.index("Two need an update.") < page.index(">Update your projects</a>")


def test_the_link_to_copy_is_there_only_when_given() -> None:
    pieces = [frame.button("Update your projects", LINK)]
    page = a_page(pieces)
    assert frame.FALLBACK in page
    assert page.count(f'href="{LINK}"') == 2  # the button, and the link to copy
    assert f">{LINK}</a>" in page
    without = a_page(pieces, copy_link=None)
    assert frame.FALLBACK not in without
    assert without.count(f'href="{LINK}"') == 1
    assert "padding-bottom:40px;" in rows_of(without)[-1]  # the last piece still has its space


def test_a_piece_an_email_makes_itself_goes_in_a_row_with_its_own_space() -> None:
    own = frame.Piece(
        f'<p class="ink">{frame.escape("Northwind & Co")}</p>', "Northwind & Co", top=12
    )
    page = a_page([frame.title("Your key projects"), own])
    assert '<p class="ink">Northwind &amp; Co</p>' in page
    assert "padding-top:12px;padding-bottom:40px;" in rows_of(page)[1]
    assert frame.plain([own]) == "Northwind & Co\n"


def test_each_piece_draws_its_part() -> None:
    page = a_page(
        [
            frame.title("Your key projects"),
            frame.heading("Summary of the meeting"),
            frame.person("Pat Sample", "asked for your update.", under="It takes 5 minutes."),
            frame.button("Update your projects", LINK),
            frame.facts([("Meeting", "Tue 16 Dec, 9:00 am"), ("Ready", "2 of 4")]),
        ]
    )
    assert '<h1 class="title ink"' in page
    # The span lets Outlook on Windows use its own font, as the head's rule names span, not h2.
    assert "><span>Summary of the meeting</span></h2>" in page
    assert ">PS</td>" in page  # the initials tile
    assert '<strong style="font-weight:600;">Pat Sample</strong> asked for your update.' in page
    assert ">It takes 5 minutes.</span>" in page
    assert page.count('class="button-link"') == 1
    assert ">Update your projects</a>" in page
    assert page.count('class="fact-label') == 2
    assert ">Meeting</td>" in page
    assert ">Tue 16 Dec, 9:00 am</td>" in page


def test_every_value_is_escaped() -> None:
    bad = 'Jo <b>"Sample"</b> & Co'
    page = a_page(
        [
            frame.title(bad),
            frame.heading(bad),
            frame.paragraph(bad),
            frame.person(bad, bad, under=bad),
            frame.button(bad, 'https://hq.example.com/x?a"b<c'),
            frame.facts([(bad, bad)]),
            frame.note(bad),
        ],
        subject=bad,
        preview=bad,
        to="jo&co@example.com",
        copy_link='https://hq.example.com/x?a"b<c',
    )
    for raw in ("<b>", '"Sample"', 'a"b<c', "jo&co@", "& Co"):
        assert raw not in page
    # 12: each of the 10 values in the pieces, the subject and the preview.
    assert page.count("Jo &lt;b&gt;&quot;Sample&quot;&lt;/b&gt; &amp; Co") == 12
    assert page.count('href="https://hq.example.com/x?a&quot;b&lt;c"') == 2
    assert "Sent to jo&amp;co@example.com." in page


def test_the_frame_has_no_words_of_its_own_in_the_body_and_no_banned_dash() -> None:
    page = a_page([frame.paragraph("Two of your projects need an update.")], copy_link=None)
    for words in ("password", "Welcome", "added you", "invite link", "sign in"):
        assert words not in page
    assert "—" not in page  # no em dash (DESIGN.md)


# --- The tile and the header pictures ---------------------------------------------------------


def test_initials_for_the_tile() -> None:
    assert frame.initials("Al-khair Pama") == "AP"
    assert frame.initials("  jo   m.  sample ") == "JS"
    assert frame.initials("Jo") == "J"
    assert frame.initials("") == ""


def test_a_name_with_no_letter_to_start_a_word_has_no_tile() -> None:
    page = a_page([frame.person("(IT)", "asked for your update.")])
    assert 'class="tile"' not in page
    assert '<strong style="font-weight:600;">(IT)</strong> asked for your update.' in page
    # A bracket on the first word only: the tile takes the next word's letter.
    assert ">A</td>" in a_page([frame.person("(Platform admin)", "asked for your update.")])


def test_the_pictures_are_in_the_website_at_twice_their_size() -> None:
    for name, height in (
        ("invite-band.png", frame.BAND_HEIGHT),
        ("invite-curve.png", frame.CURVE_HEIGHT),
    ):
        head = (PICTURES / name).read_bytes()[:24]
        assert head[:8] == b"\x89PNG\r\n\x1a\n", name
        assert struct.unpack(">II", head[16:24]) == (frame.HEADER_WIDTH * 2, height * 2)
