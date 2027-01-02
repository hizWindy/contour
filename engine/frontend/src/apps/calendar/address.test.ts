/**
 * One address for one meeting (PLAN-V41 T2-2): made here for every other page, and read back by
 * Calendar.
 */
import { describe, expect, it } from 'vitest'
import {
  bookingIdFrom,
  linkDay,
  meetingFrom,
  meetingHref,
  readMeetingKey,
  withMeeting,
  withOpen,
} from './address'

const ID = '0a0a0a0a-1111-2222-3333-444444444444'

describe('the address of a meeting', () => {
  it.each([
    [`booking:${ID}`, `/calendar?meeting=booking%3A${ID}`],
    ['meeting:9005', '/calendar?meeting=meeting%3A9005'],
    [`form:${ID}`, `/calendar?meeting=form%3A${ID}`],
  ])('%s', (key, href) => {
    expect(meetingHref(key)).toBe(href)
    expect(meetingFrom(new URL(href, 'https://example.test').searchParams)?.key).toBe(key)
  })

  it('says its day when the caller knows it', () => {
    expect(meetingHref(`booking:${ID}`, '2026-12-09')).toBe(
      `/calendar?meeting=booking%3A${ID}&on=2026-12-09`,
    )
  })

  it('needs the day only for a teammate’s booking', () => {
    const day = '2026-12-09'
    expect(linkDay({ key: `booking:${ID}`, booking_id: null }, day)).toBe(day)
    expect(linkDay({ key: `booking:${ID}`, booking_id: ID }, day)).toBeNull()
    expect(linkDay({ key: 'meeting:9005', booking_id: null }, day)).toBeNull()
  })
})

describe('reading a meeting’s key', () => {
  it('knows the three kinds', () => {
    expect(readMeetingKey(`booking:${ID}`)).toEqual({
      key: `booking:${ID}`,
      kind: 'booking',
      id: ID,
    })
    expect(readMeetingKey('meeting:9005')).toEqual({
      key: 'meeting:9005',
      kind: 'meeting',
      id: '9005',
    })
    expect(readMeetingKey(`form:${ID}`)).toEqual({ key: `form:${ID}`, kind: 'form', id: ID })
  })

  it.each([
    null,
    '',
    'meeting',
    'meeting:',
    'meeting:../auth/me',
    'meeting:9005/range',
    'booking:9005',
    `form:${ID}?x=1`,
    `note:${ID}`,
    ` booking:${ID}`,
  ])('opens nothing for %s', (value) => {
    expect(readMeetingKey(value)).toBeNull()
  })
})

describe('what is open over the page', () => {
  it('is one thing at a time, and the view stays', () => {
    const params = new URLSearchParams(`look=table&time=week&booking=${ID}&book=1&on=2026-12-09`)
    expect(withMeeting(params, 'meeting:9005').toString()).toBe(
      'look=table&time=week&meeting=meeting%3A9005',
    )
    expect(withOpen(params, { name: 'follow_up', value: ID }).toString()).toBe(
      `look=table&time=week&follow_up=${ID}`,
    )
    expect(withOpen(params, null).toString()).toBe('look=table&time=week')
  })

  it('reads the older addresses of a brief and of "How did it go?"', () => {
    const params = new URLSearchParams(`booking=${ID}`)
    expect(bookingIdFrom(params, 'booking')).toBe(ID)
    expect(bookingIdFrom(params, 'follow_up')).toBeNull()
    expect(bookingIdFrom(new URLSearchParams('booking=9005'), 'booking')).toBeNull()
  })
})
