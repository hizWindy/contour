/**
 * The Finance card on Home (PLAN-V35 T2-4, T3-5): my newest claims with the step each is at, for
 * an approver how many claims wait for one, and for someone who codes the card what the oldest
 * open month still needs. It shows to everyone who sees Finance, which is anyone signed in.
 *
 * The frame is in the first visit; the lines and the requests they make load late
 * (`home-lines.tsx`), and keep their room while they come, so no other card moves.
 */
import { ArrowRight, ReceiptText } from 'lucide-react'
import { Suspense } from 'react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { FinanceHomeLines } from './parts'
import { MY_CLAIMS_PATH } from './paths'
import { FINANCE, OPEN_FINANCE } from './names'

const TITLE_ID = 'home-finance'
/** How many of my newest claims the card lists. */
export const HOME_SHOWN = 3

/** The lines' own size, so nothing jumps when they come. */
export function HomeLinesRoom() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-1.5">
      <Skeleton className="h-4 w-28" />
      {Array.from({ length: HOME_SHOWN }, (_, index) => (
        <Skeleton key={index} className="h-10 w-full touch:h-12" />
      ))}
    </div>
  )
}

export function FinanceHomeCard() {
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-5">
      <div className="flex items-center gap-3 px-6">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
        >
          <ReceiptText className="size-5" />
        </span>
        <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
          {FINANCE}
        </h2>
        <Link
          to={MY_CLAIMS_PATH}
          aria-label={OPEN_FINANCE}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          Open
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <div className="flex flex-col gap-4 px-6">
        <Suspense fallback={<HomeLinesRoom />}>
          <FinanceHomeLines />
        </Suspense>
      </div>
    </Card>
  )
}
