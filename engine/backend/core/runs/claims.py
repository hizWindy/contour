"""Company claims (PLAN-V36 T1-2, choice 2): which run is researching which company right now.

Before a run researches a company, it claims it by a key its project chooses: the Lead Finder uses
the company's domain and the run's city, or its name and city when there is no domain. While one
run holds a claim, a second run that picks the same company doesn't research it again: it waits
for the claim to end, then uses the lead the first run made. Example: two Find new leads runs both
pick Northwind; the first researches it, and the second lists the first one's lead, for free.

- **A claim ends** when its research ends, fails or stops (a cancel, the backend stopping), in a
  `finally`, so a claim is never left behind. It says which lead it made, or none.
- **When the first research made no lead** (it failed or stopped), a run that waited tries to
  claim the company again, and researches it itself, as it would have without claims.
- **One run, one claim a company:** a run that already holds a key doesn't wait for itself.
- **In memory only.** One backend runs every run (it holds the run engine's lock), so the claims
  live in the run manager, with no table. A restart starts with none, which is right: no research
  survives a restart.
- **The wait has a limit**, the project's choice (the Lead Finder's is `claim_wait_seconds`):
  after it, the waiting run researches the company itself, so a stuck research never holds up
  another run.
- **The wait is safe to cancel.** It waits on an `asyncio.Event`, so a run that is stopped while
  it waits stops at once, and the claim it waited for is untouched.
"""

import asyncio
import uuid
from dataclasses import dataclass, field


@dataclass(eq=False)
class Claim:
    """One run's mark on one company while it researches it."""

    key: str
    run_id: uuid.UUID
    lead_id: uuid.UUID | None = None  # the lead the research made; None until it ends, or none
    _ended: asyncio.Event = field(default_factory=asyncio.Event, repr=False)

    @property
    def over(self) -> bool:
        return self._ended.is_set()

    async def ended(self) -> uuid.UUID | None:
        """Waits for the research to end. Returns the lead it made, or None (it failed or
        stopped)."""
        await self._ended.wait()
        return self.lead_id

    def close(self, lead_id: uuid.UUID | None) -> None:
        """Marks it ended with this lead, once. `CompanyClaims.end` calls it."""
        if not self.over:
            self.lead_id = lead_id
            self._ended.set()


class CompanyClaims:
    """The claims of every run in this process. The run manager keeps one."""

    def __init__(self) -> None:
        self._held: dict[str, Claim] = {}

    def take(self, key: str, run_id: uuid.UUID) -> tuple[Claim, bool]:
        """Claims the company for this run: `(claim, True)`. When another run holds it already:
        `(that run's claim, False)`, to wait for. When this run holds it already: `(that claim,
        False)` too, and the caller researches as it would without claims (`claim.run_id` says
        so). No await, so two runs can't both take one company."""
        held = self._held.get(key)
        if held is not None:
            return held, False
        claim = Claim(key, run_id)
        self._held[key] = claim
        return claim, True

    def end(self, claim: Claim, lead_id: uuid.UUID | None) -> None:
        """Ends a claim this run took, with the lead its research made (None: it made none). Safe
        to call twice: only the first counts."""
        if self._held.get(claim.key) is claim:
            del self._held[claim.key]
        claim.close(lead_id)

    def holder(self, key: str) -> uuid.UUID | None:
        """The run that holds this company now, or None."""
        held = self._held.get(key)
        return held.run_id if held is not None else None

    def __len__(self) -> int:
        return len(self._held)
