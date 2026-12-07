"""Ops' tables in Admin's Data tab (PLAN-V35 T4-1): jobs, variations, the history and the old
tool's column choices. Read only: a job is changed on the Ops tab, so its history is kept."""

from typing import Final

from core.data.spec import DataColumn, DataTable

C = DataColumn
GROUP = "Ops"
SCREEN: Final = "/ops/jobs"

DATA_TABLES: Final = (
    DataTable(
        "ops.jobs",
        "Jobs",
        GROUP,
        (
            C("created_at", "Added"),
            C("client_name", "Client"),
            C("site_address", "Site"),
            C("stage", "Stage"),
            C("manager_id", "Project manager (id)"),
            C("start_on", "Start"),
            C("agreed_handover", "Agreed handover"),
            C("expected_handover", "Expected handover"),
            C("handed_over_on", "Handed over"),
            C("budget_cents", "Budget (cents)"),
            C("spent_cents", "Spent (cents)"),
            C("percent_done", "% done"),
            C("source", "From"),
            C("hubspot_deal_id", "HubSpot deal (id)"),
            C("deal_name", "Deal"),
            C("hubspot_company_id", "HubSpot company (id)"),
            C("note", "Note"),
            C("updated_at", "Changed"),
            C("deleted_at", "Deleted"),
        ),
        search=("client_name", "site_address", "deal_name", "stage"),
        newest="created_at",
        screen=SCREEN,
        screen_label="Jobs",
    ),
    DataTable(
        "ops.variations",
        "Variations",
        GROUP,
        (
            C("sent_on", "Sent"),
            C("job_id", "Job (id)"),
            C("description", "What"),
            C("amount_cents", "Amount (cents)"),
            C("status", "Status"),
            C("decided_on", "Decided"),
            C("created_by", "Added by (id)"),
        ),
        search=("description", "status"),
        newest="sent_on",
        screen=SCREEN,
        screen_label="Jobs",
    ),
    DataTable(
        "ops.job_changes",
        "Job history",
        GROUP,
        (
            C("changed_at", "When"),
            C("job_id", "Job (id)"),
            C("field", "What changed"),
            C("from_value", "From"),
            C("to_value", "To"),
            C("changed_by", "By (id)"),
        ),
        search=("field", "to_value"),
        newest="changed_at",
        screen=SCREEN,
        screen_label="Jobs",
    ),
    DataTable(
        "ops.csv_layouts",
        "Job file columns",
        GROUP,
        (
            C("saved_at", "Saved"),
            C("columns", "Which column is which"),
            C("saved_by", "Saved by (id)"),
        ),
        search=("header_hash",),
        newest="saved_at",
    ),
)
