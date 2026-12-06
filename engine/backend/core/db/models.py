"""Imports every core table, so migrations and tests see them all."""

from core.abn.models import AbnAnswer
from core.auth.models import AuditEntry, User, UserSession
from core.contacts.models import ContactClick
from core.coresignal.models import CompanyGrowth, CoreSignalCall, CoreSignalChange
from core.data.models import AdminEdit
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotOffice
from core.memory.models import MemoryItem
from core.prefs.models import Setting, UserPref
from core.runs.models import Run, RunEvent
from core.schedules.models import Schedule
from core.searches.models import SearchLog
from core.sources.models import (
    NewsletterItem,
    PropertyLookup,
    PropertyRecordRow,
    SourceRead,
    SourceState,
)

__all__ = [
    "AbnAnswer",
    "AdminEdit",
    "AuditEntry",
    "CompanyGrowth",
    "ContactClick",
    "CoreSignalCall",
    "CoreSignalChange",
    "HubSpotCompany",
    "HubSpotDeal",
    "HubSpotOffice",
    "MemoryItem",
    "NewsletterItem",
    "PropertyLookup",
    "PropertyRecordRow",
    "Run",
    "RunEvent",
    "Schedule",
    "SearchLog",
    "Setting",
    "SourceRead",
    "SourceState",
    "User",
    "UserPref",
    "UserSession",
]
