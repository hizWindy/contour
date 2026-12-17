/**
 * Minutes' reads and writes (PLAN-V38 T4-5 and T4-6), on the routes under
 * `/strategy-meeting/meetings`. The page's own file, out of `api/hooks/strategy-meeting.ts`, so it
 * loads only when Minutes opens.
 *
 * - **Reads** (either tick): the latest meetings, one meeting's minutes, and one meeting as its
 *   screen has it (its team and projects, for "Who owns this?" and "Which project?", and whether
 *   AI is on).
 * - **Writes** (the Run tick, not a Viewer): the summary, the send, the transcript and what AI
 *   found. Each answers with the minutes as they are now, which take the read's place at once.
 *   The rest of the tab's reads (the list of meetings, the week, the actions) are read again. A
 *   change refused because the minutes moved on (a 409) reads the minutes again.
 * - Every key starts with `strategy-meeting`, as the tab's other keys do.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '@/api/client'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import type { Schemas } from '@/api/types'

export type Minutes = Schemas['StrategyMinutesOut']
export type MeetingList = Schemas['StrategyMeetingListOut']
export type MeetingListItem = Schemas['StrategyMeetingListItemOut']
export type Meeting = Schemas['StrategyMeetingOut']
export type SendResult = Schemas['StrategySendOut']
export type EmailPreview = Schemas['StrategyEmailPreviewOut']
export type Finding = Schemas['StrategyFindingOut']
export type FindingAdd = Schemas['StrategyFindingAddIn']
export type Outgoing = Schemas['StrategyOutgoingOut']
export type TranscriptSource = NonNullable<
  Schemas['Body_upload_strategy_meeting_transcript']['source']
>

export const minutesKeys = {
  /** The latest meetings, newest first. */
  list: () => [...strategyKeys.all, 'meetings'] as const,
  /** One meeting's minutes. The keys under it are read again after a write to them. */
  minutes: (id: string) => [...strategyKeys.all, 'minutes', id] as const,
  /** One meeting as its screen has it: its team, its projects and whether AI is on. */
  meeting: (id: string) => [...strategyKeys.all, 'minutes', id, 'meeting'] as const,
  /** One person's email, as it would go. */
  email: (id: string, person: string) =>
    [...strategyKeys.all, 'minutes', id, 'email', person] as const,
}

const path = (id: string) => ({ path: { meeting_id: id } })

export function meetingsQueryOptions() {
  return queryOptions({
    queryKey: minutesKeys.list(),
    queryFn: async ({ signal }): Promise<MeetingList> =>
      unwrap(await api.GET('/strategy-meeting/meetings', { signal })),
  })
}

export function minutesQueryOptions(id: string) {
  return queryOptions({
    queryKey: minutesKeys.minutes(id),
    queryFn: async ({ signal }): Promise<Minutes> =>
      unwrap(
        await api.GET('/strategy-meeting/meetings/{meeting_id}/minutes', {
          params: path(id),
          signal,
        }),
      ),
  })
}

export function meetingQueryOptions(id: string) {
  return queryOptions({
    queryKey: minutesKeys.meeting(id),
    queryFn: async ({ signal }): Promise<Meeting> =>
      unwrap(
        await api.GET('/strategy-meeting/meetings/{meeting_id}', { params: path(id), signal }),
      ),
  })
}

export function useMeetings() {
  return useQuery(meetingsQueryOptions())
}

export function useMinutes(id: string | undefined) {
  return useQuery({ ...minutesQueryOptions(id ?? ''), enabled: id !== undefined })
}

/** One meeting's team, projects and AI switch: only once a part needs them. */
export function useMeeting(id: string | undefined, enabled = true) {
  return useQuery({ ...meetingQueryOptions(id ?? ''), enabled: enabled && id !== undefined })
}

export function useEmailPreview(id: string, person: string | null) {
  return useQuery({
    queryKey: minutesKeys.email(id, person ?? ''),
    queryFn: async ({ signal }): Promise<EmailPreview> =>
      unwrap(
        await api.GET('/strategy-meeting/meetings/{meeting_id}/emails/{person_id}', {
          params: { path: { meeting_id: id, person_id: person ?? '' } },
          signal,
        }),
      ),
    enabled: person !== null,
  })
}

/**
 * After a write: its minutes take the read's place, and the tab's other reads (the meetings, the
 * week and the actions) are read again. The keys under these minutes are too: an email reads
 * differently once the summary changed.
 */
export function minutesChanged(client: QueryClient, minutes: Minutes): void {
  client.setQueryData(minutesKeys.minutes(minutes.id), minutes)
  void client.invalidateQueries({
    queryKey: strategyKeys.all,
    predicate: (query) => {
      const [, kind, id, more] = query.queryKey
      return !(kind === 'minutes' && id === minutes.id && more === undefined)
    },
  })
}

/**
 * A change the server refused because the minutes moved on (a 409), like a summary emailed in the
 * meantime (`minutes_summary_sent`) or a part sent already: the minutes are read again, so the
 * page shows how they stand, and the refusal says why in the server's words.
 */
function readAgainIfLate(client: QueryClient, id: string, problem: ApiProblem): void {
  if (problem.status === 409) void client.invalidateQueries({ queryKey: minutesKeys.minutes(id) })
}

/** The summary as the chair edited it, a point a line. `null`: back to the AI's summary. */
export function useEditSummary(id: string) {
  const client = useQueryClient()
  return useMutation<Minutes, ApiProblem, string | null>({
    mutationFn: async (text) =>
      unwrap(
        await api.PUT('/strategy-meeting/meetings/{meeting_id}/summary', {
          params: path(id),
          body: { text },
        }),
      ),
    onSuccess: (minutes) => {
      minutesChanged(client, minutes)
    },
    onError: (problem) => {
      readAgainIfLate(client, id, problem)
    },
  })
}

/** Sends the ticked parts, by key. A part sent before never goes again. */
export function useSendMinutes(id: string) {
  const client = useQueryClient()
  return useMutation<SendResult, ApiProblem, readonly string[]>({
    mutationFn: async (keys) =>
      unwrap(
        await api.POST('/strategy-meeting/meetings/{meeting_id}/send', {
          params: path(id),
          body: { keys: [...keys] },
        }),
      ),
    onSuccess: (result) => {
      minutesChanged(client, result.minutes)
    },
    // Cut off or refused, some parts may have gone all the same: the minutes say which.
    onError: () => {
      void client.invalidateQueries({ queryKey: minutesKeys.minutes(id) })
    },
  })
}

export interface TranscriptUpload {
  meetingId: string
  source: Exclude<TranscriptSource, 'pasted'>
  file: File | null
  text: string
}

/** The form the server reads: where it is from, and the file or the pasted text. */
export function transcriptForm(upload: TranscriptUpload): FormData {
  const form = new FormData()
  form.append('source', upload.source)
  if (upload.file) form.append('file', upload.file, upload.file.name)
  else form.append('text', upload.text)
  return form
}

/** AI reads the transcript once; the minutes come back with what it found. */
export function useUploadTranscript() {
  const client = useQueryClient()
  return useMutation<Minutes, ApiProblem, TranscriptUpload>({
    mutationFn: async (upload) =>
      unwrap(
        await api.POST('/strategy-meeting/meetings/{meeting_id}/transcript', {
          params: path(upload.meetingId),
          // openapi-typescript types the file as a string: the real form is built below, and the
          // browser sets the content type and its boundary itself.
          body: { source: upload.source },
          bodySerializer: () => transcriptForm(upload),
        }),
      ),
    onSuccess: (minutes) => {
      minutesChanged(client, minutes)
    },
  })
}

export type FindingMove =
  { finding: string; move: 'add'; body: FindingAdd } | { finding: string; move: 'undo' | 'not-now' }

/** Add to the minutes (or Put it first next week), its Undo, and Not now. */
export function useFindingMove(id: string) {
  const client = useQueryClient()
  return useMutation<Minutes, ApiProblem, FindingMove>({
    mutationFn: async (asked) => {
      const params = { path: { meeting_id: id, finding_id: asked.finding } }
      if (asked.move === 'add') {
        return unwrap(
          await api.POST('/strategy-meeting/meetings/{meeting_id}/findings/{finding_id}/add', {
            params,
            body: asked.body,
          }),
        )
      }
      if (asked.move === 'undo') {
        return unwrap(
          await api.POST('/strategy-meeting/meetings/{meeting_id}/findings/{finding_id}/undo', {
            params,
          }),
        )
      }
      return unwrap(
        await api.POST('/strategy-meeting/meetings/{meeting_id}/findings/{finding_id}/not-now', {
          params,
        }),
      )
    },
    onSuccess: (minutes) => {
      minutesChanged(client, minutes)
    },
    onError: (problem) => {
      readAgainIfLate(client, id, problem)
    },
  })
}
