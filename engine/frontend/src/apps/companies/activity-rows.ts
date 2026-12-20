/**
 * The rules behind a company's Activity (PLAN-V40 T4-2, choice 21), in plain code with no screen,
 * so each can be tested on its own:
 *
 * - **What happened is one list:** the company's past meetings and its calls together, newest
 *   first. A call with no date goes last. The first 5 show, and "Show all" opens the rest.
 * - **What is booked sits above it:** a meeting still to come (the server says which: it has a
 *   `group`) is under "Coming up", soonest first, as the server sent it. "Newest first" would put
 *   the furthest meeting on top and the next one under it.
 */
import type { CompanyCall, MeetingItem } from '@/api/types'
import { rowKey } from './meetings/rows'

export type ActivityEntry =
  | { kind: 'meeting'; key: string; at: string; item: MeetingItem }
  | { kind: 'call'; key: string; at: string | null; call: CompanyCall }

export interface CompanyActivityRows {
  /** Meetings still to come, soonest first. */
  upcoming: MeetingItem[]
  /** Past meetings and calls together, newest first. */
  past: ActivityEntry[]
}

/** How many rows of the past show before "Show all" (choice 21), and how many people. */
export const ROWS_SHOWN = 5

/** A moment as a number to sort by. Missing or unreadable sorts as the oldest. */
function moment(at: string | null): number {
  const time = at ? Date.parse(at) : Number.NaN
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time
}

export function activityOf(
  meetings: readonly MeetingItem[],
  calls: readonly CompanyCall[],
): CompanyActivityRows {
  const past: ActivityEntry[] = [
    ...meetings
      .filter((item) => item.group === null)
      .map((item): ActivityEntry => {
        return {
          kind: 'meeting',
          key: `meeting-${rowKey(item)}`,
          at: item.meeting.starts_at,
          item,
        }
      }),
    ...calls.map((call): ActivityEntry => {
      return { kind: 'call', key: `call-${call.id}`, at: call.called_at, call }
    }),
  ]
  past.sort((a, b) => {
    const [first, second] = [moment(a.at), moment(b.at)]
    return first === second ? 0 : first > second ? -1 : 1
  })
  return { upcoming: meetings.filter((item) => item.group !== null), past }
}

/** The rows to draw: all of them once "Show all" is pressed, else the first `ROWS_SHOWN`. */
export function shownRows<Row>(rows: readonly Row[], all: boolean): readonly Row[] {
  return all ? rows : rows.slice(0, ROWS_SHOWN)
}
