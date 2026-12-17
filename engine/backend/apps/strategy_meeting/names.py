"""Names out of what Claude reads, for the drafts (PLAN-V38 choice 19). While
`hubspot_names_to_claude_ok` is off, the client's company and people go to Claude as labels,
like `{company}` and `{person1}`, and code puts the names back in what it keeps.

The same rules as the Companies helpers (`apps/companies/facts.py`), which this project may not
import:

- **The whole name, as written:** "Will Grant" is hidden; "they will grant us access" isn't. A
  company is hidden in each way it is written: its name, and its name without "Pty Ltd" and the
  like ("Northwind Pty Ltd", "Northwind").
- **One pass, the longest name first,** so a name inside a label already made is never touched.
- **Curly brackets a person typed become round,** so every label Claude sees is one code made,
  and a line that comes back with a label code never made is thrown out whole.

Pure code.
"""

import re
from collections.abc import Iterable, Mapping
from typing import Final

LABEL: Final = re.compile(r"\{[A-Za-z_]+\d*\}")
SUFFIXES: Final = re.compile(
    r"\b(pty|ltd|limited|group|holdings|australia|inc|co)\b\.?", re.IGNORECASE
)
SHORTEST: Final = 3  # a shorter name is too likely to be a plain word


def company_forms(name: str) -> set[str]:
    """The ways a company's name is written: the name, the name without its last "Pty Ltd" words
    one at a time, and the name without any of them. Each of 3 characters or more."""
    words = name.split()
    forms = {" ".join(words), " ".join(SUFFIXES.sub(" ", name).split())}
    while len(words) > 1 and SUFFIXES.fullmatch(words[-1].strip(",")):
        words = words[:-1]
        forms.add(" ".join(words))
    return {form for form in forms if len(form) >= SHORTEST}


def no_labels(text: str) -> str:
    """`text` with its curly brackets made round."""
    return text.replace("{", "(").replace("}", ")")


def hide_whole(text: str, pairs: Iterable[tuple[str, str]]) -> str:
    """`text` with each whole name of `pairs` (name, label) written as its label."""
    labels: dict[str, str] = {}
    for name, label in pairs:
        key = " ".join(name.split())
        if len(key) >= SHORTEST:
            labels.setdefault(key, label)
    if not labels:
        return text
    names = sorted(labels, key=len, reverse=True)
    whole = "|".join(r"\s+".join(re.escape(word) for word in name.split()) for name in names)
    return re.sub(
        rf"(?<!\w)(?:{whole})(?!\w)",
        lambda found: labels[" ".join(found.group(0).split())],
        text,
    )


def put_names_back(text: str, back: Mapping[str, str]) -> str | None:
    """`text` with each label code made turned back into its name, in one pass. None when it holds
    a label code never made: the caller throws the line out."""
    unknown = False

    def name(found: re.Match[str]) -> str:
        nonlocal unknown
        label = found.group(0)
        if label not in back:
            unknown = True
            return label
        return back[label]

    named = LABEL.sub(name, text)
    return None if unknown else named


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
