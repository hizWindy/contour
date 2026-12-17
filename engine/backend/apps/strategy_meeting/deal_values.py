"""A key project's fields as Status updates shows them (PLAN-V38 choices 5 and 20): from Contour
HQ's copy of HubSpot when the field map names a HubSpot field, Contour HQ's own otherwise. The
drafts and the page read them from here, so they always agree. Pure: the caller gives the rows.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from apps.strategy_meeting import fields
from apps.strategy_meeting.tables import CENTS_MAX, Project, Update
from core.config import Settings
from core.hubspot.models import HubSpotDeal

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def short_day(day: date) -> str:
    """A day as a card says it: "12 Dec"."""
    return f"{day.day} {MONTHS[day.month - 1]}"


def day_of(text: str | None) -> date | None:
    """A day from the copy's text ("2027-06-30", or a moment in ISO form). None when it isn't."""
    if not text:
        return None
    try:
        return date.fromisoformat(text.strip()[:10])
    except ValueError:
        return None


def cents_of(amount: Decimal | None) -> int | None:
    """Dollars as whole cents. None when there is no amount, or it is past what a project holds."""
    if amount is None:
        return None
    cents = int((amount * 100).to_integral_value(rounding=ROUND_HALF_UP))
    return cents if 0 <= cents <= CENTS_MAX else None


def saved_since_copy(deal: HubSpotDeal | None, last: Update | None) -> bool:
    """Whether the last saved update is newer than the copy's deal: saved after HubSpot last
    changed the deal, as far as the copy knows. Then it is what HubSpot holds, until the next
    copy brings HubSpot's own value back."""
    if last is None or last.saved_at is None:
        return False
    if deal is None or deal.hubspot_updated_at is None:
        return True
    return last.saved_at > deal.hubspot_updated_at


def status_now(settings: Settings, deal: HubSpotDeal | None, last: Update | None) -> str | None:
    """The status update as it stands: HubSpot's field when it is mapped and the copy has it,
    else the one saved last in Contour HQ. One saved since the copy wins, so a save shows at
    once."""
    saved = last.saved_text if last is not None else None
    spot = fields.place(settings, "status")
    if spot.hubspot is not None and deal is not None:
        found = fields.copy_value(deal, spot.hubspot)
        if found and not (saved and saved_since_copy(deal, last)):
            return found
    return saved


def next_action_now(
    settings: Settings, deal: HubSpotDeal | None, last: Update | None
) -> str | None:
    """The next action's words as they stand: HubSpot's field when it is mapped and the copy has
    it, else the one saved last (and one saved since the copy wins)."""
    saved = last.saved_next_action if last is not None else None
    spot = fields.place(settings, "next_action")
    if spot.hubspot is not None and deal is not None:
        found = fields.copy_value(deal, spot.hubspot)
        if found and not (saved and saved_since_copy(deal, last)):
            return found
    return saved


def strategy_on(settings: Settings, project: Project, deal: HubSpotDeal | None) -> date | None:
    """The strategy date ("Strategy by")."""
    kept = project.strategy_on.isoformat() if project.strategy_on is not None else None
    return day_of(fields.value(settings, "strategy_date", deal, kept))


def strategy_empty(settings: Settings, project: Project, deal: HubSpotDeal | None) -> bool:
    """Whether the strategy date is known to be empty, so AI may suggest one. A mapped field the
    copy doesn't read yet isn't known."""
    spot = fields.place(settings, "strategy_date")
    if spot.hubspot is None:
        return project.strategy_on is None
    return (
        deal is not None
        and fields.copied(spot.hubspot)
        and fields.copy_value(deal, spot.hubspot) is None
    )


def rating(settings: Settings, project: Project, deal: HubSpotDeal | None) -> int | None:
    """The rating, 1 to 5. A value that isn't one is shown as none."""
    kept = str(project.rating) if project.rating is not None else None
    text = fields.value(settings, "rating", deal, kept)
    if text is None:
        return None
    try:
        found = int(Decimal(text.strip()))
    except (ArithmeticError, ValueError):
        return None
    return found if 1 <= found <= 5 else None
