/** What a booking card starts from, and what it asks the server (`start.ts`). */
import { describe, expect, it } from 'vitest'
import { BOOKING_ID, WED_10 } from './fixtures'
import { draftBody, fieldsFrom, type BookingFields, type BookingStart } from './start'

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
      minutes: 45,
      placeKind: 'other',
      place: 'The cafe on Sample Street',
      title: 'Floor plans with Sample Logistics',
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
})

describe('draftBody', () => {
  it('asks only for what is known', () => {
    const start: BookingStart = { source: 'calendar' }
    expect(draftBody(start, fieldsFrom(start))).toEqual({})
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
