"""Calendar's tables in Admin's Data tab (PLAN-V26 choice 16, PLAN-V35 T6-1).

Only the columns listed here are ever shown. The connection's tokens and the columns of a
sign-in on its way (the state, the browser's mark and the verifier) are not listed, so they
never reach the screen. The Microsoft address is always masked. A booking's online link isn't
listed either (PLAN-V41 T2-1): only its own person joins with it.
"""

from typing import Final

from core.data.spec import DataColumn, DataTable

C = DataColumn
GROUP = "Calendar"

DATA_TABLES: Final = (
    DataTable(
        "calendar.connections",
        "Outlook connections",
        GROUP,
        (
            C("connected_at", "Connected"),
            C("user_id", "Person (id)"),
            C("status", "Status"),
            C("email", "Microsoft address", mask="email"),
            C("time_zone", "Time zone"),
            C("expires_at", "Sign-in renews by"),
            C("teams_ok", "Can make Teams meetings"),
            C("teams_checked_at", "Teams asked"),
            C("last_error", "Last error"),
            C("last_error_at", "When it went wrong"),
            C("updated_at", "Changed"),
        ),
        search=("status", "time_zone"),
        newest="updated_at",
        note="A person disconnects from the profile menu. An admin disconnects on People.",
    ),
    DataTable(
        "calendar.bookings",
        "Booked meetings",
        GROUP,
        (
            C("starts_at", "Starts"),
            C("ends_at", "Ends"),
            C("title", "Title"),
            C("company_name", "Company"),
            C("contact_name", "Person"),
            C("status", "Status"),
            C("place_kind", "Where"),
            C("place", "Place"),
            C("online_with", "Online with"),
            C("about", "What it's about"),
            C("about_in_invite", "Added to the invite"),
            C("source", "Booked from"),
            C("hubspot_state", "In HubSpot"),
            C("hubspot_meeting_id", "HubSpot meeting (id)"),
            C("follow_up", "Follow-up"),
            C("user_id", "Booked by (id)"),
            C("error", "Error"),
            C("created_at", "Booked"),
        ),
        search=("title", "company_name", "contact_name", "status"),
        newest="starts_at",
    ),
)
