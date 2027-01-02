/**
 * Client meetings for any days (PLAN-V41 T2-1): how often the server is asked, what stays on
 * screen meanwhile, and what makes an answer old. The step is always the server's: a pre-read, a
 * note, a booking or a sync asks again, and nothing here ever changes one.
 * Made-up names only: Northwind, Jo Sample.
 */
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import type { MeetingFormState } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import { bookingsChanged } from './bookings'
import {
  DRAFTING_POLL_MS,
  meetingRangeKey,
  putFormOnRows,
  putNotesOnRow,
  rangePollMs,
  refreshMeetingLists,
  STEPS_POLL_MS,
  SYNC_POLL_MS,
  useMeetingRange,
  useStartMeetingForm,
  useSyncMeetings,
  type MeetingRange,
  type MeetingRangeItem,
  type MeetingRangeQuery,
} from './meetings'

const RANGE = '/api/v1/companies/meetings/range'
const FORMS = '/api/v1/companies/meetings/forms'
const SYNC = '/api/v1/companies/meetings/sync'
const FORM_ID = 'f0000000-0000-4000-8000-000000000001'

const THIS_WEEK: MeetingRangeQuery = { start: '2027-01-04', days: 7, who: 'mine' }
const NEXT_WEEK: MeetingRangeQuery = { ...THIS_WEEK, start: '2027-01-11' }

/** A meeting to come on Thursday, in HubSpot, with no pre-read yet. */
function item(changes: Partial<MeetingRangeItem> = {}): MeetingRangeItem {
  return {
    key: 'meeting:9101',
    meeting_id: '9101',
    booking_id: null,
    title: 'Northwind and Contour',
    starts_at: '2027-01-06T23:00:00Z',
    ends_at: '2027-01-07T00:00:00Z',
    company_key: '101',
    company_name: 'Northwind',
    where: 'online',
    platform: 'teams',
    place: null,
    people: [],
    more_people: 0,
    pre_read: null,
    follow_up: 'not_yet',
    step: 'to_prepare',
    button: 'draft_it',
    owner_name: 'Jo Sample',
    mine: true,
    booked_here: false,
    typed: false,
    join_url: null,
    ...changes,
  }
}

function range(changes: Partial<MeetingRange> = {}): MeetingRange {
  return {
    start: '2027-01-04',
    days: 7,
    time_zone: 'Australia/Melbourne',
    starts_at: '2027-01-03T13:00:00Z',
    ends_at: '2027-01-10T13:00:00Z',
    who: 'mine',
    items: [item()],
    follow_ups: [],
    done_this_week: 0,
    top: {
      week_start: '2027-01-04',
      next: item(),
      this_week: 1,
      pre_reads_missing: 1,
      follow_ups_waiting: 0,
    },
    held_from: '2026-10-06',
    held_to: '2027-03-05',
    meetings_state: 'ready',
    sentence: null,
    linked: true,
    team_state: 'ready',
    team_names: ['BD'],
    checked_at: '2027-01-04T20:00:00Z',
    syncing: false,
    sync_problem: null,
    ...changes,
  }
}

const SHORT_FORM: MeetingFormState = {
  id: FORM_ID,
  status: 'drafting',
  sent_at: null,
  sent_count: 0,
  sent_names: [],
}

function wrapperFor(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

const asked = (calls: Call[]): string[] =>
  calls.filter((call) => call.path === RANGE).map((call) => call.search)

/** The server's range, which a test can change between two asks. */
function server(first: MeetingRange = range()) {
  const state = { answer: first }
  const calls = mockApi({
    [RANGE]: () => Response.json(state.answer),
    [FORMS]: () =>
      Response.json({
        id: FORM_ID,
        status: 'drafting',
        sent_at: null,
        sent_to: [],
        meeting: { meeting_id: '9101' },
      }),
    [SYNC]: () => Response.json({ state: 'started' }, { status: 202 }),
  })
  return { calls, state }
}

describe('asking for client meetings', () => {
  it('asks once for the same days and people, however many looks show them', async () => {
    const { calls } = server()
    const wrapper = wrapperFor(createTestQueryClient())
    const both = renderHook(
      () => [useMeetingRange(THIS_WEEK), useMeetingRange({ ...THIS_WEEK })] as const,
      { wrapper },
    )
    await waitFor(() => {
      expect(both.result.current[1].data?.items).toHaveLength(1)
    })
    expect(both.result.current[0].data).toBe(both.result.current[1].data)
    expect(asked(calls)).toEqual(['?start=2027-01-04&days=7&who=mine'])
  })

  it('keeps the last answer for other days of the same people, never for other people', async () => {
    const { calls, state } = server()
    const wrapper = wrapperFor(createTestQueryClient())
    const view = renderHook((query: MeetingRangeQuery) => useMeetingRange(query), {
      wrapper,
      initialProps: THIS_WEEK,
    })
    await waitFor(() => {
      expect(view.result.current.data?.start).toBe('2027-01-04')
    })

    state.answer = range({ start: '2027-01-11', items: [] })
    view.rerender(NEXT_WEEK)
    // The line at the top is still there, and it says which days it is for.
    expect(view.result.current.isPlaceholderData).toBe(true)
    expect(view.result.current.data?.start).toBe('2027-01-04')
    await waitFor(() => {
      expect(view.result.current.data?.start).toBe('2027-01-11')
    })
    expect(view.result.current.isPlaceholderData).toBe(false)

    view.rerender({ ...NEXT_WEEK, who: 'all' })
    expect(view.result.current.data).toBeUndefined()
    await waitFor(() => {
      expect(view.result.current.isSuccess).toBe(true)
    })
    expect(asked(calls)).toHaveLength(3)
  })

  it('asks again by itself: soon while something is on its way, else once a minute', () => {
    const drafting = item({
      pre_read: { id: FORM_ID, status: 'drafting', sent_at: null },
      button: 'open_pre_read',
    })
    expect(rangePollMs(undefined)).toBe(STEPS_POLL_MS)
    expect(rangePollMs(range())).toBe(STEPS_POLL_MS)
    expect(rangePollMs(range({ items: [item(), drafting] }))).toBe(DRAFTING_POLL_MS)
    expect(rangePollMs(range({ items: [drafting], syncing: true }))).toBe(SYNC_POLL_MS)
  })
})

describe('what changes a meeting', () => {
  function seeded(...items: MeetingRangeItem[]): QueryClient {
    const client = createTestQueryClient()
    client.setQueryData(meetingRangeKey(THIS_WEEK), range({ items }))
    client.setQueryData(meetingRangeKey(NEXT_WEEK), range({ start: '2027-01-11', items: [] }))
    return client
  }
  const shown = (client: QueryClient) =>
    client.getQueryData<MeetingRange>(meetingRangeKey(THIS_WEEK))?.items
  const old = (client: QueryClient) =>
    [THIS_WEEK, NEXT_WEEK].map(
      (query) => client.getQueryState(meetingRangeKey(query))?.isInvalidated,
    )

  it('shows a pre-read that just started on its row, then asks the server', async () => {
    const { calls, state } = server()
    const client = createTestQueryClient()
    const wrapper = wrapperFor(client)
    const view = renderHook(
      () => ({ range: useMeetingRange(THIS_WEEK), start: useStartMeetingForm() }),
      { wrapper },
    )
    await waitFor(() => {
      expect(view.result.current.range.isSuccess).toBe(true)
    })
    const drafting = item({
      pre_read: { id: FORM_ID, status: 'drafting', sent_at: null },
      button: 'open_pre_read',
    })
    state.answer = range({ items: [drafting, item({ key: 'meeting:9102', meeting_id: '9102' })] })
    await act(async () => {
      await view.result.current.start.mutateAsync({ meeting_id: '9101', where: 'unknown' })
    })
    expect(shown(client)?.[0]).toEqual(drafting)
    await waitFor(() => {
      expect(view.result.current.range.data?.items).toHaveLength(2)
    })
    expect(asked(calls)).toHaveLength(2)
  })

  it('leaves the step and the button as the server gave them for any other change', () => {
    const ready = item({
      pre_read: { id: FORM_ID, status: 'drafting', sent_at: null },
      button: 'open_pre_read',
    })
    const client = seeded(ready, item({ key: 'meeting:9102', meeting_id: '9102' }))
    const before = shown(client)
    putFormOnRows(client, { ...SHORT_FORM, status: 'draft' }, '9101')
    putFormOnRows(client, { ...SHORT_FORM, status: 'sent' }, '9102')
    expect(shown(client)).toEqual(before)
    expect(old(client)).toEqual([true, true])
  })

  it.each([
    ['notes are logged', (client: QueryClient) => putNotesOnRow(client, '9101')],
    ['a log is undone', refreshMeetingLists],
    ['a booking, a move or a cancel', bookingsChanged],
  ])('asks the server again after %s', (_what, change) => {
    const client = seeded(item({ step: 'needs_follow_up', button: 'log_meeting' }))
    const before = shown(client)
    change(client)
    expect(shown(client)).toEqual(before)
    expect(old(client)).toEqual([true, true])
  })

  it('says Sync is running in every range, and asks again', async () => {
    const { calls, state } = server()
    const client = seeded(item())
    const wrapper = wrapperFor(client)
    const view = renderHook(
      () => ({ range: useMeetingRange(THIS_WEEK), sync: useSyncMeetings() }),
      { wrapper },
    )
    await waitFor(() => {
      expect(asked(calls)).toHaveLength(1)
    })
    state.answer = range({ syncing: true })
    await act(async () => {
      await view.result.current.sync.mutateAsync(undefined)
    })
    expect(client.getQueryData<MeetingRange>(meetingRangeKey(NEXT_WEEK))?.syncing).toBe(true)
    await waitFor(() => {
      expect(view.result.current.range.data?.syncing).toBe(true)
    })
    expect(asked(calls)).toHaveLength(2)
  })
})
