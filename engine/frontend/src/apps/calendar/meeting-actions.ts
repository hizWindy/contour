/**
 * What a client meeting on the Calendar tab can do (PLAN-V41 T2-2 and choice 15): open its panel,
 * and take its one next step. The page provides it and holds what each opens (`overlays.tsx`).
 * Board's card, an event's small card, a row of the day list and the panel itself only press.
 *
 * With no provider (Home's card, a test of one part alone) a meeting shows no buttons.
 */
import { createContext, use } from 'react'
import type { MeetingRangeItem } from '@/api/hooks/meetings'

export interface MeetingActions {
  /** The address of its panel, with the look and the days on the screen kept. */
  hrefOf: (item: MeetingRangeItem) => string
  /** "How did it go?" after a meeting I booked, with the same kept. */
  followUpHref: (bookingId: string) => string
  /** The brief before a meeting I booked. */
  briefHref: (bookingId: string) => string
  /** Opens Log meeting. Null: this person can't log one. */
  logMeeting: ((item: MeetingRangeItem) => void) | null
  /** This person may start a pre-read, and say how a meeting went. */
  mayDraft: boolean
  mayFollowUp: boolean
}

export const MeetingActionsContext = createContext<MeetingActions | null>(null)

export function useMeetingActions(): MeetingActions | null {
  return use(MeetingActionsContext)
}
