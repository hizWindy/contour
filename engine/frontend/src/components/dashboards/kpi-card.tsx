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
 *
 * **On one screen** (`compact`, PLAN-V31 choice 28) the card is a glance: the name, the value with
 * its status at the right, and the meaning in one line. The rest (the target's words, the pace, the change and the
 * note) shows on hover over the meaning, and a screen reader hears it all in the card. No trend
 * line. Words too long for their line end with "...".
 */
import { ArrowDown, ArrowUp, Info, Minus, type LucideIcon } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
  /** One screen's glance (PLAN-V31 choice 28). */
  compact?: boolean
  className?: string
}

/** What a compact card says beyond its glance: the target's words, the pace, the change, the note. */
function MoreWords({ kpi }: { kpi: Kpi }) {
  const target = kpi.target
  const pace = target ? kpi.pace : null
  return (
    <>
      {target ? (
        <span className="block">
          {target.words ?? (
            <>
              {TARGET} <DashNumber value={target.value} />
              {target.detail ? ` ${target.detail}` : null}
            </>
          )}
        </span>
      ) : null}
      {pace ? (
        <span className="block">
          {PACE}: <DashNumber value={pace} />
        </span>
      ) : null}
      {kpi.change ? <span className="block">{kpi.change.words}</span> : null}
      {kpi.note ? <span className="block">{kpi.note}</span> : null}
    </>
  )
}

/** One screen's card: the name, the value, the status, then the meaning, with the rest on hover. */
function CompactKpiCard({ kpi, eyebrow, footer, headingLevel = 3, className }: KpiCardProps) {
  const nameId = useId()
  const eyebrowId = useId()
  const Heading = `h${headingLevel.toString()}` as 'h2' | 'h3' | 'h4'
  const status = kpi.target ? kpi.status : null
  const more = Boolean(kpi.target || kpi.change || kpi.note)
  return (
    <DashCard
      size="sm"
      role="group"
      aria-labelledby={eyebrow ? `${eyebrowId} ${nameId}` : nameId}
      data-slot="kpi-card"
      data-kpi={kpi.key}
      data-compact=""
      className={cn('h-full gap-2', className)}
    >
      <div className="flex min-w-0 flex-col gap-1 px-(--card-spacing)">
        {eyebrow ? (
          <p id={eyebrowId} className="truncate text-caption text-muted-foreground">
            {eyebrow}
            <span className="sr-only">,</span>
          </p>
        ) : null}
        <Heading
          id={nameId}
          title={kpi.name}
          className="truncate text-ui font-semibold text-foreground"
        >
          {kpi.name}
        </Heading>
        {/* The value, and its status at the right (under it, when there is no room). */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="min-w-0 truncate text-title font-semibold text-foreground">
            {kpi.value ? (
              <DashNumber value={kpi.value} />
            ) : (
              <span className="text-ui font-normal text-muted-foreground">
                {kpi.blank?.trim() || NOT_KNOWN}
              </span>
            )}
          </p>
          {status ? <StatusPill status={status} /> : null}
        </div>
      </div>
      <div className="mt-auto min-w-0 px-(--card-spacing)">
        <Tooltip>
          <TooltipTrigger asChild>
            <p className="truncate text-caption text-muted-foreground">{kpi.meaning}</p>
          </TooltipTrigger>
          {/* The whole meaning and the rest, for the pointer; a screen reader hears them below. */}
          <TooltipContent className="flex-col items-start gap-0.5">
            <span className="block">{kpi.meaning}</span>
            <MoreWords kpi={kpi} />
          </TooltipContent>
        </Tooltip>
        {more ? (
          <p className="sr-only">
            <MoreWords kpi={kpi} />
          </p>
        ) : null}
      </div>
      {footer ? <div className="px-(--card-spacing)">{footer}</div> : null}
    </DashCard>
  )
}

export function KpiCard({ compact = false, ...props }: KpiCardProps) {
  return compact ? <CompactKpiCard {...props} /> : <FullKpiCard {...props} />
}

/** The card as every screen but one screen's shows it (see the top of this file). */
function FullKpiCard({ kpi, eyebrow, footer, headingLevel = 3, className }: KpiCardProps) {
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
  /** One screen's row (PLAN-V31 choice 28): every card side by side, at least 12rem each. */
  compact?: boolean
  className?: string
}

/**
 * The KPI cards in a row: one column on a phone, two from a 32rem wide space, and one for each card
 * from 64rem (four on a laptop of 1440px with the menu open). Cards in a row share one height. On
 * one screen, every card is in the one row (four at 1280px with the menu open).
 */
export function KpiGrid({ children, compact = false, className }: KpiGridProps) {
  return (
    <div data-slot="kpi-grid" className={cn('@container', className)}>
      <div
        className={cn(
          'grid gap-4',
          compact
            ? 'grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]'
            : 'grid-cols-1 @lg:grid-cols-2 @5xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]',
        )}
      >
        {children}
      </div>
    </div>
  )
}
