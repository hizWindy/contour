/**
 * One claim's row, on My claims and on Claims to approve (PLAN-V35 T2-3): what it was for, then
 * the day, the category and the client job in one quiet line, the flags in words, and at the end
 * the amount over its step.
 *
 * - **The whole row opens the claim:** its name is a link to the page with `?claim=<id>`, and the
 *   link covers the row. The address is replaced, so Back leaves the page and not the claim.
 * - **A tick box** (the approver's list) sits over the link, 44px to the touch, and only on a
 *   claim a batch can change.
 * - **Nothing is cut:** a long name wraps, and on a phone the amount stays on the first line.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Claim } from '@/api/hooks/finance'
import { Money } from '@/components/money'
import { Skeleton } from '@/components/ui/skeleton'
import { formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ClaimFlags, ClaimStatusBadge } from './marks'

export interface ClaimRowProps {
  claim: Claim
  /** The page's address with this claim open: its query, like "?status=sent&claim=…". */
  search: string
  /** The claim's panel is open. */
  open: boolean
  /** Whose claim it is, first in the quiet line (the approver's list). */
  showPerson?: boolean
  /** A mark after the name, like "Your claim". */
  mark?: ReactNode
  /** The tick box, before the words (the approver's list). */
  tick?: ReactNode
}

/** The quiet line: who, when, what kind and which job. */
function factsOf(claim: Claim, showPerson: boolean): string {
  return [
    showPerson ? claim.person.name : null,
    formatShortDate(claim.spent_on),
    claim.category.name,
    claim.job.kind === 'none' ? null : claim.job.label,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ')
}

export function ClaimRow({ claim, search, open, showPerson = false, mark, tick }: ClaimRowProps) {
  return (
    <li
      data-slot="claim-row"
      data-claim-row={claim.id}
      data-open={open ? 'true' : undefined}
      className={cn(
        'relative flex items-start gap-3 px-4 py-3 transition-colors duration-150 hover:bg-muted',
        open && 'bg-muted',
      )}
    >
      {tick ? <div className="relative z-10 flex shrink-0 items-center">{tick}</div> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <Link
            to={{ search }}
            replace
            preventScrollReset
            aria-current={open ? 'true' : undefined}
            className="rounded-sm text-ui font-semibold break-words text-foreground outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
          >
            {claim.what_for}
          </Link>
          {mark}
        </div>
        <p className="text-caption break-words text-muted-foreground">
          {factsOf(claim, showPerson)}
        </p>
        <ClaimFlags claim={claim} />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <Money value={claim.amount} currency="AUD" className="text-ui font-semibold" />
        <ClaimStatusBadge claim={claim} />
      </div>
    </li>
  )
}

/** A still row the size of a claim's, while the list loads. */
export function ClaimRowSkeleton() {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-5 w-20" />
      </div>
    </li>
  )
}
