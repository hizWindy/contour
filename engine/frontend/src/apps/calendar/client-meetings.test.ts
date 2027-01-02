/**
 * One meeting, one box (PLAN-V41 choices 12 and 13): client meetings from our own copy among the
 * events of Outlook.
 */
import { describe, expect, it } from 'vitest'
import { asEvent, endOf, itemsOn, withClientMeetings } from './client-meetings'
import { event, NORTHWIND, STAND_UP } from './fixtures'
import {
  clientMeeting,
  HEALTH_CANCELLED,
  LABS_THURSDAY,
  LOGISTICS_WEDNESDAY,
  NORTHWIND_TODAY,
  TEAM_WEDNESDAY,
} from './fixtures-meetings'

const ids = (events: readonly { id: string }[]): string[] => events.map(({ id }) => id)

describe('the same meeting', () => {
  it('is joined by its booking, whatever its title and time say', () => {
    const moved = clientMeeting({
      ...NORTHWIND_TODAY,
      title: 'Northwind: fit-out',
      starts_at: '2026-12-08T01:00:00Z',
      ends_at: '2026-12-08T02:00:00Z',
    })
    const shown = withClientMeetings([STAND_UP, NORTHWIND], [moved])
    expect(ids(shown)).toEqual([STAND_UP.id, NORTHWIND.id])
    // Outlook's own words and time, with what we know of it.
    expect(shown[1]).toMatchObject({ title: NORTHWIND.title, starts_at: NORTHWIND.starts_at })
    expect(shown[1]?.client).toBe(moved)
    expect(shown[0]?.client).toBeUndefined()
  })

  it('is joined by the same start and the same title, when it wasn’t booked here', () => {
    const inOutlook = event({
      id: 'e-logistics',
      title: '  Sample Logistics  GROWTH plans ',
      starts_at: LOGISTICS_WEDNESDAY.starts_at,
      ends_at: LOGISTICS_WEDNESDAY.ends_at ?? '',
    })
    const shown = withClientMeetings([inOutlook], [LOGISTICS_WEDNESDAY])
    expect(ids(shown)).toEqual(['e-logistics'])
    expect(shown[0]).toMatchObject({ company_name: 'Sample Logistics', place: 'Teams' })
    expect(shown[0]?.client?.step).toBe('to_prepare')
  })

  it.each([
    ['another start', { starts_at: '2026-12-09T03:15:00Z' }],
    ['another title', { title: 'Sample Logistics' }],
    ['an all-day event', { all_day: true }],
    ['a booking of another meeting', { booking_id: 'other', booked_here: true }],
  ])('isn’t %s', (_, changes) => {
    const item = clientMeeting({ ...LOGISTICS_WEDNESDAY, booking_id: 'mine' })
    const other = event({
      id: 'e-other',
      title: item.title,
      starts_at: item.starts_at,
      ends_at: item.ends_at ?? '',
      ...changes,
    })
    expect(ids(withClientMeetings([other], [item]))).toEqual(['e-other', item.key])
  })

  it.each([
    ['Call Jo on 0400 000 000', 'Call Jo on [number left out]'],
    ['Priya (+61 8 9000 0000), site talk', 'Priya ([number left out]), site talk'],
    ['Sample Logistics, jo@sample.example', 'Sample Logistics, [email left out]'],
    // A date has 8 digits too, and our copy keeps it.
    ['Lease of 31-03-2028, level 3', 'Lease of 31-03-2028, level 3'],
  ])('is one box for "%s", which our copy has as "%s"', (theirs, ours) => {
    const item = clientMeeting({ ...LOGISTICS_WEDNESDAY, title: ours })
    const inOutlook = event({
      id: 'e-one',
      title: theirs,
      starts_at: item.starts_at,
      ends_at: item.ends_at ?? '',
    })
    const shown = withClientMeetings([inOutlook], [item])
    expect(ids(shown)).toEqual(['e-one'])
    expect(shown[0]?.title).toBe(theirs) // Outlook's own words stay
    // A number that isn't there is another title.
    const other = { ...inOutlook, title: 'Call Sam on Friday' }
    expect(withClientMeetings([other], [item])).toHaveLength(2)
  })

  it('two with the same start and title are two boxes, one each', () => {
    const twin = clientMeeting({ ...LOGISTICS_WEDNESDAY, key: 'meeting:9105' })
    const inOutlook = event({
      id: 'e-one',
      title: twin.title,
      starts_at: twin.starts_at,
      ends_at: twin.ends_at ?? '',
    })
    const shown = withClientMeetings([inOutlook], [LOGISTICS_WEDNESDAY, twin])
    expect(ids(shown)).toEqual(['e-one', 'meeting:9105'])
    expect(shown[0]?.client?.key).toBe(LOGISTICS_WEDNESDAY.key)
  })
})

describe('one that Outlook doesn’t have', () => {
  it('has a box of its own, from our copy', () => {
    const shown = withClientMeetings([STAND_UP], [LABS_THURSDAY, TEAM_WEDNESDAY])
    expect(ids(shown)).toEqual([STAND_UP.id, LABS_THURSDAY.key, TEAM_WEDNESDAY.key])
    expect(shown[1]).toMatchObject({
      title: 'Test fit for Sample Labs',
      place: 'Level 2, 40 Sample Road',
      company_name: 'Sample Labs',
      booked_here: false,
      all_day: false,
    })
    // A teammate's booking isn't mine to open.
    expect(shown[2]).toMatchObject({ booked_here: true, booking_id: null })
  })

  it('lasts an hour when nobody said when it ends, as the server counts it', () => {
    expect(endOf({ starts_at: '2026-12-09T03:00:00Z', ends_at: null })).toBe(
      '2026-12-09T04:00:00.000Z',
    )
    expect(endOf({ starts_at: '2026-12-09T03:00:00Z', ends_at: '2026-12-09T02:00:00Z' })).toBe(
      '2026-12-09T04:00:00.000Z',
    )
    expect(asEvent(clientMeeting({ key: 'meeting:1', ends_at: null })).ends_at).toBe(
      '2026-12-09T04:00:00.000Z',
    )
  })
})

describe('a cancelled one', () => {
  it('shows only while Outlook still has it', () => {
    expect(withClientMeetings([STAND_UP], [HEALTH_CANCELLED])).toEqual([STAND_UP])
    const still = event({
      id: 'e-still',
      title: HEALTH_CANCELLED.title,
      starts_at: HEALTH_CANCELLED.starts_at,
      ends_at: HEALTH_CANCELLED.ends_at ?? '',
    })
    expect(withClientMeetings([still], [HEALTH_CANCELLED])[0]?.client?.step).toBe('cancelled')
  })

  it('never takes the place of the one booked again at the same time', () => {
    const again = clientMeeting({ ...HEALTH_CANCELLED, key: 'meeting:9107', step: 'to_prepare' })
    const inOutlook = event({
      id: 'e-again',
      title: again.title,
      starts_at: again.starts_at,
      ends_at: again.ends_at ?? '',
    })
    const shown = withClientMeetings([inOutlook], [HEALTH_CANCELLED, again])
    expect(ids(shown)).toEqual(['e-again'])
    expect(shown[0]?.client?.key).toBe('meeting:9107')
  })
})

it('changes nothing for someone with no client meetings', () => {
  const events = [STAND_UP, NORTHWIND]
  expect(withClientMeetings(events, [])).toBe(events)
})

describe('the meetings of some days', () => {
  it('are the ones that start on them, on the person’s own clock', () => {
    // 10:00 to 11:00 pm on Wednesday in Melbourne, and still Wednesday afternoon in London.
    const late = clientMeeting({ key: 'meeting:1', starts_at: '2026-12-09T13:30:00Z' })
    const all = [NORTHWIND_TODAY, LOGISTICS_WEDNESDAY, late]
    const on = (days: string[], zone: string): string[] =>
      itemsOn(all, days, zone).map((item) => item.key)
    expect(on(['2026-12-09'], 'Australia/Melbourne')).toEqual([LOGISTICS_WEDNESDAY.key])
    expect(on(['2026-12-10'], 'Australia/Melbourne')).toEqual([late.key])
    expect(on(['2026-12-09'], 'Europe/London')).toEqual([LOGISTICS_WEDNESDAY.key, late.key])
    expect(on([], 'Australia/Melbourne')).toEqual([])
  })

  it('leave out one whose start can’t be read', () => {
    const unreadable = clientMeeting({ key: 'meeting:1', starts_at: 'soon' })
    expect(itemsOn([unreadable], ['2026-12-09'], 'Australia/Melbourne')).toEqual([])
  })
})
