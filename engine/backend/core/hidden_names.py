"""Company and people names hidden from Claude, and put back (PLAN-V35 T5-7; in the core since
PLAN-V38 T5-2, so the Strategy meeting hides names the same way as Companies).

While `hubspot_names_to_claude_ok` is off, a HubSpot company's or person's name never goes to
Claude. Each is written as a label code makes, like `{company1}`, and code puts the name back in
what Claude wrote. These are the pure parts every project shares:

- `company_forms`: the ways a company's name is written ("Access Group Pty Ltd", "Access Group",
  "Access"), so the longest way it is written is hidden as one name.
- `hide_whole`: each whole name written as its label, in one pass, the longest first.
- `no_labels`: a person's own curly brackets made round, so every label Claude sees is code's.
- `put_names_back`: each label code made turned back into its name. A label code never made
  (Claude made one up) throws the line out.

Its limits (TBC): a first name on its own, or a name typed in another case, goes as typed.
"""

import re
from collections.abc import Mapping, Sequence
from typing import Final

SUFFIXES: Final = re.compile(
    r"\b(pty|ltd|limited|group|holdings|australia|inc|co)\b\.?", re.IGNORECASE
)
LABEL: Final = re.compile(r"\{[A-Za-z_]+\d*\}")  # a hidden name's label, like {company3}


def store_clean_name(name: str) -> str:
    """The name without "Pty Ltd" and the like: "ABC Logistics Pty Ltd" gives "ABC Logistics"."""
    return " ".join(SUFFIXES.sub(" ", name).split())


def company_forms(name: str) -> set[str]:
    """The ways a company's name is written, each 3 characters or more: the name, the name
    without its last "Pty Ltd" words one at a time ("Access Group Pty Ltd", "Access Group Pty",
    "Access Group", "Access"), and the name without any of them (`store_clean_name`). So the
    longest way it is written is hidden as one name."""
    words = name.split()
    forms = {" ".join(words), store_clean_name(name)}
    while len(words) > 1 and SUFFIXES.fullmatch(words[-1].strip(",")):
        words = words[:-1]
        forms.add(" ".join(words))
    return {form for form in forms if len(form) >= 3}


def hide_whole(text: str, pairs: Sequence[tuple[str, str]]) -> str:
    """`text` with each whole name of `pairs` (name, label) written as its label, for the AI
    helpers (PLAN-V35 T5-7). It is stricter than Companies' `hide`, because code puts these names
    back:

    - **The whole name, as it is written.** "Will Grant" is hidden; "They will grant us access"
      is left alone, and so is "Will" on its own. A part of a name, or a name in another case,
      may be a plain word, and a plain word turned into a label comes back as a name in the
      wrong place.
    - **One pass,** the longest name first, so a name inside a label already made is never
      touched.

    The cost: a first name on its own, or a name typed in lower case, goes as typed."""
    labels: dict[str, str] = {}
    for name, label in pairs:
        key = " ".join(name.split())
        if key:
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


def no_labels(text: str) -> str:
    """`text` with its curly brackets made round, so nothing a person typed can look like one of
    our labels: every label Claude sees is then one code made."""
    return text.replace("{", "(").replace("}", ")")


def put_names_back(text: str, back: Mapping[str, str]) -> str | None:
    """`text` with each label code made turned back into its name: in one pass, and only those
    labels, so a name is never read again as a label. None when it holds a label code never
    made (Claude made one up): the caller throws the line out."""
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
