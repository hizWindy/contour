/**
 * "Needs you today" on Home (PLAN-V31 T3-2, choice 25): Home is "my day", and this comes first,
 * right under the greeting. The top 3 of Today, each a link to where its work is, then "See all
 * in Today", where the whole list stays (`needs-you-rows.tsx` says how the 3 are picked).
 *
 * - **In the first visit:** only this frame, its title and its link, so Home draws them at once.
 *   The rows load late (`parts.ts`), with Today's hooks and words.
 * - **The rows' room is kept** while their code or Today's answer comes: 3 rows, still, and grey
 *   only after 200ms (DESIGN.md "Loading"), so nothing under them jumps when they come. The frame
 *   hands this room to the rows (`pending`), for while Today's answer comes.
 * - **Who sees it:** anyone who sees the Assistant (the Call logs or the Meetings tick). Home draws
 *   it only for them (`AppModule.homeToday`).
 */
import { ArrowRight } from 'lucide-react'
import { Suspense } from 'react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import { NEEDS_YOU_COUNT, ROW } from './needs-you-shape'
import { NeedsYouRows } from './parts'
import { TODAY_PATH } from './paths'
import { LOADING_NEEDS_YOU, NEEDS_YOU_TODAY, SEE_ALL_IN_TODAY } from './words'

const TITLE_ID = 'home-needs-you'

/** The rows' room while they come: still, and grey only after 200ms. */
function NeedsYouPending() {
  const shown = useAfter()
  const bar = (width: string) =>
    cn('inline-block h-3.5 rounded-sm align-middle', width, shown ? 'bg-muted' : 'invisible')
  return (
    <div role="status" className="flex flex-col divide-y border-y">
      <span className="sr-only">{LOADING_NEEDS_YOU}</span>
      {Array.from({ length: NEEDS_YOU_COUNT }, (_, index) => (
        <span key={index} aria-hidden="true" className={ROW}>
          <span className="size-4 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-ui">
              <span className={bar('w-2/3')} />
            </span>
            <span className="text-caption">
              <span className={bar('w-1/3')} />
            </span>
          </span>
        </span>
      ))}
    </div>
  )
}

export function NeedsYouToday() {
  const pending = <NeedsYouPending />
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-4">
      <h2 id={TITLE_ID} className="px-6 text-section font-semibold text-foreground">
        {NEEDS_YOU_TODAY}
      </h2>
      <Suspense fallback={pending}>
        <NeedsYouRows pending={pending} />
      </Suspense>
      <div className="mt-auto px-6">
        <Link
          to={TODAY_PATH}
          className="inline-flex items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          {SEE_ALL_IN_TODAY}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </Card>
  )
}
