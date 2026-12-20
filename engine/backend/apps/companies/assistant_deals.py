""" "What's next on the Northwind deal?" (PLAN-V29 T5-6, choice 38): the Assistant's `open_deal`,
typed or said. It opens the deal on the Deals tab. Free: it reads our copy, and needs no Claude
request when the words are plainly that (`assistant_form.deal_shortcut`).

- **Which deals:** active ones only (HubSpot doesn't mark the stage closed, choice 30), as the
  Deals tab lists them. They are found by their company, the way the command step finds
  companies (`find_company`: the company on screen, the last turn's, the learned names, then our
  copy), or by the deal's own name holding the words. HubSpot's own search isn't asked: a company
  only it has has no deals in our copy yet.
- **The company first:** when the words find a company and it has active deals, only its deals
  count. Else every deal whose company or name the words match.
- **One deal:** it opens (`found`): sure, or likely when the company was only a likely match.
- **Several:** the card asks which (`choices`, as the Deals tab orders them, red first, at most 5).
- **None:** the card says so, in plain words.
- **Who:** the Deals tick (`assistant_card.not_open`), and whose deals a person may see is the
  Deals tab's own check (`visibility.may_see_deal`, L10).

No name of a deal, a company or a person goes to a log line here.
"""

from dataclasses import replace
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_find import Context, find_company, heard, on_screen
from apps.companies.assistant_form import CommandAnswer
from apps.companies.assistant_schemas import (
    AssistantAction,
    AssistantCommand,
    AssistantCompany,
    AssistantDeal,
    AssistantDealHit,
    Level,
    TodayCompany,
)
from apps.companies.deals import service as deals_service
from apps.companies.deals import store as deals_store
from apps.companies.deals import visibility
from apps.companies.deals.service import Rated
from apps.companies.deals.visibility import DealAccess

CHOICES_MAX: Final = 5

# The words (PLAN-V15 "Words for errors": what happened, then what to do)
NO_NAME: Final = "Say the deal's company or its name, like \"What's next on the Northwind deal?\""


def no_deal_of(company: str) -> str:
    return f"{company} has no active deal on the Deals tab."


def no_deal_named(words: str) -> str:
    return f'No active deal matches "{words}". Say its company or its name again.'


def several_deals(count: int, of: str | None) -> str:
    return (
        f"{of} has {count} active deals. Pick one."
        if of is not None
        else f"{count} active deals match. Pick one."
    )


def deal_words(text: str) -> str:
    """The name as heard, without "the" before it or "deal" after it ("the Northwind deal")."""
    words = heard(text)
    for article in ("the ", "my ", "our "):
        if words.casefold().startswith(article):
            words = words[len(article) :]
            break
    if words.casefold().endswith(" deal") or words.casefold() == "deal":
        words = words[: -len("deal")]
    return words.strip(" ,:;-")


def hit_of(item: Rated) -> AssistantDealHit:
    row = item.row
    return AssistantDealHit(
        id=row.deal_id,
        name=row.name,
        company=TodayCompany(key=row.company_key, name=row.company_name),
        stage=row.stage,
        rating=row.rating,
        top_flag=row.top_flag.words if row.top_flag is not None else None,
        owner=row.owner,
    )


def deal_card(
    read_back: str,
    deal: AssistantDeal,
    *,
    company: AssistantCompany | None = None,
    unsure: str | None = None,
) -> AssistantCommand:
    """The command for `open_deal`: the deal (or the choices) in `deal`."""
    action: AssistantAction = "open_deal"
    return AssistantCommand(
        action=action,
        read_back=read_back,
        company=company,
        person=None,
        meeting=None,
        note_text=None,
        task=None,
        email=None,
        open=None,
        change=None,
        unsure=unsure,
        deal=deal,
    )


async def open_deal_command(
    session: AsyncSession, answer: CommandAnswer, ctx: Context
) -> AssistantCommand:
    """'What's next on the Northwind deal?', settled from our copy (see the module text)."""
    words = deal_words(answer.company)
    screen = await on_screen(session, ctx)
    if not words and screen.company is None:
        empty = AssistantDeal(heard="", found=None, choices=[], level="unsure")
        return deal_card("Open a deal.", empty, unsure=NO_NAME)
    # Our copy only: a company HubSpot's search finds has no deals in our copy yet
    company, line = await find_company(session, words, screen.company, replace(ctx, app=None))
    named = company.found
    keys = [named.key] if named is not None else [choice.key for choice in company.choices]
    access = DealAccess.of(ctx.auth)
    records = [
        record
        for record in await deals_store.active_matching(
            session, company_keys=keys, words=words, now=ctx.now
        )
        if visibility.may_see_deal(access, record.deal.owner_id)
    ]
    if named is not None:  # the company's own deals, when it has any
        own = [record for record in records if record.deal.hubspot_company_id == named.key]
        records = own or records
    hits = [
        hit_of(item)
        for item in await deals_service.in_order(records, settings=ctx.settings, now=ctx.now)
    ]
    shown = company if named is not None or company.choices else None
    if len(hits) == 1:
        level: Level = "likely" if company.level == "likely" else "sure"
        deal = AssistantDeal(heard=words, found=hits[0], choices=[], level=level)
        why = line if level == "likely" else None
        return deal_card(f"Open {hits[0].name}.", deal, company=shown, unsure=why)
    if hits:
        of = (
            named.name
            if named is not None and all(hit.company.key == named.key for hit in hits)
            else None
        )
        deal = AssistantDeal(heard=words, found=None, choices=hits[:CHOICES_MAX], level="unsure")
        which = f"Which {of or words} deal?" if (of or words) else "Which deal?"
        return deal_card(which, deal, company=shown, unsure=several_deals(len(hits), of))
    nothing = AssistantDeal(heard=words, found=None, choices=[], level="unsure")
    if named is not None:
        return deal_card("Open a deal.", nothing, company=shown, unsure=no_deal_of(named.name))
    return deal_card("Open a deal.", nothing, company=shown, unsure=line or no_deal_named(words))
