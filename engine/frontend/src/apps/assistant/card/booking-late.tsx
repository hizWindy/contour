/**
 * The Assistant's meeting card, loaded late (PLAN-V35 T6-4): the review card's own code doesn't
 * carry Calendar's booking card, so a call, a task or an email opens as fast as before. The first
 * meeting command of a visit loads it; nothing is drawn for that moment, as for the review card
 * itself (`host.tsx`).
 */
import { lazy, Suspense } from 'react'
import type { MeetingCardProps } from './booking'

const MeetingCard = lazy(() => import('./booking'))

export function MeetingCardLate(props: MeetingCardProps) {
  return (
    <Suspense fallback={null}>
      <MeetingCard {...props} />
    </Suspense>
  )
}
