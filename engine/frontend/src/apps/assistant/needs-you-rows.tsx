/**
 * The rows of Home's "Needs you today" (PLAN-V31 T3-2, choice 25): the top 3 of Today, in Today's
 * order, with Core Signal's newest big move among them when there is one. It loads late, inside
 * its frame (`needs-you.tsx`); which rows, where each goes and what it says are in
 * `needs-you-lines.ts`.
 *
 * - **Today's own answer** (`GET /companies/assistant/today`), the same request as Today and the
 *   Assistant's card, so the three share one read. Never `fresh`: Home doesn't ask HubSpot again.
 * - **Each row is one link,** to where its work is. The buttons (Done, Log a call, Make it a task)
 *   stay on Today.
 * - **Every status has an icon and a word:** an overdue task's clock and "Overdue", a call that
 *   needs a look, and a move's words, which start "Jump on this now".
 * - **Nothing due:** "Nothing needs you today." in the serif voice. While the tasks can't be read,
 *   the day isn't known to be empty: the server's sentence says why, as Today does.
 * - **While Today's answer comes,** the frame's own room shows (`pending`): this file never imports
 *   the frame, so the build keeps the first visit as it is (`needs-you-shape.ts`).
 */
import { ChevronRight, Clock } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useToday } from '@/api/hooks/assistant'
import { useCan } from '@/auth/can'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { needsYouLines, type NeedsYouLine } from './needs-you-lines'
import { ROW } from './needs-you-shape'
import { nothingToday } from './today/rows'
import { NEEDS_YOU_FAILED, NOTHING_NEEDS_YOU } from './today/words'

function NeedsYouRow({ line }: { line: NeedsYouLine }) {
  const Icon = line.icon
  return (
    <li>
      <Link
        to={line.to}
        className={cn(
          ROW,
          'transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn('size-4 shrink-0 text-muted-foreground', line.ink)}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-semibold break-words text-foreground">
            {line.heard ? <span className="sr-only">{line.heard} </span> : null}
            {line.title}
          </span>
          {line.detail.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
              {line.detail.map((part, index) => (
                <Fragment key={`${String(index)}:${part.text}`}>
                  {index > 0 ? <span aria-hidden="true">·</span> : null}
                  <span
                    className={cn(
                      'inline-flex min-w-0 items-center gap-1 break-words',
                      part.late && 'text-review-ink',
                    )}
                  >
                    {part.late ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                    {part.text}
                  </span>
                </Fragment>
              ))}
            </span>
          ) : null}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}

/** A quiet line in place of the rows: nothing due, why the tasks can't show, or an error. */
function Quiet({ children, serif = false }: { children: string; serif?: boolean }) {
  return (
    <p className={cn('border-y px-6 py-3 text-ui text-muted-foreground', serif && 'font-serif')}>
      {children}
    </p>
  )
}

export interface NeedsYouRowsProps {
  /** The frame's room for the rows, shown while Today's answer comes. */
  pending: ReactNode
}

export function NeedsYouRows({ pending }: NeedsYouRowsProps) {
  const today = useToday()
  const canCompanies = useCan('companies.companies')
  if (today.isPending) return pending
  if (today.isError) return <Quiet>{NEEDS_YOU_FAILED}</Quiet>
  const lines = needsYouLines(today.data, melbourneDate(), canCompanies)
  if (lines.length === 0) {
    const sentence = today.data.tasks_sentence?.trim()
    if (!nothingToday(today.data) && sentence) return <Quiet>{sentence}</Quiet>
    return <Quiet serif>{NOTHING_NEEDS_YOU}</Quiet>
  }
  return (
    <ul className="flex flex-col divide-y border-y">
      {lines.map((line) => (
        <NeedsYouRow key={line.id} line={line} />
      ))}
    </ul>
  )
}
