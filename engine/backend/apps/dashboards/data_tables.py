"""Reporting's table in Admin's Data tab (PLAN-V26 choice 16; PLAN-V35 T5-1)."""

from typing import Final

from core.data.spec import DataColumn, DataTable

C = DataColumn
GROUP = "Reporting"

DATA_TABLES: Final = (
    # PLAN-V35 T5-1: the AI notes written ahead for a report (what changed, leads that worked).
    DataTable(
        "dashboards.notes",
        "Report notes",
        GROUP,
        (
            C("created_at", "Started"),
            C("module", "Report"),
            C("kind", "Kind"),
            C("period_start", "Period starts"),
            C("status", "Status"),
            C("ai_written", "Written by AI"),
            C("lines", "Lines"),
            C("code_lines", "Code's lines"),
            C("cost_usd", "Cost (US$)"),
            C("finished_at", "Finished"),
            C("error", "Error"),
        ),
        search=("module", "kind", "status"),
        newest="created_at",
    ),
)
