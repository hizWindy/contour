"""Finance's AI work, for the top bar's "AI working" sign (PLAN-V35 T3-3; PLAN-V31 T2-4).

One kind: the code suggestions the person asked Claude for (by loading a statement, or with
"Suggest codes"), running now or ended in the last 10 minutes. The subject is the statement's
name, like "November 2026 card statement": never a card line's words. It opens Card coding on
that month. Only for someone with the "Code the card statement" tick.

A run that only used code's own rule (AI off, or nothing left to ask) isn't AI work and isn't
listed. A run a restart left behind shows as failed, with the words its page shows. Read only.
"""

from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import coding, links
from apps.finance.statements import STUCK_NOTE
from apps.finance.tables import CardStatement
from core.ai_work import MOST, AiWorkPart, WorkAsk, WorkItem, whose

CARD_TICK = "finance.card_coding"


async def card_coding(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's own runs of suggestions (see the module text). With `ask.others`, everyone
    else's (PLAN-V36 T5-1)."""
    found = await session.scalars(
        select(CardStatement)
        .where(
            whose(CardStatement.suggest_by, ask),
            CardStatement.suggest_started_at.is_not(None),
            or_(
                CardStatement.suggest_status == "running",
                CardStatement.suggest_finished_at >= ask.since,
            ),
        )
        .order_by(CardStatement.suggest_started_at.desc())
        .limit(MOST)
    )
    runner = coding.runner_of(ask.app)
    items: list[WorkItem] = []
    for statement in found:
        started = statement.suggest_started_at
        if started is None:
            continue
        link = links.card_list(statement.month)
        if statement.suggest_status == "running":
            if coding.is_stuck(statement, runner, ask.now):
                stopped = started + timedelta(seconds=coding.STUCK_SECONDS)
                if stopped >= ask.since:
                    items.append(
                        WorkItem(
                            kind="card_coding",
                            id=statement.id,
                            subject=statement.label,
                            status="failed",
                            started_at=started,
                            link=link,
                            finished_at=stopped,
                            error=STUCK_NOTE,
                            by=statement.suggest_by,
                        )
                    )
                continue
            items.append(
                WorkItem(
                    kind="card_coding",
                    id=statement.id,
                    subject=statement.label,
                    status="running",
                    started_at=started,
                    link=link,
                    by=statement.suggest_by,
                )
            )
            continue
        failed = statement.suggest_status == "failed"
        if not failed and statement.suggest_cost_usd <= 0:
            continue  # Claude wasn't asked: code's own rule only
        items.append(
            WorkItem(
                kind="card_coding",
                id=statement.id,
                subject=statement.label,
                status="failed" if failed else "ready",
                started_at=started,
                link=link,
                finished_at=statement.suggest_finished_at,
                error=statement.suggest_note if failed else None,
                by=statement.suggest_by,
            )
        )
    return items


AI_WORK: tuple[AiWorkPart, ...] = (AiWorkPart("card_coding", (CARD_TICK,), card_coding),)
