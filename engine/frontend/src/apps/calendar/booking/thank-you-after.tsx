/**
 * The thank-you email under "How did it go?" (PLAN-V41 T3-4, choice 36), in a file of its own, so the
 * panel has one line of it. The email itself is Meetings' (`companies/meetings/thank-you.tsx`).
 *
 * It shows under whatever the panel says, answered or not: the top bar's "Running" sign opens it at
 * `/calendar?follow_up=<id>`, and the meeting's notes may have gone to HubSpot another way. Whether
 * the panel stays open for it after an answer is `use-after-answer.ts`.
 */
import { useEffect, useRef } from 'react'
import type { Booking } from '@/api/hooks/bookings'
import { ThankYouEmail } from '@/apps/companies/meetings/thank-you'

/**
 * Once the question is answered, its card goes with the focus in it: the focus goes to the panel,
 * as when it opened, and not to the top of the page.
 */
function useFocusAfterAnswer(followUp: Booking['follow_up'] | undefined): void {
  const before = useRef(followUp)
  useEffect(() => {
    const answered = before.current !== undefined && before.current !== followUp
    before.current = followUp
    if (!answered || document.activeElement !== document.body) return
    document
      .querySelector('[data-slot="follow-up-panel"]')
      ?.closest<HTMLElement>('[role="dialog"]')
      ?.focus({ preventScroll: true })
  }, [followUp])
}

export function ThankYouAfter({ booking }: { booking: Booking | undefined }) {
  useFocusAfterAnswer(booking?.follow_up)
  return booking ? (
    <ThankYouEmail
      of={{ bookingId: booking.id }}
      companyName={booking.company?.name}
      level={3}
      className="mt-5 border-t pt-5"
    />
  ) : null
}
