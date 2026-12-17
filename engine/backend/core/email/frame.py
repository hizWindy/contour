"""Contour HQ's own look for an email, shared by every email that has it (PLAN-V38 choice 22).

The invite email had it first (12 Dec 2026, `core.auth.invite_email`). PLAN-V38 moved its frame
here, so the Strategy meeting's Remind and minutes emails look the same.

An email is a list of pieces (`Piece`), each made by one of the functions below: `title`,
`paragraph`, `heading`, `person`, `button`, `facts`, `bullets` and `note`. `page()` draws the
pieces in the frame as HTML, and `plain()` says the same pieces as plain text: the two copies an
email sends together (`core.email.sender`), so they can't drift apart. A piece says its own words
in the text unless it is given others (`text=`), or "" to leave it out. Example: a button's text
is its label and its link, so when the line before it already gives the link, the button gets
`text=""`. An email that needs a piece of its own makes a `Piece`, with `escape()` on every value.

The frame:
- **The header:** the sign-in page's Navy band with the contour lines and the cream
  "Contour | HQ" lockup, then the soft curve under it.
- **The card,** in the page and card colours: the pieces in one column, with space under the last
  one, and at its foot the link to copy if the button doesn't work (`copy_link`).
- **Under the card:** "Contour HQ · Contour Commercial Interiors" and the address it went to.

How the HTML is built, so it looks the same in Outlook, Gmail and Apple Mail:
- Tables and inline styles, one column, at most 560px wide. The button is a table cell, so Outlook
  on Windows draws it too. On a phone the sides narrow, the button fills the width, and each fact
  puts its value under its label.
- The band and its curve are two pictures (`BAND` and `CURVE`, served by the website from
  `public/email/` and drawn by its `scripts/email-header.js`). A mail app that turns colours around
  for dark mode never changes a picture, so the cream wordmark always sits on Navy. The band sits
  on a Navy cell, so with pictures off (Outlook's way for a new sender) it is still a Navy band,
  with "Contour HQ" on it in cream.
- The colours are the tokens' (tokens.css), written here once because an email can't read a
  stylesheet, with the dark ones for a mail app that asks for dark mode (Apple Mail and iOS).
- Titillium Web and IBM Plex Serif where the mail app loads web fonts (Apple Mail and iOS), else
  Segoe UI, Helvetica or Arial, and Georgia. Outlook on Windows is told to skip them.
- A hidden first line is the preview a mail app shows beside the subject.
- Every value is escaped.

The styles in the head are the same for every email, so a new piece uses the classes they already
have. A new rule there changes every email, the invite too (`test_invite_email_unchanged.py`).

Pure code: no database and no settings. The caller hands over the website's address (`site`).
"""

import html
from collections.abc import Sequence
from dataclasses import dataclass

PRODUCT = "Contour HQ"
COMPANY = "Contour Commercial Interiors"
# The header's two pictures, on the website. They keep the names the invite email gave them, as
# the first email in this look. New pictures get a new number, so no mail app shows an old copy it
# kept.
PICTURES = "1"
BAND = f"/email/invite-band.png?v={PICTURES}"
CURVE = f"/email/invite-curve.png?v={PICTURES}"
HEADER_WIDTH = 558  # inside the card's 1px border
BAND_HEIGHT = 144
CURVE_HEIGHT = 20
FALLBACK = "Button not working? Copy this link into your browser:"
FONTS = (
    "https://fonts.googleapis.com/css2?family=IBM+Plex+Serif:wght@600"
    "&family=Titillium+Web:wght@400;600&display=swap"
)
SANS = "'Titillium Web','Segoe UI',Helvetica,Arial,sans-serif"
SERIF = "'IBM Plex Serif',Georgia,'Times New Roman',serif"

# tokens.css, light: --background, --card, --border, --foreground, --muted-foreground,
# --secondary (Stone), --primary (Navy), --primary-foreground and --link.
PAGE = "#f4f5ef"
CARD = "#fbfbf8"
BORDER = "#d3d7c6"
INK = "#26231b"
MUTED = "#5c584e"
STONE = "#e5e8db"
NAVY = "#233a56"
ON_NAVY = "#fbfbf8"
LINK = "#2f5bd8"
# The same tokens in dark mode.
DARK = {
    "page": "#26231b",
    "card": "#322e25",
    "border": "#4a463b",
    "ink": "#e5e8db",
    "muted": "#b9bcae",
    "stone": "#3a362c",
    "navy": "#8ea5c3",
    "on_navy": "#26231b",
    "link": "#80a4f8",
}

_TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"'
_SIDES = "padding-left:40px;padding-right:40px;"  # 24px on a phone (`.pad`)
_LAST_SPACE = 40  # under the last piece, in pixels
# Fills the rest of the preview, so a mail app doesn't add the email's first words after it.
_FILLER = "&#847;&zwnj;&nbsp;" * 60
_HIDDEN_STYLE = (
    "display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;"
    f"font-size:1px;line-height:1px;color:{PAGE};"
)
_CARD_STYLE = (
    f"max-width:560px;background:{CARD};border:1px solid {BORDER};border-radius:10px;"
    "border-collapse:separate;"
)
_PICTURE_STYLE = f"display:block;width:100%;max-width:{HEADER_WIDTH}px;height:auto;border:0;"
# The band's words, for a mail app that shows "Contour HQ" when pictures are off.
_ALT_STYLE = (
    f"border-radius:9px 9px 0 0;color:{STONE};font-family:{SANS};font-size:24px;"
    "line-height:32px;font-weight:600;"
)
_H1_STYLE = (
    f"margin:0;font-family:{SERIF};font-size:24px;line-height:32px;font-weight:600;color:{INK};"
)
_H2_STYLE = (
    f"margin:0;font-family:{SANS};font-size:18px;line-height:26px;font-weight:600;color:{INK};"
)
_BODY_STYLE = f"margin:0;font-family:{SANS};font-size:16px;line-height:24px;color:{INK};"
_SMALL_STYLE = f"font-family:{SANS};font-size:14px;line-height:22px;color:{MUTED};"
_CAPTION_STYLE = f"font-family:{SANS};font-size:13px;line-height:20px;color:{MUTED};"
# Outlook on Windows can't load the web fonts, and would fall back to Times New Roman.
_MSO_FONTS = (
    "table, td, p, a, span, strong { font-family: 'Segoe UI', Arial, sans-serif !important; }"
    " .title { font-family: Georgia, serif !important; }"
)


def _style() -> str:
    """The rules a mail app may read from the head: a phone's layout, and dark mode."""
    d = DARK
    return f"""
    :root {{ color-scheme: light dark; supported-color-schemes: light dark; }}
    body {{ margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%; }}
    table {{ border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }}
    img {{ border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }}
    a[x-apple-data-detectors] {{ color: inherit !important; text-decoration: none !important;
      font-size: inherit !important; font-family: inherit !important;
      font-weight: inherit !important; line-height: inherit !important; }}
    .link:hover {{ text-decoration: underline !important; }}
    @media only screen and (max-width: 600px) {{
      .outer {{ padding: 16px 8px 24px !important; }}
      .pad {{ padding-left: 24px !important; padding-right: 24px !important; }}
      .pad-foot {{ padding-left: 25px !important; padding-right: 25px !important; }}
      .button {{ width: 100% !important; }}
      .button-link {{ display: block !important; text-align: center !important; }}
      .fact-label, .fact-value {{ display: block !important; width: auto !important; }}
      .fact-label {{ padding: 12px 0 0 !important; }}
      .fact-value {{ padding: 0 0 12px !important; border-top: 0 !important; }}
    }}
    @media (prefers-color-scheme: dark) {{
      .page {{ background: {d["page"]} !important; }}
      .card {{ background: {d["card"]} !important; border-color: {d["border"]} !important; }}
      .ink {{ color: {d["ink"]} !important; }}
      .muted {{ color: {d["muted"]} !important; }}
      .rule {{ border-color: {d["border"]} !important; }}
      .tile {{ background: {d["stone"]} !important; color: {d["ink"]} !important; }}
      .button-cell {{ background: {d["navy"]} !important; }}
      .button-link {{ background: {d["navy"]} !important; border-color: {d["navy"]} !important;
        color: {d["on_navy"]} !important; }}
      .link {{ color: {d["link"]} !important; }}
    }}
    """


@dataclass(frozen=True)
class Piece:
    """One part of an email's body, in its own row of the card.

    - `html`: what the row holds, every value in it escaped.
    - `text`: its words in the plain text; "" leaves it out.
    - `top`: the space above it, in pixels.
    - `cell_class` and `cell_style`: the row's own classes and style, for words that sit in the row
      itself, like a note's.
    """

    html: str
    text: str
    top: int
    cell_class: str = ""
    cell_style: str = ""


def escape(value: str) -> str:
    """A value, safe to put in the HTML, in a tag or in an attribute."""
    return html.escape(value, quote=True)


def initials(name: str) -> str:
    """ "Al-khair Pama" becomes "AP": the first letters of the first and last names."""
    words = [word for word in name.split() if word[:1].isalnum()]
    if not words:
        return ""
    last = words[-1][0] if len(words) > 1 else ""
    return (words[0][0] + last).upper()


def _said(words: str, text: str | None) -> str:
    return words if text is None else text


def title(words: str, *, top: int = 8, text: str | None = None) -> Piece:
    """The email's one big heading, in the serif, first under the header, like "Your key
    projects for Tuesday"."""
    drawn = f'\n<h1 class="title ink" style="{_H1_STYLE}">{escape(words)}</h1>\n'
    return Piece(drawn, _said(words, text), top)


def heading(words: str, *, top: int = 32, text: str | None = None) -> Piece:
    """A section's heading inside the body, like "Summary of the meeting": 18px, in the sans. The
    words are in a span, because the head's rule that gives Outlook on Windows its own font names
    a span, not an h2."""
    drawn = f'<h2 class="ink" style="{_H2_STYLE}"><span>{escape(words)}</span></h2>'
    return Piece(drawn, _said(words, text), top)


def paragraph(words: str, *, top: int = 16, text: str | None = None) -> Piece:
    """Words to read, at 16px."""
    drawn = f'<p class="ink" style="{_BODY_STYLE}">{escape(words)}</p>'
    return Piece(drawn, _said(words, text), top)


def person(
    name: str, after: str, *, under: str = "", top: int = 16, text: str | None = None
) -> Piece:
    """Someone, with their initials on a Stone tile: their name in bold, the words `after` it and a
    muted line `under` it, like "Pat Sample asked for your update." over "It takes 5 minutes.".
    A name with no letter or number to start a word has no tile. Its text: the same words, on two
    lines."""
    tile = initials(name)
    tile_cell = (
        '<td valign="middle" style="padding:0 16px 0 0;">'
        f"<table {_TABLE}><tr>"
        '<td class="tile" width="40" height="40" align="center" valign="middle" '
        f'bgcolor="{STONE}" style="width:40px;height:40px;border-radius:8px;'
        f"background:{STONE};color:{INK};font-family:{SANS};font-size:14px;"
        f'line-height:40px;font-weight:600;">{escape(tile)}</td>'
        "</tr></table></td>"
        if tile
        else ""
    )
    words = f'<strong style="font-weight:600;">{escape(name)}</strong>'
    said = name
    if after:
        words += f" {escape(after)}"
        said += f" {after}"
    if under:
        words += f'<br><span class="muted" style="color:{MUTED};">{escape(under)}</span>'
        said += f"\n{under}"
    drawn = (
        f"<table {_TABLE}><tr>{tile_cell}"
        f'<td class="ink" valign="middle" style="font-family:{SANS};font-size:16px;'
        f'line-height:24px;color:{INK};">{words}</td></tr></table>'
    )
    return Piece(drawn, _said(said, text), top)


def button(label: str, link: str, *, top: int = 32, text: str | None = None) -> Piece:
    """The Navy button that opens `link`. The cell carries the colour, so Outlook on Windows draws
    it too, and on a phone it fills the width. Its text: the label, then the link on a line of its
    own, so no mail program takes the next word or a full stop as part of the address."""
    drawn = (
        '<table role="presentation" class="button" cellpadding="0" cellspacing="0" border="0" '
        'style="border-collapse:separate;"><tr>'
        f'<td class="button-cell" align="center" bgcolor="{NAVY}" style="border-radius:8px;'
        f'background:{NAVY};mso-padding-alt:13px 24px;">'
        f'<a class="button-link" href="{escape(link)}" target="_blank" rel="noopener" '
        f'style="display:inline-block;padding:13px 24px;border:1px solid {NAVY};'
        f"border-radius:8px;background:{NAVY};color:{ON_NAVY};font-family:{SANS};font-size:16px;"
        f'line-height:20px;font-weight:600;text-decoration:none;">{escape(label)}</a>'
        "</td></tr></table>"
    )
    return Piece(drawn, _said(f"{label}:\n{link}", text), top)


def _fact(label: str, value: str) -> str:
    """One fact: its label, then its value. On a phone the value goes under the label."""
    cell = f"font-family:{SANS};border-top:1px solid {BORDER};vertical-align:top;"
    return (
        "<tr>"
        f'<td class="fact-label muted rule" width="168" style="{cell}width:168px;'
        f'padding:12px 16px 12px 0;font-size:14px;line-height:24px;color:{MUTED};">'
        f"{escape(label)}</td>"
        f'<td class="fact-value ink rule" style="{cell}padding:12px 0;font-size:16px;'
        f'line-height:24px;font-weight:600;color:{INK};word-break:break-word;">{escape(value)}</td>'
        "</tr>"
    )


def facts(rows: Sequence[tuple[str, str]], *, top: int = 32, text: str | None = None) -> Piece:
    """Facts, each a label and a value, like ("Meeting", "Tue 16 Dec, 9:00 am"), with a 1px rule
    between them and under the last. Its text: "label: value", one fact a line."""
    drawn = (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        + "".join(_fact(label, value) for label, value in rows)
        + '<tr><td class="rule" colspan="2" height="1" style="height:1px;font-size:0;'
        f'line-height:0;border-top:1px solid {BORDER};">&nbsp;</td></tr></table>'
    )
    said = "\n".join(f"{label}: {value}" for label, value in rows)
    return Piece(drawn, _said(said, text), top)


def bullets(items: Sequence[str], *, top: int = 16, text: str | None = None) -> Piece:
    """Points, one a row, each after a bullet, like a meeting's actions or its summary. A table, so
    Outlook on Windows lines them up too. Its text: each point after "- ", one a line."""
    cell = f"font-family:{SANS};font-size:16px;line-height:24px;color:{INK};"
    rows = "".join(
        "<tr>"
        f'<td class="ink" width="20" valign="top" style="{cell}width:20px;padding:0 0 8px;">'
        "&bull;</td>"
        f'<td class="ink" valign="top" style="{cell}padding:0 0 8px;">{escape(item)}</td>'
        "</tr>"
        for item in items
    )
    drawn = (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        f"{rows}</table>"
    )
    return Piece(drawn, _said("\n".join(f"- {item}" for item in items), text), top)


def note(words: str, *, top: int = 24, text: str | None = None) -> Piece:
    """A small, muted line, like "You get this because you have key projects."."""
    return Piece(
        f"\n{escape(words)}\n",
        _said(words, text),
        top,
        cell_class="muted",
        cell_style=_SMALL_STYLE,
    )


def _row(piece: Piece, *, last: bool) -> str:
    classes = f"pad {piece.cell_class}" if piece.cell_class else "pad"
    bottom = f"padding-bottom:{_LAST_SPACE}px;" if last else ""
    style = f"{_SIDES}padding-top:{piece.top}px;{bottom}{piece.cell_style}"
    return f'<tr><td class="{classes}" style="{style}">{piece.html}</td></tr>'


def _copy(link: str) -> str:
    """The card's foot, under a rule: the link to copy if the button doesn't work."""
    return (
        '<tr><td class="pad rule"\n'
        f' style="{_SIDES}padding-top:24px;padding-bottom:32px;border-top:1px solid {BORDER};">\n'
        f'<p class="muted" style="margin:0 0 6px;{_CAPTION_STYLE}">{escape(FALLBACK)}</p>\n'
        f'<p style="margin:0;{_CAPTION_STYLE}word-break:break-all;">'
        f'<a class="link" href="{escape(link)}"\n'
        f' target="_blank" rel="noopener" style="color:{LINK};text-decoration:none;">'
        f"{escape(link)}</a></p>\n"
        "</td></tr>"
    )


def plain(pieces: Sequence[Piece]) -> str:
    """The plain text, which every mail program can show: each piece's words, a blank line between
    them and a new line at the end. A piece whose text is "" is left out."""
    said = "\n\n".join(piece.text for piece in pieces if piece.text)
    return f"{said}\n" if said else ""


def page(
    pieces: Sequence[Piece],
    *,
    subject: str,
    preview: str,
    to: str,
    site: str,
    copy_link: str | None = None,
) -> str:
    """The HTML: the pieces in the frame. `subject` is the page's title, `preview` the line a mail
    app shows beside the subject, `to` the address it goes to (said under the card), `site` the
    website's address (for the header's pictures) and `copy_link` the link to copy if the button
    doesn't work (None: no foot)."""
    rows = [_row(piece, last=number == len(pieces)) for number, piece in enumerate(pieces, 1)]
    if copy_link is not None:
        rows.append(_copy(copy_link))
    body = "\n".join(rows)
    band = escape(f"{site.rstrip('/')}{BAND}")
    curve = escape(f"{site.rstrip('/')}{CURVE}")
    return f"""<!DOCTYPE html>
<html lang="en-AU" dir="ltr" xmlns="http://www.w3.org/1999/xhtml"
 xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{escape(subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings></xml></noscript>
<style>{_MSO_FONTS}</style><![endif]-->
<!--[if !mso]><!--><link href="{escape(FONTS)}" rel="stylesheet"><!--<![endif]-->
<style>{_style()}</style>
</head>
<body class="page" style="margin:0;padding:0;background:{PAGE};">
<div style="{_HIDDEN_STYLE}">{escape(preview)}{_FILLER}</div>
<table {_TABLE} class="page" width="100%" bgcolor="{PAGE}" style="background:{PAGE};">
<tr><td class="outer" align="center" style="padding:32px 16px 40px;">
<!--[if mso]><table {_TABLE} width="560"><tr><td><![endif]-->
<table {_TABLE} class="card" width="100%" bgcolor="{CARD}" style="{_CARD_STYLE}">
<tr><td bgcolor="{NAVY}"
 style="padding:0;background:{NAVY};border-radius:9px 9px 0 0;font-size:0;line-height:0;">
<img src="{band}" width="{HEADER_WIDTH}" height="{BAND_HEIGHT}" alt="{escape(PRODUCT)}"
 style="{_PICTURE_STYLE}{_ALT_STYLE}">
</td></tr>
<tr><td style="padding:0;font-size:0;line-height:0;">
<img src="{curve}" width="{HEADER_WIDTH}" height="{CURVE_HEIGHT}" alt="" style="{_PICTURE_STYLE}">
</td></tr>
{body}
</table>
<table {_TABLE} width="100%" style="max-width:560px;">
<tr><td class="pad-foot muted" style="padding:20px 41px 0;{_CAPTION_STYLE}">
{escape(PRODUCT)} &middot; {escape(COMPANY)}<br>Sent to {escape(to)}.
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
"""
