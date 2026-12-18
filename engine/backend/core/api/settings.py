"""Settings endpoints: read them, change some, put one back to its default.

These are the settings a person may change (caps, concurrency, models, thresholds, and who gets
the run email). The hard ceilings, the daily limit, the HubSpot approval switch and the OK for the
browser's speech service come from engine/.env and show as read-only rows. The rules and the checks
are in `core.prefs.service`. "Send a test" of the run email (PLAN-V37 T4-1) is in
`core.prefs.email_test`.
"""

from typing import Annotated

from fastapi import APIRouter, Path, Request

from core import ai_tasks, demo
from core.api.deps import SessionDep
from core.api.errors import ProblemDetails
from core.api.models import SafeText
from core.api.signin import PlatformAdminDep
from core.config import get_settings
from core.prefs import email_test, service
from core.prefs.schemas import RunEmailTestOut, SettingsOut, SettingsPatch

router = APIRouter(prefix="/settings", tags=["settings"])
# What both routes say about the mic's browser speech service (PLAN-V18 M1).
BROWSER_SPEECH = (
    "The browser's own speech service (`voice_tool` `browser_service`) sends the voice to Google "
    "or Microsoft, so it waits for Levi's OK, set only on the server (`browser_speech_ok`, a "
    "read-only row). Until then"
)


async def remember_demo_switches(request: Request, session: SessionDep) -> None:
    """On the demo site, after a change: the app takes up which projects show now, so the very
    next request sees it (PLAN-V39 choice 11). Nothing on live."""
    if get_settings().demo_mode:
        demo.remember_hidden(request.app, await service.effective_settings(session))


@router.get(
    "",
    response_model=SettingsOut,
    summary="All settings, with their limits and current values",
    description=(
        "Every setting a person may change, then the ones set only on the server, as read-only "
        f"rows (`editable` false). {BROWSER_SPEECH}, `voice_tool` doesn't list it in `choices`, "
        "and a saved or server value of it shows as `browser_model` (a free model on the device). "
        "On the demo site only (PLAN-V39 choice 10), the settings a person may change end with "
        "its switches, one yes-or-no for each project in the menu, in the menu's order: "
        "`demo_show_dashboards` (Reporting), `demo_show_companies` (with Research and Deals), "
        "`demo_show_assistant`, `demo_show_strategy_meeting`, `demo_show_calendar`, "
        "`demo_show_lead_finder`, `demo_show_ops` and `demo_show_finance`. Each one's `label` is "
        "the project's name in the menu. On live they are not here, and a change to one is "
        "refused as any unknown name is."
    ),
)
async def read_settings(session: SessionDep, admin: PlatformAdminDep) -> SettingsOut:
    return await service.get_settings_out(session)


@router.patch(
    "",
    response_model=SettingsOut,
    summary="Change some settings",
    description=(
        "Only the settings in `values` change. A value outside its limits is a 422 whose error "
        "field is `body.values.<key>` (like `body.values.run_cap_usd`, the same style as every "
        "other 422), and then nothing changes. Send a decimal setting (money and shares) as a "
        'string like "15.00", and an int setting as a number. A change applies to the next '
        "run and the next request. A run in progress keeps the caps it started with. "
        f"{BROWSER_SPEECH}, `voice_tool` `browser_service` is a 422 `browser_speech_off` (with "
        "`body.values.voice_tool`), and nothing changes. A change that would leave one of "
        "Admin's AI tasks on Claude Sonnet 5.5 with Think first off at extra high or max effort "
        "is a 422 naming the settings it changed (PLAN-V31)."
    ),
)
async def update_settings(
    body: SettingsPatch, request: Request, session: SessionDep, admin: PlatformAdminDep
) -> SettingsOut:
    check = ai_tasks.settings_check(request.app.state.apps)
    saved = await service.patch_settings(session, body.values, check=check)
    await remember_demo_switches(request, session)
    return saved


@router.delete(
    "/{key}",
    response_model=SettingsOut,
    summary="Put one setting back to its default",
    description=(
        "Removes the setting's override, so it goes back to its default. A default that would "
        "leave one of Admin's AI tasks on Claude Sonnet 5.5 with Think first off at extra high or "
        "max effort is a 422, as a change is, and nothing changes (PLAN-V31)."
    ),
)
async def reset_setting_to_default(
    key: Annotated[SafeText, Path(max_length=64, examples=["run_cap_usd"])],
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
) -> SettingsOut:
    check = ai_tasks.settings_check(request.app.state.apps)
    saved = await service.reset_setting(session, key, check=check)
    await remember_demo_switches(request, session)
    return saved


@router.post(
    "/run-email/test",
    response_model=RunEmailTestOut,
    summary="Send a test of the run email to the saved list",
    description=(
        "Sends a short test email now to the list in use (`lead_finder_notify_emails`: the one "
        "saved on this page, else the server's), never to addresses in the request, so the "
        "Platform admin knows it arrives (PLAN-V37 choice 23). Platform admin only. At most once "
        "a minute for the whole backend: sooner is a 429 `run_email_test_too_soon` with "
        "`Retry-After`. An empty list is a 409 `run_email_list_empty`, and email not set up on "
        "the server a 409 `email_not_set_up`; nothing is sent. An email the email service "
        "didn't take is a 502 `email_failed` with its plain words. The log names each address "
        "by its domain only. `logged_only` is true where the server writes emails to its log "
        "instead of sending them (the laptop)."
    ),
    responses={
        409: {
            "model": ProblemDetails,
            "description": "`run_email_list_empty` or `email_not_set_up`. Nothing was sent.",
        },
        429: {
            "model": ProblemDetails,
            "description": "`run_email_test_too_soon`: a test went less than a minute ago.",
        },
        502: {
            "model": ProblemDetails,
            "description": "`email_failed`: the email service didn't take the email.",
        },
    },
)
async def send_run_email_test(
    request: Request, session: SessionDep, admin: PlatformAdminDep
) -> RunEmailTestOut:
    return await email_test.send_test(session, request.app, admin)
