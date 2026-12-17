"""Export to Excel (PLAN-V38 T2-5, choice 17): the key projects list as a CSV file in the sheet's
14 columns (TBC at Al-khair's look), section by section in the page's order, each section closed
by its total.

- **Every cell goes through `core/csv_safe.py`:** a cell that starts with `=`, `+`, `-` or `@` is
  written as plain text (PLAN-V35's rule), so a name typed on purpose can't run in a spreadsheet.
- **Money is in dollars,** exact, like 2100000.00. A row with no value has an empty cell and adds
  nothing to its section's total, which is the sum of the section's rows, as on the page.
- **It carries client names,** so only a person with a tick may make it, it downloads, and it is
  never kept by a browser or emailed. It is the whole list: the page's filters are the website's.
"""

from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Final

from apps.strategy_meeting.schemas import StrategyProjectOut, StrategyProjectsOut
from core.csv_safe import Cell, csv_bytes

MEDIA_TYPE: Final = "text/csv; charset=utf-8"
HEADER: Final[tuple[str, ...]] = (
    "Section",
    "Company",
    "Project",
    "Location",
    "Value (A$)",
    "Strategy by",
    "Contract by",
    "Rating",
    "Status update",
    "Next action",
    "Action due",
    "Action owner",
    "BD rep",
    "CR rep",
)


def dollars(cents: int | None) -> Decimal | None:
    """Whole cents as exact dollars, like 2100000.00."""
    return (Decimal(cents) / 100).quantize(Decimal("0.01")) if cents is not None else None


def _row(section: str, project: StrategyProjectOut) -> tuple[Cell, ...]:
    action = project.next_action
    return (
        section,
        project.company_name,
        project.deal_name,
        project.location,
        dollars(project.amount_cents),
        project.strategy_on,
        project.close_on,
        project.rating,
        project.status,
        action.what if action is not None else None,
        action.due_on if action is not None else None,
        action.owner.name if action is not None and action.owner is not None else None,
        project.bd_rep.name if project.bd_rep is not None else None,
        project.cr_rep.name if project.cr_rep is not None else None,
    )


def rows(page: StrategyProjectsOut) -> list[Sequence[Cell]]:
    """The header, then each section's rows and its total."""
    found: list[Sequence[Cell]] = [HEADER]
    blanks: tuple[Cell, ...] = (None,) * (len(HEADER) - 5)
    for group in page.groups:
        for section in group.sections:
            found += [_row(section.name, project) for project in section.projects]
            found.append(
                (f"{section.name}: total", None, None, None, dollars(section.total_cents), *blanks)
            )
    return found


def file_name(today: date) -> str:
    return f"key-projects-{today.isoformat()}.csv"


def content(page: StrategyProjectsOut) -> bytes:
    """The file's bytes: UTF-8 with a byte order mark, for Excel."""
    return csv_bytes(rows(page))


def headers(today: date) -> dict[str, str]:
    """A download, never kept by a browser or a proxy, and never read as another type."""
    return {
        "Content-Disposition": f'attachment; filename="{file_name(today)}"',
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
    }
