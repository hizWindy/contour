/**
 * What we promised, in the brief before a booked meeting (PLAN-V41 T3-3, choice 35): 3 at most,
 * then "And 2 more.". The brief itself is `apps/calendar/booking/brief-panel.tsx`.
 *
 * Code builds the brief from saved data, and its last line says so ("No AI wrote this."). AI found
 * the promises, so with them on show that line speaks for the rest (`BriefNote`).
 */
import type { Booking } from '@/api/hooks/bookings'
import { BRIEF_NOTE } from '@/apps/calendar/booking/words'
import { usePromised } from './use-promised'
import { WhatWePromised } from './what-we-promised'
import { REST_IS_SAVED_DATA } from './words'

const MOST = 3

export function PromisesInBrief({ company }: Pick<Booking, 'company'>) {
  return (
    <WhatWePromised companyKey={company?.id} companyName={company?.name} level={3} most={MOST} />
  )
}

/** The brief's last line. */
export function BriefNote({ company }: Pick<Booking, 'company'>) {
  const { list } = usePromised(company?.id, MOST)
  return (
    <p className="text-caption text-muted-foreground">{list ? REST_IS_SAVED_DATA : BRIEF_NOTE}</p>
  )
}
