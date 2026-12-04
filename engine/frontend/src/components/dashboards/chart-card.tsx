/**
 * The frame every dashboard chart sits in (PLAN-V30 choice 27, "Every chart has words"): a title, one
 * line on how to read it, a key when it has two or more colours or a mark, then the chart. When a
 * row of the chart is picked to filter the list below, a button at the top right shows everything
 * again.
 *
 * The key's words are text tokens; the colour sits in the small mark beside each word, never in the
 * words (DESIGN.md "Dashboards").
 *
 * **On one screen** (`compact`, PLAN-V31 choice 28) the chart sits in a tab of the report's chart
 * card (`ChartTabs`), and the tab shows its title: the title here is said to a screen reader only,
 * and the line on how to read it (two lines at most, whole on hover) sits beside the button that
 * shows everything again. The chart fills the rest of the card.
 */
import { X } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import { KEY } from './words'

/**
 * The marks a key can show: a bar in the muted ink, a bar in the accent (the one lit), an outlined
 * bar (a whole whose part is solid), the accent's outline (a forecast), a tick (a target or a
 * pace), the four series of a chart of kinds, and a line chart's lines: the accent's (the money
 * won), the accent's dashes (a forecast) and the muted ink's dashes (a target's pace). A key's
 * mark mirrors the chart's: a bar for a bar, a line for a line.
 */
export type KeyMark =
  | 'bar'
  | 'accent'
  | 'outline'
  | 'accent-outline'
  | 'tick'
  | 'series-1'
  | 'series-2'
  | 'series-3'
  | 'series-4'
  | 'line-accent'
  | 'line-accent-dashed'
  | 'line-dashed'

export interface KeyItem {
  key: string
  label: ReactNode
  mark: KeyMark
}

const MARKS: Readonly<Record<KeyMark, string>> = {
  bar: 'h-2.5 w-3 rounded-xs bg-muted-foreground/70',
  accent: 'h-2.5 w-3 rounded-xs bg-chart-1',
  outline: 'h-2.5 w-3 rounded-xs border border-input',
  'accent-outline': 'h-2.5 w-3 rounded-xs border border-chart-1',
  tick: 'h-3.5 w-0.5 bg-foreground',
  'series-1': 'h-2.5 w-3 rounded-xs bg-series-1',
  'series-2': 'h-2.5 w-3 rounded-xs bg-series-2',
  'series-3': 'h-2.5 w-3 rounded-xs bg-series-3',
  'series-4': 'h-2.5 w-3 rounded-xs bg-series-4',
  'line-accent': 'h-0.5 w-4 rounded-xs bg-chart-1',
  'line-accent-dashed': 'w-4 border-t-2 border-dashed border-chart-1',
  'line-dashed': 'w-4 border-t-2 border-dashed border-muted-foreground',
}

export function ChartKey({ items, className }: { items: readonly KeyItem[]; className?: string }) {
  if (items.length === 0) {
    return null
  }
  return (
    <ul
      aria-label={KEY}
      data-slot="chart-key"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground',
        className,
      )}
    >
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('inline-block shrink-0', MARKS[item.mark])} />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  )
}

export interface ChartCardProps {
  /** What the chart shows, exactly: "Where leads stop, last 30 days". */
  title: string
  /** How to read it, in one line: "Each bar is how many reached the step." */
  howToRead: string
  /** The key. Left out, or empty, when the chart has one colour and no mark. */
  keyItems?: readonly KeyItem[]
  /**
   * For a chart whose rows can be picked: the button that shows everything again ("Show all").
   * While no row is picked it is `hidden`: it keeps its room, so nothing jumps when it shows.
   */
  clear?: { label: string; onClear: () => void; hidden?: boolean } | null
  /** The title's heading level. Default 3. */
  headingLevel?: 2 | 3 | 4
  /** In a card of frosted glass (the default), or bare inside another card. */
  framed?: boolean
  /** In a tab of one screen's chart card, which shows the title: no frame, less room. */
  compact?: boolean
  children: ReactNode
  className?: string
}

/** The button that shows everything again, beside the title or the line on how to read it. */
function ClearButton({ clear }: { clear: NonNullable<ChartCardProps['clear']> }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-slot="chart-clear"
      // Hidden, it keeps its room but can't be seen, reached or heard.
      disabled={clear.hidden}
      aria-hidden={clear.hidden || undefined}
      className={cn('-my-1.5 shrink-0', clear.hidden && 'invisible')}
      onClick={clear.onClear}
    >
      <X aria-hidden="true" />
      {clear.label}
    </Button>
  )
}

export function ChartCard({
  title,
  howToRead,
  keyItems = [],
  clear,
  headingLevel = 3,
  framed = true,
  compact = false,
  children,
  className,
}: ChartCardProps) {
  const titleId = useId()
  const Heading = `h${headingLevel.toString()}` as 'h2' | 'h3' | 'h4'
  if (compact) {
    return (
      <div
        role="group"
        aria-labelledby={titleId}
        data-slot="chart-card"
        data-compact=""
        className={cn('flex min-h-0 flex-1 flex-col gap-2', className)}
      >
        <Heading id={titleId} className="sr-only">
          {title}
        </Heading>
        <div className="flex flex-col gap-1">
          <div className="flex items-start justify-between gap-3">
            <p
              title={howToRead}
              className="line-clamp-2 min-w-0 text-caption text-pretty text-muted-foreground"
            >
              {howToRead}
            </p>
            {clear ? <ClearButton clear={clear} /> : null}
          </div>
          <ChartKey items={keyItems} />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      </div>
    )
  }
  const body = (
    <>
      <div className="flex flex-col gap-1 px-(--card-spacing)">
        {/* The button stays beside the title at every width, and the title wraps instead, so the
            button's room is never a blank line on a phone. */}
        <div className="flex items-start justify-between gap-3">
          <Heading
            id={titleId}
            className="min-w-0 text-section font-semibold text-balance text-foreground"
          >
            {title}
          </Heading>
          {clear ? <ClearButton clear={clear} /> : null}
        </div>
        <p className="text-caption text-pretty text-muted-foreground">{howToRead}</p>
        <ChartKey items={keyItems} className="pt-1" />
      </div>
      <div className="min-w-0 px-(--card-spacing)">{children}</div>
    </>
  )
  if (!framed) {
    // Inside another card: a group with its title, not one more landmark of the page.
    return (
      <div
        role="group"
        aria-labelledby={titleId}
        data-slot="chart-card"
        className={cn('flex flex-col gap-4 [--card-spacing:0px]', className)}
      >
        {body}
      </div>
    )
  }
  return (
    <DashCard
      role="region"
      aria-labelledby={titleId}
      data-slot="chart-card"
      className={cn('gap-4', className)}
    >
      {body}
    </DashCard>
  )
}
