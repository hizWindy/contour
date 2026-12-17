/**
 * News that matters at a project's company (PLAN-V38 T6-4), as the panel and the meeting screen
 * show it: 3 items at most, newest first, each with what happened, its kind and day, and where it
 * was said. The grid's "In the news" mark points here, with the same icon and words.
 *
 * - **On the panel** (`full`): why it matters too, and each source a link that shows its host and
 *   opens in a new tab (`SourceLink`).
 * - **On the meeting screen,** read across a room: what happened and where, with no links.
 *
 * Presentational: the page adds the heading and who wrote it (`AiMadeMark`).
 */
import { SourceLink } from '@/components/source-link'
import { cn } from '@/lib/utils'
import { QUIET_LINK } from './win-plan'
import { newsWhenWords, WHY_IT_MATTERS } from './words'

/** One item, as the server sends it. */
export interface NewsItemData {
  kind: string
  /** "Lease". */
  kind_label: string
  what: string
  why_it_matters: string
  /** `YYYY-MM-DD`. */
  happened_on: string
  url: string
  /** "afr.com". */
  site: string
}

export interface NewsListProps {
  items: readonly NewsItemData[]
  /** Today in Melbourne (`YYYY-MM-DD`): a day shows its year only when it isn't this year. */
  today: string
  /** The panel's: why it matters, and each source a link. */
  full?: boolean
  className?: string
}

export function NewsList({ items, today, full = false, className }: NewsListProps) {
  return (
    <ul data-slot="news-list" className={cn('flex flex-col divide-y', className)}>
      {items.map((item, index) => (
        <li
          key={`${String(index)}-${item.url}`}
          className="flex min-w-0 flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
        >
          <p className="text-ui text-pretty break-words">{item.what}</p>
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
            <span>{newsWhenWords(item.kind_label, item.happened_on, today)}</span>
            <span aria-hidden="true">·</span>
            {full ? (
              <SourceLink href={item.url} wrap className={QUIET_LINK} />
            ) : (
              <span className="break-words">{item.site}</span>
            )}
          </p>
          {full && item.why_it_matters.trim() !== '' ? (
            <p className="text-ui text-pretty break-words">
              <span className="font-semibold">{WHY_IT_MATTERS}:</span> {item.why_it_matters}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
