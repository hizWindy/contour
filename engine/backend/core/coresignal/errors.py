"""What can go wrong with Core Signal, in plain words (PLAN-V29 T2-3, PLAN-V30 T2-1).

Every error's `title` and `detail` are our own words, safe to show to a person: never Core
Signal's answer, which isn't ours and could hold anything. `status` is Core Signal's HTTP status
when it answered, so Admin's Health row can say what it means (PLAN-V30 choice 11).
"""


class CoreSignalError(Exception):
    """Core Signal couldn't answer. `title` and `detail` are safe to show to a person.

    `maybe_charged` (PLAN-V30 review): the request reached Core Signal and failed in a way that
    may still have been charged (a 5xx, a timeout, or a connection lost after it was sent). Its
    credits stay counted, in the month's budget and in a run's meter, until T1-4 shows what Core
    Signal really charges."""

    def __init__(
        self,
        title: str,
        detail: str,
        *,
        status: int | None = None,
        maybe_charged: bool = False,
    ) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail
        self.status = status
        self.maybe_charged = maybe_charged


class CoreSignalUnavailable(CoreSignalError):
    """No connection, or a refused key or plan. Trying again won't help until someone fixes it.
    Nothing was charged, unless the connection was lost after the request was sent
    (`maybe_charged`)."""


class CoreSignalOutOfCredits(CoreSignalError):
    """The plan's credits are used up (HTTP 402). Nothing was charged."""


class CoreSignalTimeout(CoreSignalError):
    """No answer in time. It may still have been charged, so it is never asked again."""

    def __init__(self, title: str, detail: str, *, status: int | None = None) -> None:
        super().__init__(title, detail, status=status, maybe_charged=True)


class CoreSignalMonthSpent(CoreSignalError):
    """Our own monthly budget (`coresignal_monthly_credits`, PLAN-V30 choice 12) has no room for
    this paid call, so it wasn't sent. Nothing was charged."""
