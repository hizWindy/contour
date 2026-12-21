/**
 * The rules behind a company's Activity (PLAN-V40 T4-2, choice 21), in plain code with no screen,
 * so each can be tested on its own:
 *
 * - **What happened is one list:** the company's past meetings and its calls together, newest
 *   first. A call with no date goes last. The first 5 show, and "Show all" opens the rest.
 * - **What is booked sits above it:** a meeting still to come (the server says which: it has a
 *   `group`) is under "Coming up", soonest first, as the server sent it. "Newest first" would put
 *   the furthest meeting on top and the next one under it.
 * - **The list never skips a row** (PLAN-V40 T4-5). The record carries a company's newest 20 calls
 *   and its last 20 meetings, and says when it has more of either. Joined as they came, a busy
 *   company's 20 meetings from this month would be followed by a call from last year, with the
 *   calls between them missing. So the list stops at the oldest row of the list that came cut
 *   short (the newer of the two, when both did), and `older` says there is more in HubSpot.
 */
import type { CompanyCall, MeetingItem } from '@/api/types'
import { rowKey } from './meetings/rows'

export type ActivityEntry =
  | { kind: 'meeting'; key: string; at: string; item: MeetingItem }
  | { kind: 'call'; key: string; at: string | null; call: CompanyCall }

export interface CompanyActivityRows {
  /** Meetings still to come, soonest first. */
  upcoming: MeetingItem[]
  /** Past meetings and calls together, newest first: every row the list will show. */
  past: ActivityEntry[]
  /** The company has older calls or meetings than the list holds: they are in HubSpot. */
  older: boolean
}

/** What the record says about its own lists (`calls_more` and `meetings_more`). */
export interface ActivityCut {
  /** It has more calls than the newest ones it sent. */
  callsMore?: boolean
  /** It has older past meetings than the last ones it sent. */
  meetingsMore?: boolean
}

/** How many rows of the past show before "Show all" (choice 21), and how many people. */
export const ROWS_SHOWN = 5

/** A moment as a number to sort by. Missing or unreadable sorts as the oldest. */
function moment(at: string | null): number {
  const time = at ? Date.parse(at) : Number.NaN
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time
}

/**
 * Where a list that came cut short ends: its oldest row's moment. Older than that, the record
 * doesn't know what happened. A list that came whole has no end.
 */
function endOf(rows: readonly ActivityEntry[], cut: boolean): number {
  if (!cut || rows.length === 0) return Number.NEGATIVE_INFINITY
  return Math.min(...rows.map((row) => moment(row.at)))
}

export function activityOf(
  meetings: readonly MeetingItem[],
  calls: readonly CompanyCall[],
  cut: ActivityCut = {},
): CompanyActivityRows {
  const pastMeetings = meetings
    .filter((item) => item.group === null)
    .map((item): ActivityEntry => {
      return {
        kind: 'meeting',
        key: `meeting-${rowKey(item)}`,
        at: item.meeting.starts_at,
        item,
      }
    })
  const pastCalls = calls.map((call): ActivityEntry => {
    return { kind: 'call', key: `call-${call.id}`, at: call.called_at, call }
  })
  // The newer of the two ends: from there back, one of the lists has rows the record left out.
  const end = Math.max(
    endOf(pastMeetings, cut.meetingsMore === true),
    endOf(pastCalls, cut.callsMore === true),
  )
  const past = [...pastMeetings, ...pastCalls].filter((row) => moment(row.at) >= end)
  past.sort((a, b) => {
    const [first, second] = [moment(a.at), moment(b.at)]
    return first === second ? 0 : first > second ? -1 : 1
  })
  return {
    upcoming: meetings.filter((item) => item.group !== null),
    past,
    older: cut.meetingsMore === true || cut.callsMore === true,
  }
}

/** The rows to draw: all of them once "Show all" is pressed, else the first `ROWS_SHOWN`. */
export function shownRows<Row>(rows: readonly Row[], all: boolean): readonly Row[] {
  return all ? rows : rows.slice(0, ROWS_SHOWN)
}
