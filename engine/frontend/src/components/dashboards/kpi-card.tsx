/**
 * One number that answers part of a dashboard's question (PLAN-V30 "Decided in chat" 4, choice 5).
 * Top to bottom:
 *
 * 1. **The name** and, at its right, **the status** (On track, Watch, Behind, Needs you).
 * 2. **The value**, 24px: a count, money (`Money`, `A$1.01M`), a share or a ratio.
 * 3. **The change** since the last period, with its arrow: "Up 2 on the 30 days before".
 * 4. **The target** ("Target 16 this month", or the server's own line as it is: "Target 16: 4 a
 *    rep, 4 reps") and, when time matters, **the pace** ("Where we should be today: 10").
 * 5. **The last 8 weeks**, as a small line.
 * 6. **The meaning**, one line ("First meetings with new leads, last 30 days"), and a note if any.
 *
 * A blank target shows no target line, no pace line and no status, whatever the server sends. A
 * screen reader hears the name, the value, then the status, though the status sits top right.
 * With no number, the card says the server's words for why ("None yet", "Target reached").
 *
 * On the Overview, a line over the name says which dashboard the card comes from (`eyebrow`), and
 * the card is named by both: "BD pipeline, First meetings booked".
 */
import { ArrowDown, ArrowUp, Info, Minus, type LucideIcon } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import { trendFormat } from './numbers'
import { StatusPill } from './status-pill'
import { TrendLine } from './trend-line'
import type { DashChange, Kpi } from './types'
import { DashNumber } from './value'
import { NOT_KNOWN, PACE, TARGET } from './words'

const CHANGE_ICONS: Readonly<Record<DashChange['direction'], LucideIcon>> = {
  up: ArrowUp,
  down: ArrowDown,
  flat: Minus,
}

export interface KpiCardProps {
  kpi: Kpi
  /** A line over the name: the dashboard the card comes from, on the Overview ("BD pipeline"). */
  eyebrow?: string | null
  /** Something under the meaning, like Overview's link to the dashboard: "Open BD pipeline". */
  footer?: ReactNode
  /** The name's heading level. Default 3: under the page's h1 and the question's h2. */
  headingLevel?: 2 | 3 | 4
  className?: string
}

export function KpiCard({ kpi, eyebrow, footer, headingLevel = 3, className }: KpiCardProps) {
  const nameId = useId()
  const eyebrowId = useId()
  const Heading = `h${headingLevel.toString()}` as 'h2' | 'h3' | 'h4'
  const target = kpi.target
  const status = target ? kpi.status : null
  const pace = target ? kpi.pace : null
  const trend = kpi.trend ?? []
  const change = kpi.change
  const ChangeIcon = change ? CHANGE_ICONS[change.direction] : null
  return (
    <DashCard
      size="sm"
      role="group"
      aria-labelledby={eyebrow ? `${eyebrowId} ${nameId}` : nameId}
      data-slot="kpi-card"
      data-kpi={kpi.key}
      className={cn('h-full gap-3', className)}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-(--card-spacing)">
        <div className="col-start-1 row-start-1 flex min-w-0 flex-col gap-0.5">
          {eyebrow ? (
            <p id={eyebrowId} className="text-caption text-muted-foreground">
              {eyebrow}
              <span className="sr-only">,</span>
            </p>
          ) : null}
          <Heading id={nameId} className="text-ui font-semibold text-balance text-foreground">
            {kpi.name}
          </Heading>
        </div>
        <p className="col-span-2 row-start-2 text-title font-semibold text-foreground">
          {kpi.value ? (
            <DashNumber value={kpi.value} />
          ) : (
            <span className="text-ui font-normal text-muted-foreground">
              {kpi.blank?.trim() || NOT_KNOWN}
            </span>
          )}
        </p>
        {status ? (
          <div className="col-start-2 row-start-1">
            <StatusPill status={status} />
          </div>
        ) : null}
        {change && ChangeIcon ? (
          <p
            data-direction={change.direction}
            className="col-span-2 row-start-3 flex items-start gap-1 text-caption text-muted-foreground"
          >
            <ChangeIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {change.words}
          </p>
        ) : null}
      </div>
      {target ? (
        <dl className="flex flex-col gap-0.5 px-(--card-spacing) text-caption">
          <div data-slot="kpi-target">
            {target.words ? (
              // The server's own line ("Target 16: 4 a rep, 4 reps"), which names the target.
              <>
                <dt className="sr-only">{TARGET}</dt>
                <dd className="text-pretty text-muted-foreground">{target.words}</dd>
              </>
            ) : (
              <>
                <dt className="inline text-muted-foreground">{TARGET}</dt>{' '}
                <dd className="inline font-semibold text-foreground">
                  <DashNumber value={target.value} />
                  {target.detail ? (
                    <span className="font-normal text-muted-foreground"> {target.detail}</span>
                  ) : null}
                </dd>
              </>
            )}
          </div>
          {pace ? (
            <div data-slot="kpi-pace">
              <dt className="inline text-muted-foreground">{PACE}:</dt>{' '}
              <dd className="inline font-semibold text-foreground">
                <DashNumber value={pace} />
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {trend.length > 0 ? (
        <TrendLine points={trend} format={trendFormat(kpi.value)} className="px-(--card-spacing)" />
      ) : null}
      <div className="mt-auto flex flex-col gap-1 px-(--card-spacing)">
        <p className="text-caption text-pretty text-muted-foreground">{kpi.meaning}</p>
        {kpi.note ? (
          <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {kpi.note}
          </p>
        ) : null}
      </div>
      {footer ? <div className="px-(--card-spacing)">{footer}</div> : null}
    </DashCard>
  )
}

export interface KpiGridProps {
  children: ReactNode
  className?: string
}

/**
 * The KPI cards in a row: one column on a phone, two from a 32rem wide space, and one for each card
 * from 64rem (four on a laptop of 1440px with the menu open). Cards in a row share one height.
 */
export function KpiGrid({ children, className }: KpiGridProps) {
  return (
    <div data-slot="kpi-grid" className={cn('@container', className)}>
      <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @5xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {children}
      </div>
    </div>
  )
}
