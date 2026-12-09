/**
 * The run page's story and its companies (Al-khair's pick of 9 Dec 2026: design 2C of "Run page:
 * all 6 designs"). A short scroll is fine, so long as the researched companies show:
 *
 * - `StoryFunnel`: how the run went as a funnel that adds up: Found, then how many were left out
 *   and why, Researched (and, while it runs, the dashed part still waiting), what the rest were,
 *   and Good leads. The same numbers as the run's one line (PLAN-V36 T3-3).
 * - `storySentence`: the same in one plain sentence, under the card's title.
 * - `Fact`: one of the facts beside the funnel: Cost, and how long it took.
 * - `GoodLeadsList`: the good leads ranked best first, each with its why now, score and city.
 * - `OtherGroups`: the rest in three short groups: Watch, Not now and Left out.
 */
import {
  CircleCheck,
  CircleMinus,
  CircleSlash,
  Eye,
  Flag,
  ListChecks,
  Search,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { LeadRow, RunCounts } from '@/api/types'
import { ResultBadge } from '@/components/result-badge'
import { formatNumber } from '@/lib/format'
import { isTier, TIER_ACTIONS, TIER_LABELS } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { whyNow } from '../why-now-line'
import type { RunTally, SkipReason } from './details-data'
import { part, reasonWords, namesLine } from './story-data'

/** The longest bar takes this share of its row, so its number fits after it. */
const LONGEST = 88

function Bar({ share, kind }: { share: number; kind: 'plain' | 'good' | 'waiting' }) {
  return (
    <span
      aria-hidden="true"
      style={{ flexBasis: `${String(share)}%` }}
      className={cn(
        'h-4 shrink-0 grow-0 rounded-r-sm',
        kind === 'plain' && 'bg-input',
        kind === 'good' && 'bg-pass',
        kind === 'waiting' && 'border border-l-0 border-dashed border-input',
      )}
    />
  )
}

function Step({
  icon: Icon,
  label,
  value,
  bars,
  strong = false,
}: {
  icon: LucideIcon
  label: string
  value: string
  bars: ReactNode
  strong?: boolean
}) {
  return (
    <li className={cn('flex items-center gap-3 text-ui', strong && 'text-pass-ink')}>
      <span className="flex w-28 shrink-0 items-center gap-2 font-semibold">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-0.5">
        {bars}
        <span className="shrink-0 pl-2 font-semibold tabular-nums">{value}</span>
      </span>
    </li>
  )
}

function Note({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 pl-[7.75rem] text-caption text-muted-foreground">
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </li>
  )
}

/**
 * The funnel. Every bar is measured against Found, so the bars add up as the numbers do. The
 * numbers are words beside the bars, never colour alone; the bars are hidden from a screen reader.
 */
export function StoryFunnel({
  tally,
  counts,
  leftOutReasons,
}: {
  tally: RunTally
  counts: Pick<RunCounts, 'by_result'>
  leftOutReasons: readonly SkipReason[]
}) {
  if (tally.deciding) {
    const sofar = part(tally, 'Found so far')
    if (sofar === 0) return null
    return (
      <ul data-slot="run-funnel" aria-label="How the run adds up" className="flex flex-col gap-2">
        <Step
          icon={Search}
          label="Found so far"
          value={formatNumber(sofar)}
          bars={<Bar share={LONGEST} kind="plain" />}
        />
      </ul>
    )
  }
  const found = part(tally, 'Found')
  const leftOut = part(tally, 'Left out')
  const researched = part(tally, 'Researched')
  const failed = part(tally, 'Failed')
  const waiting = part(tally, 'Waiting')
  const notResearched = part(tally, 'Not researched')
  const good = part(tally, 'Good leads')
  const share = (value: number): number =>
    found > 0 ? Math.round((LONGEST * value * 10) / found) / 10 : 0
  const watch = counts.by_result.watch ?? 0
  const notNow = counts.by_result.drop ?? 0
  const notGood = Math.max(0, researched - good)
  const rest: string[] = []
  if (failed > 0) rest.push(`${formatNumber(failed)} failed`)
  if (notResearched > 0) rest.push(`${formatNumber(notResearched)} not researched`)
  return (
    <ul data-slot="run-funnel" aria-label="How the run adds up" className="flex flex-col gap-2">
      <Step
        icon={Search}
        label="Found"
        value={formatNumber(found)}
        bars={<Bar share={share(found)} kind="plain" />}
      />
      {leftOut > 0 ? (
        <Note icon={CircleSlash}>
          {formatNumber(leftOut)} left out
          {leftOutReasons.length > 0 ? `: ${reasonWords(leftOutReasons)}` : ''}
        </Note>
      ) : null}
      <Step
        icon={ListChecks}
        label="Researched"
        value={
          waiting > 0
            ? `${formatNumber(researched)} of ${formatNumber(researched + failed + waiting)}`
            : formatNumber(researched)
        }
        bars={
          <>
            {researched > 0 ? <Bar share={share(researched)} kind="plain" /> : null}
            {waiting > 0 ? <Bar share={share(waiting)} kind="waiting" /> : null}
          </>
        }
      />
      {notGood > 0 || rest.length > 0 || waiting > 0 ? (
        <Note icon={Eye}>
          {[
            notGood > 0
              ? `${formatNumber(notGood)} not good leads${waiting > 0 ? ' so far' : ''}: ${formatNumber(watch)} Watch, ${formatNumber(notNow)} Not now`
              : null,
            ...rest,
            waiting > 0 ? `The dashed part is the ${formatNumber(waiting)} still waiting` : null,
          ]
            .filter(Boolean)
            .join('. ')}
          .
        </Note>
      ) : null}
      <Step
        icon={CircleCheck}
        label="Good leads"
        value={formatNumber(good)}
        strong
        bars={good > 0 ? <Bar share={share(good)} kind="good" /> : null}
      />
    </ul>
  )
}

/** One fact beside the funnel: its name, its value and a caption. */
export function Fact({
  icon: Icon,
  label,
  value,
  action,
  children,
}: {
  icon: LucideIcon
  label: string
  value?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-caption font-semibold text-muted-foreground">
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {label}
        </p>
        {action ? <div className="-my-1 -mr-3">{action}</div> : null}
      </div>
      {value ? <p className="text-section font-semibold tabular-nums">{value}</p> : null}
      {children}
    </div>
  )
}

/** "Tier A, pursue now". */
function tierWords(tier: LeadRow['tier']): string | null {
  return isTier(tier) ? `Tier ${TIER_LABELS[tier]}, ${TIER_ACTIONS[tier].toLowerCase()}` : null
}

/** The good leads, ranked best first: each opens its lead card. */
export function GoodLeadsList({ leads }: { leads: readonly LeadRow[] }) {
  return (
    <ol aria-label="Good leads, best first" className="flex flex-col">
      {leads.map((lead, index) => {
        const tier = tierWords(lead.tier)
        const why = whyNow(lead)
        return (
          <li key={lead.id} className="border-b border-border last:border-b-0">
            <Link
              to={`/leads/${lead.id}`}
              className="flex items-start gap-3 px-4 py-2 text-foreground hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
            >
              <span className="w-4 shrink-0 text-caption leading-5 font-semibold text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-ui font-semibold">{lead.company}</span>
                  <ResultBadge result={lead.result} />
                  {tier ? <span className="text-caption text-muted-foreground">{tier}</span> : null}
                </span>
                {why ? (
                  <span className="flex items-start gap-1.5 text-caption">
                    <Flag
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="line-clamp-2">{why}</span>
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <span className="text-ui font-semibold tabular-nums">
                  <span className="sr-only">Score </span>
                  {lead.score}
                </span>
                <span className="text-caption whitespace-nowrap text-muted-foreground">
                  {lead.city ?? 'City unknown'}
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}

function Group({
  icon: Icon,
  iconClass,
  title,
  count,
  text,
}: {
  icon: LucideIcon
  iconClass?: string
  title: string
  count: number
  text: string
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0"
    >
      <h3 className="flex items-center gap-2 text-ui font-semibold">
        <Icon aria-hidden="true" className={cn('size-4 shrink-0', iconClass)} />
        {title}
        <span className="text-muted-foreground tabular-nums">{formatNumber(count)}</span>
      </h3>
      <p className="text-caption text-muted-foreground">{text}</p>
    </section>
  )
}

/** The companies that aren't good leads, in three short groups. */
export function OtherGroups({
  leads,
  counts,
  leftOut,
  leftOutReasons,
}: {
  leads: readonly LeadRow[]
  counts: Pick<RunCounts, 'by_result'>
  leftOut: number
  leftOutReasons: readonly SkipReason[]
}) {
  const watch = leads.filter((lead) => lead.result === 'watch')
  const notNow = leads.filter((lead) => lead.result === 'drop')
  return (
    <div className="flex flex-col gap-3">
      <Group
        icon={Eye}
        iconClass="text-watch-ink"
        title="Watch"
        count={counts.by_result.watch ?? 0}
        text={namesLine(watch, counts.by_result.watch ?? 0)}
      />
      <Group
        icon={CircleMinus}
        title="Not now"
        count={counts.by_result.drop ?? 0}
        text={namesLine(notNow, counts.by_result.drop ?? 0)}
      />
      <Group
        icon={CircleSlash}
        title="Left out"
        count={leftOut}
        text={
          leftOut === 0
            ? 'None.'
            : leftOutReasons.length > 0
              ? `${reasonWords(leftOutReasons)}.`
              : 'Left out before research.'
        }
      />
    </div>
  )
}
