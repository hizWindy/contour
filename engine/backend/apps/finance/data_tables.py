"""Finance's tables in Admin's Data tab (PLAN-V35 T2-2; PLAN-V26 choice 16).

- **Claim categories** can be changed there: `editables.py` says how.
- **Claims** are read only: a claim changes on the Finance tab, by its own rules.
- **Receipts** list what was stored, never the file: the bytes and the hash are not columns here,
  so they can't reach the screen (`core/data/spec.py`).
- **Card coding** (PLAN-V35 T3-2): the account list, the remembered columns, the statements, their
  lines, exports and receipts, all read only. A line's card holder is not a column here: the
  Data tab never shows whose card a spend was on. A receipt's file never shows.
"""

from typing import Final

from core.data.spec import DataColumn, DataTable

C = DataColumn
GROUP = "Finance"
CHANGE_ON_FINANCE: Final = "A claim changes on the Finance tab, by its own steps."
CHANGE_ON_CARD: Final = "It changes on the Finance tab's Card coding page."

DATA_TABLES: Final = (
    DataTable(
        "finance.categories",
        "Claim categories",
        GROUP,
        (
            C("name", "Category"),
            C("active", "Can be picked"),
            C("position", "Place in the list"),
            C("key", "Key"),
            C("updated_at", "Changed"),
        ),
        search=("name", "key"),
        newest="position",
    ),
    DataTable(
        "finance.claims",
        "Claims",
        GROUP,
        (
            C("sent_at", "Sent"),
            C("person_id", "Person id"),
            C("spent_on", "Day of the spend"),
            C("what_for", "What for"),
            C("category", "Category"),
            C("amount_cents", "Amount (cents)"),
            C("gst_cents", "GST (cents)"),
            C("job_kind", "Client job: kind"),
            C("job_label", "Client job"),
            C("status", "Step"),
            C("decided_by", "Decided by (id)"),
            C("decided_at", "Decided"),
            C("paid_on", "Pay date"),
            C("paid_by", "Marked paid by (id)"),
            C("deleted_at", "Deleted"),
        ),
        search=("what_for", "category", "status", "job_label"),
        newest="sent_at",
        note=CHANGE_ON_FINANCE,
    ),
    DataTable(
        "finance.receipts",
        "Receipts (the files stay private)",
        GROUP,
        (
            C("created_at", "Added"),
            C("claim_id", "Claim id"),
            C("content_type", "Type"),
            C("size_bytes", "Size (bytes)"),
        ),
        search=("content_type",),
        newest="created_at",
        note="Only the claimant and the approvers can open a receipt, on the Finance tab.",
    ),
    DataTable(
        "finance.accounts",
        "Account list",
        GROUP,
        (
            C("code", "Code"),
            C("name", "Account"),
            C("kind", "Kind"),
            C("active", "Can be picked"),
            C("updated_at", "Changed"),
        ),
        search=("code", "name", "kind"),
        newest="code",
        note="Load the account list again on the Finance tab to change it.",
    ),
    DataTable(
        "finance.column_maps",
        "Card statement columns",
        GROUP,
        (
            C("saved_at", "Saved"),
            C("columns", "Which column is which"),
            C("spend_sign", "A spend is"),
            C("saved_by", "Saved by (id)"),
        ),
        search=("spend_sign",),
        newest="saved_at",
        note="Kept for each bank's file, so next month's loads in one step.",
    ),
    DataTable(
        "finance.statements",
        "Card statements",
        GROUP,
        (
            C("loaded_at", "Loaded"),
            C("month", "Month"),
            C("label", "Label"),
            C("line_count", "Lines"),
            C("loaded_by", "Loaded by (id)"),
            C("exported_at", "Last export"),
            C("export_format", "Export layout"),
            C("suggest_status", "AI suggestions"),
            C("suggest_note", "AI suggestions: note"),
            C("suggest_cost_usd", "AI cost (US$)"),
        ),
        search=("label", "suggest_status"),
        newest="loaded_at",
        note=CHANGE_ON_CARD,
    ),
    DataTable(
        "finance.card_lines",
        "Card lines",
        GROUP,
        (
            C("spent_on", "Day"),
            C("description", "Description"),
            C("amount_cents", "Amount (cents)"),
            C("status", "Step"),
            C("account_code", "Account code"),
            C("suggestion", "Suggestion"),
            C("suggested_by", "Suggested by"),
            C("suggested_code", "Suggested code"),
            C("coded_by", "Coded by (id)"),
            C("coded_at", "Coded"),
            C("statement_id", "Statement id"),
            C("export_id", "Export id"),
            C("updated_at", "Changed"),
        ),
        search=("description", "status", "account_code"),
        newest="spent_on",
        note=CHANGE_ON_CARD,
    ),
    DataTable(
        "finance.card_exports",
        "Card exports",
        GROUP,
        (
            C("made_at", "Made"),
            C("month", "Month"),
            C("format", "Layout"),
            C("line_count", "Lines"),
            C("total_cents", "Total (cents)"),
            C("made_by", "Made by (id)"),
        ),
        search=("format",),
        newest="made_at",
        note=CHANGE_ON_CARD,
    ),
    DataTable(
        "finance.card_receipts",
        "Card receipts (the files stay private)",
        GROUP,
        (
            C("created_at", "Added"),
            C("line_id", "Card line id"),
            C("content_type", "Type"),
            C("size_bytes", "Size (bytes)"),
        ),
        search=("content_type",),
        newest="created_at",
        note="Only people who code the card statement can open a receipt, on the Finance tab.",
    ),
)
