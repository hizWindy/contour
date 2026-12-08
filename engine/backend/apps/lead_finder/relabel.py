"""HubSpot labels for saved leads, from our copy as it is now (PLAN-V5 D2).

A lead's label (New, In HubSpot, Open deal, Dissolved deal, Possible match) is worked out when
the company is researched, against the HubSpot copy of that day. After a sync the copy can say
more: on 4 Nov 2026, 35 of 52 dev leads researched against the 100-company export turned out to
be in HubSpot already, 15 with an open deal. `relabel` matches each lead again and, with
`write=True`, saves the new label, the HubSpot id and the card's HubSpot section.

What it does not change: the lead's result and score (a person reads "Open deal" next to them),
its status, and leads that were sent (their label came from the send). The look-alike check
(`similar_profile`) is not run: it needs each lead's profile text, and the name and website
checks find what a sync can change. Since PLAN-V27 the same name counts only in the same city
(choice 26), and a HubSpot company nobody has worked for `hubspot_quiet_months` is `quiet`
(choice 3), as when it is researched. Free: no Claude, no HubSpot call.

Since PLAN-V36 (T2-4) it runs by itself after each HubSpot sync the backend runs (the Sync button,
the schedule, start-up: `AppSpec.hubspot_synced`), so saved leads follow the setting in use, like
`hubspot_quiet_months` 0, after the next copy. In the background a person may be working on a
lead, so a save changes only the lead's HubSpot label, its HubSpot id and the card's HubSpot
section, in one UPDATE for each lead, which skips a lead sent or settled by hand meanwhile. It
leaves the lead's `updated_at` as it was: that is when a person last decided on it (`choose.py`).
It commits every `BATCH` leads. `lead-finder relabel` still runs it by hand.
"""

import logging
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import date
from typing import Any, Final

from sqlalchemy import cast, select, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.quiet import quiet_status
from apps.lead_finder.research import HubSpotOut
from apps.lead_finder.tables import Lead
from core.hubspot.matching import match_company
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)

BATCH: Final = 200  # leads saved in one commit
_CARD: Any = Lead.card  # `Mapped[dict]`, but here it is indexed like JSON
CONFIRMED: Any = _CARD[("hubspot", "confirmed_by")].as_string()  # who settled a maybe by hand


@dataclass(frozen=True)
class Relabelled:
    total: int  # leads looked at
    changed: int  # leads whose label changed
    moves: dict[tuple[str, str], int]  # (old label, new label) -> how many


async def relabel(session: AsyncSession, *, write: bool, today: date | None = None) -> Relabelled:
    """Matches every lead that wasn't sent against our HubSpot copy. Saves only with `write`."""
    settings = await effective_settings(session)
    day = today or date.today()
    leads = (
        await session.execute(
            select(
                Lead.id,
                Lead.company,
                Lead.domain,
                Lead.city,
                Lead.origin,
                Lead.hubspot_id,
                Lead.hubspot_status,
                CONFIRMED.label("confirmed_by"),
            )
            .where(Lead.status != "sent")
            .order_by(Lead.created_at)
        )
    ).all()
    moves: Counter[tuple[str, str]] = Counter()
    changed = 0
    for lead in leads:
        if lead.confirmed_by:
            continue  # a person settled its match on the card (PLAN-V27 T1-3)
        match = await match_company(
            session,
            lead.company,
            website=lead.domain,
            city=lead.city,
            hubspot_id=lead.hubspot_id if lead.origin == "hubspot" else None,
            fuzzy_min=settings.match_fuzzy_min,
            profile_min=settings.match_profile_min,
            name_needs_city=True,
        )
        quiet = await quiet_status(session, match, settings.hubspot_quiet_months, day)
        moves[(lead.hubspot_status, quiet.status)] += 1
        if quiet.status == lead.hubspot_status and match.hubspot_id == lead.hubspot_id:
            continue
        changed += 1
        if write:
            section = HubSpotOut(
                **{**asdict(match), "status": quiet.status}, last_activity=quiet.last_activity
            ).model_dump(mode="json")
            await session.execute(
                update(Lead)
                .where(Lead.id == lead.id, Lead.status != "sent", CONFIRMED.is_(None))
                .values(
                    card=_CARD.op("||")(cast({"hubspot": section}, JSONB)),
                    hubspot_status=quiet.status,
                    hubspot_id=match.hubspot_id,
                    updated_at=Lead.updated_at,  # a person's last decision, not this
                )
                .execution_options(synchronize_session=False)
            )
            if changed % BATCH == 0:
                await session.commit()
    if write:
        await session.commit()
    else:
        await session.rollback()
    return Relabelled(total=len(leads), changed=changed, moves=dict(moves))


async def relabel_after_sync(session: AsyncSession) -> None:
    """The Lead Finder's `AppSpec.hubspot_synced` (PLAN-V36 T2-4): saves the new labels, and logs
    how many changed (counts only, never a name)."""
    result = await relabel(session, write=True)
    log.info("leads_relabelled", extra={"total": result.total, "changed": result.changed})


def describe(result: Relabelled, *, written: bool) -> str:
    lines = [
        f"{result.total} leads looked at; {result.changed} get a new HubSpot label.",
        "Old label -> new label: count",
    ]
    for (old, new), count in sorted(result.moves.items(), key=lambda item: -item[1]):
        lines.append(f"  {old} -> {new}: {count}")
    if written:
        lines.append(
            "Saved. Results and scores are unchanged; a lead with an open deal is not suggested."
        )
    else:
        lines.append("Nothing saved (a dry run). Add --yes to save the new labels.")
    return "\n".join(lines)
