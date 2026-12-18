"""Finds every website, email address and phone number in a text, and says which could reach
someone (PLAN-V39 T2-2). The demo is public, so its samples hold only the reserved ones.

**Websites and emails** must be on a name kept for examples (RFC 2606 and RFC 6761):
`example.com`, `example.org`, `example.net`, or any name ending `.example`, `.test` or
`.invalid`. A made-up `.com.au` name can be a real firm's.

**Phone numbers** must be the ACMA's numbers for TV, radio and film: landlines `0X 5550 XXXX`
and mobiles `0491 570 XXX`. TBC: check against ACMA's list (see `tests/e2e/companies.py`).
"""

import re
from collections.abc import Iterable

RESERVED_NAMES = ("example.com", "example.org", "example.net")
RESERVED_ENDINGS = (".example", ".test", ".invalid")
# A name is read as a website when it ends like one. The made-up samples use few endings; this
# list is wider, so a new sample's real-looking name is caught.
ENDINGS = (
    "com.au|net.au|org.au|gov.au|edu.au|asn.au|id.au|com|net|org|edu|gov|io|co|au|nz|uk|us|app"
    "|dev|ai|biz|info|example|test|invalid"
)
LINK = re.compile(r"https?://([^/\s\"'<>\\)\]}]+)", re.IGNORECASE)
EMAIL = re.compile(r"[\w.+'-]+@((?:[\w-]+\.)+[\w-]+)")
NAME = re.compile(rf"(?<![\w@.-])((?:[a-z0-9-]+\.)+(?:{ENDINGS}))(?![\w-])", re.IGNORECASE)
PHONE = re.compile(
    r"(?<![\w.])(?:\+61[ -]?|\(?0)[2-478]\)?(?:[ -]?\d){8}(?![\w])"  # 03 9000 0000, 0400 000 000
    r"|(?<![\w.])1[38]00(?:[ -]?\d){6}(?![\w])"  # 1300 000 000
)
RESERVED_PHONE = re.compile(r"0[2378]5550\d{4}|0491570\d{3}")


def reserved_host(host: str) -> bool:
    """A name kept for examples, which leads nowhere."""
    name = host.lower().rstrip(".").split(":")[0]
    return (
        name in RESERVED_NAMES
        or name.endswith(tuple(f".{kept}" for kept in RESERVED_NAMES))
        or name.endswith(RESERVED_ENDINGS)
    )


def hosts_in(text: str) -> set[str]:
    """Every website a text names: in a link, in an email address, or on its own."""
    found = {match.group(1).rsplit("@", 1)[-1] for match in LINK.finditer(text)}
    found |= {match.group(1) for match in EMAIL.finditer(text)}
    found |= {match.group(1) for match in NAME.finditer(text)}
    return {host.lower().split(":")[0].rstrip(".") for host in found}


def phones_in(text: str) -> set[str]:
    """Every Australian phone number in a text, as its digits (+61 written as 0)."""
    found: set[str] = set()
    for match in PHONE.finditer(text):
        digits = re.sub(r"\D", "", match.group(0))
        found.add(f"0{digits[2:]}" if digits.startswith("61") else digits)
    return found


def reserved_phone(digits: str) -> bool:
    return RESERVED_PHONE.fullmatch(digits) is not None


def could_reach_someone(texts: Iterable[str], allowed: Iterable[str] = ()) -> set[str]:
    """What in these texts isn't reserved: websites (and the names in emails) and phone numbers.
    `allowed` are websites that are fine as they are. Empty when nothing can reach anyone."""
    fine = {name.lower() for name in allowed}
    found: set[str] = set()
    for text in texts:
        found |= {host for host in hosts_in(text) if host not in fine and not reserved_host(host)}
        found |= {phone for phone in phones_in(text) if not reserved_phone(phone)}
    return found
