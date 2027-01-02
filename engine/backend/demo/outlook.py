"""The demo's Outlook: "Connect Outlook calendar" never leaves the site (PLAN-V39 T4-3).

On live, the button sends the browser to Microsoft's sign-in page, and Microsoft sends it back
to the app's own return address with a code. The demo has no Microsoft: its Calendar talks to a
made-up one, in this process. A browser sent to Microsoft's real page would leave the demo for a
sign-in that can't work.

So the demo's Microsoft client is the real one (`HttpMicrosoft`, answered by the made-up
Microsoft, as the fake backend's is) with one change. The address it gives for the sign-in is
the app's own return address, with the code and the state Microsoft would have sent back: the
made-up Microsoft "signs the person in" at once. The rest is the app's own code: the browser
goes to the return address, the state and the browser's short-lived cookie are checked, the code
is exchanged, the tokens are saved locked, and the browser lands on the Calendar tab, connected.

**What a person gets.** The one made-up Outlook account, with its made-up fortnight: the same
one the demo's Platform admin is connected to by the samples. Everyone who connects shares it,
so a meeting one person books shows in the others' week too, until the next reset. The account can
make Teams meetings (PLAN-V41 T2-8): one booked or moved online gets a made-up link, which opens no
real meeting.

**Its tokens** are one shared made-up pair, the samples' own. A new made-up Microsoft (after a
restart or a reset) knows that pair, so a calendar connected before still works.

**Disconnect** is the app's own: it deletes the person's saved tokens. Connect then works again.
"""

from datetime import date
from typing import Any
from urllib.parse import urlencode

import httpx2

from apps.calendar.connect import Outlook
from apps.calendar.links import RETURN_PATH
from apps.calendar.microsoft import HttpMicrosoft
from tests.calendar.microsoft_fake import CLIENT_ID, CLIENT_SECRET, TENANT, FakeMicrosoft


async def _no_wait(seconds: float) -> None:
    """The made-up Microsoft answers at once: there is nothing to wait for between tries."""
    return None


class OnSiteMicrosoft(HttpMicrosoft):
    """The real Microsoft client, answered by the made-up Microsoft, whose sign-in page is
    skipped: the address to send the browser to is this site's own return address."""

    def __init__(self, microsoft: FakeMicrosoft) -> None:
        super().__init__(
            tenant=TENANT,
            client_id=CLIENT_ID,
            client_secret=CLIENT_SECRET,
            transport=httpx2.MockTransport(microsoft.handle),
            pause=_no_wait,
        )
        self._microsoft = microsoft

    def __repr__(self) -> str:
        return "OnSiteMicrosoft()"

    def sign_in_address(self, *, state: str, challenge: str, redirect: str) -> str:
        """Where the browser goes to connect: a path on this site, never Microsoft's page. The
        made-up Microsoft reads the address the real client would have sent the person to,
        checks it, and gives the code and the state it would have sent back."""
        asked = super().sign_in_address(state=state, challenge=challenge, redirect=redirect)
        code, back = self._microsoft.sign_in(asked)
        return f"{RETURN_PATH}?{urlencode({'code': code, 'state': back})}"


def made_up_microsoft(today: date) -> FakeMicrosoft:
    """The fake backend's made-up Microsoft and its fortnight, giving the one shared pair of
    tokens the samples' connection holds."""
    from tests.e2e.samples import DEMO_ACCESS, DEMO_REFRESH
    from tests.e2e.serve import fake_microsoft

    microsoft: FakeMicrosoft = fake_microsoft(today)
    microsoft.shared_tokens = (DEMO_ACCESS, DEMO_REFRESH)
    return microsoft


def wire(app: Any, today: date) -> None:
    """Puts the demo's Outlook on the app, in place of the fake backend's. Calling it again
    gives the app a new one, with its week counted from `today`."""
    app.state.outlook = Outlook(OnSiteMicrosoft(made_up_microsoft(today)))
