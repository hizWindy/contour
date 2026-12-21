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

  it('says nothing is older when both lists came whole', () => {
    const rows = activityOf(
      [meeting('m1', '2026-12-18T02:00:00Z')],
      [call('c1', '2025-03-01T01:00:00Z')],
      { callsMore: false, meetingsMore: false },
    )
    expect(rows.older).toBe(false)
    expect(rows.past.map((row) => row.key)).toEqual(['meeting-m1', 'call-c1'])
    expect(activityOf([], []).older).toBe(false)
  })

  it('stops at the oldest meeting when the meetings came cut short, so no meeting is skipped', () => {
    // A busy company: its last 3 meetings of many, and calls from before them.
    const rows = activityOf(
      [
        meeting('m1', '2026-12-18T02:00:00Z'),
        meeting('m2', '2026-12-11T02:00:00Z'),
        meeting('m3', '2026-12-04T02:00:00Z'),
      ],
      [
        call('c1', '2026-12-10T01:00:00Z'),
        call('c2', '2026-10-20T01:00:00Z'),
        call('c3', '2026-10-01T01:00:00Z'),
      ],
      { meetingsMore: true },
    )
    // October's calls would sit under December's meetings, with the meetings between left out.
    expect(rows.past.map((row) => row.key)).toEqual([
      'meeting-m1',
      'meeting-m2',
      'call-c1',
      'meeting-m3',
    ])
    expect(rows.older).toBe(true)
  })

  it('stops at the oldest call when the calls came cut short, so no call is skipped', () => {
    const rows = activityOf(
      [meeting('m1', '2026-12-18T02:00:00Z'), meeting('m2', '2026-06-01T02:00:00Z')],
      [call('c1', '2026-12-10T01:00:00Z'), call('c2', '2026-11-27T01:00:00Z')],
      { callsMore: true },
    )
    expect(rows.past.map((row) => row.key)).toEqual(['meeting-m1', 'call-c1', 'call-c2'])
    expect(rows.older).toBe(true)
  })

  it('stops at the newer of the two ends when both came cut short', () => {
    const rows = activityOf(
      [meeting('m1', '2026-12-18T02:00:00Z'), meeting('m2', '2026-12-01T02:00:00Z')],
      [call('c1', '2026-12-10T01:00:00Z'), call('c2', '2026-11-27T01:00:00Z')],
      { callsMore: true, meetingsMore: true },
    )
    // The meetings end on 1 Dec and the calls on 27 Nov: the list ends on 1 Dec.
    expect(rows.past.map((row) => row.key)).toEqual(['meeting-m1', 'call-c1', 'meeting-m2'])
    expect(rows.older).toBe(true)
  })

  it('keeps every dated row when the row a cut list ends on has no date', () => {
    // Calls come newest first with the undated last: every dated call is here.
    const rows = activityOf(
      [meeting('m1', '2026-06-01T02:00:00Z')],
      [call('c1', '2026-12-10T01:00:00Z'), call('c0', null)],
      { callsMore: true },
    )
    expect(rows.past.map((row) => row.key)).toEqual(['call-c1', 'meeting-m1', 'call-c0'])
    expect(rows.older).toBe(true)
  })

  it('never cuts what is booked', () => {
    const rows = activityOf(
      [meeting('m3', '2026-12-22T02:00:00Z', 'tomorrow'), meeting('m1', '2026-12-18T02:00:00Z')],
      [call('c1', '2026-12-10T01:00:00Z')],
      { callsMore: true, meetingsMore: true },
    )
    expect(rows.upcoming.map((item) => item.meeting.id)).toEqual(['m3'])
    expect(rows.past.map((row) => row.key)).toEqual(['meeting-m1'])
  })

  it('shows the first 5 until "Show all" is pressed', () => {
    const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(ROWS_SHOWN).toBe(5)
    expect(shownRows(seven, false)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(shownRows(seven, true)).toEqual(seven)
    expect(shownRows(['a', 'b'], false)).toEqual(['a', 'b'])
  })
})
