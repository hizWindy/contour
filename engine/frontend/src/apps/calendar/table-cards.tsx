/**
 * Table on a phone (PLAN-V41 T2-3): a card for each meeting, in the same order, with everything a
 * row has. The whole card is one link to the meeting's panel, but for "Join" at its corner on my own
 * online meeting (T2-8). A screen reader hears the company and when it is, then the rest. In a window
 * this narrow on a laptop, J and K move here too.
 */
import { useId } from 'react'
import { Link } from 'react-router'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { joinMeeting } from './join'
import { JoinLink } from './join-link'
import { useEventKeys } from './page-keys'
import { FollowUpMark, PreReadMark } from './status-marks'
import {
  FOLLOW_UP,
  LOADING_MEETINGS,
  meetingName,
  peopleWords,
  PRE_READ,
  whereWords,
  whoseWords,
} from './view-words'

function MeetingCard({
  item,
  when,
  withWhose,
  href,
}: {
  item: MeetingRangeItem
  when: string
  withWhose: boolean
  href: string
}) {
  const id = useId()
  const join = joinMeeting(item)
  const rest = [peopleWords(item), whereWords(item), withWhose ? whoseWords(item) : null]
    .filter((part) => part !== null)
    .join(' · ')
  return (
    <li data-row-id={item.key} className="relative">
      <Link
        to={href}
        preventScrollReset
        data-calendar-event=""
        data-event-id={item.key}
        aria-labelledby={`${id}-name ${id}-when`}
        aria-describedby={`${id}-rest`}
        className="flex scroll-my-4 flex-col gap-2.5 rounded-lg border bg-card p-3.5 transition-colors active:bg-muted"
      >
        <span className={cn('flex flex-col gap-0.5', join !== null && 'pr-22')}>
          <span id={`${id}-when`} className="text-caption text-muted-foreground tabular-nums">
            {when}
          </span>
          <span id={`${id}-name`} className="text-body font-semibold break-words">
            {meetingName(item)}
          </span>
        </span>
        <span id={`${id}-rest`} className="flex flex-col gap-2.5">
          {rest ? (
            <span className="text-caption break-words text-muted-foreground">{rest}</span>
          ) : null}{' '}
          <span className="grid grid-cols-2 gap-3 text-ui">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-caption text-muted-foreground">{PRE_READ}</span>{' '}
              <PreReadMark item={item} />
            </span>{' '}
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-caption text-muted-foreground">{FOLLOW_UP}</span>{' '}
              <FollowUpMark item={item} />
            </span>
          </span>
        </span>
      </Link>
      <JoinLink
        href={join}
        context={`${meetingName(item)}, ${when}`}
        className="absolute top-3.5 right-3.5"
      />
    </li>
  )
}

/** How many cards show their shape while the first ones load. */
const PENDING_CARDS = 4

function CardsPending() {
  return (
    <Pending label={LOADING_MEETINGS}>
      <div className="flex flex-col gap-2">
        {Array.from({ length: PENDING_CARDS }, (_, index) => (
          <div key={index} className="flex flex-col gap-2.5 rounded-lg border bg-card p-3.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-48" />
            <span className="grid grid-cols-2 gap-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </span>
          </div>
        ))}
      </div>
    </Pending>
  )
}

export interface TableCardsProps {
  /** What they are, for a screen reader: "Client meetings, 7 to 13 December 2026". */
  label: string
  rows: readonly MeetingRangeItem[]
  /** Other meetings are on their way: these dim, or the shape of some shows. */
  loading: boolean
  withWhose: boolean
  whenOf: (item: MeetingRangeItem) => string
  hrefOf: (item: MeetingRangeItem) => string
}

export function TableCards({ label, rows, loading, withWhose, whenOf, hrefOf }: TableCardsProps) {
  const { box, onFocus, onBlur } = useEventKeys()
  if (rows.length === 0) return loading ? <CardsPending /> : null
  return (
    <div ref={box} onFocus={onFocus} onBlur={onBlur}>
      <ul
        aria-label={label}
        aria-busy={loading || undefined}
        className={cn('flex flex-col gap-2 transition-opacity', loading && 'opacity-60')}
      >
        {rows.map((item) => (
          <MeetingCard
            key={item.key}
            item={item}
            when={whenOf(item)}
            withWhose={withWhose}
            href={hrefOf(item)}
          />
        ))}
      </ul>
    </div>
  )
}
