/**
 * The rows of Home's "Needs you today" (PLAN-V31 T3-2, choice 25): the top 3 of Next up's list
 * (PLAN-V33 T4-2), so Home and Today's Next up never disagree. It loads late, inside its frame
 * (`needs-you.tsx`); which rows, where each goes and what it says are in `needs-you-lines.ts`.
 *
 * - **Today's own answer** (`GET /companies/assistant/today`), the same request as Today and the
 *   Assistant's card, so the three share one read. Never `fresh`: Home doesn't ask HubSpot again.
 * - **The first company worth a call** ends Next up's list, from Today's own read of the picks
 *   (`GET /companies/accounts/picks?limit=5`), only with the Research tick. While it comes, the
 *   room stays only if it could still join the rows; a failed read leaves it out.
 * - **Not now** on Today puts an item last for the rest of the day here too (`not-now-today.ts`).
 * - **Another project's item** (PLAN-V35 T1-4) is a row like the rest when it is in the top 3 of
 *   Next up's list: it comes inside Today's answer, with no request of its own. Someone who can't
 *   open Today gets their items from `needs-you-open.tsx` instead, with these rows.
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
import { useAccountPicks } from '@/api/hooks/accounts'
import { useToday } from '@/api/hooks/assistant'
import { TODAY_PICKS } from '@/apps/research/params'
import { useCan } from '@/auth/can'
import { melbourneDate } from '@/lib/format'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { needsYouLines, type NeedsYouLine } from './needs-you-lines'
import { NEEDS_YOU_COUNT, ROW } from './needs-you-shape'
import { useNotNowToday } from './today/not-now-today'
import { nothingToday, quietWordsOf } from './today/rows'
import { NEEDS_YOU_FAILED } from './today/words'

/** A row's icon: a status's (a call that needs a look) in its colour, with words beside it. */
export function RowIcon({ line }: { line: NeedsYouLine }) {
  const Icon = line.icon
  return (
    <Icon aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground', line.ink)} />
  )
}

/**
 * A row's words: its title, after what its icon says for a screen reader ("Call:"), and the line
 * under it. Also the phone Home's sheet's (`needs-you-phone.tsx`), where `titleId` names the title
 * for its button.
 */
export function RowWords({ line, titleId }: { line: NeedsYouLine; titleId?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span id={titleId} className="font-semibold break-words text-foreground">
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
  )
}

/**
 * One row: a link to where its work is. `plain`: words only, with no link and no arrow, for
 * another project's item whose link isn't a page of this app (`needs-you-open.tsx`).
 */
export function NeedsYouRow({ line, plain = false }: { line: NeedsYouLine; plain?: boolean }) {
  if (plain) {
    return (
      <li className={ROW}>
        <RowIcon line={line} />
        <RowWords line={line} />
      </li>
    )
  }
  return (
    <li>
      <Link
        to={line.to}
        className={cn(
          ROW,
          'transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
        )}
      >
        <RowIcon line={line} />
        <RowWords line={line} />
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
  const canResearch = useCan('companies.research')
  const picked = useAccountPicks(TODAY_PICKS, { enabled: canResearch })
  const notNow = useNotNowToday()
  // Its own clock, as Today's: a meeting joins the rows two hours before it starts.
  const now = useMinute()
  if (today.isPending) return pending
  if (today.isError) return <Quiet>{NEEDS_YOU_FAILED}</Quiet>
  const picks = canResearch ? (picked.data?.items ?? []) : []
  const lines = needsYouLines(today.data, melbourneDate(), canCompanies, { picks, notNow, now })
  // The company worth a call could still join the rows: keep their room, so nothing jumps.
  if (canResearch && picked.isPending && lines.length < NEEDS_YOU_COUNT) return pending
  if (lines.length === 0) {
    const sentence = today.data.tasks_sentence?.trim()
    if (!nothingToday(today.data) && sentence) return <Quiet>{sentence}</Quiet>
    // Today's Next up says the same words on the same day (`quietWordsOf`).
    return <Quiet serif>{quietWordsOf(today.data)}</Quiet>
  }
  return (
    <ul className="flex flex-col divide-y border-y">
      {lines.map((line) => (
        <NeedsYouRow key={line.id} line={line} />
      ))}
    </ul>
  )
}
