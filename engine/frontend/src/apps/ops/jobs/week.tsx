/**
 * "This week" on the Jobs page (PLAN-V35 T4-3, "Words on screen"): what needs someone in the next
 * 7 days, in three short lists. Handovers due, late jobs, and variations waiting on the client.
 *
 * - **At most 5 of each,** as the server sends them, each a link that opens its job. With more,
 *   "See all 8" shows the whole list below, filtered the same way.
 * - **A list with none says so** in one quiet line, so an empty column never looks broken. With
 *   all three empty the box is one line.
 * - **It never holds the list back:** if it can't be read, one quiet line says so and the jobs
 *   below are complete.
 */
import { CalendarCheck, Clock, FilePen, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { ThisWeek } from '@/api/hooks/ops'
import { Skeleton } from '@/components/ui/skeleton'
import { formatShortRange } from '@/lib/format'
import type { JobsState } from './params'
import {
  HANDOVERS_DUE,
  LATE_JOBS,
  NO_HANDOVERS,
  NO_LATE_JOBS,
  NO_VARIATIONS,
  seeAll,
  THIS_WEEK,
  VARIATIONS_WAITING,
  WEEK_CLEAR,
  WEEK_FAILED,
} from './words'

const BOX = '@container/week rounded-lg border bg-card'
const COLUMNS =
  'grid grid-cols-1 divide-y @3xl/week:grid-cols-3 @3xl/week:divide-x @3xl/week:divide-y-0'

interface Item {
  id: string
  jobId: string
  name: string
  line: string
}

function Column({
  icon: Icon,
  title,
  total,
  items,
  none,
  hrefOf,
  allHref,
}: {
  icon: LucideIcon
  title: string
  total: number
  items: readonly Item[]
  none: string
  hrefOf: (jobId: string) => string
  /** The list below with every one of these. */
  allHref: string
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2 p-4">
      <h3 className="flex items-center gap-2 text-ui font-semibold">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {title}
        <span className="font-normal text-muted-foreground tabular-nums">{String(total)}</span>
      </h3>
      {items.length === 0 ? (
        <p className="text-ui text-muted-foreground">{none}</p>
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={hrefOf(item.jobId)}
                className="-mx-2 flex flex-col rounded-md px-2 py-1.5 text-ui transition-colors hover:bg-muted/60 touch:min-h-11 touch:justify-center"
              >
                <span className="truncate font-semibold">{item.name}</span>
                <span className="break-words text-caption text-muted-foreground">{item.line}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {total > items.length ? (
        <Link
          to={allHref}
          className="w-fit rounded-sm text-caption text-muted-foreground underline decoration-input underline-offset-4 transition-colors hover:text-foreground hover:decoration-current"
        >
          {seeAll(total)}
          <span className="sr-only"> {title.toLowerCase()}</span>
        </Link>
      ) : null}
    </section>
  )
}

function Frame({ range, children }: { range?: string; children: ReactNode }) {
  return (
    <section aria-label={THIS_WEEK} data-slot="this-week" className="flex flex-col gap-2">
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-section font-semibold">
        {THIS_WEEK}
        {range ? (
          <span className="text-caption font-normal text-muted-foreground">{range}</span>
        ) : null}
      </h2>
      {children}
    </section>
  )
}

/** The box's still shape: three columns of two rows, the height of a short week. */
export function ThisWeekShape() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-6 w-28" />
      <div className={BOX}>
        <div className={COLUMNS}>
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex flex-col gap-3 p-4">
              <Skeleton className="h-5 w-2/5" />
              <Skeleton className="h-9 w-4/5" />
              <Skeleton className="h-9 w-3/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface ThisWeekBoxProps {
  week: ThisWeek | undefined
  failed: boolean
  /** A job's own address, carrying the list. */
  hrefOf: (jobId: string) => string
  /** The list's address with these filters, and nothing else. */
  listHref: (filters: Partial<JobsState>) => string
}

export function ThisWeekBox({ week, failed, hrefOf, listHref }: ThisWeekBoxProps) {
  if (!week) {
    return failed ? (
      <Frame>
        <p className="text-ui text-muted-foreground">{WEEK_FAILED}</p>
      </Frame>
    ) : null
  }
  const range = formatShortRange(week.from_day, week.to_day)
  if (week.handovers_total === 0 && week.late_total === 0 && week.variations_total === 0) {
    return (
      <Frame range={range}>
        <p className="text-ui text-muted-foreground">{WEEK_CLEAR}</p>
      </Frame>
    )
  }
  return (
    <Frame range={range}>
      <div className={BOX}>
        <div className={COLUMNS}>
          <Column
            icon={CalendarCheck}
            title={HANDOVERS_DUE}
            total={week.handovers_total}
            items={week.handovers.map((job) => ({
              id: job.id,
              jobId: job.id,
              name: job.client_name,
              line: job.line,
            }))}
            none={NO_HANDOVERS}
            hrefOf={hrefOf}
            allHref={listHref({
              open: true,
              handoverFrom: week.from_day,
              handoverTo: week.to_day,
            })}
          />
          <Column
            icon={Clock}
            title={LATE_JOBS}
            total={week.late_total}
            items={week.late.map((job) => ({
              id: job.id,
              jobId: job.id,
              name: job.client_name,
              line: job.line,
            }))}
            none={NO_LATE_JOBS}
            hrefOf={hrefOf}
            allHref={listHref({ late: true })}
          />
          <Column
            icon={FilePen}
            title={VARIATIONS_WAITING}
            total={week.variations_total}
            items={week.variations.map((variation) => ({
              id: variation.id,
              jobId: variation.job_id,
              name: variation.client_name,
              line: variation.line,
            }))}
            none={NO_VARIATIONS}
            hrefOf={hrefOf}
            allHref={listHref({ variationsWaiting: true })}
          />
        </div>
      </div>
    </Frame>
  )
}
