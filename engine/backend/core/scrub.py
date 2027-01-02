"""Email addresses, phone numbers and links to join a meeting left out of a text (PLAN-V17 T2-5,
PLAN-V29 T5-7, PLAN-V41 T3-9).

A client's email address or phone number never goes to Claude, and never onto a screen that
doesn't need it. `scrub` blanks every one in a text: typed emails, phone-like runs of digits,
and emails said out loud ("jo at sample dot com"). It lives in the core so every project blanks
the same way (Companies' facts pack, call notes and pre-reads; Calendar's brief and follow-up).

**A link to join a meeting** lets anyone in who has it, so it goes too. Any other web address stays
as it is. Words that a person types and that people read again, like a call note, a task or an
email to a teammate, are saved with `keep_links`: they keep the link, whole. They are scrubbed
again on their way to Claude.
"""

import re
from typing import Final

# Every repeat in these patterns has an upper limit (an email's name part is at most 64
# characters, a domain part 63), so the time grows in step with the text: a long run of letters
# with no "@" or "at" can't hold up the backend (engine AGENTS.md, heavy work off the loop).
EMAIL = re.compile(r"[\w.+'-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,10}")
# A run of 8 or more digits with phone-like separators: "0412 345 678", "+61 8 9000 0000",
# "(08) 9000-0000", "0412/345/678". Dates in the pack are written in words, so they never look
# like this. A comma is not a separator: the pack writes money with commas, and A$12,500,000 has
# 8 digits. Known limits: a number written with commas, or said in words ("oh four one two ..."),
# isn't caught.
PHONE = re.compile(r"(?<![\w])\+?\(?\d[\d\s()./-]{6,}\d(?![\w])")
# A date written with dashes, dots or slashes has 8 digits too: 31-03-2028, 31.03.2028,
# 31/03/2028, 2028-03-31 or 2028/03/31. A match of exactly that shape is kept (PLAN-V17 T2-5), so
# a lease date typed in a call note isn't lost. Anything else with 8 or more digits is blanked.
_DAY = r"(?:0?[1-9]|[12]\d|3[01])"
_MONTH = r"(?:0?[1-9]|1[0-2])"
_YEAR = r"(?:19|20)\d{2}"
DATE_SHAPED = re.compile(
    rf"{_DAY}(?P<a>[-./]){_MONTH}(?P=a){_YEAR}|{_YEAR}(?P<b>[-./]){_MONTH}(?P=b){_DAY}"
)
# An email said out loud, or typed half way: "jo at sample dot com dot au", "jo at
# sample.com.au", "jo dot sample (at) sample dot com", "jo [at] sample [dot] com", "jo @
# sample.com". It needs "at" (or @, [at] or (at)), then a domain with at least one " dot " (or
# [dot] or (dot), PLAN-V29 T5-7), or dots and a last part of letters only. So "meeting at
# 10.30" and "at level 3" stay. A typed "at St.Kilda" is blanked too: too much is the safe side.
# Known limits: spelled-out letters, "underscore" and "dash" aren't caught.
_NAME_PART = r"[\w+'-]{1,64}"
_DOMAIN_PART = r"[\w-]{1,63}"
_SAID_DOT = r"(?:\s{1,5}dot\s{1,5}|\s{0,5}[\[(]dot[\])]\s{0,5}|\.)"
_SAID_AT = r"(?:\s{0,5}@\s{0,5}|\s{1,5}at\s{1,5}|\s{0,5}[\[(]at[\])]\s{0,5})"
SAID_EMAIL = re.compile(
    rf"{_NAME_PART}(?:{_SAID_DOT}{_NAME_PART}){{0,10}}{_SAID_AT}"
    rf"(?P<domain>{_DOMAIN_PART}(?:{_SAID_DOT}{_DOMAIN_PART}){{1,10}})",
    re.IGNORECASE,
)
# A dot said or written out: " dot ", "[dot]" or "(dot)". Never a typed "." alone.
SPOKEN_DOT = re.compile(r"\s+dot\s+|[\[(]dot[\])]", re.IGNORECASE)
EMAIL_GONE = "[email left out]"
PHONE_GONE = "[number left out]"
LINK_GONE = "[link left out]"

# --- Links to join a meeting ---------------------------------------------------------------------

# The sites people join an online meeting on, by platform, with every site under them, like
# us02web.zoom.us. It is the one list: our copy of HubSpot and Calendar read it too.
MEETING_SITES: Final[dict[str, tuple[str, ...]]] = {
    "teams": ("teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"),
    "zoom": ("zoom.us", "zoom.com", "zoomgov.com"),
    "meet": ("meet.google.com",),
    "webex": ("webex.com",),
}
_SITES = "|".join(re.escape(site) for sites in MEETING_SITES.values() for site in sites)
MEETING_SITE: Final = rf"(?:[\w-]{{1,63}}\.){{0,8}}(?:{_SITES})"
# A web address with a page after its site, with its https:// or without. What comes after the
# site has no upper limit: nothing follows it in the pattern, so each letter is still read once.
_ADDRESS = re.compile(
    r"(?<![\w.-])(?:https?://)?(?:[\w-]{1,63}\.){1,8}[a-z]{2,63}(?::\d{1,5})?/[^\s<>\"]*",
    re.IGNORECASE,
)
# It joins a meeting when it is on one of those sites, or when it holds such an address: a mail
# program often sends every link through its own site ("...?url=https%3A%2F%2Fzoom.us%2Fj%2F1").
# Known limit: any page of those sites counts, so a help page on zoom.us goes too.
_JOINS = re.compile(
    rf"(?:^(?:https?://)?|//|%2F%2F){MEETING_SITE}(?::\d{{1,5}})?(?:/|%2F)\w", re.IGNORECASE
)
_AFTER_A_LINK = ".,;:!?')]}\u2019\u201d\u2026"  # marks after a link that aren't part of it


def _phone_like(match: re.Match[str]) -> str:
    found = match.group(0)
    digits = sum(character.isdigit() for character in found)
    return PHONE_GONE if digits >= 8 and not DATE_SHAPED.fullmatch(found) else found


def _said_email(match: re.Match[str]) -> str:
    domain = match.group("domain")
    last = re.split(_SAID_DOT, domain, flags=re.IGNORECASE)[-1]
    spoken = SPOKEN_DOT.search(domain) is not None
    return EMAIL_GONE if spoken or (last.isalpha() and len(last) >= 2) else match.group(0)


def _without_contacts(text: str) -> str:
    """Typed emails go first, then numbers (so no half of a number is left beside a said email),
    then said emails."""
    text = PHONE.sub(_phone_like, EMAIL.sub(EMAIL_GONE, text))
    return SAID_EMAIL.sub(_said_email, text)


def scrub(text: str, *, keep_links: bool = False) -> str:
    """The text with every email address, phone number and link to join a meeting blanked.
    `keep_links` is for words that people read again (see the module text): a link to join stays
    as it was typed. Its digits stay too, because a meeting's number isn't a phone number. An
    email address in it never does."""
    parts: list[str] = []
    done = 0
    for found in _ADDRESS.finditer(text):  # before the rest, which would break a link in two
        link = found.group(0).rstrip(_AFTER_A_LINK)
        if not _JOINS.search(link):
            continue
        parts.append(_without_contacts(text[done : found.start()]))
        parts.append(EMAIL.sub(EMAIL_GONE, link) if keep_links else LINK_GONE)
        done = found.start() + len(link)
    return "".join([*parts, _without_contacts(text[done:])])
