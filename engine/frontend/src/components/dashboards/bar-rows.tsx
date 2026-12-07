/**
 * Horizontal bars, one row each (PLAN-V30 choices 24 and 25): first meetings by rep against their
 * target, a rep's own weeks, or open deals by stage in dollars with how much of each counts in the
 * forecast. Each row: its name and number, its bar, then a line of words: the part's number, if
 * the row has one ("Counts in the forecast A$600K."), and the page's words ("3 deals, 1 gone
 * quiet.").
 *
 * - **Marks:** a bar is the muted ink, or the accent where the row is lit (`highlight`, you in a
 *   team's chart). With `part`, the whole is an outline and the part inside it solid. A `marker`
 *   is a tick across the bar: a target, or last month's number, with a 2px ring of the card's
 *   colour, as on a KPI's bar, so it keeps 3:1 on the lit bar and in dark mode (PLAN-V31 T4-4).
 * - **The key** shows whenever there are two colours or a tick, in words the page gives.
 * - **Two periods** (PLAN-V35 T2-5, Claims' spend by category): the bar is this month and the tick
 *   last month. The page names both (`keyWords.value` and `keyWords.marker`), and the key shows
 *   both.
 * - **A row with `href`** is a link to the page that lists what it counts, and isn't picked.
 * - **Picking:** with `onSelect`, a click, Enter or Space on a row picks it to filter the list
 *   below; again, or "Show all", lets it go.
 * - **On one screen** (`compact`, PLAN-V31 choice 28) each row is two lines: its name and its words
 *   with its number at the right, then its bar the whole width. Words too long for the line end
 *   with "..." and show whole on hover; a screen reader hears them whole.
 */
import { cn } from '@/lib/utils'
import { ChartCard, type KeyItem } from './chart-card'
import { ChartRow, GrowBar } from './chart-row'
import { amountOf, scaleMax, shareOf, valueWords } from './numbers'
import type { BarRow } from './types'
import { DashNumber } from './value'
import { NOTHING_YET, SHOW_ALL, TARGET } from './words'

/** The words of the key, for the marks the rows use. */
export interface BarKeyWords {
  /** The bars (or, with `part`, the outlined wholes): "First meetings", "Value of open deals". */
  value?: string
  /** A lit bar: "You". */
  highlight?: string
  /** The solid part: "Counts in the forecast". */
  part?: string
  /** The tick: "Target". */
  marker?: string
}

export interface BarRowsProps {
  /** "First meetings by rep, last 30 days". */
  title: string
  /** "Each bar is a rep's first meetings. The tick is their target." */
  howToRead: string
  rows: readonly BarRow[]
  keyWords?: BarKeyWords
  /** The picked row's key, or null. */
  selected?: string | null
  /** Picks a row (its key) or lets it go (null). Left out: the rows can't be picked. */
  onSelect?: ((key: string | null) => void) | null
  /** The button that lets the picked row go. Default "Show all". */
  clearLabel?: string
  headingLevel?: 2 | 3 | 4
  /** In a tab of one screen's chart card (`ChartCard`'s `compact`), two lines a row. */
  compact?: boolean
  className?: string
}

const WORDS = {
  value: 'Everyone else',
  highlight: 'You',
  part: 'Part',
  whole: 'Whole',
  marker: TARGET,
}

function keyItems(rows: readonly BarRow[], words: BarKeyWords): KeyItem[] {
  const parts = rows.some((row) => row.part)
  const lit = rows.some((row) => row.highlight)
  const ticks = rows.some((row) => row.marker)
  const items: KeyItem[] = []
  if (lit) {
    items.push({ key: 'highlight', label: words.highlight ?? WORDS.highlight, mark: 'accent' })
  }
  if (parts) {
    items.push({ key: 'part', label: words.part ?? WORDS.part, mark: 'bar' })
    items.push({ key: 'value', label: words.value ?? WORDS.whole, mark: 'outline' })
  } else if (lit || (ticks && words.value)) {
    // Named bars beside a tick are two periods: the key says which is which.
    items.push({ key: 'value', label: words.value ?? WORDS.value, mark: 'bar' })
  }
  if (ticks) {
    items.push({ key: 'marker', label: words.marker ?? WORDS.marker, mark: 'tick' })
  }
  return items
}

/** What a screen reader hears for a row: "Jo Sample: 3. Target 4. 3 of 4." */
function rowLabel(row: BarRow, words: BarKeyWords): string {
  const parts = [`${row.label}: ${valueWords(row.value)}.`]
  if (row.part) parts.push(`${words.part ?? WORDS.part} ${valueWords(row.part)}.`)
  if (row.marker) parts.push(`${words.marker ?? WORDS.marker} ${valueWords(row.marker)}.`)
  if (row.detail) parts.push(/[.!?]$/.test(row.detail) ? row.detail : `${row.detail}.`)
  if (row.highlight) parts.push(`${words.highlight ?? WORDS.highlight}.`)
  return parts.join(' ')
}

export function BarRows({
  title,
  howToRead,
  rows,
  keyWords = {},
  selected = null,
  onSelect,
  clearLabel = SHOW_ALL,
  headingLevel,
  compact = false,
  className,
}: BarRowsProps) {
  const max = scaleMax(
    rows.flatMap((row) => [amountOf(row.value), row.marker ? amountOf(row.marker) : 0]),
  )
  const picked = selected !== null && rows.some((row) => row.key === selected) ? selected : null
  return (
    <ChartCard
      title={title}
      howToRead={howToRead}
      keyItems={keyItems(rows, keyWords)}
      clear={
        onSelect
          ? { label: clearLabel, onClear: () => onSelect(null), hidden: picked === null }
          : null
      }
      headingLevel={headingLevel}
      compact={compact}
      className={className}
    >
      <ul data-slot="bar-rows" className={cn('-mx-2 flex flex-col', compact ? 'gap-0.5' : 'gap-1')}>
        {rows.map((row, index) => {
          const whole = shareOf(amountOf(row.value), max)
          const solid = row.highlight ? 'bg-chart-1' : 'bg-muted-foreground/70'
          const words =
            row.part || row.detail ? (
              <>
                {row.part ? (
                  <>
                    {keyWords.part ?? WORDS.part}{' '}
                    <DashNumber value={row.part} className="font-semibold text-foreground" />.
                    {row.detail ? ' ' : null}
                  </>
                ) : null}
                {row.detail}
              </>
            ) : null
          return (
            <ChartRow
              key={row.key}
              label={rowLabel(row, keyWords)}
              picked={picked === row.key}
              compact={compact}
              href={onSelect ? null : (row.href ?? null)}
              onToggle={
                onSelect
                  ? () => {
                      onSelect(picked === row.key ? null : row.key)
                    }
                  : null
              }
            >
              <span className="flex items-baseline justify-between gap-3 text-ui">
                <span className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span
                    className={cn(
                      'min-w-0 truncate text-foreground',
                      compact && 'shrink-0 max-w-1/2',
                    )}
                    title={row.label}
                  >
                    {row.label}
                  </span>
                  {compact && words ? (
                    <span
                      className="min-w-0 truncate text-caption text-muted-foreground"
                      title={rowLabel(row, keyWords)}
                    >
                      {words}
                    </span>
                  ) : null}
                </span>
                <DashNumber value={row.value} className="shrink-0 font-semibold text-foreground" />
              </span>
              <span className={cn('relative block w-full', compact ? 'h-1.5' : 'h-2.5')}>
                {row.part ? (
                  <>
                    {/* An empty whole draws nothing: its outline would be a stray line. */}
                    {whole > 0 ? (
                      <GrowBar
                        index={index}
                        share={whole}
                        className="border border-input bg-transparent"
                      />
                    ) : null}
                    <GrowBar
                      index={index}
                      share={shareOf(amountOf(row.part), max)}
                      className={solid}
                    />
                  </>
                ) : (
                  <GrowBar index={index} share={whole} className={solid} />
                )}
                {row.marker ? (
                  <span
                    aria-hidden="true"
                    data-slot="bar-marker"
                    className="absolute -top-1 -bottom-1 w-0.5 bg-foreground ring-2 ring-card"
                    style={{
                      left: `calc(${shareOf(amountOf(row.marker), max).toString()}% - 1px)`,
                    }}
                  />
                ) : null}
              </span>
              {words && !compact ? (
                <span className="text-caption text-pretty text-muted-foreground">{words}</span>
              ) : null}
            </ChartRow>
          )
        })}
      </ul>
      {rows.length === 0 ? (
        <p className="font-serif text-ui text-muted-foreground">{NOTHING_YET}</p>
      ) : null}
    </ChartCard>
  )
}
