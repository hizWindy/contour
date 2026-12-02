/**
 * How far a number is towards its target, with today's pace marked (PLAN-V30 "Words used here":
 * a A$1.5M target for the quarter, 62 of 92 days gone, so the pace is A$1.01M). Sales' "Won this
 * quarter" is the model: A$1.01M won against a A$1.5M target.
 *
 * - **The bar:** a grey track from nothing to the target, the number so far in the accent (the
 *   chart's one lit bar), and, if given, the forecast as the accent's outline beyond it.
 * - **The pace** is a tick across the bar: where the number should be today.
 * - **Words carry every number:** the number and the target above the bar, the forecast and the
 *   pace in the key under the title, so the drawing itself is hidden from a screen reader.
 */
import { ChartCard, type KeyItem } from './chart-card'
import { GrowBar } from './chart-row'
import { amountOf, scaleMax, shareOf } from './numbers'
import { StatusPill } from './status-pill'
import type { DashStatus, DashValue } from './types'
import { DashNumber } from './value'
import { PACE, TARGET } from './words'

export interface TargetBarProps {
  /** "Won this quarter". */
  title: string
  /** "The bar is money won since 1 Oct. The tick is where we should be today." */
  howToRead: string
  /** The number so far: A$1.01M. */
  value: DashValue
  /** Words after it: "won". */
  valueWords?: string
  target: DashValue
  /** Where the number should be today. */
  pace?: DashValue | null
  /** Where it will likely end: won plus the weighted open deals. */
  forecast?: DashValue | null
  /** The key's words. Defaults: "So far", "Forecast", "Where we should be today". */
  keyWords?: { value?: string; forecast?: string; pace?: string }
  status?: DashStatus | null
  /** In its own card (the default), or bare inside another card. */
  framed?: boolean
  headingLevel?: 2 | 3 | 4
  className?: string
}

export function TargetBar({
  title,
  howToRead,
  value,
  valueWords,
  target,
  pace,
  forecast,
  keyWords = {},
  status,
  framed = true,
  headingLevel,
  className,
}: TargetBarProps) {
  const numbers = {
    value: amountOf(value),
    target: amountOf(target),
    pace: pace ? amountOf(pace) : 0,
    forecast: forecast ? amountOf(forecast) : 0,
  }
  const max = scaleMax([numbers.value, numbers.target, numbers.pace, numbers.forecast])
  const items: KeyItem[] = []
  if (pace || forecast) {
    items.push({ key: 'value', label: keyWords.value ?? 'So far', mark: 'accent' })
  }
  if (forecast) {
    items.push({
      key: 'forecast',
      label: (
        <>
          {keyWords.forecast ?? 'Forecast'}{' '}
          <DashNumber value={forecast} className="font-semibold text-foreground" />
        </>
      ),
      mark: 'accent-outline',
    })
  }
  if (pace) {
    items.push({
      key: 'pace',
      label: (
        <>
          {keyWords.pace ?? PACE}:{' '}
          <DashNumber value={pace} className="font-semibold text-foreground" />
        </>
      ),
      mark: 'tick',
    })
  }
  return (
    <ChartCard
      title={title}
      howToRead={howToRead}
      keyItems={items}
      framed={framed}
      headingLevel={headingLevel}
      className={className}
    >
      <div data-slot="target-bar" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-ui text-muted-foreground">
            <DashNumber value={value} className="text-title font-semibold text-foreground" />
            {valueWords ? ` ${valueWords}` : null}
            {status ? (
              <>
                {' '}
                <StatusPill status={status} className="ml-1 align-text-bottom" />
              </>
            ) : null}
          </p>
          <p className="text-ui text-muted-foreground">
            {TARGET} <DashNumber value={target} className="font-semibold text-foreground" />
          </p>
        </div>
        <div aria-hidden="true" className="relative py-1">
          <span className="relative block h-3 w-full">
            <span
              className="absolute inset-y-0 left-0 rounded-xs bg-muted"
              style={{ width: `${shareOf(numbers.target, max).toString()}%` }}
            />
            {forecast ? (
              <GrowBar
                share={shareOf(numbers.forecast, max)}
                className="rounded-xs border border-chart-1 bg-transparent"
              />
            ) : null}
            <GrowBar share={shareOf(numbers.value, max)} className="rounded-xs bg-chart-1" />
          </span>
          {pace ? (
            <span
              data-slot="pace-tick"
              className="absolute inset-y-0 w-0.5 bg-foreground"
              style={{ left: `calc(${shareOf(numbers.pace, max).toString()}% - 1px)` }}
            />
          ) : null}
        </div>
      </div>
    </ChartCard>
  )
}
