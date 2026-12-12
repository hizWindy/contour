"""The invite email (PLAN-V37 choice 3), in Contour HQ's own look since 12 Dec 2026.

Al-khair's ask of 12 Dec: the invite went as plain text and looked bland, and it should look like
Contour HQ. So it has two copies of the same words, which go together (`core.email.sender`):

- **The text,** which every mail program can show. The log writes it, with the link masked.
- **The HTML,** like the sign-in and Welcome pages: the Navy band with the contour lines and the
  cream "Contour | HQ" lockup, then a card with the Welcome page's greeting, who added them, one
  Navy button, what they sign in with and when the link ends, and the link to copy if the button
  doesn't work.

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
- Every value is escaped. Never a password.

When the link ends is said as a day in Contour's own time zone (Melbourne's), like "Thursday 17
December": a person may open the email days after it was sent, so a day says more than "7 days".
"""

import html
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from core.auth.users import first_name
from core.hubspot.mapping import DEFAULT_TIME_ZONE

PRODUCT = "Contour HQ"
COMPANY = "Contour Commercial Interiors"
BUTTON = "Set your password"
# The header's two pictures, on the website. New pictures get a new number, so no mail app shows
# an old copy it kept.
PICTURES = "1"
BAND = f"/email/invite-band.png?v={PICTURES}"
CURVE = f"/email/invite-curve.png?v={PICTURES}"
HEADER_WIDTH = 558  # inside the card's 1px border
BAND_HEIGHT = 144
CURVE_HEIGHT = 20
REPLY = "Questions, or not expecting this? Reply to this email."
IGNORE = "Not expecting this? You can ignore this email."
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


@dataclass(frozen=True)
class InviteEmail:
    subject: str
    text: str
    html: str


def initials(name: str) -> str:
    """ "Al-khair Pama" becomes "AP": the first letters of the first and last names."""
    words = [word for word in name.split() if word[:1].isalnum()]
    if not words:
        return ""
    last = words[-1][0] if len(words) > 1 else ""
    return (words[0][0] + last).upper()


def until(ends_at: datetime) -> str:
    """When the link ends, as a day in Contour's own time zone: "Thursday 17 December"."""
    local = ends_at.astimezone(ZoneInfo(DEFAULT_TIME_ZONE))
    return f"{local:%A} {local.day} {local:%B}"


def subject(added_by: str | None) -> str:
    return f"{added_by} added you to {PRODUCT}" if added_by else f"You were added to {PRODUCT}"


def welcome(name: str) -> str:
    first = first_name(name)
    return f"Welcome to {PRODUCT}, {first}." if first else f"Welcome to {PRODUCT}."


def build(
    *,
    name: str,
    added_by: str | None,
    link: str,
    login: str,
    to: str,
    ends_at: datetime,
    site: str,
    can_reply: bool,
) -> InviteEmail:
    """The invite email for one person. Pure: `name` is theirs, `added_by` who added them (None
    when nobody signed in did, like the command line), `link` the Welcome page's link with its
    code, `login` what they sign in with, `to` their address, `ends_at` when the link ends, `site`
    the website's address (for the header's pictures) and `can_reply` whether a reply reaches the
    Platform admin."""
    ends = until(ends_at)
    return InviteEmail(
        subject=subject(added_by),
        text=_text(
            name=name, added_by=added_by, link=link, login=login, ends=ends, can_reply=can_reply
        ),
        html=_html(
            name=name,
            added_by=added_by,
            link=link,
            login=login,
            to=to,
            ends=ends,
            site=site,
            can_reply=can_reply,
        ),
    )


def _text(
    *, name: str, added_by: str | None, link: str, login: str, ends: str, can_reply: bool
) -> str:
    """The plain words. The link has a line of its own, so no mail program takes the next word
    or a full stop as part of the address."""
    who = f"{added_by} added you." if added_by else f"You were added to {PRODUCT}."
    return (
        f"{welcome(name)}\n\n"
        f"{who} Set your password here:\n"
        f"{link}\n\n"
        f"You'll sign in with {login}.\n"
        f"The link works once, until {ends}.\n\n"
        f"{REPLY if can_reply else IGNORE}\n"
    )


def _e(value: str) -> str:
    return html.escape(value, quote=True)


def _who(added_by: str | None) -> str:
    """Who added them, with their initials on a Stone tile, then the line that leads to the
    button. With nobody, the line alone."""
    if not added_by:
        return (
            f'<p class="ink" style="margin:0;font-family:{SANS};font-size:16px;line-height:24px;'
            f'color:{INK};">You were added to {PRODUCT}. Set your password to get started.</p>'
        )
    tile = initials(added_by)
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
        + (
            '<td valign="middle" style="padding:0 16px 0 0;">'
            '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
            f'<td class="tile" width="40" height="40" align="center" valign="middle" '
            f'bgcolor="{STONE}" style="width:40px;height:40px;border-radius:8px;'
            f"background:{STONE};color:{INK};font-family:{SANS};font-size:14px;"
            f'line-height:40px;font-weight:600;">{_e(tile)}</td>'
            "</tr></table></td>"
            if tile
            else ""
        )
        + f'<td class="ink" valign="middle" style="font-family:{SANS};font-size:16px;'
        f'line-height:24px;color:{INK};"><strong style="font-weight:600;">{_e(added_by)}</strong>'
        f' added you.<br><span class="muted" style="color:{MUTED};">Set your password to get '
        "started.</span></td></tr></table>"
    )


def _button(link: str) -> str:
    """The one Navy button. The cell carries the colour, so Outlook on Windows draws it too."""
    return (
        '<table role="presentation" class="button" cellpadding="0" cellspacing="0" border="0" '
        'style="border-collapse:separate;"><tr>'
        f'<td class="button-cell" align="center" bgcolor="{NAVY}" style="border-radius:8px;'
        f'background:{NAVY};mso-padding-alt:13px 24px;">'
        f'<a class="button-link" href="{_e(link)}" target="_blank" rel="noopener" '
        f'style="display:inline-block;padding:13px 24px;border:1px solid {NAVY};'
        f"border-radius:8px;background:{NAVY};color:{ON_NAVY};font-family:{SANS};font-size:16px;"
        f'line-height:20px;font-weight:600;text-decoration:none;">{BUTTON}</a>'
        "</td></tr></table>"
    )


def _fact(label: str, value: str) -> str:
    """One fact: its label, then its value. On a phone the value goes under the label."""
    cell = f"font-family:{SANS};border-top:1px solid {BORDER};vertical-align:top;"
    return (
        "<tr>"
        f'<td class="fact-label muted rule" width="168" style="{cell}width:168px;'
        f'padding:12px 16px 12px 0;font-size:14px;line-height:24px;color:{MUTED};">'
        f"{_e(label)}</td>"
        f'<td class="fact-value ink rule" style="{cell}padding:12px 0;font-size:16px;'
        f'line-height:24px;font-weight:600;color:{INK};word-break:break-word;">{_e(value)}</td>'
        "</tr>"
    )


def _facts(login: str, ends: str) -> str:
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        + _fact("You'll sign in with", login)
        + _fact("The link works", f"Once, until {ends}")
        + f'<tr><td class="rule" colspan="2" height="1" style="height:1px;font-size:0;'
        f'line-height:0;border-top:1px solid {BORDER};">&nbsp;</td></tr></table>'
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


def _html(
    *,
    name: str,
    added_by: str | None,
    link: str,
    login: str,
    to: str,
    ends: str,
    site: str,
    can_reply: bool,
) -> str:
    preview = f"{BUTTON} to get started. The link works once, until {ends}."
    # Fills the rest of the preview, so a mail app doesn't add the email's first words after it.
    filler = "&#847;&zwnj;&nbsp;" * 60
    band = _e(f"{site.rstrip('/')}{BAND}")
    curve = _e(f"{site.rstrip('/')}{CURVE}")
    table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"'
    pad = "padding-left:40px;padding-right:40px;"
    hidden = (
        "display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;"
        f"font-size:1px;line-height:1px;color:{PAGE};"
    )
    card = (
        f"max-width:560px;background:{CARD};border:1px solid {BORDER};border-radius:10px;"
        "border-collapse:separate;"
    )
    picture = f"display:block;width:100%;max-width:{HEADER_WIDTH}px;height:auto;border:0;"
    band_words = (
        f"border-radius:9px 9px 0 0;color:{STONE};font-family:{SANS};font-size:24px;"
        "line-height:32px;font-weight:600;"
    )
    title = (
        f"margin:0;font-family:{SERIF};font-size:24px;line-height:32px;font-weight:600;color:{INK};"
    )
    small = f"font-family:{SANS};font-size:14px;line-height:22px;color:{MUTED};"
    caption = f"font-family:{SANS};font-size:13px;line-height:20px;color:{MUTED};"
    mso_fonts = (
        "table, td, p, a, span, strong { font-family: 'Segoe UI', Arial, sans-serif !important; }"
        " .title { font-family: Georgia, serif !important; }"
    )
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
<title>{_e(subject(added_by))}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings></xml></noscript>
<style>{mso_fonts}</style><![endif]-->
<!--[if !mso]><!--><link href="{_e(FONTS)}" rel="stylesheet"><!--<![endif]-->
<style>{_style()}</style>
</head>
<body class="page" style="margin:0;padding:0;background:{PAGE};">
<div style="{hidden}">{_e(preview)}{filler}</div>
<table {table} class="page" width="100%" bgcolor="{PAGE}" style="background:{PAGE};">
<tr><td class="outer" align="center" style="padding:32px 16px 40px;">
<!--[if mso]><table {table} width="560"><tr><td><![endif]-->
<table {table} class="card" width="100%" bgcolor="{CARD}" style="{card}">
<tr><td bgcolor="{NAVY}"
 style="padding:0;background:{NAVY};border-radius:9px 9px 0 0;font-size:0;line-height:0;">
<img src="{band}" width="{HEADER_WIDTH}" height="{BAND_HEIGHT}" alt="{PRODUCT}"
 style="{picture}{band_words}">
</td></tr>
<tr><td style="padding:0;font-size:0;line-height:0;">
<img src="{curve}" width="{HEADER_WIDTH}" height="{CURVE_HEIGHT}" alt="" style="{picture}">
</td></tr>
<tr><td class="pad" style="{pad}padding-top:8px;">
<h1 class="title ink" style="{title}">{_e(welcome(name))}</h1>
</td></tr>
<tr><td class="pad" style="{pad}padding-top:16px;">{_who(added_by)}</td></tr>
<tr><td class="pad" style="{pad}padding-top:32px;">{_button(link)}</td></tr>
<tr><td class="pad" style="{pad}padding-top:32px;">{_facts(login, ends)}</td></tr>
<tr><td class="pad muted" style="{pad}padding-top:24px;padding-bottom:40px;{small}">
{REPLY if can_reply else IGNORE}
</td></tr>
<tr><td class="pad rule"
 style="{pad}padding-top:24px;padding-bottom:32px;border-top:1px solid {BORDER};">
<p class="muted" style="margin:0 0 6px;{caption}">{FALLBACK}</p>
<p style="margin:0;{caption}word-break:break-all;"><a class="link" href="{_e(link)}"
 target="_blank" rel="noopener" style="color:{LINK};text-decoration:none;">{_e(link)}</a></p>
</td></tr>
</table>
<table {table} width="100%" style="max-width:560px;">
<tr><td class="pad-foot muted" style="padding:20px 41px 0;{caption}">
{PRODUCT} &middot; {COMPANY}<br>Sent to {_e(to)}.
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
"""
