"""Meetings' and the minutes' routes (PLAN-V38 Part 4, lane M): Start, the steps, the notes, End,
the minutes, sending and the transcript, under /api/v1/strategy-meeting/meetings.

- Reading (the meeting's screen, the minutes, the list) takes either Strategy meeting tick: a
  person with the Join tick watches the shared screen. Everything else takes the Run tick, and
  a Viewer with it changes nothing (403 `viewer_read_only`).
- One meeting is open at a time: a second Start answers 409 `meeting_open` with its id, so a
  second chair's browser opens the same meeting.
- Nothing goes to HubSpot or to anyone's inbox until the chair checks the minutes and sends.

A route checks the request and calls a service (`meeting.py`, `notes.py`, `agreements.py`,
`minutes.py`, `send.py`, `transcript.py`).
"""

import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, File, Form, Path, Request, UploadFile

from apps.strategy_meeting import agreements, minutes, notes, send, total_after, transcript
from apps.strategy_meeting import meeting as meetings
from apps.strategy_meeting.api import READ, RUN_WRITE, runs
from apps.strategy_meeting.meeting_context import Ask, get_meeting
from apps.strategy_meeting.meeting_store import open_meeting
from apps.strategy_meeting.schemas import (
    StrategyActionIn,
    StrategyCameIn,
    StrategyChangeIn,
    StrategyEmailPreviewOut,
    StrategyFindingAddIn,
    StrategyKeysIn,
    StrategyMeetingCurrentOut,
    StrategyMeetingListOut,
    StrategyMeetingOut,
    StrategyMinutesOut,
    StrategyNoteAddIn,
    StrategyNoteIn,
    StrategyNoteOut,
    StrategySendIn,
    StrategySendOut,
    StrategyStepIn,
    StrategySummaryIn,
    StrategyTranscriptSource,
)
from core.api.access import SignedInDep
from core.api.deps import SessionDep, SettingsDep
from core.api.models import SafeText
from core.api.signin import NowDep
from core.api.uploads import FORM_ROOM, capped, read_capped

router = APIRouter()
# Upload a transcript: the whole request is capped before it is read in.
uploads = APIRouter(route_class=capped(transcript.FILE_MAX + FORM_ROOM, transcript.too_big))

MEETINGS: Final = "/meetings"
ONE: Final = "/meetings/{meeting_id}"

MeetingId = Annotated[uuid.UUID, Path(description="The meeting")]
NoteId = Annotated[uuid.UUID, Path(description="A note said or typed in the meeting")]
ActionId = Annotated[uuid.UUID, Path(description="An action the meeting agreed")]
ChangeId = Annotated[uuid.UUID, Path(description="A change the meeting agreed")]
PersonId = Annotated[uuid.UUID, Path(description="A person the minutes email")]
FindingId = Annotated[uuid.UUID, Path(description="Something AI found in the transcript")]

NOT_FOUND: Final = "404 `meeting_not_found`."
RUN_ONLY: Final = (
    " 403 `feature_not_allowed` without the Run tick, 403 `viewer_read_only` for a Viewer."
)
READ_ONLY: Final = " 403 `feature_not_allowed` without either Strategy meeting tick."


async def ask_of(
    request: Request, db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> Ask:
    """One request's context: its session, the settings in use, the time and who asks."""
    return Ask(
        session=db,
        settings=settings,
        now=now,
        user_id=auth.user.id if auth is not None else None,
        runs=runs(auth),
        app=request.app,
    )


AskDep = Annotated[Ask, Depends(ask_of)]


async def _meeting(ask: Ask, meeting_id: uuid.UUID) -> StrategyMeetingOut:
    return await meetings.meeting_out(ask, await get_meeting(ask, meeting_id))


async def _minutes(ask: Ask, meeting_id: uuid.UUID) -> StrategyMinutesOut:
    return await minutes.minutes_out(ask, await get_meeting(ask, meeting_id))


# --- Meetings ----------------------------------------------------------------------------------


@router.post(
    MEETINGS,
    response_model=StrategyMeetingOut,
    status_code=201,
    summary="Start meeting",
    description=(
        "Starts the meeting: the list is copied as it stands, in the meeting's order (Last "
        "meeting's actions, then Talk about these first, then each section). Who came starts "
        "as the chair and the projects' reps. 409 `meeting_open`, with `meeting_id`, while "
        "another meeting is open: open that one." + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def start_strategy_meeting(ask: AskDep) -> StrategyMeetingOut:
    return await meetings.meeting_out(ask, await meetings.start(ask))


@router.get(
    MEETINGS,
    response_model=StrategyMeetingListOut,
    summary="The meetings",
    description=(
        "The latest 26 meetings, newest first, each folded: who came, the projects discussed, "
        "the actions and how many were done on time, BD this quarter and the summary's first "
        "points. `words` counts the ones before the latest." + READ_ONLY
    ),
    dependencies=[READ],
)
async def strategy_meetings(ask: AskDep) -> StrategyMeetingListOut:
    return await minutes.meetings_list(ask)


@router.get(
    f"{MEETINGS}/current",
    response_model=StrategyMeetingCurrentOut,
    summary="The open meeting",
    description=(
        "The meeting that is open now, as its screen shows it, or null. Every browser that "
        "opens the meeting's screen reads the same one." + READ_ONLY
    ),
    dependencies=[READ],
)
async def current_strategy_meeting(ask: AskDep) -> StrategyMeetingCurrentOut:
    found = await open_meeting(ask.session)
    out = await meetings.meeting_out(ask, found) if found is not None else None
    return StrategyMeetingCurrentOut(meeting=out, can_run=ask.runs)


@router.get(
    ONE,
    response_model=StrategyMeetingOut,
    summary="One meeting",
    description=(
        "A meeting as its screen shows it: the step on screen, the agenda, each project as the "
        "list stood when it started, the notes with what AI heard, the actions and changes "
        "agreed, and So far. " + NOT_FOUND + READ_ONLY
    ),
    dependencies=[READ],
)
async def strategy_meeting(meeting_id: MeetingId, ask: AskDep) -> StrategyMeetingOut:
    return await _meeting(ask, meeting_id)


@router.put(
    f"{ONE}/step",
    response_model=StrategyMeetingOut,
    summary="Move to a step",
    description=(
        "Shows a step: Next, Previous or a click on the agenda. With `project_id` and `mark`: "
        "Next marks the project `discussed`, Nothing to discuss marks it "
        "`nothing_to_discuss`, and `not_yet` takes a mark back. Each click names the step, so "
        "two clicks land on one step. 409 `meeting_not_open` once it ended. 422 "
        "`meeting_step_invalid` past the last step, 422 `meeting_project_invalid` for a "
        "project not on its list. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def step_strategy_meeting(
    meeting_id: MeetingId, body: StrategyStepIn, ask: AskDep
) -> StrategyMeetingOut:
    await meetings.step(ask, meeting_id, body)
    return await _meeting(ask, meeting_id)


@router.put(
    f"{ONE}/came",
    response_model=StrategyMeetingOut,
    summary="Who came",
    description=(
        "Who came, by account: each one on the team. Who didn't come gets the summary by "
        "email. 422 `meeting_person_invalid` for someone not on the team. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def strategy_meeting_came(
    meeting_id: MeetingId, body: StrategyCameIn, ask: AskDep
) -> StrategyMeetingOut:
    await meetings.set_came(ask, meeting_id, body)
    return await _meeting(ask, meeting_id)


# --- Notes, actions and changes ------------------------------------------------------------------


@router.post(
    f"{ONE}/notes",
    response_model=StrategyNoteOut,
    summary="Save a note",
    description=(
        "A note, spoken or typed, saved as it was made (email addresses and phone numbers cut "
        "out). The same `client_key` sent twice saves once, and AI reads it once. While AI "
        "task 3 is on and within its cap, AI reads it here: the actions (an owner on the team "
        "and a day) and the HubSpot changes it heard, for the chair to Add or leave. An owner "
        "AI isn't sure of is asked about, never guessed. Off, or at its limit: the note is kept "
        "as it is (`kept`), and the chair adds the action by hand. 409 `meeting_not_open`. 422 "
        "`meeting_note_blank`, 422 `meeting_project_invalid`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def save_strategy_meeting_note(
    meeting_id: MeetingId, body: StrategyNoteIn, ask: AskDep
) -> StrategyNoteOut:
    note = await notes.save(ask, meeting_id, body)
    return await notes.note_of(ask, note)


@router.post(
    f"{ONE}/notes/{{note_id}}/add",
    response_model=StrategyMeetingOut,
    summary="Add what AI heard",
    description=(
        "Add, or Add both: the note's actions and changes picked by `key`, each with the "
        "chair's own edits. An action needs an owner on the team (422 `meeting_person_invalid`, "
        '"Who owns this?") and a day from today on. A new action that replaces an open one '
        "closes the older task when the minutes are sent. 422 `meeting_suggestion_invalid` for "
        "a key that is gone, 422 `meeting_value_invalid` for a value that isn't one. 404 "
        "`meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def add_strategy_meeting_note(
    meeting_id: MeetingId, note_id: NoteId, body: StrategyNoteAddIn, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.add_picks(ask, meeting_id, note_id, body)
    return await _meeting(ask, meeting_id)


@router.post(
    f"{ONE}/notes/{{note_id}}/not-now",
    response_model=StrategyMeetingOut,
    summary="Leave what AI heard",
    description=(
        "Not now: the note's suggestions picked by `key` are left. Undo shows them again. 404 "
        "`meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def leave_strategy_meeting_note(
    meeting_id: MeetingId, note_id: NoteId, body: StrategyKeysIn, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.leave(ask, meeting_id, note_id, body)
    return await _meeting(ask, meeting_id)


@router.post(
    f"{ONE}/notes/{{note_id}}/undo",
    response_model=StrategyMeetingOut,
    summary="Undo Not now",
    description=(
        "Undo: the note's suggestions picked by `key` that Not now left are shown again, as new. "
        "One added stays added: take the action or the change back instead. A second Undo "
        "changes nothing. 422 `meeting_suggestion_invalid` for a key that isn't in the note. "
        "404 `meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def undo_strategy_meeting_note(
    meeting_id: MeetingId, note_id: NoteId, body: StrategyKeysIn, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.undo_leave(ask, meeting_id, note_id, body)
    return await _meeting(ask, meeting_id)


@router.post(
    f"{ONE}/actions",
    response_model=StrategyMeetingOut,
    summary="Add an action by hand",
    description=(
        "An action the chair adds by hand: a project on the meeting's list, an owner on the "
        'team and a day from today on. 422 `meeting_person_invalid` ("Who owns this?"), '
        "`meeting_project_invalid`, `meeting_day_passed`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def add_strategy_meeting_action(
    meeting_id: MeetingId, body: StrategyActionIn, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.by_hand_action(ask, meeting_id, body)
    return await _meeting(ask, meeting_id)


@router.delete(
    f"{ONE}/actions/{{action_id}}",
    response_model=StrategyMeetingOut,
    summary="Take an action back",
    description=(
        "Takes back an action this meeting agreed, while its task hasn't gone to HubSpot: the "
        "older action it replaced is open again. 409 `meeting_part_sent` once it was sent. 404 "
        "`meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def remove_strategy_meeting_action(
    meeting_id: MeetingId, action_id: ActionId, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.take_back_action(ask, meeting_id, action_id)
    return await _meeting(ask, meeting_id)


@router.post(
    f"{ONE}/changes",
    response_model=StrategyMeetingOut,
    summary="Add a change by hand",
    description=(
        "A change the chair adds by hand: a deal's close date, amount, strategy date or rating "
        "(never its stage), a task's new day, or an old task closed. A change to a field not "
        "sent yet takes the new value. 422 `meeting_change_invalid`, `meeting_value_invalid`, "
        "`meeting_no_change`, `meeting_day_passed`. 404 `meeting_item_not_found`. "
        + NOT_FOUND
        + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def add_strategy_meeting_change(
    meeting_id: MeetingId, body: StrategyChangeIn, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.by_hand_change(ask, meeting_id, body)
    return await _meeting(ask, meeting_id)


@router.delete(
    f"{ONE}/changes/{{change_id}}",
    response_model=StrategyMeetingOut,
    summary="Take a change back",
    description=(
        "Takes back a change this meeting agreed, while it hasn't been sent. 409 "
        "`meeting_part_sent` once it was sent. 404 `meeting_item_not_found`. "
        + NOT_FOUND
        + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def remove_strategy_meeting_change(
    meeting_id: MeetingId, change_id: ChangeId, ask: AskDep
) -> StrategyMeetingOut:
    await agreements.take_back_change(ask, meeting_id, change_id)
    return await _meeting(ask, meeting_id)


# --- End and the minutes -------------------------------------------------------------------------


@router.post(
    f"{ONE}/end",
    response_model=StrategyMinutesOut,
    summary="End meeting",
    description=(
        "Ends the meeting and writes the minutes. The list stays as it stood when the meeting "
        "started. The summary: AI's (task 3, within 60 seconds) when it is on, else code's own "
        "points, with why. Ending twice ends once. Nothing is sent: the chair checks the "
        "minutes first. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def end_strategy_meeting(meeting_id: MeetingId, ask: AskDep) -> StrategyMinutesOut:
    meeting = await minutes.end(ask, meeting_id)
    total_after.after_meeting(ask.app, ask.settings, ask.now)  # Part 6: the total's Why?
    return await minutes.minutes_out(ask, meeting)


@router.get(
    f"{ONE}/minutes",
    response_model=StrategyMinutesOut,
    summary="The minutes",
    description=(
        "One meeting's minutes: its tiles, What goes out in four groups (each part with its "
        "key and state), what AI found in its transcript, and the summary. `can_send`: I may "
        "send them (the Run tick, once it ended). " + NOT_FOUND + READ_ONLY
    ),
    dependencies=[READ],
)
async def strategy_meeting_minutes(meeting_id: MeetingId, ask: AskDep) -> StrategyMinutesOut:
    return await _minutes(ask, meeting_id)


@router.put(
    f"{ONE}/summary",
    response_model=StrategyMinutesOut,
    summary="Edit the summary",
    description=(
        "The summary as the chair edited it, a point a line (email addresses and phone numbers "
        "cut out). `text` null: Back to the AI's summary. The points added from the transcript "
        "(`summary.added`) stay apart: a line that is one of them isn't kept as the chair's. "
        "Every email uses these words. 409 `meeting_not_ended` while it is open, 409 "
        "`minutes_summary_sent` once Send the summary sent it, 422 `minutes_summary_blank`. "
        + NOT_FOUND
        + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def edit_strategy_meeting_summary(
    meeting_id: MeetingId, body: StrategySummaryIn, ask: AskDep
) -> StrategyMinutesOut:
    meeting = await minutes.edit_summary(ask, meeting_id, body)
    return await minutes.minutes_out(ask, meeting)


@router.get(
    f"{ONE}/emails/{{person_id}}",
    response_model=StrategyEmailPreviewOut,
    summary="Preview one email",
    description=(
        "One person's email as it would go: their own actions first, then the summary (or the "
        "counts and a link, while project names are off in emails). 404 "
        "`minutes_person_not_found` for someone it doesn't go to. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def preview_strategy_meeting_email(
    meeting_id: MeetingId, person_id: PersonId, ask: AskDep
) -> StrategyEmailPreviewOut:
    return await send.preview(ask, meeting_id, person_id)


@router.post(
    f"{ONE}/send",
    response_model=StrategySendOut,
    summary="Send the minutes",
    description=(
        "Sends the ticked parts, by key: HubSpot tasks, deal and task changes, a note on each "
        "deal discussed, and an email to each person. Send the summary sends the email keys "
        "only. The website holds the click 5 seconds with Undo first. A part sent before is "
        "never sent again, and a failed one is sent again alone (Try again). Each part's "
        "failure is in `failed`, in plain words. 409 `meeting_not_ended` while it is open. "
        "422 `minutes_part_invalid` for a key not in the minutes. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def send_strategy_meeting_minutes(
    meeting_id: MeetingId, body: StrategySendIn, ask: AskDep
) -> StrategySendOut:
    sent = await send.send(ask, meeting_id, body.keys)
    return StrategySendOut(
        words=sent.words,
        sent=sent.sent,
        failed=sent.failed,
        minutes=await _minutes(ask, meeting_id),
    )


# --- What AI found in the transcript --------------------------------------------------------------


@router.post(
    f"{ONE}/findings/{{finding_id}}/add",
    response_model=StrategyMinutesOut,
    summary="Add what AI found to the minutes",
    description=(
        "Add to the minutes: an action or a change joins What goes out, and anything else joins "
        "the summary. Put it first next week: the project is on next week's Talk about these "
        "first. With the chair's own edits; an action needs an owner on the team. Adding twice "
        "adds once. 422 `finding_project_needed` when AI couldn't tell the project. 409 "
        "`minutes_summary_sent` for a point once the summary went out. 404 "
        "`meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def add_strategy_meeting_finding(
    meeting_id: MeetingId, finding_id: FindingId, body: StrategyFindingAddIn, ask: AskDep
) -> StrategyMinutesOut:
    await transcript.add(ask, meeting_id, finding_id, body)
    return await _minutes(ask, meeting_id)


@router.post(
    f"{ONE}/findings/{{finding_id}}/undo",
    response_model=StrategyMinutesOut,
    summary="Undo what was added",
    description=(
        "Undo: what Add did is taken back while it hasn't been sent, and a Not now is shown "
        "again. 409 `meeting_part_sent` once it was sent, and `minutes_summary_sent` for a "
        "point once the summary went out. 404 `meeting_item_not_found`. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def undo_strategy_meeting_finding(
    meeting_id: MeetingId, finding_id: FindingId, ask: AskDep
) -> StrategyMinutesOut:
    await transcript.undo(ask, meeting_id, finding_id)
    return await _minutes(ask, meeting_id)


@router.post(
    f"{ONE}/findings/{{finding_id}}/not-now",
    response_model=StrategyMinutesOut,
    summary="Leave what AI found",
    description=(
        "Not now: it is left. Undo shows it again. 404 `meeting_item_not_found`. "
        + NOT_FOUND
        + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def leave_strategy_meeting_finding(
    meeting_id: MeetingId, finding_id: FindingId, ask: AskDep
) -> StrategyMinutesOut:
    await transcript.not_now(ask, meeting_id, finding_id)
    return await _minutes(ask, meeting_id)


@uploads.post(
    f"{ONE}/transcript",
    response_model=StrategyMinutesOut,
    summary="Upload a transcript",
    description=(
        "AI reads the meeting's transcript once and finds what the live notes missed, and up to "
        "4 next steps, each with why, a short quote, who said it and when. About a minute for "
        "an hour of talk. Send a `.vtt`, `.srt`, `.txt` or `.docx` file of 1 MB at most, or "
        "paste the text: one of the two. The transcript isn't kept: only what AI found is "
        "saved. 413 `transcript_too_big`. 422 `transcript_unreadable` in plain words: a PDF "
        "(paste its text), another kind, or a `.docx` that unzips to more than 5 MB or holds a "
        "DOCTYPE. 409 `meeting_not_ended`, 409 `transcript_ai_off` while AI task 3 is off or at "
        "its limit, 503 `transcript_not_read` when AI couldn't read it. " + NOT_FOUND + RUN_ONLY
    ),
    dependencies=[RUN_WRITE],
)
async def upload_strategy_meeting_transcript(
    meeting_id: MeetingId,
    ask: AskDep,
    source: Annotated[
        StrategyTranscriptSource | None,
        Form(description="Where it is from: teams, zoom, meet or other. Left out with pasted text"),
    ] = None,
    file: Annotated[
        UploadFile | None, File(description="A .vtt, .srt, .txt or .docx file of 1 MB at most")
    ] = None,
    text: Annotated[
        SafeText | None, Form(description="The transcript, pasted", max_length=transcript.TEXT_MAX)
    ] = None,
) -> StrategyMinutesOut:
    data: bytes | None = None
    name: str | None = None
    if file is not None:
        try:
            data = await read_capped(file, transcript.FILE_MAX)
            name = file.filename
        finally:
            await file.close()
        if data is None:
            raise transcript.too_big()
    chosen: StrategyTranscriptSource = source or ("other" if file is not None else "pasted")
    await transcript.upload(ask, meeting_id, source=chosen, name=name, data=data, text=text)
    return await _minutes(ask, meeting_id)


router.include_router(uploads)
