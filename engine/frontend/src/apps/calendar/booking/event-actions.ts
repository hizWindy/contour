/**
 * What a booked event's card can do (PLAN-V35 T6-4 and T6-7): open its brief, move it and cancel
 * it. The Calendar tab provides it, and holds the boxes each opens; the week view only presses.
 * A file with no imports of its own beyond React, so the week view stays as small as it was.
 *
 * With no provider (Home's card, a test of the week alone) an event shows no buttons.
 */
import { createContext, use } from 'react'

export interface EventActions {
  /** The person may change bookings: a Viewer reads the brief only. */
  canWrite: boolean
  /** The time now (ms), a minute at a time: a meeting that has ended can't be moved or cancelled. */
  now: number
  /**
   * What its Move says while a change to it is on its way: "Moving…" (PLAN-V41 T1-2). Move and
   * Cancel are off then: a second change would meet the first. Null: they are on.
   */
  offWords: (bookingId: string) => string | null
  /** The brief's address, for a link: `/calendar?booking=<id>`, with the week kept. */
  briefHref: (bookingId: string) => string
  /** Opens the booking card to move it. `eventId` gets the focus back. */
  move: (bookingId: string, eventId: string) => void
  /** Asks once, then cancels it. `eventId` gets the focus back. */
  cancel: (bookingId: string, eventId: string) => void
}

export const EventActionsContext = createContext<EventActions | null>(null)

export function useEventActions(): EventActions | null {
  return use(EventActionsContext)
}

/** The event's own button on the week view, to give the focus back to. */
export function eventButton(eventId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(eventId)}"]`)
}
