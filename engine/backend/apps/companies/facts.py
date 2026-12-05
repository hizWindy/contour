"""The facts pack (PLAN-V10 D2): everything we already know about a company and a person, each fact
with its source. Building it is free: it reads our HubSpot copy, the shared memory and, for people
with the Lead Finder tick, the Lead Finder's lead. The prep modal shows it at once, before any
Claude request, and the call script may only say what these facts (or pages it finds) say.

What goes to Claude is made from the pack by `claude_text`, never from raw rows:
- **Never an email address or a phone number.** They are left out of the facts, and anything that
  looks like one in free text (a call note) is blanked by `scrub`.
- **No names unless Levi has said yes** (`hubspot_names_to_claude_ok`). Until then the company
  is written as {company} and the person as {person}, and there is no web check.

The pack ends with HubSpot's lifecycle stage and the relationship stage (PLAN-V15 T3-3), so the
script opens from where we stand. They come last, so the other facts keep their numbers.

**A research report** (PLAN-V29 choice 20): for a person with the Research tick, the company's
fresh report (younger than `research_reuse_days`) comes just before the stage facts, as R1, R2 ...:
its summary, its best signs, its facts and its Why now, each with its link. They keep their own
numbers, so the F facts are the same with a report or without. The same rules hold: no email or
phone number reaches Claude, names are hidden while names may not go (the report's own spelling
too), and nothing from a property tool Claude may not read. A pack with one is `report_used`, and a
prep made from it is shown only to people with the Research tick.
"""

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Final, Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import store
from apps.companies.research import store as research_store
from apps.companies.research.keys import Company, domain_of
from apps.companies.schemas import (
    CompanyCall,
    CompanyDetail,
    MyLastNote,
    PrepFact,
    PrepFacts,
    PrepPerson,
    PrepSource,
)
from core.company_leads import CompanyLeads, CompanyReport
from core.config import Settings
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotSync
from core.sources.types import SOURCE_IDS

SourceKind = Literal["hubspot", "call", "memory", "lead", "report", "web"]

CALL_YEARS = 2  # calls older than this are left out (TBC)
MAX_CALLS = 5  # the newest calls in the pack
MAX_NOTES = 8  # saved notes in the pack
MAX_DEALS = 5
NOTE_CHARS = 600  # a call note is cut to this many characters
TEXT_CHARS = 400  # a description or a summary is cut to this many
MAX_REPORT_SIGNS = 3  # a research report's best signs in the pack
MAX_REPORT_FACTS = 8  # and its facts (the website is left out: HubSpot has it)
# The report's facts the pack leaves out: the website (HubSpot has it), and PLAN-V32's three for
# the report page's fit-out rows, so what call prep sends Claude stays as it was (TBC whether
# call prep should use the open roles). The report's people, job titles, "Who they are", size,
# boosters and dampeners never come in either: the pack reads only its summary, signs, facts and
# Why now.
REPORT_FACTS_LEFT_OUT: Final = frozenset({"website", "open_roles", "tender_only", "office_address"})
REPORT_LABEL = "Research report"
TIER_WORDS: Final = {"A": "an A lead", "B": "a B lead", "C": "a C lead", "discard": "discarded"}

# The relationship stage in a few words, for the facts pack.
STAGE_WORDS: Final = {
    "open_deal": "open deal",
    "customer": "customer",
    "past_customer": "past customer",
    "lost_deal": "lost deal",
    "contacted": "contacted before",
    "cold": "cold",
}

COMPANY_MARK = "{company}"
PERSON_MARK = "{person}"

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


def _phone_like(match: re.Match[str]) -> str:
    found = match.group(0)
    digits = sum(character.isdigit() for character in found)
    return PHONE_GONE if digits >= 8 and not DATE_SHAPED.fullmatch(found) else found


def _said_email(match: re.Match[str]) -> str:
    domain = match.group("domain")
    last = re.split(_SAID_DOT, domain, flags=re.IGNORECASE)[-1]
    spoken = SPOKEN_DOT.search(domain) is not None
    return EMAIL_GONE if spoken or (last.isalpha() and len(last) >= 2) else match.group(0)


def scrub(text: str) -> str:
    """The text with every email address and phone number blanked. Typed emails go first, then
    numbers (so no half of a number is left beside a said email), then said emails."""
    text = PHONE.sub(_phone_like, EMAIL.sub(EMAIL_GONE, text))
    return SAID_EMAIL.sub(_said_email, text)


def day(value: date | datetime | None) -> str:
    """'9 Nov 2026'. Words, so a date never looks like a phone number."""
    if value is None:
        return "an unknown date"
    if isinstance(value, datetime):
        value = value.date()
    return f"{value.day} {value.strftime('%b %Y')}"


def money(value: object) -> str:
    try:
        return f"A${int(float(str(value))):,}"
    except (TypeError, ValueError):
        return "an unknown amount"


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


@dataclass(frozen=True)
class Fact:
    id: str
    text: str
    kind: SourceKind
    label: str
    url: str | None = None
    when: date | None = None

    def source(self) -> PrepSource:
        return PrepSource(
            id=self.id, kind=self.kind, label=self.label, url=self.url, date=self.when
        )


@dataclass
class FactsPack:
    company: CompanyDetail
    person: HubSpotContact | None
    phone: str | None
    last_call: CompanyCall | None
    leads_used: bool  # True when the Lead Finder's lead is in it (only for its tick)
    facts: list[Fact] = field(default_factory=list)
    stage_fact: str | None = None  # the id of the relationship stage's fact, like F14
    report_used: bool = False  # a research report's facts are in it (only for the Research tick)
    report_id: uuid.UUID | None = None  # that report
    report_names: tuple[str, ...] = ()  # the company's name and domain as the report has them
    _numbered: dict[str, int] = field(default_factory=dict, repr=False)

    def _next_id(self, prefix: str) -> str:
        self._numbered[prefix] = self._numbered.get(prefix, 0) + 1
        return f"{prefix}{self._numbered[prefix]}"

    def add(
        self,
        text: str,
        kind: SourceKind,
        label: str,
        *,
        url: str | None = None,
        when: date | None = None,
    ) -> None:
        self.facts.append(Fact(self._next_id("F"), text, kind, label, url, when))

    def add_report(
        self, text: str, label: str, *, url: str | None = None, when: date | None = None
    ) -> None:
        """A research report's fact, numbered R1, R2 ... apart from the F facts."""
        self.facts.append(Fact(self._next_id("R"), text, "report", label, url, when))

    @property
    def ids(self) -> set[str]:
        return {fact.id for fact in self.facts}

    def by_id(self) -> dict[str, Fact]:
        return {fact.id: fact for fact in self.facts}


def _person(contact: HubSpotContact | None) -> PrepPerson | None:
    if contact is None:
        return None
    return PrepPerson(id=contact.hubspot_id, name=contact.name, title=contact.job_title)


@dataclass(frozen=True)
class ReportRules:
    """What a pack takes from the company's research report (see the module text): only one
    younger than `reuse_days`, and nothing whose source is in `hidden` (a property tool whose
    "to Claude" switch is off). A caller gives these only for a person with the Research tick."""

    reuse_days: int
    hidden: frozenset[str] = frozenset()


def report_rules(settings: Settings) -> ReportRules:
    hidden = frozenset(tool for tool in SOURCE_IDS if not getattr(settings, f"{tool}_to_claude_ok"))
    return ReportRules(reuse_days=settings.research_reuse_days, hidden=hidden)


async def build_facts(
    session: AsyncSession,
    key: str,
    contact_id: str | None,
    hooks: Sequence[CompanyLeads],
    now: datetime | None = None,
    report: ReportRules | None = None,
) -> FactsPack | None:
    """The pack for a company (and a person at it), or None when there is no such company or the
    person may not see it. A contact from another company is ignored. With `report`, the
    company's fresh research report comes too (R1, R2 ...)."""
    now = now or datetime.now(UTC)
    company = await store.company_detail(session, key, hooks, now)
    if company is None:
        return None
    contact = await session.get(HubSpotContact, contact_id) if contact_id else None
    if contact is not None and contact.hubspot_company_id != key:
        contact = None
    row = await session.get(HubSpotCompany, key) if company.source == "hubspot" else None
    phone = (contact.phone or contact.mobile) if contact is not None else None
    if phone is None and row is not None:
        phone = row.phone
    since = now - timedelta(days=365 * CALL_YEARS)
    calls = [call for call in company.calls if call.called_at is None or call.called_at >= since]
    if contact is not None:
        # The person's own calls first, then the rest, newest first in each.
        calls.sort(key=lambda call: call.person != contact.name)
    pack = FactsPack(
        company=company,
        person=contact,
        phone=phone,
        last_call=calls[0] if calls else None,
        leads_used=company.lead is not None,
    )
    _company_facts(pack, company)
    if contact is not None:
        title = contact.job_title or "someone"
        pack.add(f"{contact.name} is {title} at {company.name}.", "hubspot", "HubSpot: contact")
        if contact.last_activity is not None:
            pack.add(
                f"HubSpot's last activity with {contact.name} was on {day(contact.last_activity)}.",
                "hubspot",
                "HubSpot: contact",
                when=contact.last_activity.date(),
            )
    for call in calls[:MAX_CALLS]:
        who = f" with {call.person}" if call.person else ""
        by = f" by {call.owner}" if call.owner else ""
        how = f" ({call.outcome})" if call.outcome else ""
        said = f" Note: {_cut(call.note, NOTE_CHARS)}" if call.note else ""
        pack.add(
            f"Call on {day(call.called_at)}{by}{who}{how}.{said}",
            "call",
            f"HubSpot call, {day(call.called_at)}",
            url=call.hubspot_url,
            when=call.called_at.date() if call.called_at else None,
        )
    for note in company.notes[:MAX_NOTES]:
        pack.add(
            _cut(note.text, TEXT_CHARS),
            "memory",
            "Saved research" if note.found_by != "companies" else "An earlier call prep",
            url=note.url,
            when=note.date,
        )
    if company.lead is not None:
        lead = company.lead
        pack.add(
            f"The Lead Finder rated it {lead.result_label}, score {lead.score}. "
            f"{_cut(lead.summary, TEXT_CHARS)}",
            "lead",
            "Lead Finder",
            when=lead.found_at.date(),
        )
        if lead.best_sign:
            pack.add(
                f"Its best sign of an office change: {lead.best_sign}"
                + (f" ({day(lead.sign_date)})." if lead.sign_date else "."),
                "lead",
                "Lead Finder: best sign",
                when=lead.sign_date,
            )
    if report is not None:
        await _report_facts(session, pack, report, now)
    _stage_facts(pack, company)
    return pack


def _date_words(text: str | None) -> tuple[str | None, date | None]:
    """A report's date in words, like '9 Nov 2026' or 'Mar 2028', and the day it means (the
    first of a month). The text as it was when it is neither."""
    if not text:
        return None, None
    try:
        if len(text) == 10:
            found = date.fromisoformat(text)
            return day(found), found
        if len(text) == 7:
            found = date.fromisoformat(f"{text}-01")
            return found.strftime("%b %Y"), found
    except ValueError:
        pass
    return _cut(text, 40), None


async def _report_facts(
    session: AsyncSession, pack: FactsPack, rules: ReportRules, now: datetime
) -> None:
    """The company's fresh research report as R1, R2 ... (see the module text)."""
    company = pack.company
    found = await research_store.current(
        session,
        Company(
            name=company.name,
            city=company.city,
            domain=domain_of(company.domain),
            hubspot_id=company.key if company.source == "hubspot" else None,
        ),
    )
    if found is None or found.report is None or found.finished_at is None:
        return
    if found.finished_at < now - timedelta(days=rules.reuse_days):
        return  # not fresh: it stays in the company's history
    report = CompanyReport.model_validate(found.report)
    tier = f", {TIER_WORDS[report.tier]}" if report.tier in TIER_WORDS else ""
    pack.add_report(
        f"Our research of {day(found.finished_at)} rated it {report.result_label}{tier}. "
        f"{_cut(report.summary, TEXT_CHARS)}",
        REPORT_LABEL,
        when=found.finished_at.date(),
    )
    signs = [sign for sign in report.signs if sign.source not in rules.hidden]
    for sign in signs[:MAX_REPORT_SIGNS]:
        words, when = _date_words(sign.date)
        happened = _cut(sign.what_happened, TEXT_CHARS).rstrip(" .")
        # The sign's own name, like "Fast growth": since PLAN-V29 T1-3 a report's best signs are
        # usually growth, so "an office change" would point Claude at a move that isn't happening.
        name = _cut(sign.label, 60).rstrip(" .:") or "A sign"
        pack.add_report(
            f"{name}: {happened}" + (f" ({words})." if words else "."),
            f"{REPORT_LABEL}: sign",
            url=sign.source_url,
            when=when,
        )
    facts = [
        fact
        for fact in report.facts
        if fact.source not in rules.hidden and fact.key not in REPORT_FACTS_LEFT_OUT
    ]
    for fact in facts[:MAX_REPORT_FACTS]:
        pack.add_report(
            f"{fact.label}: {_cut(fact.value, TEXT_CHARS).rstrip(' .')}.",
            f"{REPORT_LABEL}: {fact.label}",
            url=fact.source_url,
            when=_date_words(fact.source_date)[1],
        )
    if report.why_now is not None and report.why_now.reason:
        pack.add_report(
            f"Why call now: {_cut(report.why_now.reason, TEXT_CHARS)}",
            f"{REPORT_LABEL}: why now",
        )
    pack.report_used = True
    pack.report_id = found.id
    pack.report_names = tuple(name for name in (report.company, report.domain) if name)


def _stage_facts(pack: FactsPack, company: CompanyDetail) -> None:
    """HubSpot's lifecycle stage, then where we stand with the company (PLAN-V15 T3-3)."""
    if company.lifecycle_stage:
        pack.add(
            f"HubSpot's lifecycle stage for {company.name} is '{company.lifecycle_stage}'.",
            "hubspot",
            "HubSpot: lifecycle stage",
        )
    stage = company.relationship
    kind: SourceKind = (
        "call"
        if stage.source.startswith("HubSpot call")
        else "lead"
        if stage.source == "Lead Finder"
        else "hubspot"
    )
    pack.add(
        f"Relationship stage: {STAGE_WORDS[stage.stage]}. {stage.reason}",
        kind,
        stage.source,
        when=stage.since,
    )
    pack.stage_fact = pack.facts[-1].id


def _company_facts(pack: FactsPack, company: CompanyDetail) -> None:
    place = ", ".join(part for part in (company.city, company.state) if part)
    about = [
        f"Industry: {company.industry}." if company.industry else None,
        f"Based in {place}." if place else None,
        f"About {company.staff:,} staff." if company.staff is not None else None,
        f"About {company.linkedin_staff:,} staff in Australia on LinkedIn."
        if company.linkedin_staff is not None
        else None,
    ]
    for text in about:
        if text:
            pack.add(text, "hubspot", "HubSpot: company")
    if company.description:
        pack.add(
            f"What it does: {_cut(company.description, TEXT_CHARS)}", "hubspot", "HubSpot: company"
        )
    if company.owner:
        pack.add(f"Its owner at Contour is {company.owner}.", "hubspot", "HubSpot: owner")
    if company.last_talk:
        pack.add(
            f"The last talk on record was on {day(company.last_talk)}.",
            "hubspot",
            "HubSpot: last contacted",
            when=company.last_talk,
        )
    for office in company.offices:
        parts = [f"Office '{office.label}'" + (f" in {office.city}" if office.city else "")]
        if office.lease_end:
            parts.append(f"lease ends {day(office.lease_end)}")
        if office.office_m2 is not None:
            parts.append(f"about {int(office.office_m2):,} m2")
        if office.quality:
            parts.append(f"rated '{office.quality}'")
        pack.add(", ".join(parts) + ".", "hubspot", f"HubSpot: {office.label} office")
    for deal in company.deals[:MAX_DEALS]:
        parts = [f"Deal '{deal.name}' is {deal.state}"]
        if deal.stage:
            parts.append(f"stage '{deal.stage}'")
        if deal.amount_aud is not None:
            parts.append(money(deal.amount_aud))
        if deal.close_date:
            parts.append(f"close date {day(deal.close_date)}")
        text = ", ".join(parts) + "."
        if deal.next_step:
            text += f" Next step: {_cut(deal.next_step, TEXT_CHARS)}"
        pack.add(text, "hubspot", "HubSpot: deal", url=deal.hubspot_url)


async def copy_finished_at(session: AsyncSession) -> datetime | None:
    """When the last HubSpot sync that finished well ended: how old our copy is (PLAN-V15)."""
    found: datetime | None = await session.scalar(
        select(func.max(HubSpotSync.finished_at)).where(HubSpotSync.status == "done")
    )
    return found


def facts_out(
    pack: FactsPack,
    *,
    prep_enabled: bool,
    names_ok: bool,
    people_ready: bool,
    prep_cap_usd: Decimal,
    copy_at: datetime | None = None,
    my_last_note: MyLastNote | None = None,
) -> PrepFacts:
    company = pack.company
    return PrepFacts(
        company_key=company.key,
        company_name=company.name,
        city=company.city,
        industry=company.industry,
        staff=company.staff,
        owner=company.owner,
        deal=company.deal,
        next_lease_end=company.next_lease_end,
        last_talk=company.last_talk,
        hubspot_url=company.hubspot_url,
        person=_person(pack.person),
        phone=pack.phone,
        last_call=pack.last_call,
        facts=[PrepFact(id=f.id, text=f.text, source=f.source()) for f in pack.facts],
        people=company.people,
        people_status="ready" if people_ready else "waiting",
        prep_enabled=prep_enabled,
        names_ok=names_ok,
        prep_cap_usd=prep_cap_usd,
        copy_at=copy_at,
        my_last_note=my_last_note,
        report_id=pack.report_id,
        growth=company.growth,
    )


# --- What Claude sees --------------------------------------------------------------------------


def _names(pack: FactsPack) -> list[tuple[str, str]]:
    """(name, mark) pairs to hide, longest first, so "ABC Logistics Pty Ltd" goes before "ABC"."""
    pairs: list[tuple[str, str]] = []
    company = pack.company
    names = (company.name, store_clean_name(company.name), company.domain, *pack.report_names)
    for name in (*names, *(store_clean_name(name) for name in pack.report_names)):
        if name and len(name) >= 3:
            pairs.append((name, COMPANY_MARK))
    if pack.person is not None:
        full = pack.person.name
        pairs.append((full, PERSON_MARK))
        for part in (pack.person.first_name, pack.person.last_name, *full.split()):
            if part and len(part) >= 3:
                pairs.append((part, PERSON_MARK))
    return sorted(set(pairs), key=lambda pair: -len(pair[0]))


SUFFIXES = re.compile(r"\b(pty|ltd|limited|group|holdings|australia|inc|co)\b\.?", re.IGNORECASE)


def store_clean_name(name: str) -> str:
    """The name without "Pty Ltd" and the like: "ABC Logistics Pty Ltd" gives "ABC Logistics"."""
    return " ".join(SUFFIXES.sub(" ", name).split())


def hide(text: str, pairs: Sequence[tuple[str, str]]) -> str:
    """`text` with each name of `pairs` (name, mark) written as its mark: whole words, any case,
    the longest name first, so "ABC Logistics Pty Ltd" goes before "ABC". The deal review uses it
    too (PLAN-V29 T5-3), with a mark for each person."""
    for name, mark in sorted(set(pairs), key=lambda pair: -len(pair[0])):
        text = re.sub(rf"(?<!\w){re.escape(name)}(?!\w)", mark, text, flags=re.IGNORECASE)
    return text


def hide_names(text: str, pack: FactsPack) -> str:
    return hide(text, _names(pack))


def claude_text(text: str, pack: FactsPack, *, names_ok: bool) -> str:
    """`text` as it may go to Claude: no email, no phone number, and no names unless allowed."""
    text = scrub(text)
    return text if names_ok else hide_names(text, pack)


def facts_for_claude(pack: FactsPack, *, names_ok: bool) -> str:
    return "\n".join(
        f"{fact.id} ({claude_text(fact.label, pack, names_ok=names_ok)}): "
        f"{claude_text(fact.text, pack, names_ok=names_ok)}"
        for fact in pack.facts
    )
