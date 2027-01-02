/**
 * The line at the top of the Calendar tab (PLAN-V41 T2-5, choice 17): "Next: Sample Logistics, today
 * 10:00 am · 6 client meetings this week · 2 pre-reads missing · 1 follow-up waiting".
 *
 * - **Always about me and now,** whatever days or people are on the screen. The server counts
 *   (`MeetingRange.top`), by the same steps as Table, Board and Summary. Nothing is counted here.
 * - **Each fact is a link** (`at-a-glance-facts.ts`): the next meeting opens over the page as it is,
 *   and a count opens this week where the same number is, in Table or Board. The browser keeps none
 *   of them as the last choice.
 * - **One row where there is room.** A long company name gives way there, never the time. In less
 *   room it is two: the next meeting, then the counts, in fewer words on a phone.
 * - **One more fact fits:** T2-10's deals with no next meeting go at the end of `factsOf`.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { useAfter } from '@/lib/use-after'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { meetingHref } from './address'
import { factsOf, sureOf, type Glance } from './at-a-glance-facts'
import { nextWhen } from './event-words'
import { useMeetingActions } from './meeting-actions'
import { AT_A_GLANCE, meetingName, NEXT_MEETING, NOTHING_NEXT } from './view-words'

const LIST = 'flex flex-wrap items-center text-ui @min-[50rem]:flex-nowrap'
/** The next meeting: a row of its own in less room, and the one that gives way on one row. */
const FIRST = 'flex min-w-0 max-w-full @max-[50rem]:basis-full'
const ROW = 'flex min-h-6 items-center touch:min-h-11'
const LINK = `${ROW} rounded-sm text-link underline-offset-4 hover:underline`

/** The dot before a fact. In two rows, the second row's first fact has none. */
function Dot({ first }: { first: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn('px-2 text-muted-foreground', first && '@max-[50rem]:hidden')}
    >
      ·
    </span>
  )
}

function Row({ children, ...rest }: { children: ReactNode; 'aria-label'?: string }) {
  return (
    <ul className={LIST} {...rest}>
      {children}
    </ul>
  )
}

export function AtAGlance({
  glance,
  today,
  zone,
}: {
  glance: Glance
  /** Today, in this person's time zone. */
  today: string
  zone: string
}) {
  const short = useMediaQuery(PHONE)
  const actions = useMeetingActions()
  const { next } = glance.top
  const name = next ? meetingName(next) : ''
  const hasFirst = next !== null || sureOf(glance)
  return (
    <div data-slot="at-a-glance" className="@container">
      <Row aria-label={AT_A_GLANCE}>
        {hasFirst ? (
          <li className={FIRST}>
            {next ? (
              <Link
                to={actions?.hrefOf(next) ?? meetingHref(next.key)}
                preventScrollReset
                className={cn(LINK, 'min-w-0 whitespace-pre')}
              >
                {NEXT_MEETING}
                <span title={name} className="truncate">
                  {name}
                </span>
                {`, ${nextWhen(next.starts_at, today, zone)}`}
              </Link>
            ) : (
              <span className={cn(ROW, 'text-muted-foreground')}>{NOTHING_NEXT}</span>
            )}
          </li>
        ) : null}
        {factsOf(glance, short).map((fact, index) => (
          <li key={fact.key} className="flex shrink-0 items-center">
            {hasFirst || index > 0 ? <Dot first={index === 0} /> : null}
            <Link to={fact.to} preventScrollReset className={LINK}>
              {fact.words}
            </Link>
          </li>
        ))}
      </Row>
    </div>
  )
}

/** The line's room while the first answer is on its way. The days already say that they load. */
export function AtAGlancePending() {
  const shown = useAfter()
  return (
    <div data-slot="at-a-glance-pending" aria-hidden="true" className="@container">
      <Row>
        <li className={cn(FIRST, ROW, 'pr-3')}>
          {shown ? <Skeleton className="h-4 w-64" /> : null}
        </li>
        {['w-20 sm:w-40', 'w-20 sm:w-32', 'w-20 sm:w-32'].map((width, index) => (
          <li key={index} className={cn(ROW, 'pr-3')}>
            {shown ? <Skeleton className={cn('h-4', width)} /> : null}
          </li>
        ))}
      </Row>
    </div>
  )
}
