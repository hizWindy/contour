/**
 * Made-up client meetings for the tests (PLAN-V41 T2-2), as `GET /companies/meetings/range` gives
 * them, on the days of `fixtures.ts`: it is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * Each one says its own step, as the server does. `rangeOf` is the stand-in for the server: it
 * picks the days and the people that were asked for, and counts the line at the top as
 * `apps/companies/meeting_range.py` does.
 *
 * Made-up names only: Northwind, Sample Logistics, Sample Labs, Sample Health, Jo Sample, Sam and
 * Priya.
 */
import type { MeetingRange, MeetingRangeItem } from '@/api/hooks/meetings'
import { MELBOURNE, melbourneMidnight, NORTHWIND, NOW, THIS_MONDAY } from './fixtures'

const DAY = 86_400_000

export function clientMeeting(
  overrides: Partial<MeetingRangeItem> & Pick<MeetingRangeItem, 'key'>,
): MeetingRangeItem {
  const [kind, id = ''] = overrides.key.split(':')
  return {
    meeting_id: kind === 'meeting' ? id : null,
    booking_id: kind === 'booking' ? id : null,
    title: 'Fit-out meeting',
    starts_at: '2026-12-09T03:00:00Z',
    ends_at: '2026-12-09T04:00:00Z',
    company_key: 'company-1',
    company_name: 'Northwind',
    where: 'online',
    platform: 'teams',
    place: null,
    people: ['Sam'],
    more_people: 0,
    pre_read: null,
    follow_up: 'not_yet',
    step: 'to_prepare',
    button: 'draft_it',
    owner_name: 'Jo Sample',
    mine: true,
    booked_here: kind === 'booking',
    typed: kind === 'form',
    join_url: null,
    ...overrides,
  }
}

/** Friday 4 December, 3:00 to 4:00 pm, from HubSpot: nothing was written about it yet. */
export const LABS_LAST_FRIDAY = clientMeeting({
  key: 'meeting:9001',
  title: 'Floor plan questions',
  starts_at: '2026-12-04T04:00:00Z',
  ends_at: '2026-12-04T05:00:00Z',
  company_key: 'company-3',
  company_name: 'Sample Labs',
  people: ['Priya'],
  pre_read: null,
  follow_up: 'waiting',
  step: 'needs_follow_up',
  button: 'log_meeting',
})
/** Monday 11:00 to 11:30 am: held, with its notes. */
export const LOGISTICS_MONDAY = clientMeeting({
  key: 'meeting:9002',
  title: 'Lease dates',
  starts_at: '2026-12-07T00:00:00Z',
  ends_at: '2026-12-07T00:30:00Z',
  company_key: 'company-2',
  company_name: 'Sample Logistics',
  people: ['Sam', 'Priya'],
  follow_up: 'notes',
  step: 'done',
  button: null,
})
/** Monday 3:00 to 4:00 pm, booked here: "How did it go?" waits. */
export const HEALTH_MONDAY = clientMeeting({
  key: 'booking:0c0c0c0c-1111-2222-3333-444444444444',
  meeting_id: '9003',
  title: 'Sample Health site meeting',
  starts_at: '2026-12-07T04:00:00Z',
  ends_at: '2026-12-07T05:00:00Z',
  company_key: 'company-4',
  company_name: 'Sample Health',
  where: 'in_person',
  platform: null,
  place: '12 Sample Street, Melbourne',
  people: ['Priya'],
  pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000003', status: 'sent', sent_at: null },
  follow_up: 'waiting',
  step: 'needs_follow_up',
  button: 'how_did_it_go',
})
/** Tuesday 10:00 to 11:00 am, under way: the one booked here that Outlook has too. */
export const NORTHWIND_TODAY = clientMeeting({
  key: `booking:${NORTHWIND.booking_id ?? ''}`,
  meeting_id: '9004',
  title: NORTHWIND.title,
  starts_at: NORTHWIND.starts_at,
  ends_at: NORTHWIND.ends_at,
  where: 'in_person',
  platform: null,
  place: NORTHWIND.place,
  pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000004', status: 'draft', sent_at: null },
  step: 'ready',
  button: 'open_pre_read',
})
/** Wednesday 2:00 to 3:00 pm, from HubSpot, on Teams: its pre-read isn't started. */
export const LOGISTICS_WEDNESDAY = clientMeeting({
  key: 'meeting:9005',
  title: 'Sample Logistics growth plans',
  starts_at: '2026-12-09T03:00:00Z',
  ends_at: '2026-12-09T04:00:00Z',
  company_key: 'company-2',
  company_name: 'Sample Logistics',
  people: ['Sam', 'Priya'],
})
/** Thursday 11:00 to 11:30 am, from HubSpot, in person: its pre-read is ready. */
export const LABS_THURSDAY = clientMeeting({
  key: 'meeting:9006',
  title: 'Test fit for Sample Labs',
  starts_at: '2026-12-10T00:00:00Z',
  ends_at: '2026-12-10T00:30:00Z',
  company_key: 'company-3',
  company_name: 'Sample Labs',
  where: 'in_person',
  platform: null,
  place: 'Level 2, 40 Sample Road',
  people: ['Priya'],
  more_people: 2,
  pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000006', status: 'draft', sent_at: null },
  step: 'ready',
  button: 'open_pre_read',
})
/** Friday 9:00 to 10:00 am, from HubSpot: called off. */
export const HEALTH_CANCELLED = clientMeeting({
  key: 'meeting:9007',
  title: 'Second site meeting',
  starts_at: '2026-12-10T22:00:00Z',
  ends_at: '2026-12-10T23:00:00Z',
  company_key: 'company-4',
  company_name: 'Sample Health',
  follow_up: 'none',
  step: 'cancelled',
  button: null,
})
/** Wednesday 10:00 to 11:00 am, booked here by a teammate: no booking I may open. */
export const TEAM_WEDNESDAY = clientMeeting({
  key: 'booking:0d0d0d0d-1111-2222-3333-444444444444',
  meeting_id: '9008',
  booking_id: null,
  title: 'Sample Health kick-off',
  starts_at: '2026-12-08T23:00:00Z',
  ends_at: '2026-12-09T00:00:00Z',
  company_key: 'company-4',
  company_name: 'Sample Health',
  step: 'ready',
  button: null,
  pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000008', status: 'sent', sent_at: null },
  owner_name: 'Priya',
  mine: false,
})
/** Tuesday 15 December, 9:30 to 10:30 am: next week, typed by hand for its pre-read. */
export const TYPED_NEXT_WEEK = clientMeeting({
  key: 'form:0e0e0e0e-1111-2222-3333-444444444444',
  title: 'Coffee with Sam',
  starts_at: '2026-12-14T22:30:00Z',
  ends_at: '2026-12-14T23:30:00Z',
  company_name: 'Northwind',
  where: 'in_person',
  platform: null,
  pre_read: { id: '0e0e0e0e-1111-2222-3333-444444444444', status: 'draft', sent_at: null },
  follow_up: 'none',
  step: 'ready',
  button: 'open_pre_read',
})

/** Everyone's, the soonest first. */
export const MEETINGS: MeetingRangeItem[] = [
  LABS_LAST_FRIDAY,
  LOGISTICS_MONDAY,
  HEALTH_MONDAY,
  NORTHWIND_TODAY,
  TEAM_WEDNESDAY,
  LOGISTICS_WEDNESDAY,
  LABS_THURSDAY,
  HEALTH_CANCELLED,
  TYPED_NEXT_WEEK,
]

/** What the server says to an account that isn't linked to a HubSpot owner (`NOT_LINKED`). */
export const NOT_LINKED =
  "Your account isn't linked to a HubSpot owner yet, so this shows only the meetings you booked or typed in here. An admin can link you in Admin, People."

/** The days and the people asked for, as the address of the request says them. */
export interface RangeAsked {
  start?: string | null
  days?: number
  who?: MeetingRange['who']
}

/** The server's answer for these days, from everyone's meetings. */
export function rangeOf(
  meetings: readonly MeetingRangeItem[] = MEETINGS,
  { start = null, days = 7, who = 'mine' }: RangeAsked = {},
  overrides: Partial<MeetingRange> = {},
): MeetingRange {
  const from = start ?? THIS_MONDAY
  const now = Date.parse(NOW)
  const startsIn = (item: MeetingRangeItem, first: string, count: number): boolean => {
    const at = Date.parse(item.starts_at)
    const begins = Date.parse(melbourneMidnight(first))
    return at >= begins && at < begins + count * DAY
  }
  const sorted = [...meetings].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const mine = sorted.filter((item) => item.mine)
  // My team is everyone here: the tests' people are all in one team.
  const theirs = who === 'mine' ? mine : sorted
  const waits = (item: MeetingRangeItem): boolean => item.step === 'needs_follow_up'
  const myWeek = mine.filter((item) => startsIn(item, THIS_MONDAY, 7))
  const first = Date.parse(melbourneMidnight(from))
  return {
    start: from,
    days,
    time_zone: MELBOURNE,
    starts_at: new Date(first).toISOString(),
    ends_at: new Date(first + days * DAY).toISOString(),
    who,
    items: theirs.filter((item) => startsIn(item, from, days)),
    follow_ups: theirs.filter(waits),
    done_this_week: theirs.filter((item) => item.step === 'done' && startsIn(item, THIS_MONDAY, 7))
      .length,
    top: {
      week_start: THIS_MONDAY,
      next:
        mine.find((item) => item.step !== 'cancelled' && Date.parse(item.starts_at) > now) ?? null,
      this_week: myWeek.filter((item) => item.step !== 'cancelled').length,
      pre_reads_missing: myWeek.filter((item) => item.step === 'to_prepare').length,
      follow_ups_waiting: mine.filter(waits).length,
    },
    held_from: '2026-09-09',
    held_to: '2027-02-06',
    meetings_state: 'ready',
    sentence: null,
    linked: true,
    team_state: 'ready',
    team_names: ['Business development'],
    checked_at: '2026-12-07T23:05:00Z',
    syncing: false,
    sync_problem: null,
    ...overrides,
  }
}
