/**
 * My accounts (PLAN-V29 T4-2, choices 26 and 27): Research's second view, beside Reports. The
 * signed-in person's HubSpot companies most worth a call this month, from the monthly scan, best
 * first, a page of 50 at a time.
 *
 * - **First the answer:** how many are worth a call, and in which month; how many to jump on now;
 *   then, in the server's words, anything the list should say about its scan (like "ranked
 *   without news, because HubSpot names may not go to Claude yet"), and when the next scan runs.
 *   While the scan is off, it says so: the server's sentence when there is no list, ours over an
 *   older one.
 * - **One row a company,** in the server's order: "Jump on this now" first, with its badge, then
 *   the score. Each says where it is and how big, when it was last worked, and why it is worth a
 *   call: every reason with its source, day and page. The company opens its page on Companies, for
 *   people with the Companies tick (anyone else reads its name).
 * - **Empty:** the server's reason, in the serif voice: no HubSpot user, the scan is off or hasn't
 *   run, it is running, or no company showed a change.
 * - **Free:** our database only. A Viewer reads it too.
 *
 * The month and the page are in the address (`params.ts`), so Back and a link keep them.
 */
import { useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAccountPicks } from '@/api/hooks/accounts'
import type { AccountPick, AccountPicksPage } from '@/api/types'
import { useCan } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pager } from '@/components/pager'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  jumpWords,
  lastActivityWords,
  LOADING_PICKS,
  NO_PICKS,
  NO_PICKS_WHY,
  nextScanWords,
  pickedWords,
  PICKS_FAILED,
  PICKS_LABEL,
  rankWords,
  SCAN_OFF,
  staffWords,
  whyWords,
} from './account-words'
import {
  companyPath,
  picksQuery,
  PICKS_PAGE_SIZE,
  readAccounts,
  writeAccounts,
  type AccountsView,
} from './params'
import { JumpBadge, ReasonLine } from './reason'

/** The rows' shape while the first page loads: as tall as real rows, still, after 200 ms. */
function PicksPending() {
  return (
    <Pending label={LOADING_PICKS}>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-5 w-72 max-w-full" />
        <div className="flex flex-col divide-y rounded-lg border bg-card">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex flex-col gap-2 px-4 py-4 sm:px-6">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-64 max-w-full" />
              <Skeleton className="h-4 w-80 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </Pending>
  )
}

/** What the list says about itself: how many, its scan in the server's words, and the next one. */
function Summary({ page }: { page: AccountPicksPage }) {
  const jumps = page.items.filter((pick) => pick.jump).length
  const lines = [
    page.scan?.words?.trim() || null,
    page.scan_on ? null : SCAN_OFF,
    page.scan_on && page.next_scan_on ? nextScanWords(page.next_scan_on) : null,
  ].filter((line): line is string => line !== null)
  return (
    <div className="flex flex-col gap-1">
      {/* The view's heading: the answer, as Home's opening line is. */}
      <h2 className="text-body text-foreground">
        <span className="font-semibold">{pickedWords(page.total, page.month)}</span>
        {jumps > 0 ? ` ${jumpWords(jumps)}` : null}
      </h2>
      {lines.map((line) => (
        <p key={line} data-slot="picks-note" className="max-w-prose text-ui text-muted-foreground">
          {line}
        </p>
      ))}
    </div>
  )
}

function PickRow({ pick, canOpen }: { pick: AccountPick; canOpen: boolean }) {
  const titleId = useId()
  const where = [
    pick.city,
    pick.staff === null ? null : staffWords(pick.staff),
    lastActivityWords(pick.last_activity),
  ].filter(Boolean)
  return (
    <li
      aria-labelledby={titleId}
      data-slot="pick"
      data-jump={pick.jump || undefined}
      className="flex flex-col gap-3 px-4 py-4 sm:px-6"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="w-7 shrink-0 text-ui text-muted-foreground tabular-nums">
          <span aria-hidden="true">{pick.rank}</span>
          <span className="sr-only">{rankWords(pick.rank)}</span>
        </span>
        <h3 id={titleId} className="min-w-0 text-body font-semibold text-foreground">
          {canOpen ? (
            <Link
              to={companyPath(pick.hubspot_id)}
              className="rounded-sm underline-offset-4 hover:underline"
            >
              {pick.company}
            </Link>
          ) : (
            pick.company
          )}
        </h3>
        {pick.jump ? <JumpBadge /> : null}
      </div>
      <p className="text-caption text-muted-foreground sm:pl-10">{where.join(' · ')}</p>
      {pick.reasons.length > 0 ? (
        <ul aria-label={whyWords(pick.company)} className="flex flex-col gap-2 text-ui sm:pl-10">
          {pick.reasons.map((reason, index) => (
            <li key={`${reason.kind}-${String(index)}`}>
              <ReasonLine reason={reason} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export function MyAccounts() {
  const [params, setParams] = useSearchParams()
  const canOpen = useCan('companies.companies')
  const view = readAccounts(params)
  const picks = useAccountPicks(picksQuery(view), { keep: true })

  const change = (changes: Partial<AccountsView>): void => {
    setParams((current) => writeAccounts(current, changes), {
      replace: true,
      preventScrollReset: true,
    })
  }

  if (picks.error && !picks.data) {
    return (
      <ErrorState error={picks.error} context={PICKS_FAILED} onRetry={() => void picks.refetch()} />
    )
  }
  if (!picks.data) return <PicksPending />
  const page = picks.data
  if (page.items.length === 0 && view.page === 0) {
    return (
      <EmptyState
        title={NO_PICKS}
        description={page.empty_reason?.trim() || NO_PICKS_WHY}
        headingLevel={2}
      />
    )
  }
  return (
    <div className={cn('flex flex-col gap-4', picks.isPlaceholderData && 'opacity-60')}>
      <Summary page={page} />
      <ol aria-label={PICKS_LABEL} className="flex flex-col divide-y rounded-lg border bg-card">
        {page.items.map((pick) => (
          <PickRow key={pick.hubspot_id} pick={pick} canOpen={canOpen} />
        ))}
      </ol>
      {page.total > PICKS_PAGE_SIZE ? (
        <Pager
          page={{ pageIndex: view.page, pageSize: PICKS_PAGE_SIZE, total: page.total }}
          onPageChange={(next) => {
            change({ page: next })
          }}
        />
      ) : null}
    </div>
  )
}
