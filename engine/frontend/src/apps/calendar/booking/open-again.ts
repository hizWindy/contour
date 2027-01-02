/**
 * Open, in a message about "How did it go?" once its panel is closed (PLAN-V41 T3-9): what was
 * written isn't in HubSpot, and it is kept (`follow-up-kept.ts`). Open brings the panel back as it
 * was left, over the look and the days that Calendar shows by then, or on Calendar from another page.
 *
 * Once the panel is open again, by this or by the meeting's own button, the message goes.
 */
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast, type ExternalToast } from 'sonner'
import { leaveMessage } from '@/lib/message-focus'
import { FOLLOW_UP_PARAM, withOpen } from '../address'
import { CALENDAR_PATH } from '../words'
import { OPEN } from './words'

/** Long enough to read it and reach Open, as the top bar's "ready" message. */
const SHOWN_MS = 10_000

/** The panel's address. The look and the days stay when Calendar is the page on screen. */
function addressOf(bookingId: string): string {
  const { pathname, search } = window.location
  const now = new URLSearchParams(pathname === CALENDAR_PATH ? search : '')
  const open = withOpen(now, { name: FOLLOW_UP_PARAM, value: bookingId })
  return `${CALENDAR_PATH}?${open.toString()}`
}

/** What such a message carries: one a meeting, its time on screen, and Open. */
export function useOpenAgain(bookingId: string): ExternalToast {
  const navigate = useNavigate()
  const id = `follow-up-${bookingId}`
  useEffect(() => {
    toast.dismiss(id)
  }, [id])
  return {
    id,
    duration: SHOWN_MS,
    action: {
      label: OPEN,
      onClick: () => {
        leaveMessage()
        void navigate(addressOf(bookingId), { preventScrollReset: true })
      },
    },
  }
}
