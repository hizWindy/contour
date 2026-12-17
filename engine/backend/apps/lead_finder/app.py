"""Tells the core about the Lead Finder: its name, endpoints, schema, rules check and runs."""

from apps.lead_finder.ai_tasks import TASKS as AI_TASKS
from apps.lead_finder.ai_work import AI_WORK
from apps.lead_finder.api import router
from apps.lead_finder.api_round import router as round_router
from apps.lead_finder.company_leads import COMPANY_LEADS
from apps.lead_finder.coresignal_company import growth_marks, uses_core_signal
from apps.lead_finder.coresignal_tracked import tracked_leads
from apps.lead_finder.dashboard_facts import DASHBOARD_FACTS
from apps.lead_finder.data_tables import DATA_TABLES
from apps.lead_finder.editables import EDITABLES
from apps.lead_finder.hubspot_send import mark_sent
from apps.lead_finder.jobs import JOBS
from apps.lead_finder.news_search import NEWS_SEARCH
from apps.lead_finder.relabel import relabel_after_sync
from apps.lead_finder.rules import load_rules
from apps.lead_finder.run_sources import news_signs
from apps.lead_finder.runs import RUN_KINDS
from apps.lead_finder.search_report import search_report
from core.apps import AppSpec
from core.config import Settings
from core.hubspot.check import CONTACTS_READ_SCOPE, CONTACTS_WRITE_SCOPE
from core.hubspot.needs import HubSpotNeeds, WritePart


def _contacts_on(settings: Settings) -> bool:
    return settings.contacts_on_click_ok


# What the Lead Finder uses HubSpot for (PLAN-V5, "What each project needs from HubSpot"). Save to
# HubSpot (PLAN-V34 T5-4) saves a person as a contact with the contacts write scope: a part of its
# own, so sending leads never waits for it. It searches by the email first, so it reads contacts
# too: asked only while Get email and Get phone are on, so Admin's check doesn't ask while off.
HUBSPOT_NEEDS = HubSpotNeeds(
    read=(
        "crm.objects.companies.read",
        "crm.objects.deals.read",
        "crm.objects.owners.read",
        "crm.lists.read",
        "crm.schemas.companies.read",
    ),
    write=("crm.objects.companies.write", "crm.lists.write"),
    uses=(
        "Reads companies, offices, deals and owners for the watchlist and the 'already in "
        "HubSpot' check. Sends a lead as a company (empty fields only), a note and the "
        "'AI suggested' list, and saves a person from a lead card as a contact."
    ),
    parts=(
        WritePart(CONTACTS_WRITE_SCOPE, "Saving people as contacts"),
        WritePart(CONTACTS_READ_SCOPE, "Saving people as contacts", needed=_contacts_on),
    ),
)

APP = AppSpec(
    name="lead_finder",
    title="Lead Finder",
    route_prefix="/lead-finder",
    db_schema="lead_finder",
    router=router,
    check_rules=load_rules,
    tables_module="apps.lead_finder.tables",
    run_kinds=RUN_KINDS,
    jobs=JOBS,
    hubspot_needs=HUBSPOT_NEEDS,
    hubspot_written=mark_sent,
    hubspot_synced=relabel_after_sync,  # saved leads' HubSpot labels after each copy (PLAN-V36)
    editables=EDITABLES,  # leads (PLAN-V26 T4-3)
    data_tables=DATA_TABLES,  # Admin's Data tab (PLAN-V26 Part 4)
    company_leads=COMPANY_LEADS,  # its leads on the Companies page (PLAN-V10 B2)
    schedule_router=round_router,  # one control for the city schedules (PLAN-V13 T1-3)
    uses_coresignal=uses_core_signal,  # Admin's Health row for Core Signal (PLAN-V30 T1-2)
    growth_marks=growth_marks,  # when saved growth counts, for My accounts (PLAN-V30 T1-3)
    dashboard_facts=DASHBOARD_FACTS,  # the leads it sent to HubSpot, for the Dashboards (PLAN-V30)
    coresignal_tracked=tracked_leads,  # its open leads, read again monthly (PLAN-V30 T2-3)
    ai_tasks=AI_TASKS,  # its rows in Admin's AI tasks (PLAN-V31 choice 11)
    ai_work=AI_WORK,  # its runs, for the top bar's AI work (PLAN-V31 T2-4)
    news_signs=news_signs,  # the growth signs a newsletter's headline may show (PLAN-V34)
    search_report=search_report,  # its part of `engine searches report` (PLAN-V34 T2-4)
    news_search=NEWS_SEARCH,  # one company's news search, for the Strategy meeting (PLAN-V38)
)
