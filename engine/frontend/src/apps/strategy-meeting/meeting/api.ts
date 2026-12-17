/**
 * The meeting screen's reads and changes (PLAN-V38 T4-3, on T4-1's routes under
 * `/strategy-meeting/meetings`). One read, the open meeting (`GET /current`), holds everything the
 * screen shows. Each change answers with the whole meeting, and that answer goes in the same
 * place in the cache, so the agenda, the project, the card and "So far" always agree.
 *
 * - **Who:** reading needs either tick; every change needs the Run tick, and a Viewer gets 403
 *   (`can_run` says which). The screen asks nothing without the Run tick (choice 2).
 * - **The step on screen is the screen's own** once the meeting has loaded: each move is sent, and
 *   its answer never moves the screen back (`keepMeeting`).
 * - **A note** answers with the note alone, merged by its `client_key` (`keepNote`).
 * - Its keys start with `strategy-meeting`, so one call reads the whole tab again.
 */
import { queryOptions, replaceEqualDeep, useQuery, type QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'
import type { Schemas } from '@/api/types'

export type Meeting = Schemas['StrategyMeetingOut']
export type MeetingNow = Schemas['StrategyMeetingCurrentOut']
export type MeetingItem = Schemas['StrategyMeetingItemOut']
export type MeetingGroup = Schemas['StrategyMeetingGroupOut']
export type MeetingNote = Schemas['StrategyNoteOut']
export type MeetingAction = Schemas['StrategyMeetingActionOut']
export type AgreedChange = Schemas['StrategyAgreedChangeOut']
export type ProposedAction = Schemas['StrategyProposedActionOut']
export type ProposedChange = Schemas['StrategyProposedChangeOut']
export type AlreadyOpen = Schemas['StrategyAlreadyOpenOut']
export type Person = Schemas['StrategyPersonOut']
export type Pick = Schemas['StrategyPickIn']
export type ActionIn = Schemas['StrategyActionIn']
export type StepIn = Schemas['StrategyStepIn']
export type StepMark = NonNullable<StepIn['mark']>
export type Section = MeetingItem['section']

export const meetingKeys = {
  current: () => ['strategy-meeting', 'meeting', 'current'] as const,
}

/**
 * Two answers for one meeting, as one, part by part. Answers can cross: a read every few seconds
 * while AI reads a note, and the answers to the chair's own changes.
 *
 * - **A note read stays read.** An answer made while AI was still reading it would show it
 *   waiting again for a moment.
 * - **A note stays.** Notes are never taken away, so one only the older answer has was saved
 *   after the newer one was made.
 * - **The steps and the marks** come from the answer with the higher `version`: only a move, a
 *   mark and who came change it.
 */
export function mergeMeeting(before: Meeting | null | undefined, next: Meeting): Meeting {
  if (!before || before.id !== next.id) return next
  const read = new Map(
    before.notes.filter((note) => note.ai_state !== 'waiting').map((note) => [note.id, note]),
  )
  const known = new Set(next.notes.map((note) => note.id))
  const notes = [
    ...next.notes.map((note) => (note.ai_state === 'waiting' ? (read.get(note.id) ?? note) : note)),
    ...before.notes.filter((note) => !known.has(note.id)),
  ]
  const moves = next.version >= before.version ? next : before
  return {
    ...next,
    notes,
    version: moves.version,
    at_step: moves.at_step,
    step_words: moves.step_words,
    items: moves.items,
  }
}

function mergeNow(before: unknown, next: unknown): unknown {
  const old = before as MeetingNow | undefined
  const now = next as MeetingNow
  if (!old?.meeting || !now.meeting) return replaceEqualDeep(old, now)
  return replaceEqualDeep(old, { ...now, meeting: mergeMeeting(old.meeting, now.meeting) })
}

/** The open meeting, or none, and whether I may run it. */
export function currentMeetingQueryOptions() {
  return queryOptions({
    queryKey: meetingKeys.current(),
    queryFn: async ({ signal }): Promise<MeetingNow> =>
      unwrap(await api.GET('/strategy-meeting/meetings/current', { signal })),
    structuralSharing: mergeNow,
  })
}

/**
 * While AI reads a note, the meeting is read again this often: after a slow answer the browser
 * stopped waiting, the note's proposals come this way.
 */
export const POLL_MS = 3_000

function readingNote(data: MeetingNow | undefined): boolean {
  return data?.meeting?.notes.some((note) => note.ai_state === 'waiting') ?? false
}

/** The open meeting, read again every few seconds while AI reads one of its notes. */
export function useCurrentMeeting() {
  return useQuery({
    ...currentMeetingQueryOptions(),
    refetchInterval: (query) => (readingNote(query.state.data) ? POLL_MS : false),
  })
}

/**
 * A meeting the server answered with, into the cache. A read of the meeting still on its way is
 * dropped first: made before this change, it would show the screen as it was.
 */
export function keepMeeting(client: QueryClient, meeting: Meeting): void {
  void client.cancelQueries({ queryKey: meetingKeys.current() })
  client.setQueryData<MeetingNow>(meetingKeys.current(), (old) => ({
    can_run: old?.can_run ?? meeting.can_run,
    meeting: mergeMeeting(old?.meeting, meeting),
  }))
}

/** A note the server answered with, into the open meeting's notes, by its `client_key`. */
export function keepNote(client: QueryClient, meetingId: string, note: MeetingNote): void {
  void client.cancelQueries({ queryKey: meetingKeys.current() })
  client.setQueryData<MeetingNow>(meetingKeys.current(), (old) => {
    if (old?.meeting?.id !== meetingId) return old
    const notes = old.meeting.notes
    const at = notes.findIndex((one) => one.client_key === note.client_key)
    const next = at === -1 ? [...notes, note] : notes.map((one, i) => (i === at ? note : one))
    return { ...old, meeting: { ...old.meeting, notes: next } }
  })
}

/** The id a 409 `meeting_open` carries: the meeting already open. */
function openMeetingId(problem: unknown): string | null {
  if (typeof problem !== 'object' || problem === null) return null
  const record = problem as Record<string, unknown>
  return record.code === 'meeting_open' && typeof record.meeting_id === 'string'
    ? record.meeting_id
    : null
}

/** One meeting, by its id. */
export async function readMeeting(meetingId: string): Promise<Meeting> {
  return unwrap(
    await api.GET('/strategy-meeting/meetings/{meeting_id}', {
      params: { path: { meeting_id: meetingId } },
    }),
  )
}

/** Start meeting: a new one, or the one already open (409 `meeting_open` carries its id). */
export async function startMeeting(): Promise<Meeting> {
  const result = await api.POST('/strategy-meeting/meetings')
  if (result.response.status === 409) {
    const id = openMeetingId(result.error)
    if (id) return readMeeting(id)
  }
  return unwrap(result)
}

export async function putStep(meetingId: string, body: StepIn): Promise<Meeting> {
  return unwrap(
    await api.PUT('/strategy-meeting/meetings/{meeting_id}/step', {
      params: { path: { meeting_id: meetingId } },
      body,
    }),
  )
}

export async function postNote(
  meetingId: string,
  body: Schemas['StrategyNoteIn'],
): Promise<MeetingNote> {
  return unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/notes', {
      params: { path: { meeting_id: meetingId } },
      body,
    }),
  )
}

/** Add, or Add both: the note's proposals by key, with the chair's own picks. */
export async function addPicks(meetingId: string, noteId: string, picks: Pick[]): Promise<Meeting> {
  return unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/notes/{note_id}/add', {
      params: { path: { meeting_id: meetingId, note_id: noteId } },
      body: { picks },
    }),
  )
}

/** Not now: the note's proposals by key are left. */
export async function leavePicks(
  meetingId: string,
  noteId: string,
  keys: string[],
): Promise<Meeting> {
  return unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/notes/{note_id}/not-now', {
      params: { path: { meeting_id: meetingId, note_id: noteId } },
      body: { keys },
    }),
  )
}

/** Undo Not now: the note's proposals by key are shown again, as new. A second Undo does nothing. */
export async function undoLeave(
  meetingId: string,
  noteId: string,
  keys: string[],
): Promise<Meeting> {
  return unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/notes/{note_id}/undo', {
      params: { path: { meeting_id: meetingId, note_id: noteId } },
      body: { keys },
    }),
  )
}

/** An action the chair adds by hand. */
export async function addAction(meetingId: string, body: ActionIn): Promise<Meeting> {
  return unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/actions', {
      params: { path: { meeting_id: meetingId } },
      body,
    }),
  )
}

/** Take back an action that hasn't gone out. */
export async function removeAction(meetingId: string, actionId: string): Promise<Meeting> {
  return unwrap(
    await api.DELETE('/strategy-meeting/meetings/{meeting_id}/actions/{action_id}', {
      params: { path: { meeting_id: meetingId, action_id: actionId } },
    }),
  )
}

/** Take back a change that hasn't gone out. */
export async function removeChange(meetingId: string, changeId: string): Promise<Meeting> {
  return unwrap(
    await api.DELETE('/strategy-meeting/meetings/{meeting_id}/changes/{change_id}', {
      params: { path: { meeting_id: meetingId, change_id: changeId } },
    }),
  )
}

/** End meeting: the minutes are written. Nothing is sent: the chair checks them first. */
export async function endMeeting(meetingId: string): Promise<void> {
  unwrap(
    await api.POST('/strategy-meeting/meetings/{meeting_id}/end', {
      params: { path: { meeting_id: meetingId } },
    }),
  )
}
