"""Finds every website, email address and phone number in a text, and says which could reach
someone (PLAN-V39 T2-2). The demo is public, so its samples hold only the reserved ones.

**Websites and emails** must be on a name kept for examples (RFC 2606 and RFC 6761):
`example.com`, `example.org`, `example.net`, or any name ending `.example`, `.test` or
`.invalid`. A made-up `.com.au` name can be a real firm's.

**Phone numbers** must be the ACMA's numbers for TV, radio and film: landlines `0X 5550 XXXX`
(02, 03, 07 and 08) and eight single mobiles in `0491 570 XXX` (`RESERVED_MOBILES`), not the
whole range. This matches Wikipedia's copy of ACMA's list on 19 Dec 2026; ACMA's own page not
read (403).

The made-up Claude moves what it answers with to reserved ones with these same readers
(`reserved_sites_in` in `tests/lead_finder/samples.py`), so what this check would find in an
answer is what gets moved. `test_stand_in_answers.py` asks it for every answer it can give.
"""

import re
from collections.abc import Iterable

RESERVED_NAMES = ("example.com", "example.org", "example.net")
RESERVED_ENDINGS = (".example", ".test", ".invalid")
# A dotted name is read as a website when one of its parts after the first is an ending like
# these (`com.au` has both `com` and `au`). The made-up samples use few endings; this list is
# wider, so a new sample's real-looking name is caught.
ENDINGS = frozenset(
    [
        "com",
        "net",
        "org",
        "edu",
        "gov",
        "io",
        "co",
        "au",
        "nz",
        "uk",
        "us",
        "app",
        "dev",
        "ai",
        "biz",
        "info",
        "example",
        "test",
        "invalid",
    ]
)
LINK = re.compile(r"https?://([^/\s\"'<>\\)\]}]+)", re.IGNORECASE)
EMAIL = re.compile(r"[\w.+'-]+@((?:[\w-]+\.)+[\w-]+)")
# The whole dotted name, never the start of one: `sample.example.com.nz` is a name under
# `com.nz`, not `sample.example.com` with something after it.
DOTTED = re.compile(r"(?<![\w@.-])((?:[a-z0-9-]+\.)+[a-z0-9-]+)(?![\w-])", re.IGNORECASE)
PHONE = re.compile(
    r"(?<![\w.])(?:\+61[ -]?|\(?0)[2-478]\)?(?:[ -]?\d){8}(?![\w])"  # 03 9000 0000, 0400 000 000
    r"|(?<![\w.])1[38]00(?:[ -]?\d){6}(?![\w])"  # 1300 000 000
)
# The eight mobiles kept for fiction, as the last three digits of 0491 570 XXX. The rest of
# that range is not reserved.
RESERVED_MOBILES = ("006", "110", "156", "157", "158", "159", "313", "737")
RESERVED_PHONE = re.compile(rf"0[2378]5550\d{{4}}|0491570(?:{'|'.join(RESERVED_MOBILES)})")


def reserved_host(host: str) -> bool:
    """A name kept for examples, which leads nowhere."""
    name = host.lower().rstrip(".").split(":")[0]
    return (
        name in RESERVED_NAMES
        or name.endswith(tuple(f".{kept}" for kept in RESERVED_NAMES))
        or name.endswith(RESERVED_ENDINGS)
    )


def a_website(name: str) -> bool:
    """A dotted name that ends like a website: `sample.com.au`, not `Pty.Ltd` or `1.5`."""
    return any(part in ENDINGS for part in name.lower().split(".")[1:])


def host_of(link_host: str) -> str:
    """The website in what follows `https://` in a link, without a login or a port."""
    return link_host.rsplit("@", 1)[-1].lower().split(":")[0].rstrip(".")


def hosts_in(text: str) -> set[str]:
    """Every website a text names: in a link, in an email address, or on its own."""
    found = {host_of(match.group(1)) for match in LINK.finditer(text)}
    found |= {match.group(1) for match in EMAIL.finditer(text)}
    found |= {match.group(1) for match in DOTTED.finditer(text) if a_website(match.group(1))}
    return {host_of(host) for host in found}


def digits_of(phone: str) -> str:
    """A phone number as its digits, with +61 written as 0."""
    digits = re.sub(r"\D", "", phone)
    return f"0{digits[2:]}" if digits.startswith("61") else digits


def phones_in(text: str) -> set[str]:
    """Every Australian phone number in a text, as its digits (+61 written as 0)."""
    return {digits_of(match.group(0)) for match in PHONE.finditer(text)}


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
