/** What a booking card starts from, and what it asks the server (`start.ts`). */
import { describe, expect, it } from 'vitest'
import type { BookingDraftIn } from '@/api/hooks/bookings'
import { BOOKING_ID, MEET_LINK, WED_10, ZOOM_LINK } from './fixtures'
import { draftBody, fieldsFrom, type BookingFields, type BookingStart } from './start'

const ABOUT = 'Show the two test fits. Ask about the lease.'

describe('fieldsFrom', () => {
  it('takes what is known where the card was opened', () => {
    const start: BookingStart = {
      source: 'call_note',
      companyId: '9001',
      companyName: ' Northwind ',
      who: 'Jo',
      day: 'Tuesday',
      time: 'at 10',
      placeKind: 'their_office',
    }
    expect(fieldsFrom(start)).toMatchObject({
      companyId: '9001',
      companyName: 'Northwind',
      who: 'Jo',
      day: 'Tuesday',
      time: 'at 10',
      placeKind: 'their_office',
      title: null,
      logToHubspot: null,
    })
  })

  it('a platform that was said makes it an online meeting', () => {
    expect(
      fieldsFrom({ source: 'assistant', onlineWith: 'zoom', about: ` ${ABOUT} ` }),
    ).toMatchObject({ placeKind: 'online', onlineWith: 'zoom', about: ABOUT, aboutInInvite: false })
  })

  it('leaves out a company that isn’t in HubSpot', () => {
    expect(fieldsFrom({ source: 'call_prep', companyId: 'lead:7' }).companyId).toBeNull()
  })

  // PLAN-V41 T1-2: a typed title had nowhere to go before, so a card that came back lost it.
  it('a card that comes back has every value as it was typed, a title too', () => {
    const typed: BookingFields = {
      companyId: '9002',
      companyName: 'Sample Logistics',
      contactId: '7003',
      who: null,
      startsAt: null,
      day: '2026-12-10',
      time: '14:30',
      pickedDay: '2026-12-10',
      minutes: 45,
      placeKind: 'online',
      place: null,
      onlineWith: 'meet',
      links: { zoom: ` ${ZOOM_LINK} `, meet: MEET_LINK },
      title: 'Floor plans with Sample Logistics',
      about: ABOUT,
      aboutInInvite: true,
      logToHubspot: false,
    }
    const start: BookingStart = {
      source: 'calendar',
      companyId: '9001',
      companyName: 'Northwind',
      startsAt: WED_10,
      typed,
      sendKey: 'the-first-key',
    }
    expect(fieldsFrom(start)).toEqual(typed)
  })

  // A card this browser kept before the deploy has no platform, no link and no "What it's about".
  it('a card kept from before T2-8 gets the parts it doesn’t have', () => {
    const kept = { companyId: '9001', placeKind: 'online', title: 'Floor plans' }
    const back = fieldsFrom({ source: 'calendar', typed: kept as unknown as BookingFields })
    expect(back).toEqual({
      ...fieldsFrom({ source: 'calendar' }),
      companyId: '9001',
      placeKind: 'online',
      title: 'Floor plans',
    })
    expect(back).toMatchObject({ onlineWith: null, links: {}, about: null, aboutInInvite: false })
  })
})

describe('draftBody', () => {
  it('asks only for what is known', () => {
    const start: BookingStart = { source: 'calendar' }
    expect(draftBody(start, fieldsFrom(start))).toEqual({})
  })

  it.each<[string, Partial<BookingFields>, BookingDraftIn]>([
    [
      'online with no platform picked: the server picks Microsoft Teams',
      { placeKind: 'online' },
      { place_kind: 'online' },
    ],
    [
      'Microsoft Teams, and never a link for it',
      { placeKind: 'online', onlineWith: 'teams', links: { zoom: ZOOM_LINK } },
      { place_kind: 'online', online_with: 'teams' },
    ],
    [
      'Zoom with its link',
      { placeKind: 'online', onlineWith: 'zoom', links: { zoom: ` ${ZOOM_LINK} ` } },
      { place_kind: 'online', online_with: 'zoom', join_url: ZOOM_LINK },
    ],
    [
      'Google Meet with its own link, never Zoom’s',
      { placeKind: 'online', onlineWith: 'meet', links: { zoom: ZOOM_LINK } },
      { place_kind: 'online', online_with: 'meet' },
    ],
    [
      'an office, after a look at Zoom',
      { placeKind: 'our_office', onlineWith: 'zoom', links: { zoom: ZOOM_LINK } },
      { place_kind: 'our_office' },
    ],
    ['what it’s about, for our team', { about: ` ${ABOUT} ` }, { about: ABOUT }],
    [
      'what it’s about, for the client too',
      { about: ABOUT, aboutInInvite: true },
      { about: ABOUT, about_in_invite: true },
    ],
    ['the switch on with nothing typed', { about: '  ', aboutInInvite: true }, {}],
  ])('%s', (_name, changes, expected) => {
    const start: BookingStart = { source: 'calendar' }
    expect(draftBody(start, { ...fieldsFrom(start), ...changes })).toEqual(expected)
  })

  it('asks for the deal only with the company it came with', () => {
    const start: BookingStart = { source: 'calendar', companyId: '9001', dealId: '7001' }
    expect(draftBody(start, fieldsFrom(start))).toEqual({ company_id: '9001', deal_id: '7001' })
    const other = { ...fieldsFrom(start), companyId: '9002' }
    expect(draftBody(start, other)).toEqual({ company_id: '9002' })
  })

  it('a move asks where, and never what it’s about: it doesn’t send the invite', () => {
    const start: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }
    const fields: BookingFields = {
      ...fieldsFrom(start),
      placeKind: 'online',
      onlineWith: 'meet',
      links: { meet: MEET_LINK },
      about: ABOUT,
      aboutInInvite: true,
    }
    expect(draftBody(start, fields)).toEqual({
      booking_id: BOOKING_ID,
      place_kind: 'online',
      online_with: 'meet',
      join_url: MEET_LINK,
    })
  })

  it('a move asks with its booking, and only with what was changed', () => {
    const start: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }
    const fields = { ...fieldsFrom(start), day: '2026-12-10', time: '14:00' }
    expect(draftBody(start, fields)).toEqual({
      booking_id: BOOKING_ID,
      day: '2026-12-10',
      time: '14:00',
    })
  })
})
