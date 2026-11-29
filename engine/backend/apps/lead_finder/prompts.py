"""Loads the instructions for Claude from prompts/, and gives each a version.

The version is a fingerprint of the file, so every saved lead shows which wording made it.
"""

import hashlib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from string import Template

from apps.lead_finder.rules import SEARCHED_DAMPENER_IDS, LeadFinderRules

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"


@dataclass(frozen=True)
class Prompt:
    name: str
    text: str
    version: str


def _read(name: str) -> tuple[str, str]:
    raw = (PROMPTS_DIR / f"{name}.md").read_bytes().replace(b"\r\n", b"\n")
    return raw.decode("utf-8"), hashlib.sha256(raw).hexdigest()[:12]


@lru_cache
def research_prompt() -> Prompt:
    text, version = _read("research")
    return Prompt("research", text, version)


@lru_cache
def discover_prompt() -> Prompt:
    """The discovery instructions. They hold no rules and no lists, so the version is the file's."""
    text, version = _read("discover")
    return Prompt("discover", text, version)


@lru_cache
def why_prompt() -> Prompt:
    """The Why now instructions (PLAN-V12 C1). They hold no lists from the rules, so the version is
    the file's. Each Why now keeps it, so a card shows which wording wrote it."""
    text, version = _read("why")
    return Prompt("why", text, version)


def extract_prompt(rules: LeadFinderRules) -> Prompt:
    """The form-filling instructions, with the trigger, booster and industry lists filled in."""
    template, version = _read("extract")
    criteria = rules.criteria
    # The old office's sign isn't Claude's to find: the code adds it (PLAN-V11 C1)
    triggers = "\n".join(f"- {t.id}: {t.label}" for t in criteria.claude_triggers)
    boosters = "\n".join(f"- {b.id}: {b.label}" for b in criteria.boosters)
    industries = criteria.industries
    # The groups that are left out say what they mean, so Claude files a company in the right one
    # (PLAN-V16 T1-3: an industry super fund is no not-for-profit, a mid-tier bank is no big one)
    meaning = {
        group: rule.meaning
        for rule in criteria.exclusions
        if rule.meaning
        for group in rule.industry_groups
    }
    groups = [
        *industries.director_review,
        *criteria.exclusion_groups,
        *industries.check_office_size,
    ]
    # A group that never counts in a sector says so (PLAN-V29 T1-2: a competitor is never a
    # professional services firm)
    never = [
        f"A company in {group} is never in {sector}."
        for rule in criteria.exclusions
        for sector in rule.not_sectors
        for group in rule.industry_groups
    ]
    sectors = [*(f"- {g}" for g in industries.priority_sectors), *never]
    # The four dampener checks Claude answers (Levi's section 5, PLAN-V16 T1-5), in plain words
    dampeners = "\n".join(
        f"- {rule.id}: {rule.meaning}"
        for rule in criteria.dampeners
        if rule.id in SEARCHED_DAMPENER_IDS
    )
    text = Template(template).substitute(
        triggers=triggers,
        boosters=boosters,
        dampeners=dampeners,
        industry_groups="\n".join(
            f"- {g}: {meaning[g]}" if g in meaning else f"- {g}" for g in groups
        ),
        priority_sectors="\n".join(sectors),
    )
    # The lists come from the rules, so their version is part of this prompt's version.
    return Prompt("extract", text, f"{version}+{rules.version[:6]}")


def versions(rules: LeadFinderRules) -> str:
    """The versions a saved lead shows: the two prompts that make a lead. The lead's column holds
    64 characters, so a Why now keeps its own prompt's version on itself (PLAN-V12 C1)."""
    return f"research {research_prompt().version}, extract {extract_prompt(rules).version}"


def run_versions(rules: LeadFinderRules) -> str:
    """The versions a run shows: research, extract, discover and why (at most 128 characters)."""
    return f"{versions(rules)}, discover {discover_prompt().version}, why {why_prompt().version}"
