/**
 * My own Outlook events for a day, a week or a month (PLAN-V41 T2-1): what the server is asked,
 * and that each number of days is a list of its own. A week keeps the key and the request it had.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import { calendarChanged, calendarKeys, useCalendarWeek, type CalendarWeek } from './calendar'

const WEEK = '/api/v1/calendar/week'

const EMPTY: CalendarWeek = {
  state: 'connected',
  time_zone: 'Australia/Melbourne',
  starts_at: '2027-01-03T13:00:00Z',
  ends_at: '2027-01-10T13:00:00Z',
  day_start: '08:30',
  day_end: '17:30',
  events: [],
  error: null,
}

describe('useCalendarWeek', () => {
  it('asks for a week as before, and for other days by their number', async () => {
    const calls = mockApi({ [WEEK]: EMPTY })
    const client = createTestQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const view = renderHook(
      () => [
        useCalendarWeek(),
        useCalendarWeek('2027-01-04'),
        useCalendarWeek('2027-01-04', true, 7),
        useCalendarWeek('2027-01-04', true, 1),
        useCalendarWeek('2027-01-04', true, 42),
        useCalendarWeek('2027-02-01', false, 42),
      ],
      { wrapper },
    )
    await waitFor(() => {
      expect(view.result.current.filter((query) => query.isSuccess)).toHaveLength(5)
    })
    expect(calls.map((call) => call.search)).toEqual([
      '',
      '?start=2027-01-04',
      '?start=2027-01-04&days=1',
      '?start=2027-01-04&days=42',
    ])
    expect(calendarKeys.week('2027-01-04')).toEqual(['calendar', 'week', '2027-01-04'])
    expect(calendarKeys.week(null)).toEqual(['calendar', 'week', 'this'])

    // A booking, a connect or a disconnect makes each length old.
    await calendarChanged(client)
    expect(calls).toHaveLength(8)
  })
})
