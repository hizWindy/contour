/**
 * A deal's rating (PLAN-V29 choice 31; its words since PLAN-V32 T1-1, choice 8, TBC A2): On track
 * with no flag, Needs a look with one, Off track with two or more (the rules are TBC with Levi,
 * L8). Like a result, it is an icon, a word and its colour, never colour alone: Olive with a
 * circle and a tick, as Reporting's On track; Ochre with a triangle; Terracotta with an octagon.
 * The codes (`green`, `amber`, `red`) stay in the data, as `data-rating` here. Which colours a
 * rating takes is TBC at Al-khair's look: DESIGN.md keeps colour for results.
 */
import { CircleCheck, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { DealRating } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { RATING_WORDS } from './words'

const RATING_META: Record<
  DealRating,
  { icon: LucideIcon; variant: 'pass' | 'review' | 'destructive' }
> = {
  green: { icon: CircleCheck, variant: 'pass' },
  amber: { icon: TriangleAlert, variant: 'review' },
  red: { icon: OctagonAlert, variant: 'destructive' },
}

export function RatingMark({ rating, className }: { rating: DealRating; className?: string }) {
  const meta = RATING_META[rating]
  const Icon = meta.icon
  return (
    <Badge variant={meta.variant} data-rating={rating} className={className}>
      <Icon aria-hidden="true" />
      {RATING_WORDS[rating]}
    </Badge>
  )
}
