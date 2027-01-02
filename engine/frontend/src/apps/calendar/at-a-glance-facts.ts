/**
 * The facts of the line at the top of Calendar, after the next meeting (PLAN-V41 T2-5, choice 17):
 * what each says and where it leads. Plain functions with no screen; `at-a-glance.tsx` draws them.
 *
 * **Each leads to where its number is:** this week and my own meetings, whatever is on the screen.
 * So the address names the whole view, and says nothing of whose (`params.ts`).
 *
 * **A zero is good news only when it is known.** With a `sentence` the server couldn't look at all
 * of my meetings (HubSpot's aren't read yet, or my account has no HubSpot owner). Then a zero is
 * left out, and so is "nothing booked".
 *
 * **The fifth, my deals with no next meeting** (T2-10), is for people with the Deals tick. It opens
 * its list over the page as it is. A zero of these is always left out: it is the same for someone
 * whose deals all have a meeting and for someone with no deals.
 */
import type { MeetingRange } from '@/api/hooks/meetings'
import { DEALS_TO_MEET, withOpen } from './address'
import { withList } from './board-lists'
import { withView } from './params'
import type { Look } from './view'
import { dealsToMeetFact, followUpsFact, preReadsFact, thisWeekFact } from './view-words'
import { CALENDAR_PATH } from './words'

/** What the line reads of my meetings' answer. */
export type Glance = Pick<MeetingRange, 'top' | 'sentence'>

export interface Fact {
  key: 'this_week' | 'pre_reads' | 'follow_ups' | 'deals'
  words: string
  to: string
}

/** This week of my meetings, in this look. */
function weekIn(look: Look): URLSearchParams {
  return withView(new URLSearchParams(), { look, span: 'week', at: null })
}

const hrefOf = (params: URLSearchParams): string => `${CALENDAR_PATH}?${params.toString()}`

/** The server could look at all of my meetings, so a zero means none. */
export function sureOf({ sentence }: Glance): boolean {
  return !sentence?.trim()
}

/**
 * The facts after the next meeting, in order. `short`: a phone's fewer words. `here`: the page's
 * address, for the one that opens over it.
 */
export function factsOf(
  glance: Glance,
  short: boolean,
  here: URLSearchParams = new URLSearchParams(),
): Fact[] {
  const { top } = glance
  const sure = sureOf(glance)
  const facts: Fact[] = []
  if (top.this_week > 0 || sure) {
    facts.push({
      key: 'this_week',
      words: thisWeekFact(top.this_week, short),
      to: hrefOf(weekIn('table')),
    })
  }
  // A week with no meetings has no pre-reads to be ready.
  if (top.pre_reads_missing > 0 || (sure && top.this_week > 0)) {
    facts.push({
      key: 'pre_reads',
      words: preReadsFact(top.pre_reads_missing, short),
      to: hrefOf(weekIn('board')),
    })
  }
  if (top.follow_ups_waiting > 0 || sure) {
    facts.push({
      key: 'follow_ups',
      words: followUpsFact(top.follow_ups_waiting, short),
      to: hrefOf(withList(weekIn('board'), 'needs_follow_up')),
    })
  }
  const deals = top.deals_no_meeting ?? 0
  if (deals > 0) {
    facts.push({
      key: 'deals',
      words: dealsToMeetFact(deals, short),
      to: hrefOf(withOpen(here, DEALS_TO_MEET)),
    })
  }
  return facts
}

/** There is something to say: otherwise the page's own description stays in its place. */
export function hasFacts(glance: Glance): boolean {
  return sureOf(glance) || glance.top.next !== null || factsOf(glance, false).length > 0
}
