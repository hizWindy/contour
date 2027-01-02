/**
 * The line at the top of the Calendar tab (PLAN-V41 T2-5, choice 17): "Next: Sample Logistics, today
 * 10:00 am · 6 client meetings this week · 2 pre-reads missing · 1 follow-up waiting".
 *
 * - **Always about me and now,** whatever days or people are on the screen. The server counts
 *   (`MeetingRange.top`), by the same steps as Table, Board and Summary. Nothing is counted here.
 * - **Each fact is a link** (`at-a-glance-facts.ts`): the next meeting opens over the page as it is,
 *   and a count opens this week where the same number is, in Table or Board. The browser keeps none
 *   of them as the last choice.
 * - **People with the Deals tick have a fifth,** "3 deals with no next meeting", which opens their list
 *   over the page (T2-10, `no-next-meeting.tsx`).
 * - **One row where there is room.** A long company name gives way there, never the time. In less
 *   room it is two: the next meeting, then the counts, in fewer words on a phone. However they wrap,
 *   no row starts with a dot.
 */
import { useQueryClient } from '@tanstack/react-query'
import type { FocusEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/auth/can'
import { Skeleton } from '@/components/ui/skeleton'
import { useAfter } from '@/lib/use-after'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { meetingHref } from './address'
import { factsOf, sureOf, type Glance } from './at-a-glance-facts'
import { nextWhen } from './event-words'
import { useMeetingActions } from './meeting-actions'
import { useAddress } from './use-address'
import { AT_A_GLANCE, meetingName, NEXT_MEETING, NOTHING_NEXT } from './view-words'
import { warmDealsToMeet } from './warm-deals'

/**
 * Every fact has its dot before it, and the row starts one dot's width to the left, where it is cut
 * off. The cut leaves room for a link's focus ring.
 */
const LIST =
  '-ml-4 flex flex-wrap items-center text-ui [clip-path:inset(-0.5rem_-0.5rem_-0.5rem_0.75rem)] sm:-ml-5 sm:[clip-path:inset(-0.5rem_-0.5rem_-0.5rem_1rem)] @min-[50rem]:flex-nowrap'
/** The next meeting: a row of its own in less room, and the one that gives way on one row. */
const FIRST = 'flex min-w-0 max-w-full items-center @max-[50rem]:basis-full'
const ROW = 'flex min-h-6 items-center touch:min-h-11'
const LINK = `${ROW} rounded-sm text-link underline-offset-4 hover:underline`

function Dot() {
  return (
    <span aria-hidden="true" className="w-4 shrink-0 text-center text-muted-foreground sm:w-5">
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
  onFocus,
}: {
  glance: Glance
  /** Today, in this person's time zone. */
  today: string
  zone: string
  /** The page remembers which fact opened a panel, for the focus's way back (`overlays.tsx`). */
  onFocus?: (event: FocusEvent<HTMLElement>) => void
}) {
  const short = useMediaQuery(PHONE)
  const actions = useMeetingActions()
  const client = useQueryClient()
  const [here] = useAddress()
  // Its answer needs one read of Outlook: it is asked for on the way to the link.
  const ahead = (): void => {
    warmDealsToMeet(client)
  }
  const { next } = glance.top
  const name = next ? meetingName(next) : ''
  const hasFirst = next !== null || sureOf(glance)
  return (
    <div data-slot="at-a-glance" className="@container" onFocus={onFocus}>
      <Row aria-label={AT_A_GLANCE}>
        {hasFirst ? (
          <li className={FIRST}>
            <Dot />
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
        {factsOf(glance, short, here).map((fact) => (
          <li key={fact.key} className="flex shrink-0 items-center">
            <Dot />
            <Link
              to={fact.to}
              preventScrollReset
              className={LINK}
              {...(fact.key === 'deals' ? { onPointerEnter: ahead, onFocus: ahead } : {})}
            >
              {fact.words}
            </Link>
          </li>
        ))}
      </Row>
    </div>
  )
}

const SHAPES = ['w-16 sm:w-40', 'w-16 sm:w-32', 'w-16 sm:w-32']
/** Most people with the Deals tick have some with no next meeting. */
const DEALS_SHAPE = 'w-16 sm:w-48'

/** The line's room while the first answer is on its way. The days already say that they load. */
export function AtAGlancePending() {
  const shown = useAfter()
  const withDeals = useCan('companies.deals')
  return (
    <div data-slot="at-a-glance-pending" aria-hidden="true" className="@container">
      <Row>
        <li className={cn(FIRST, ROW, 'pl-4 sm:pl-5')}>
          {shown ? <Skeleton className="h-4 w-64" /> : null}
        </li>
        {[...SHAPES, ...(withDeals ? [DEALS_SHAPE] : [])].map((width, index) => (
          <li key={index} className={cn(ROW, 'pl-4 sm:pl-5')}>
            <div className={width}>{shown ? <Skeleton className="h-4" /> : null}</div>
          </li>
        ))}
      </Row>
    </div>
  )
}
