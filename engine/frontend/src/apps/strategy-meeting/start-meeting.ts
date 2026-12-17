/**
 * The way into the meeting screen that starts a meeting (PLAN-V38 choice 7): a link to
 * `MEETING_PATH` with this state. The meeting screen reads it once, starts the meeting (or opens
 * the one already open), then clears it, so a reload never starts a second meeting.
 */
export const START_MEETING_STATE = { start: true } as const
