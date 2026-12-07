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
 * **Nudges** (PLAN-V31 choice 31; each TBC with Levi): beside a count or money with a target, the
 * target as its anchor ("3 of 8"); under it a bar of how far it has come, with what is left in the
 * server's words ("5 to go") or, once, "Target hit" with the On track mark, and no animation. The
 * page's one lit number, the furthest behind, is in the accent (`lit`). Deals gone quiet says the
 * money at risk as its main line, under its count (`risk`, choice 30).
 *
 * **On one screen** (`compact`, PLAN-V31 choice 28) the card is a glance: the name, the value with
 * its status at the right, the bar, and the meaning in one line (or the money at risk in two). The
 * rest (the target's words, the pace, the change and the note) shows on hover over that line, and
 * a screen reader hears it all in the card. No trend line. Words too long for their line end with
 * "...".
 */
import { ArrowDown, ArrowUp, CircleCheck, Info, Minus, type LucideIcon } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import { amountOf, shareOf, trendFormat } from './numbers'
import { STATUS_META } from './status'
import { StatusPill } from './status-pill'
import { TrendLine } from './trend-line'
import type { DashChange, DashValue, Kpi } from './types'
import { DashNumber } from './value'
import { NOT_KNOWN, OF, PACE, TARGET, TARGET_HIT } from './words'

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

/**
 * The target a count or money is counted against, as its anchor: "3 of 8". None for a share or a
 * ratio (its target line says it), nor for a target of 0 ("Target: none": fewer is better), nor
 * where fewer is better and the target is the most it should be (`fewerIsBetter`).
 */
function anchorOf(kpi: Kpi): DashValue | null {
  // A most-it-should-be (days to repay) isn't counted up to: 9 days of 7 would read as done.
  if (kpi.fewerIsBetter) return null
  const target = kpi.target?.value
  if (!kpi.value || !target) return null
  if (kpi.value.kind !== 'count' && kpi.value.kind !== 'money') return null
  return amountOf(target) > 0 ? target : null
}

/** The number, in the accent when it is the page's lit one, with its target as its anchor. */
function Value({ kpi, className }: { kpi: Kpi; className?: string }) {
  const anchor = anchorOf(kpi)
  return (
    <p
      data-lit={kpi.lit ? '' : undefined}
      className={cn(
        'text-title font-semibold',
        kpi.lit ? 'text-accent-strong' : 'text-foreground',
        className,
      )}
    >
      {kpi.value ? (
        <>
          <DashNumber value={kpi.value} />
          {kpi.detail ? (
            // The server's own words after the number: they say "of 6" themselves.
            <span data-slot="kpi-detail" className="text-ui font-normal text-muted-foreground">
              {' '}
              {kpi.detail}
            </span>
          ) : anchor ? (
            <span data-slot="kpi-anchor" className="text-ui font-normal text-muted-foreground">
              {' '}
              {OF} <DashNumber value={anchor} />
            </span>
          ) : null}
        </>
      ) : (
        <span className="text-ui font-normal text-muted-foreground">
          {kpi.blank?.trim() || NOT_KNOWN}
        </span>
      )}
    </p>
  )
}

/** The card's name: a link to the list behind its number, when it has one. */
function Name({ kpi }: { kpi: Kpi }) {
  if (!kpi.href) return <>{kpi.name}</>
  return (
    <Link
      to={kpi.href}
      data-slot="kpi-link"
      className="rounded-sm underline decoration-input underline-offset-4 transition-colors hover:decoration-current"
    >
      {kpi.name}
    </Link>
  )
}

/**
 * How far a count or money has come towards its target: a bar the length of the target, with a 1px
 * `--input` outline so its end shows (the track alone is about 1.2:1 on the card, the outline 3:1),
 * the part done in the muted ink, and today's pace as a 2px tick in the ink (DESIGN.md
 * "Reporting"), with a 2px ring of the card's colour where it crosses the bar, so it keeps 3:1 in
 * dark mode too; then
 * what is left in the server's words ("5 to go") or, the first time it is reached, "Target hit"
 * with the On track mark. Nothing moves. Only while the server counts what is left, or once the
 * target is reached: every count with a target counts up to it (a count that should stay low has a
 * target of 0, so no anchor and no bar).
 */
function Progress({ kpi, className }: { kpi: Kpi; className?: string }) {
  const anchor = anchorOf(kpi)
  if (!anchor || !kpi.value) return null
  const target = amountOf(anchor)
  const done = amountOf(kpi.value)
  if (!kpi.toGo && done < target) return null
  const pace = kpi.pace ? amountOf(kpi.pace) : 0
  return (
    <div data-slot="kpi-progress" className={cn('flex items-center gap-3', className)}>
      <span aria-hidden="true" className="relative block h-1.5 min-w-0 flex-1 rounded-xs bg-muted">
        <span
          data-slot="kpi-progress-track"
          className="absolute inset-0 block rounded-xs border border-input"
        />
        <span
          data-slot="kpi-progress-done"
          className="absolute inset-y-0 left-0 block rounded-xs bg-muted-foreground/70"
          style={{ width: `${shareOf(done, target).toString()}%` }}
        />
        {pace > 0 ? (
          <span
            data-slot="kpi-progress-pace"
            className="absolute -inset-y-1 block w-0.5 bg-foreground ring-2 ring-card"
            style={{ left: `calc(${shareOf(pace, target).toString()}% - 1px)` }}
          />
        ) : null}
      </span>
      {kpi.toGo ? (
        <span
          data-slot="kpi-to-go"
          className="shrink-0 text-caption leading-none text-muted-foreground"
        >
          {kpi.toGo}
        </span>
      ) : kpi.targetHit ? (
        <span
          data-slot="kpi-target-hit"
          className="flex shrink-0 items-center gap-1 text-caption leading-none font-semibold text-foreground"
        >
          <CircleCheck
            aria-hidden="true"
            className={cn('size-3.5', STATUS_META.on_track.iconClass)}
          />
          {TARGET_HIT}
        </span>
      ) : null}
    </div>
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
          <Name kpi={kpi} />
        </Heading>
        {/* The value, and its status at the right (under it, when there is no room). */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Value kpi={kpi} className="min-w-0 truncate" />
          {status ? <StatusPill status={status} /> : null}
        </div>
      </div>
      <Progress kpi={kpi} className="px-(--card-spacing)" />
      <div className="mt-auto min-w-0 px-(--card-spacing)">
        <Tooltip>
          <TooltipTrigger asChild>
            {kpi.risk ? (
              // The money at risk is the card's main line, in place of the meaning: two lines at
              // most, so "A$240K at risk" and what is at risk are both seen.
              <p
                data-slot="kpi-risk"
                className="line-clamp-2 text-ui font-semibold text-pretty text-foreground"
              >
                {kpi.risk}
              </p>
            ) : (
              <p className="truncate text-caption text-muted-foreground">{kpi.meaning}</p>
            )}
          </TooltipTrigger>
          {/* The whole meaning and the rest, for the pointer; a screen reader hears them below. */}
          <TooltipContent className="flex-col items-start gap-0.5">
            {kpi.risk ? <span className="block">{kpi.risk}</span> : null}
            <span className="block">{kpi.meaning}</span>
            <MoreWords kpi={kpi} />
          </TooltipContent>
        </Tooltip>
        {more || kpi.risk ? (
          <p className="sr-only">
            {kpi.risk ? <span className="block">{kpi.meaning}</span> : null}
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
            <Name kpi={kpi} />
          </Heading>
        </div>
        <Value kpi={kpi} className="col-span-2 row-start-2" />
        {status ? (
          <div className="col-start-2 row-start-1">
            <StatusPill status={status} />
          </div>
        ) : null}
        {kpi.risk ? (
          // The money at risk: the card's main line, under its count.
          <p
            data-slot="kpi-risk"
            className="col-span-2 text-section font-semibold text-pretty text-foreground"
          >
            {kpi.risk}
          </p>
        ) : null}
        {change && ChangeIcon ? (
          <p
            data-direction={change.direction}
            className="col-span-2 flex items-start gap-1 text-caption text-muted-foreground"
          >
            <ChangeIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {change.words}
          </p>
        ) : null}
      </div>
      <Progress kpi={kpi} className="px-(--card-spacing)" />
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
