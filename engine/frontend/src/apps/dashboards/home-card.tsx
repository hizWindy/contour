/**
 * Reporting on Home (PLAN-V31 T3-2, choice 25): a slim card for "how are we doing", after the
 * Lead Finder's and Companies' cards. One line for each module this person may open, with its
 * status in its word and icon and its headline number, each a link into the module (whole team).
 *
 * - **In the first visit:** only this frame: the title and "Open", drawn at once. The lines load
 *   late (`home-lines.tsx`), so the Reporting hooks stay out of the first visit, as the tab's own
 *   prefetch does (`module.tsx`).
 * - **The lines' room is kept** while they come: one line for each module this person has the tick
 *   for, still, and grey only after 200ms, so the cards under it don't jump. The frame hands this
 *   room to the lines (`pending`), for while their list comes.
 * - **Only what the person may see:** the server lists only the modules they have the tick for, and
 *   the lines leave out any other too, and any module this website hasn't built a page for.
 * - **No colour of its own:** its tile is Stone, as on the menu (`module.tsx`).
 */
import { ArrowRight, LayoutDashboard } from 'lucide-react'
import { lazy, Suspense, type ComponentType } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { canOpenDashboard } from '@/auth/can'
import { Card } from '@/components/ui/card'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import type { ReportingLinesProps } from './home-lines'
import { LINE } from './home-shape'
import { LOADING_REPORTING, OPEN_REPORTING, REPORTING_NAME } from './names'
import { BUILT_MODULES, REPORTING_PATH } from './params'

const TITLE_ID = 'home-reporting'

/** The lines' room while they come: one for each module this person may open, after 200ms. */
function ReportingPending() {
  const shown = useAfter()
  const me = useMe().data
  const count = Math.max(1, BUILT_MODULES.filter((key) => canOpenDashboard(me, key)).length)
  return (
    <div role="status" className="flex flex-col divide-y border-y">
      <span className="sr-only">{LOADING_REPORTING}</span>
      {Array.from({ length: count }, (_, index) => (
        <span key={index} aria-hidden="true" className={LINE}>
          <span className={cn('flex flex-1 flex-col gap-1', !shown && 'invisible')}>
            <span className="block h-5 w-1/2 rounded-sm bg-muted" />
            <span className="block h-4 w-1/3 rounded-sm bg-muted" />
          </span>
        </span>
      ))}
    </div>
  )
}

/** The lines' code couldn't be downloaded (an old file gone after a deploy): "Open" still works. */
function NoLines(): null {
  return null
}

const ReportingLines = lazy(async (): Promise<{ default: ComponentType<ReportingLinesProps> }> => {
  try {
    return await import('./home-lines')
  } catch {
    return { default: NoLines }
  }
})

export function ReportingHomeCard() {
  const pending = <ReportingPending />
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-4">
      <div className="flex items-center gap-3 px-6">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
        >
          <LayoutDashboard className="size-5" />
        </span>
        <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
          {REPORTING_NAME}
        </h2>
        <Link
          to={REPORTING_PATH}
          aria-label={OPEN_REPORTING}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          Open
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <Suspense fallback={pending}>
        <ReportingLines pending={pending} />
      </Suspense>
    </Card>
  )
}
