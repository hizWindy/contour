/**
 * The rules behind a company's Activity (PLAN-V40 T4-2, choice 21): what happened is one list,
 * newest first, and what is booked sits above it. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { CompanyCall, MeetingItem } from '@/api/types'
import { activityOf, ROWS_SHOWN, shownRows } from './activity-rows'

function call(id: string, calledAt: string | null): CompanyCall {
  return {
    id,
    called_at: calledAt,
    person: 'Dana Sample',
    owner: 'Jo Sample',
    minutes: null,
    outcome: 'No answer',
    note: null,
    hubspot_url: null,
  }
}

function meeting(id: string, startsAt: string, group: MeetingItem['group'] = null): MeetingItem {
  return {
    meeting: { id, title: 'Catch-up', starts_at: startsAt, where: 'online', more_companies: false },
    company_name: 'Northwind Pty Ltd',
    form: null,
    group,
    mine: true,
    notes_logged: false,
    typed: false,
  }
}

describe("a company's Activity, as rows", () => {
  it('puts past meetings and calls in one list, newest first', () => {
    const rows = activityOf(
      [meeting('m1', '2026-12-18T02:00:00Z'), meeting('m2', '2026-12-09T02:00:00Z')],
      [call('c1', '2026-12-10T01:00:00Z'), call('c2', '2026-11-27T01:00:00Z')],
    )
    expect(rows.upcoming).toEqual([])
    expect(rows.past.map((row) => row.key)).toEqual([
      'meeting-m1',
      'call-c1',
      'meeting-m2',
      'call-c2',
    ])
    expect(rows.past.map((row) => row.kind)).toEqual(['meeting', 'call', 'meeting', 'call'])
  })

  it('puts a call with no date last, and keeps the order it came in for the rest', () => {
    const rows = activityOf(
      [meeting('m1', '2026-12-09T02:00:00Z')],
      [call('c0', null), call('c1', '2026-12-10T01:00:00Z'), call('c2', 'not a date')],
    )
    expect(rows.past.map((row) => row.key)).toEqual(['call-c1', 'meeting-m1', 'call-c0', 'call-c2'])
  })

  it('keeps a meeting still to come out of the list, soonest first as the server sent it', () => {
    const rows = activityOf(
      [
        meeting('m3', '2026-12-22T02:00:00Z', 'tomorrow'),
        meeting('m4', '2027-01-12T02:00:00Z', 'later'),
        meeting('m1', '2026-12-18T02:00:00Z'),
      ],
      [call('c1', '2026-12-10T01:00:00Z')],
    )
    expect(rows.upcoming.map((item) => item.meeting.id)).toEqual(['m3', 'm4'])
    expect(rows.past.map((row) => row.key)).toEqual(['meeting-m1', 'call-c1'])
  })

  it('shows the first 5 until "Show all" is pressed', () => {
    const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(ROWS_SHOWN).toBe(5)
    expect(shownRows(seven, false)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(shownRows(seven, true)).toEqual(seven)
    expect(shownRows(['a', 'b'], false)).toEqual(['a', 'b'])
  })
})
