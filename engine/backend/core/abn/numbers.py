"""Pure code for ABN Lookup (PLAN-V34 T6-2): no database and no network.

- `valid_abn`: the ABR's checksum, so a mistyped number is never asked about.
- `abns_in` and `own_site_abns`: the ABNs a text shows after the word ABN, like
  "ABN 51 824 753 556", and those shown on the company's own website.
- `name_key`: a company's name as two names are compared. Case, punctuation and the words that
  only say what kind of company it is ("Pty Ltd", "Limited", "Ltd") don't count.
- `state_of`: the state of a place on the Lead Finder's list, like VIC for Melbourne.
"""

import re
import unicodedata
from collections.abc import Iterable
from typing import Final
from urllib.parse import urlsplit

from core.claude.place import city_for

ABN_DIGITS: Final = 11
# The ABR's weights for the 11 digits, after 1 is taken from the first: the sum divides by 89
WEIGHTS: Final = (10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19)
CHECK_DIVISOR: Final = 89

# "ABN", "A.B.N." or "ABN:", maybe "no." or "number", then 11 digits, together or in the usual
# groups of 2, 3, 3 and 3 (spaces or dashes). The word must be there: an 11-digit phone number
# alone, like +61 3 9123 4567, is never read as an ABN.
_ABN_IN_TEXT: Final = re.compile(
    r"(?<![A-Za-z])A\.?\s?B\.?\s?N\.?(?![A-Za-z])"
    r"(?:\s*(?:no\.?|number|#))?\s*[:\-]?\s*"
    r"(\d{2}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{3})(?!\d)",
    re.IGNORECASE,
)
_NOT_DIGITS: Final = re.compile(r"\D")
_WORDS: Final = re.compile(r"[a-z0-9]+")

# The words at the end of a name that only say what kind of company it is
FORM_WORDS: Final = frozenset(
    {"pty", "ltd", "limited", "proprietary", "inc", "incorporated", "plc", "llc", "nl"}
)
# Endings that are never one company's own website, so a page there isn't "its own site"
PUBLIC_SUFFIXES: Final = frozenset(
    {"au", "com", "net", "org", "co", "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au"}
    | {"id.au", "co.nz", "co.uk"}
)

# The ABR writes each state and territory as these codes
STATE_CODES: Final = {
    "Victoria": "VIC",
    "New South Wales": "NSW",
    "Queensland": "QLD",
    "Western Australia": "WA",
    "South Australia": "SA",
    "Australian Capital Territory": "ACT",
    "Tasmania": "TAS",
    "Northern Territory": "NT",
}
CODES: Final = frozenset(STATE_CODES.values())
# The regional cities on the Lead Finder's list (criteria.yaml, `cities.groups.regional`), each
# with its state. A capital city's state comes from core/claude/place.py.
REGIONAL_STATES: Final = {
    "gold coast": "QLD",
    "newcastle": "NSW",
    "sunshine coast": "QLD",
    "wollongong": "NSW",
    "geelong": "VIC",
    "townsville": "QLD",
    "cairns": "QLD",
    "toowoomba": "QLD",
    "ballarat": "VIC",
    "bendigo": "VIC",
    "launceston": "TAS",
    "mackay": "QLD",
}
_STATE_WORD: Final = re.compile(r"\b(?:VIC|NSW|QLD|WA|SA|ACT|TAS|NT)\b")


def valid_abn(digits: str) -> bool:
    """Whether `digits` is an ABN: 11 digits whose check digits (the first two) fit the rest. An
    ABN never starts with 0."""
    if len(digits) != ABN_DIGITS or not digits.isascii() or not digits.isdigit():
        return False
    if digits[0] == "0":
        return False
    numbers = [int(digit) for digit in digits]
    numbers[0] -= 1
    total = sum(weight * number for weight, number in zip(WEIGHTS, numbers, strict=True))
    return total % CHECK_DIVISOR == 0


def abn_digits(text: str) -> str:
    """An ABN as 11 digits, without its spaces, like 51824753556."""
    return _NOT_DIGITS.sub("", text)


def abns_in(text: str) -> list[str]:
    """The ABNs `text` shows after the word ABN, each once, in order. Only numbers that pass the
    checksum."""
    found: list[str] = []
    for match in _ABN_IN_TEXT.finditer(text):
        digits = abn_digits(match.group(1))
        if valid_abn(digits) and digits not in found:
            found.append(digits)
    return found


def site_of(website: str | None) -> str | None:
    """The company's website as a bare host, like northwind.com.au: no scheme, no path, no
    `www.`. None when there is no usable one, or it is only an ending like com.au."""
    if not website:
        return None
    text = website.strip().lower()
    if "://" not in text:
        text = f"https://{text}"
    try:
        host = urlsplit(text).hostname
    except ValueError:
        return None
    if not host:
        return None
    host = host.rstrip(".").removeprefix("www.")
    if "." not in host or host in PUBLIC_SUFFIXES:
        return None
    return host


def on_site(url: str, site: str | None) -> bool:
    """Whether `url` is a page of the company's own website `site` (a bare host from `site_of`):
    the same host, or one under it, like careers.northwind.com.au. Only http and https."""
    if site is None:
        return False
    try:
        parts = urlsplit(url.strip())
        host = parts.hostname
    except ValueError:
        return False
    if parts.scheme not in ("http", "https") or not host:
        return False
    host = host.rstrip(".").removeprefix("www.")
    return host == site or host.endswith(f".{site}")


def own_site_abns(pages: Iterable[tuple[str, str]], website: str | None) -> dict[str, str]:
    """The ABNs the pages of the company's own website show, from `pages` (each a link and what
    the research wrote about that page), each with the first page that shows it. A page on any
    other site is skipped: a news page or a directory may name another company's ABN."""
    site = site_of(website)
    found: dict[str, str] = {}
    if site is None:
        return found
    for url, text in pages:
        if on_site(url, site):
            for abn in abns_in(text):
                found.setdefault(abn, url)
    return found


def name_key(name: str) -> str:
    """`name` as two names are compared: lower case, letters and digits only, "&" read as "and",
    and the words at its end that only say what kind of company it is left out. So
    "NORTHWIND PARTNERS PTY. LTD." and "Northwind Partners" are the same, and "Northwind
    Partners Group" isn't. Empty when nothing is left."""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    words = _WORDS.findall(text.casefold().replace("&", " and "))
    while words and words[-1] in FORM_WORDS:
        words.pop()
    return "".join(words)


def state_of(place: str | None) -> str | None:
    """The state of a place, as the ABR writes it: VIC for Melbourne or Geelong, and the code
    or the state's name when the place says it, like "Cremorne VIC". None for any other place,
    like Australia (the national run) or a suburb alone."""
    if not place:
        return None
    city = city_for(place)
    if city is not None:
        return STATE_CODES.get(city.region)
    text = " ".join(place.split())
    folded = text.casefold()
    if folded in REGIONAL_STATES:
        return REGIONAL_STATES[folded]
    found: set[str] = {str(code) for code in _STATE_WORD.findall(text)}
    found |= {code for state, code in STATE_CODES.items() if state.casefold() in folded}
    if len(found) == 1:
        return found.pop()
    return None
