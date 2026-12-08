/**
 * Reports, under the box on Research (PLAN-V29 T3-3, choice 18): every research, newest first.
 *
 * - **Whose:** All (the default, so nobody opens an empty page), Mine, or My team (started by the
 *   people in my HubSpot teams, as Meetings' My team reads them), as `Segmented`. Left out while
 *   sign-in is off, when there is no "me". When Mine or My team can't pick anything out, the
 *   server's sentence says why, with "Show all reports".
 * - **The search** finds a report by its company or website. It goes 250ms after the last key, so
 *   one request goes out per pause (DESIGN.md "Speed").
 * - **One row a company** (PLAN-V36 T4-2): its newest research. The company (a link to its
 *   report) with its city and website, where it stands (its result badge and tier once done;
 *   "Researching" with a still dot; "Didn't finish"), who started it, when, and what it cost. A
 *   phone shows the company and where it stands, with when under the name. A click anywhere on a
 *   row opens its report. A company researched more than once ("3 earlier tries", under its name)
 *   opens its earlier tries inside the row, each a link to its own report: a retry after one that
 *   didn't finish never adds a row. A try whose city, website or HubSpot mark differs from the
 *   newest one's shows it, so two companies with one name can be told apart (PLAN-V36 T4-4).
 * - All of it is in the address (`params.ts`), so Back and a link keep it.
 *
 * The rows on screen stay, dimmed, while the next page or filter loads. A list used all day barely
 * moves: rows never fade in on their own.
 */
import type { ColumnDef } from '@tanstack/react-table'
import { ChevronRight, CircleAlert, Search } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState, type MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { useReports } from '@/api/hooks/research'
import type { ReportListRow, ReportPage, ReportRow, ReportWho } from '@/api/types'
import { DataTable } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Segmented, type SegmentedOption } from '@/components/motion'
import { ResultBadge } from '@/components/result-badge'
import { TierMark } from '@/components/tier-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useDebounced } from '@/hooks/useDebounced'
import { formatRelative } from '@/lib/format'
import { isTier } from '@/lib/labels'
import { cn } from '@/lib/utils'
import {
  readReports,
  REPORTS_PAGE_SIZE,
  reportPath,
  reportsQuery,
  SETTLE_MS,
  writeReports,
  type ReportsView,
} from './params'
import {
  COLUMN_BY,
  COLUMN_COMPANY,
  COLUMN_COST,
  COLUMN_RESULT,
  COLUMN_WHEN,
  earlierTriesLabel,
  earlierTriesWords,
  EMPTY,
  EMPTY_MINE,
  EMPTY_TEAM,
  FAILED_WORD,
  LOAD_FAILED,
  noMatchWords,
  NOT_KNOWN,
  notPickedWords,
  olderTriesWords,
  REPORTS_LABEL,
  REPORTS_TITLE,
  RUNNING_WORD,
  SEARCH_LABEL,
  SEARCH_PLACEHOLDER,
  SHOW_ALL,
  TRY_IN_HUBSPOT,
  TRY_NO_CITY,
  TRY_NO_WEBSITE,
  TRY_NOT_IN_HUBSPOT,
  TRY_OTHER_HUBSPOT,
  WHO_LABEL,
  WHO_WORDS,
  type Empty,
} from './words'

const WHO_OPTIONS: readonly SegmentedOption<ReportWho>[] = (['all', 'mine', 'team'] as const).map(
  (value) => ({ value, label: WHO_WORDS[value] }),
)

/** A link's own click opens the report: the row's click must not open it a second time. */
function stop(event: MouseEvent): void {
  event.stopPropagation()
}

function place(row: ReportRow): string {
  return [row.city, row.domain].filter(Boolean).join(' · ')
}

function same(one: string | null | undefined, other: string | null | undefined): boolean {
  return (one ?? '').trim().toLowerCase() === (other ?? '').trim().toLowerCase()
}

/** What an earlier try had that the newest doesn't: its city, website or HubSpot mark. */
function apart(item: ReportRow, newest: ReportRow): string {
  const parts: string[] = []
  if (!same(item.city, newest.city)) parts.push(item.city ?? TRY_NO_CITY)
  if (!same(item.domain, newest.domain)) parts.push(item.domain ?? TRY_NO_WEBSITE)
  if (!same(item.hubspot_id, newest.hubspot_id)) {
    if (!item.hubspot_id) parts.push(TRY_NOT_IN_HUBSPOT)
    else parts.push(newest.hubspot_id ? TRY_OTHER_HUBSPOT : TRY_IN_HUBSPOT)
  }
  return parts.join(' · ')
}

/**
 * "3 earlier tries" under the company's name, and, once opened, each earlier try: where it stood,
 * what sets it apart from the newest, when and who, each a link to its own report. Opening it, or
 * a click anywhere in its list, never opens the row's report.
 */
function EarlierTries({ row }: { row: ReportListRow }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const earlier = row.earlier ?? []
  if (earlier.length === 0) return null
  const others = Math.max((row.tries ?? 1) - 1, earlier.length)
  const older = others - earlier.length
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={(event) => {
          stop(event)
          setOpen(!open)
        }}
        className="inline-flex w-fit items-center gap-1 rounded-sm text-caption text-muted-foreground underline-offset-4 hover:text-foreground hover:underline touch:min-h-11"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')}
        />
        {earlierTriesWords(others)}
      </button>
      {open ? (
        // A click between the links, or on "And 2 older tries.", stays in the list.
        <ul
          id={listId}
          aria-label={earlierTriesLabel(row.company)}
          onClick={stop}
          className="flex flex-col gap-1 border-l pl-3"
        >
          {earlier.map((item) => {
            const differs = apart(item, row)
            return (
              <li key={item.id}>
                <Link
                  to={reportPath(item.id)}
                  className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-sm underline-offset-4 hover:underline touch:min-h-11"
                >
                  <Standing row={item} />
                  {differs ? (
                    <span className="text-caption font-semibold text-foreground">{differs}</span>
                  ) : null}
                  <span className="text-caption text-muted-foreground">
                    {[formatRelative(item.created_at), item.started_by].filter(Boolean).join(' · ')}
                  </span>
                </Link>
              </li>
            )
          })}
          {older > 0 ? (
            <li className="text-caption text-muted-foreground">{olderTriesWords(older)}</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  )
}

function CompanyCell({ row }: { row: ReportListRow }) {
  const where = place(row)
  return (
    <div className="flex max-w-80 min-w-0 flex-col">
      <Link
        to={reportPath(row.id)}
        onClick={stop}
        className="w-fit max-w-full truncate rounded-sm font-semibold text-foreground underline-offset-4 hover:underline"
      >
        {row.company}
      </Link>
      <span className="truncate text-caption text-muted-foreground">
        {where}
        {/* On a phone, when it started goes under the name: its own column is hidden there. */}
        <span className="sm:hidden">
          {where ? ' · ' : ''}
          {formatRelative(row.created_at)}
        </span>
      </span>
      <EarlierTries row={row} />
    </div>
  )
}

/** Where a research stands: its result and tier once done, else a mark and a word. */
export function Standing({ row }: { row: ReportRow }) {
  if (row.status === 'running') {
    return (
      <span className="inline-flex items-center gap-2 text-ui text-foreground">
        {/* Live: a still dot in the progress colour. Nothing pulses (DESIGN.md "Motion"). */}
        <span aria-hidden="true" className="size-2 shrink-0 rounded-xs bg-progress" />
        {RUNNING_WORD}
      </span>
    )
  }
  if (row.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-2 text-ui text-foreground">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />
        {FAILED_WORD}
      </span>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {row.result ? <ResultBadge result={row.result} /> : null}
      {isTier(row.tier) ? <TierMark tier={row.tier} /> : null}
    </span>
  )
}

const COLUMNS: ColumnDef<ReportListRow>[] = [
  {
    id: 'company',
    header: COLUMN_COMPANY,
    cell: ({ row }) => <CompanyCell row={row.original} />,
  },
  {
    id: 'standing',
    header: COLUMN_RESULT,
    cell: ({ row }) => <Standing row={row.original} />,
  },
  {
    id: 'by',
    header: COLUMN_BY,
    cell: ({ row }) =>
      row.original.started_by ?? <span className="text-muted-foreground">{NOT_KNOWN}</span>,
    meta: { hideBelow: 'md' },
  },
  {
    id: 'when',
    header: COLUMN_WHEN,
    cell: ({ row }) => formatRelative(row.original.created_at),
    meta: { hideBelow: 'sm' },
  },
  {
    id: 'cost',
    header: COLUMN_COST,
    cell: ({ row }) => <Money value={row.original.cost_usd} />,
    meta: { align: 'right', hideBelow: 'md' },
  },
]

/** The search: it follows the address, and asks 250ms after the last key. */
function ReportSearch({ value, onSettle }: { value: string; onSettle: (q: string) => void }) {
  const id = useId()
  const [text, setText] = useState(value)
  // The address changed by itself (Back, a link): the box follows it.
  const [outside, setOutside] = useState(value)
  if (value !== outside) {
    setOutside(value)
    setText(value)
  }
  const settled = useDebounced(text, SETTLE_MS)
  const settle = useEffectEvent((next: string) => {
    if (next !== value) onSettle(next)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div className="relative w-72 max-sm:w-full">
      <label htmlFor={id} className="sr-only">
        {SEARCH_LABEL}
      </label>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        id={id}
        type="search"
        placeholder={SEARCH_PLACEHOLDER}
        // 16px text on a touch screen or a phone, so an iPhone doesn't zoom in on focus.
        className="pl-8 touch:pl-9 touch:text-body max-sm:text-body"
        value={text}
        maxLength={120}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
    </div>
  )
}

/** The serif words of an empty list, and whether "Show all reports" helps. */
function emptyOf(view: ReportsView, page: ReportPage): Empty & { showAll: boolean } {
  if (view.q.trim() !== '') return { ...noMatchWords(view.q), showAll: false }
  if (page.empty_reason) return { ...notPickedWords(page.empty_reason), showAll: true }
  if (view.who === 'mine') return { ...EMPTY_MINE, showAll: true }
  if (view.who === 'team') return { ...EMPTY_TEAM, showAll: true }
  return { ...EMPTY, showAll: false }
}

export function Reports() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const titleId = useId()
  const signIn = useMe().data
  // Whose reports needs a "me": with sign-in off there is none, so the list is everyone's.
  const signedIn = signIn?.state === 'signed_in'
  const asked = readReports(params)
  const view: ReportsView = signedIn ? asked : { ...asked, who: 'all' }
  const list = useReports(reportsQuery(view))

  const change = (changes: Partial<ReportsView>): void => {
    setParams((current) => writeReports(current, changes), {
      replace: true,
      preventScrollReset: true,
    })
  }

  let content
  if (list.error && !list.data) {
    content = (
      <ErrorState error={list.error} context={LOAD_FAILED} onRetry={() => void list.refetch()} />
    )
  } else if (list.data && list.data.items.length === 0 && view.page === 0) {
    const words = emptyOf(view, list.data)
    content = (
      <EmptyState
        title={words.title}
        description={words.description}
        headingLevel={3}
        className={list.isPlaceholderData ? 'opacity-60' : undefined}
        action={
          words.showAll ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                change({ who: 'all', q: '' })
              }}
            >
              {SHOW_ALL}
            </Button>
          ) : undefined
        }
      />
    )
  } else {
    content = (
      <DataTable
        label={REPORTS_LABEL}
        columns={COLUMNS}
        data={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.isPending || list.isPlaceholderData}
        fill={false}
        page={{
          pageIndex: view.page,
          pageSize: REPORTS_PAGE_SIZE,
          total: list.data?.total ?? 0,
        }}
        onPageChange={(page) => {
          change({ page })
        }}
        onOpenRow={(id) => {
          void navigate(reportPath(id))
        }}
      />
    )
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      {/* Its tab says it on screen (T4-2); the heading keeps the page's outline. */}
      <h2 id={titleId} className="sr-only">
        {REPORTS_TITLE}
      </h2>
      <div data-slot="reports-toolbar" className="flex flex-wrap items-center gap-3">
        {signedIn ? (
          <Segmented
            aria-label={WHO_LABEL}
            options={WHO_OPTIONS}
            value={view.who}
            onChange={(who) => {
              change({ who })
            }}
          />
        ) : null}
        <ReportSearch
          value={view.q}
          onSettle={(q) => {
            change({ q })
          }}
        />
      </div>
      {content}
    </section>
  )
}
