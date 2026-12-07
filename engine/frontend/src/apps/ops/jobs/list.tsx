/**
 * The Jobs list (PLAN-V35 T4-3): one row a job, 50 a page.
 *
 * - **A table on a wide box, cards on a narrow one.** The box is a named container
 *   (`@container/jobs`), so the list follows the room it really has, not the screen: with a wide
 *   side menu, or on a phone, each job is a card with its parts named. From 56rem the parts line
 *   up under one row of column names.
 * - **Each row says its state in words:** "Late 5 days" (Ochre), "Over budget" (Terracotta), "On
 *   time", "Handed over". Money is whole cents written as dollars, right-aligned in figures of one
 *   width.
 * - **Keyboard:** the client's name is the job's link. J and K move through the rows, Enter opens
 *   the one marked, and a click anywhere on a row opens it.
 * - **Loading** is the still shape of the list at its real size; a new page, order or filter dims
 *   the rows on screen until the next ones arrive.
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { JobRow, JobsPage } from '@/api/hooks/ops'
import { Pager } from '@/components/pager'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { cn } from '@/lib/utils'
import { DeletedMark, LateMark, OverBudgetMark, WorkDone } from './marks'
import { audText } from './money'
import { PAGE_SIZE } from './params'
import {
  handoverNote,
  HEADS,
  JOBS,
  LOADING_JOBS,
  NO_BUDGET,
  NO_DATE,
  NO_MANAGER,
  NO_SITE,
  NONE_WAITING,
  ofBudget,
  ON_TIME,
  shortDay,
  waitingWords,
} from './words'

const BOX = '@container/jobs overflow-hidden rounded-lg border bg-card'
const TABLE = '@4xl/jobs:grid @4xl/jobs:items-start @4xl/jobs:gap-x-4 @4xl/jobs:gap-y-0'
const COLUMNS =
  '@4xl/jobs:grid-cols-[minmax(9rem,1.5fr)_9.5rem_minmax(5rem,0.7fr)_8.5rem_10rem_8rem]'
const FIT = 'min-w-0 break-words @4xl/jobs:line-clamp-2'

function ColumnHeads() {
  return (
    <div
      aria-hidden="true"
      data-slot="column-heads"
      className={cn(
        'hidden border-b bg-muted/40 px-4 py-2 text-caption font-semibold text-muted-foreground',
        TABLE,
        COLUMNS,
      )}
    >
      <span>{HEADS.job}</span>
      <span>{HEADS.stage}</span>
      <span>{HEADS.manager}</span>
      <span>{HEADS.handover}</span>
      <span className="text-right">{HEADS.money}</span>
      <span>{HEADS.variations}</span>
    </div>
  )
}

/** One part of a row: named on a card, under its column's name on the table. */
function Part({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-0.5', className)}>
      <span className="text-caption text-muted-foreground @4xl/jobs:sr-only">{label}</span>
      {children}
    </div>
  )
}

function Handover({ job, today }: { job: JobRow; today: string }) {
  const note = handoverNote(job, today)
  return (
    <Part label={HEADS.handover}>
      {job.handover_day ? (
        <time dateTime={job.handover_day} className="tabular-nums">
          {shortDay(job.handover_day, today)}
        </time>
      ) : (
        <span className="text-muted-foreground">{NO_DATE}</span>
      )}
      {job.late ? (
        <LateMark days={job.days_late} />
      ) : note ? (
        <span className="text-caption text-muted-foreground">{note}</span>
      ) : job.on_time ? (
        <span className="text-caption text-muted-foreground">{ON_TIME}</span>
      ) : null}
    </Part>
  )
}

function MoneyPart({ job }: { job: JobRow }) {
  const against = job.budget_with_variations_cents
  return (
    <Part label={HEADS.money} className="@4xl/jobs:items-end @4xl/jobs:text-right">
      <span className="tabular-nums">{audText(job.spent_cents)}</span>
      <span className="text-caption text-muted-foreground tabular-nums">
        {against === null ? NO_BUDGET : ofBudget(audText(against))}
      </span>
      {job.over_budget ? <OverBudgetMark /> : null}
    </Part>
  )
}

function Variations({ job }: { job: JobRow }) {
  if (job.variations_waiting === 0) {
    return (
      <Part label={HEADS.variations}>
        <span className="text-muted-foreground">{NONE_WAITING}</span>
      </Part>
    )
  }
  return (
    <Part label={HEADS.variations}>
      <span className="tabular-nums">{waitingWords(job.variations_waiting)}</span>
      <span className="text-caption text-muted-foreground tabular-nums">
        {audText(job.variations_waiting_cents)}
      </span>
    </Part>
  )
}

function Row({
  job,
  today,
  href,
  active,
  open,
  onOpen,
}: {
  job: JobRow
  today: string
  href: string
  active: boolean
  /** Its panel is open. */
  open: boolean
  onOpen: (jobId: string) => void
}) {
  const click = (event: MouseEvent<HTMLLIElement>): void => {
    // The name's link does its own thing.
    if ((event.target as Element).closest('a, button')) return
    onOpen(job.id)
  }
  return (
    <li
      data-row-id={job.id}
      data-state={active || open ? 'selected' : undefined}
      data-deleted={job.deleted_at ? 'true' : undefined}
      aria-current={open || undefined}
      onClick={click}
      className={cn(
        'grid cursor-pointer grid-cols-2 items-start gap-x-4 gap-y-3 px-4 py-4 text-ui transition-colors @4xl/jobs:py-3 hover:bg-muted/60',
        TABLE,
        COLUMNS,
        'data-[state=selected]:bg-selected data-[state=selected]:text-selected-foreground data-[state=selected]:shadow-[inset_3px_0_0_var(--primary)]',
      )}
    >
      <div className="col-span-2 flex min-w-0 flex-col items-start gap-0.5 @4xl/jobs:col-span-1">
        <Link
          to={href}
          title={job.client_name}
          className={cn(FIT, 'rounded-sm font-semibold underline-offset-4 hover:underline')}
        >
          {job.client_name}
        </Link>
        <span className={cn(FIT, 'text-caption text-muted-foreground')}>
          {job.site_address.trim() || NO_SITE}
        </span>
        {job.deleted_at ? <DeletedMark /> : null}
      </div>
      <Part label={HEADS.stage}>
        <span>{job.stage_label}</span>
        <WorkDone percent={job.percent_done} />
      </Part>
      <Part label={HEADS.manager}>
        <span className={cn(FIT, !job.manager && 'text-muted-foreground')}>
          {job.manager?.name ?? NO_MANAGER}
        </span>
      </Part>
      <Handover job={job} today={today} />
      <MoneyPart job={job} />
      <Variations job={job} />
    </li>
  )
}

const LOADING_ROWS = 8

/** The list's still shape, at its real size: the page uses it inside its own skeleton too. */
export function JobRowsShape() {
  return (
    <div className={BOX}>
      <ColumnHeads />
      <ul className="flex flex-col divide-y">
        {Array.from({ length: LOADING_ROWS }, (_, index) => (
          <li
            key={index}
            className="flex flex-col gap-3 px-4 py-4 @4xl/jobs:flex-row @4xl/jobs:items-center @4xl/jobs:justify-between @4xl/jobs:gap-6 @4xl/jobs:py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className={cn('h-5', index % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
              <Skeleton className={cn('h-4', index % 2 === 0 ? 'w-1/2' : 'w-2/5')} />
            </div>
            <Skeleton className="h-20 w-full @4xl/jobs:h-10 @4xl/jobs:w-3/5" />
          </li>
        ))}
      </ul>
    </div>
  )
}

export interface JobListProps {
  /** The page from the server, or nothing yet. */
  page: JobsPage | undefined
  /** Today in Melbourne, for the short dates. */
  today: string
  /** From 0. */
  pageIndex: number
  onPageChange: (index: number) => void
  /** A job's own address, carrying the list. */
  hrefOf: (jobId: string) => string
  onOpen: (jobId: string) => void
  /** The job whose panel is open. */
  openId: string | null
  /** A page, order or filter is loading: the rows shown stay, dimmed. */
  loading: boolean
  /** Shown instead of the box when there are no jobs. */
  empty: ReactNode
}

export function JobList({
  page,
  today,
  pageIndex,
  onPageChange,
  hrefOf,
  onOpen,
  openId,
  loading,
  empty,
}: JobListProps) {
  const [active, setActive] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const items = page?.items ?? []
  const ids = items.map((job) => job.id)

  useListKeyboard({
    enabled: ids.length > 0,
    ids,
    activeId: active ?? openId,
    onActiveChange: setActive,
    onOpen,
    containerRef: boxRef,
  })

  // Keep the marked row in view as J and K move it.
  useEffect(() => {
    if (!active) return
    const row = boxRef.current?.querySelector(`[data-row-id="${CSS.escape(active)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!page) {
    return loading ? (
      <Pending label={LOADING_JOBS}>
        <JobRowsShape />
      </Pending>
    ) : null
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={boxRef}
        aria-busy={loading || undefined}
        className={cn('transition-opacity', loading && items.length > 0 && 'opacity-60')}
      >
        {items.length === 0 ? (
          empty
        ) : (
          <div className={BOX}>
            <ColumnHeads />
            <ul aria-label={JOBS} className="flex flex-col divide-y">
              {items.map((job) => (
                <Row
                  key={job.id}
                  job={job}
                  today={today}
                  href={hrefOf(job.id)}
                  active={job.id === active}
                  open={job.id === openId}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
      {page.total > 0 ? (
        <Pager
          page={{ pageIndex, pageSize: PAGE_SIZE, total: page.total }}
          onPageChange={onPageChange}
        />
      ) : null}
    </div>
  )
}
