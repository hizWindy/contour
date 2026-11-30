/**
 * The Deals list's columns (PLAN-V29 choice 36): the deal and its company, the rating, the top
 * flag with its one suggested step, the stage and days in it, the amount, the close date and the
 * last contact, and whose deal it is when the list is more than one owner's. The server orders
 * the rows (red first, then amber, then green), so no column sorts.
 *
 * On a phone the rows show the deal and its rating, the columns that tell them apart; the rest is
 * on the deal's page. The name is a button, so Enter opens the deal through the row's own click.
 */
import { createColumnHelper } from '@tanstack/react-table'
import type { DealRow } from '@/api/types'
import { Money } from '@/components/money'
import { formatDate } from '@/lib/format'
import { RatingMark } from './rating'
import { daysInStage } from './words'

const help = createColumnHelper<DealRow>()

const deal = help.accessor('name', {
  header: 'Deal',
  enableSorting: false,
  meta: { sticky: true, className: 'max-w-56 sm:max-w-72 sm:min-w-48' },
  cell: (info) => (
    <span className="flex min-w-0 flex-col">
      <button
        type="button"
        className="min-w-0 truncate rounded-sm text-left font-semibold underline-offset-4 hover:underline"
      >
        {info.getValue()}
      </button>
      <span className="truncate text-caption text-muted-foreground">
        {info.row.original.company_name}
      </span>
    </span>
  ),
})

const rating = help.accessor('rating', {
  header: 'Rating',
  enableSorting: false,
  cell: (info) => <RatingMark rating={info.getValue()} />,
})

const flag = help.accessor((row) => row.top_flag?.words ?? '', {
  id: 'top_flag',
  header: 'Top flag',
  enableSorting: false,
  meta: { hideBelow: 'sm', className: 'max-w-72 whitespace-normal' },
  cell: (info) => {
    const top = info.row.original.top_flag
    if (!top) return <span className="text-muted-foreground">None</span>
    return (
      <span className="flex min-w-0 flex-col">
        <span>{top.words}</span>
        {top.action ? (
          <span className="text-caption text-muted-foreground">{top.action}</span>
        ) : null}
      </span>
    )
  },
})

const stage = help.accessor('stage', {
  header: 'Stage',
  enableSorting: false,
  meta: { hideBelow: 'md', className: 'max-w-56' },
  cell: (info) => (
    <span className="flex min-w-0 flex-col">
      <span className="truncate" title={info.getValue() ?? undefined}>
        {info.getValue() ?? 'Not known'}
      </span>
      <span className="text-caption text-muted-foreground">
        {daysInStage(info.row.original.days_in_stage)}
      </span>
    </span>
  ),
})

const amount = help.accessor('amount_aud', {
  header: 'Amount',
  enableSorting: false,
  meta: { align: 'right', hideBelow: 'md', className: 'whitespace-nowrap' },
  cell: (info) => {
    const value = info.getValue()
    return value === null ? (
      <span className="text-muted-foreground">Not set</span>
    ) : (
      <Money value={value} currency="AUD" decimals={0} />
    )
  },
})

const closeDate = help.accessor('close_date', {
  header: 'Close date',
  enableSorting: false,
  meta: { hideBelow: 'md', className: 'whitespace-nowrap' },
  cell: (info) => {
    const value = info.getValue()
    return value ? formatDate(value) : <span className="text-muted-foreground">Not set</span>
  },
})

const lastContact = help.accessor('last_contact', {
  header: 'Last contact',
  enableSorting: false,
  meta: { hideBelow: 'lg', className: 'whitespace-nowrap' },
  cell: (info) => {
    const value = info.getValue()
    return value ? formatDate(value) : <span className="text-muted-foreground">None on record</span>
  },
})

const owner = help.accessor('owner', {
  header: 'Owner',
  enableSorting: false,
  meta: { hideBelow: 'lg', className: 'whitespace-nowrap' },
  cell: (info) => info.getValue() ?? <span className="text-muted-foreground">No owner</span>,
})

const ONE_OWNER = [deal, rating, flag, stage, amount, closeDate, lastContact]
const MANY_OWNERS = [...ONE_OWNER, owner]

/** The columns: with the owner's, when the list is everyone's. */
export function dealColumns(everyone: boolean) {
  return everyone ? MANY_OWNERS : ONE_OWNER
}
