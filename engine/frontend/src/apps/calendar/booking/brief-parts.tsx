/**
 * Two parts of the brief before a meeting (PLAN-V41 T2-8), and the shape every part of it has. The
 * brief itself is `brief-panel.tsx`.
 *
 * - **Where it is,** with "Join" for an online one until it is over. When Outlook gave it no Teams
 *   link, it says so, and "Open in Outlook" at the foot is where one can be added.
 * - **What it's about,** as it was typed on the card, and who else sees it.
 */
import { TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import type { Booking } from '@/api/hooks/bookings'
import { useMinute } from '@/lib/use-minute'
import { joinBooking } from '../join'
import { JoinLink } from '../join-link'
import { ABOUT, briefWhere, GUEST_SEES_IT, NO_TEAMS_LINK, ONLY_YOUR_TEAM } from './words'

export function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="text-ui font-semibold text-foreground">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function WhereInBrief({ booking }: { booking: Booking }) {
  const now = useMinute()
  const join = joinBooking(booking, now)
  return (
    <>
      <p className="break-words text-muted-foreground">{briefWhere(booking)}</p>
      {booking.link_missing ? (
        <p data-slot="brief-no-link" className="flex items-start gap-2 text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{NO_TEAMS_LINK}</span>
        </p>
      ) : null}
      {join === null ? null : (
        <div className="mt-2">
          <JoinLink href={join} context={booking.title} />
        </div>
      )}
    </>
  )
}

export function AboutInBrief({ booking }: { booking: Booking }) {
  const words = booking.about?.trim()
  if (!words) return null
  return (
    <Part title={ABOUT}>
      <p className="max-w-prose break-words whitespace-pre-line text-foreground">{words}</p>
      <p className="text-caption text-muted-foreground">
        {booking.about_in_invite ? GUEST_SEES_IT : ONLY_YOUR_TEAM}
      </p>
    </Part>
  )
}
