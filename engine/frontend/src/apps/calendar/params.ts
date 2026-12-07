/**
 * The Calendar tab's address (PLAN-V35 T6-9): the week shown is in it, as its Monday
 * (`?week=2026-12-14`). This week has none, so the tab's plain address is always this week.
 */
import { mondayOf, readDay } from './time'

/** The address's word for the week shown. */
export const WEEK_PARAM = 'week'

/** The week the address asks for, as its Monday, or null for this week (or a day that isn't one). */
export function weekFrom(params: URLSearchParams): string | null {
  const day = readDay(params.get(WEEK_PARAM))
  return day === null ? null : mondayOf(day)
}

/**
 * What else the tab's address can ask for (PLAN-V35 T6-4, T6-7 and T6-8): the booking card
 * (`?book=1`, as Home's quick action and Ctrl+K open it), a booked meeting's brief
 * (`?booking=<id>`, Today's "Brief" item) and "How did it go?" (`?follow_up=<id>`).
 */
export const BRIEF_PARAM = 'booking'
export const FOLLOW_UP_PARAM = 'follow_up'

const BOOKING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A booking's id from the address, or null for anything that isn't one. */
export function bookingIdFrom(params: URLSearchParams, name: string): string | null {
  const value = params.get(name)
  return value !== null && BOOKING_ID.test(value) ? value.toLowerCase() : null
}
