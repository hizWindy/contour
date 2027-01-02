/**
 * What a booking on its way is called on the week, and on the button it came from (PLAN-V41 T1-2).
 * A file of its own: Home's card reads the week's marks (`../marks.ts`), and it shouldn't load
 * every word of the booking card for these few.
 */
export const BOOKING_MARK = 'Booking…'
export const MOVING_MARK = 'Moving…'
/** The button it came from, while nobody knows whether it is booked. */
export const UNSURE_MARK = 'Not confirmed yet'

/** What each mark means, under the week and in the event's small card. */
export const ON_ITS_WAY_WORDS = {
  booking: 'On its way to your Outlook.',
  moving: 'Its new time is on its way to your Outlook.',
} as const
