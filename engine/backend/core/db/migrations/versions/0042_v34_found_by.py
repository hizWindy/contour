"""PLAN-V34 T2-4: what found each lead (choice 19).

One new column, empty by default, so the leads already there don't change:
- `lead_finder.leads.found_by`: what brought the company in, as a JSON object. Its keys:
  - `source`: the way in, by the run's source names: `web` for a Claude request with web search,
    else the feed or tool that brought it (like `property_daily` or `core_signal`);
  - `sign`: the sign (a trigger id, like `fast_growth`) the request or the item was about;
  - `industry`: the industry's id when an industry's request found it, else empty;
  - `place`: the request's place, a city or "Australia" for the national run;
  - `job_id`: the search log's job id of that request (`core.searches.job_id`), so the request's
    searches and cost can be found. Empty when no request found it, like a feed item.
  Made-up example: `{"source": "web", "sign": "fast_growth", "industry": "energy_transition",
  "place": "Perth", "job_id": "..."}`. Old leads, and leads no run's search found (a typed
  company, the test set, the watchlist), keep it empty. The search report (`engine searches
  report`) counts requests, companies found and good leads by sign or industry and place from it.

A check keeps it a JSON object when it is set. A new column with no default doesn't rewrite the
table, and the check reads a column that is empty in every row, so the lock lasts a moment. The
older code ignores the column. Going down drops it with what it held.

Revision ID: 0042_v34_found_by
Revises: 0041_v34_reset_delete
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0042_v34_found_by"
down_revision: str | Sequence[str] | None = "0041_v34_reset_delete"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LEAD_FINDER = "lead_finder"
CHECK = "ck_leads_found_by"


def upgrade() -> None:
    op.add_column(
        "leads",
        sa.Column("found_by", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        schema=LEAD_FINDER,
    )
    op.create_check_constraint(
        op.f(CHECK),
        "leads",
        "found_by IS NULL OR jsonb_typeof(found_by) = 'object'",
        schema=LEAD_FINDER,
    )


def downgrade() -> None:
    op.drop_constraint(op.f(CHECK), "leads", schema=LEAD_FINDER, type_="check")
    op.drop_column("leads", "found_by", schema=LEAD_FINDER)
