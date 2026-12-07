"""Finance's tables in Admin's Data tab (PLAN-V35 T2-2; PLAN-V26 choice 16).

- **Claim categories** can be changed there: `editables.py` says how.
- **Claims** are read only: a claim changes on the Finance tab, by its own rules.
- **Receipts** list what was stored, never the file: the bytes and the hash are not columns here,
  so they can't reach the screen (`core/data/spec.py`).
"""

from typing import Final

from core.data.spec import DataColumn, DataTable

C = DataColumn
GROUP = "Finance"
CHANGE_ON_FINANCE: Final = "A claim changes on the Finance tab, by its own steps."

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
)
