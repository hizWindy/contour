"""What an email and a phone look like to Get email, Get phone and Save to HubSpot (PLAN-V34 T5-3
and T5-4): one place, so every email or phone a click shows can be saved to HubSpot as it is.

Get email's reader (core/coresignal/contacts.py) and Get phone's (core/signalhire/person.py) drop
what doesn't fit here, as if the service had found none. Save to HubSpot (the Lead Finder's
`ContactToSave`) takes only what fits. A phone stays as the service wrote it, like
"(03) 9000 0000" or "+61 (0)4 0000 0000": it is shown and saved as it is, never rewritten.
"""

import re
from typing import Final

MAX_EMAIL_CHARS: Final = 254
# The local part up to 64 characters, one @, a domain with a dot, and no space anywhere
EMAIL_SHAPE: Final = r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$"
MAX_PHONE_CHARS: Final = 40
# A +, a digit or a bracket first, then digits, spaces, brackets, dots and dashes, a digit last
PHONE_SHAPE: Final = r"^\+?[0-9(][0-9 ().-]{4,38}[0-9]$"
MIN_PHONE_DIGITS: Final = 6
MAX_PHONE_DIGITS: Final = 15  # the most an international number has

_EMAIL: Final = re.compile(EMAIL_SHAPE)
_PHONE: Final = re.compile(PHONE_SHAPE)


def is_email(text: str) -> bool:
    """Whether `text` is an email Save to HubSpot takes."""
    return len(text) <= MAX_EMAIL_CHARS and _EMAIL.fullmatch(text) is not None


def is_phone(text: str) -> bool:
    """Whether `text` is a phone Save to HubSpot takes: the shape, with 6 to 15 digits."""
    if len(text) > MAX_PHONE_CHARS or _PHONE.fullmatch(text) is None:
        return False
    digits = sum("0" <= char <= "9" for char in text)
    return MIN_PHONE_DIGITS <= digits <= MAX_PHONE_DIGITS
