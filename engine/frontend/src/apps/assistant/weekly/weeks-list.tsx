/**
 * "Your weeks" on the weekly report's page (PLAN-V35 T5-2): this week, last week and every earlier
 * week with a report, the newest first. Each row says where its report stands, with an icon and
 * words, never a colour alone: not started, being written, not sent yet, or sent with its day.
 *
 * A row is a link that names its week in the address (`?week=2026-11-30`), so Back, a refresh
 * and a link keep the week on screen. The row of the week on screen is marked, for the eye and
 * for a screen reader (`aria-current`).
 *
 * "Show earlier weeks" reads ten more, up to a year. At a year, the list says it is cut.
 */
import { Circle, CircleCheck, CircleDashed, PenLine, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { WEEKS_MOST, type WeeklyReports } from '@/api/hooks/weekly-reports'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { weekSearch, weekStateOf, type WeekEntry, type WeekState } from './rules'
import {
  LOADING_WEEKS,
  SHOW_EARLIER,
  weekName,
  weekRange,
  weeksCutWords,
  WEEKS_TITLE,
  weekStateWords,
} from './words'

const STATE_ICONS: Readonly<Record<WeekState, LucideIcon>> = {
  none: CircleDashed,
  drafting: Circle,
  unsent: PenLine,
  sent: CircleCheck,
}

function WeekRow({ entry, picked }: { entry: WeekEntry; picked: boolean }) {
  const state = weekStateOf(entry.report)
  const Icon = STATE_ICONS[state]
  const name = weekName(entry.which, entry.start, entry.end)
  return (
    <li>
      <Link
        to={{ search: weekSearch(entry.start) }}
        replace
        preventScrollReset
        aria-current={picked ? 'true' : undefined}
        data-week={entry.start}
        className={cn(
          'flex min-h-11 items-center gap-3 px-4 py-2 transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2 touch:min-h-12',
          picked && 'bg-selected',
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-ui font-semibold text-foreground">{name}</span>
          {entry.which === 'earlier' ? null : (
            <span className="truncate text-caption text-muted-foreground">
              {weekRange(entry.start, entry.end)}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
          <Icon aria-hidden="true" className={cn('size-4', state === 'sent' && 'text-pass-ink')} />
          {weekStateWords(state, entry.report?.sent_at ?? null)}
        </span>
      </Link>
    </li>
  )
}

export interface WeeksListProps {
  entries: readonly WeekEntry[]
  /** The Monday of the week on screen. */
  picked: string | null
  data: WeeklyReports
  /** More weeks are on their way. */
  loadingMore: boolean
  onMore: () => void
}

export function WeeksList({ entries, picked, data, loadingMore, onMore }: WeeksListProps) {
  const titleId = useId()
  const more = data.total > data.reports.length
  const cut = more && data.reports.length >= WEEKS_MOST
  return (
    <nav aria-labelledby={titleId} data-slot="weekly-weeks" className="flex flex-col gap-3">
      <h2 id={titleId} className="text-ui font-semibold text-foreground">
        {WEEKS_TITLE}
      </h2>
      <ul className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
        {entries.map((entry) => (
          <WeekRow key={entry.start} entry={entry} picked={entry.start === picked} />
        ))}
      </ul>
      {more && !cut ? (
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            disabled={loadingMore}
            onClick={onMore}
          >
            {SHOW_EARLIER}
          </Button>
          <span role="status" className="text-caption text-muted-foreground">
            {loadingMore ? LOADING_WEEKS : null}
          </span>
        </div>
      ) : null}
      {cut ? (
        <p className="text-caption text-muted-foreground">{weeksCutWords(data.reports.length)}</p>
      ) : null}
    </nav>
  )
}
