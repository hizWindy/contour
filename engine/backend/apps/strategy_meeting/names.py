"""Names out of what Claude reads, for the drafts (PLAN-V38 choice 19). While
`hubspot_names_to_claude_ok` is off, the client's company and people go to Claude as labels,
like `{company}` and `{person1}`, and code puts the names back in what it keeps.

The rules are the core's (`core/hidden_names.py`), which Companies and the other AI tasks of
this tab use too:

- **The whole name, as written:** "Will Grant" is hidden; "they will grant us access" isn't. A
  company is hidden in each way it is written: its name, and its name without "Pty Ltd" and the
  like ("Northwind Pty Ltd", "Northwind").
- **One pass, the longest name first,** so a name inside a label already made is never touched.
- **Curly brackets a person typed become round,** so every label Claude sees is one code made,
  and a line that comes back with a label code never made is thrown out whole.

This file keeps only the drafts' own `Hider`, and its one rule of its own: a person's name of
fewer than 3 characters goes as typed, as it is too likely to be a plain word.

Pure code.
"""

from collections.abc import Iterable
from typing import Final

from core.hidden_names import company_forms, hide_whole, no_labels, put_names_back

SHORTEST: Final = 3  # a shorter name is too likely to be a plain word


class Hider:
    """The names of one request and their labels. With names allowed, it changes nothing."""

    def __init__(self, *, names_ok: bool, company: str | None, people: Iterable[str]) -> None:
        self.names_ok = names_ok
        self.back: dict[str, str] = {}
        pairs: list[tuple[str, str]] = []
        if company and company.strip():
            self.back["{company}"] = company.strip()
            pairs += [(form, "{company}") for form in company_forms(company)]
        for name in dict.fromkeys(person.strip() for person in people if person.strip()):
            label = f"{{person{sum(key.startswith('{person') for key in self.back) + 1}}}"
            self.back[label] = name
            if len(" ".join(name.split())) >= SHORTEST:
                pairs.append((name, label))
        self._pairs = pairs

    def text(self, value: str) -> str:
        """Words as they may go to Claude."""
        return value if self.names_ok else hide_whole(no_labels(value), self._pairs)

    def back_in(self, value: str) -> str | None:
        """Claude's words with the names back. None: a label code never made."""
        if self.names_ok:
            return value
        return put_names_back(value, self.back)

    def names(self) -> list[str]:
        """The names in the request as Claude sees them, for the number check."""
        return list(self.back.values()) if self.names_ok else []
