"""Which company a report is about, and its key (PLAN-V29 choice 16). Pure code.

A company's key is its HubSpot id when known, else its website's domain, else its name and city:

- `hubspot:301` for a HubSpot company;
- `domain:northwind.com.au` for a company with a known website;
- `name:northwind|melbourne` otherwise. The name is cleaned as HubSpot matching cleans it
  (`clean_name`: lower case, "Pty Ltd" and the like left out), and the city is in lower case with
  its spaces tidied, or empty when none was given. So "Northwind Pty Ltd, Melbourne" and
  "NORTHWIND, melbourne" are one company.

Two reports are about the same company by the strongest part both know (`store.same_company`):
both have a HubSpot id, and it is the same; else both have a domain, and it is the same; else the
name and city are the same. So Northwind with HubSpot id 301 is never another company's report,
even with the same name.
"""

from dataclasses import dataclass
from typing import Final

from apps.companies.research.models import (
    CITY_CHARS,
    CITY_KEY_CHARS,
    DOMAIN_CHARS,
    HUBSPOT_ID_CHARS,
    KEY_CHARS,
    NAME_CHARS,
    NAME_KEY_CHARS,
)
from core.hubspot.importer import normalize_domain
from core.hubspot.matching import clean_name

NAMELESS: Final = "unnamed"  # a name with no letters or digits at all, so a key is never empty


def tidy(value: str | None, limit: int) -> str | None:
    """The text with its spaces tidied and cut to `limit`, or None for nothing."""
    if value is None:
        return None
    line = " ".join(value.split())[:limit].strip()
    return line or None


def name_key(name: str) -> str:
    """'Northwind Pty Ltd' gives 'northwind'. A name that cleans to nothing keeps its own words
    in lower case, and an empty one is 'unnamed'."""
    cleaned = clean_name(name) or " ".join(name.casefold().split())
    return cleaned[:NAME_KEY_CHARS].strip() or NAMELESS


def city_key(city: str | None) -> str:
    """'  Melbourne ' gives 'melbourne'; no city gives ''."""
    return " ".join((city or "").casefold().split())[:CITY_KEY_CHARS].strip()


def domain_of(website: str | None) -> str | None:
    """'https://www.Northwind.com.au/about' gives 'northwind.com.au'. None for no website."""
    domain = normalize_domain(website)
    return domain[:DOMAIN_CHARS] if domain else None


def hubspot_id_of(value: str | None) -> str | None:
    """A HubSpot company id: digits only, like '301'. Anything else is None."""
    cleaned = (value or "").strip()
    return cleaned if cleaned.isdigit() and len(cleaned) <= HUBSPOT_ID_CHARS else None


@dataclass(frozen=True)
class Company:
    """What we know of the company a research is about: always a name; a city, a domain and a
    HubSpot id when known. Use `Company.of(...)` to tidy what a person typed."""

    name: str
    city: str | None = None
    domain: str | None = None
    hubspot_id: str | None = None

    @classmethod
    def of(
        cls,
        name: str,
        *,
        city: str | None = None,
        website: str | None = None,
        hubspot_id: str | None = None,
    ) -> "Company":
        return cls(
            name=tidy(name, NAME_CHARS) or NAMELESS,
            city=tidy(city, CITY_CHARS),
            domain=domain_of(website),
            hubspot_id=hubspot_id_of(hubspot_id),
        )

    @property
    def key(self) -> str:
        return company_key(self)


def company_key(company: Company) -> str:
    """The key by the rule in the module text."""
    if company.hubspot_id:
        return f"hubspot:{company.hubspot_id}"
    if company.domain:
        return f"domain:{company.domain}"[:KEY_CHARS]
    return f"name:{name_key(company.name)}|{city_key(company.city)}"[:KEY_CHARS]
