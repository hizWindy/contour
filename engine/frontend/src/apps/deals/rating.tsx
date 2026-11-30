/**
 * A deal's rating (PLAN-V29 choice 31): green with no flag, amber with one, red with two or more
 * (TBC with Levi, L8). Like a result, it is an icon, a word and its colour, never colour alone:
 * Olive for green, Ochre for amber and Terracotta for red, the badges' own state colours. Which
 * colours a rating takes is TBC at Al-khair's look: DESIGN.md keeps colour for results.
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
