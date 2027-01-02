/**
 * What "How did it go?" does once its answer is in HubSpot (PLAN-V41 T3-4, choice 36): it closes, as
 * it always did, unless a thank-you email is coming for the meeting. Then it stays, and the email is
 * written in front of the rep (`thank-you-after.tsx`).
 *
 * The server says whether one is coming. None comes for a no-show, with the helper off, or for
 * someone without the Meetings tick, who isn't asked about: for them it closes at once. So it does
 * when the server can't say, or takes too long.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { thankYouQueryOptions } from '@/api/hooks/thank-you'
import { useCan } from '@/auth/can'

/** The longest it waits to hear whether an email is coming. */
export const WAIT_MS = 2_000

export function useAfterAnswer(bookingId: string | null, onClose: () => void): () => void {
  const client = useQueryClient()
  const may = useCan('companies.meetings')
  // Another meeting's panel, or none, may be open by the time the server says.
  const open = useRef(bookingId)
  useEffect(() => {
    open.current = bookingId
    return () => {
      open.current = null
    }
  }, [bookingId])
  return () => {
    if (bookingId === null || !may) {
      onClose()
      return
    }
    const coming = client
      .fetchQuery({ ...thankYouQueryOptions({ bookingId }), staleTime: 0, retry: false })
      .then(
        (out) => out.state !== 'none',
        () => false,
      )
    const waited = new Promise<boolean>((resolve) => {
      window.setTimeout(resolve, WAIT_MS, false)
    })
    void Promise.race([coming, waited]).then((stays) => {
      if (!stays && open.current === bookingId) onClose()
    })
  }
}
