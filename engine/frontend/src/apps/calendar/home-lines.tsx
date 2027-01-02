/**
 * The lines of Home's Calendar card (PLAN-V35 T6-9, choice 47), loaded late inside its frame
 * (`home-card.tsx`).
 *
 * - **Connected:** the next few events: what is left of today, else the next working day's, each
 *   with its time, its name and, for a client meeting, "Booked here" and the company. Up to three,
 *   then "And 2 more." With nothing on either day, it says so. An all-day event counts as left
 *   only until the working day ends (`home-day.ts`).
 * - **Not connected:** a short prompt with "Connect Outlook calendar" (an outline: Home's one
 *   Navy button is elsewhere). A Viewer gets the words and no button.
 * - **Microsoft refused the saved sign-in:** the server's words, with the same button.
 * - **Off:** plain words, no button. **Failed:** one quiet line that points to the tab.
 * - **This week's read** (`GET /calendar/week`) is the tab's own, so opening Calendar from here
 *   finds it waiting. Another week is asked for only when the day needed isn't in it: next
 *   week's on a Friday evening, or today's own after a night past Sunday.
 * - **While a read comes,** the frame's own room shows (`pending`): this file never imports the
 *   frame, so the build keeps the first visit as it is (`home-shape.ts`).
 */
import type { ReactNode } from 'react'
import { useCalendarWeek, type CalendarEvent, type CalendarWeek } from '@/api/hooks/calendar'
import { useCanWrite, usePlatformAdminName, viewerReadOnlyWords } from '@/auth/can'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { ConnectButton } from './connect'
import { eventSummary } from './event-words'
import { dayName, holds, leftToday, nextWorkingDay, rowsOn, type HomeRow } from './home-day'
import { BODY, DAY_LINE, HOME_ROWS, ROW } from './home-shape'
import { MARKS, marksOf } from './marks'
import { mondayOf, safeZone, wallTime } from './time'
import {
  HOME_CONNECT_WORDS,
  HOME_FAILED,
  moreWords,
  nothingOn,
  OFF_TITLE,
  RECONNECT_WORDS,
  TODAY,
} from './words'

export interface CalendarLinesProps {
  /** The frame's room for the lines, shown while a read comes. */
  pending: ReactNode
}

function Quiet({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <div className={cn(BODY, 'items-start gap-3 px-6 py-4')}>
      <p className="max-w-prose text-ui text-muted-foreground">{children}</p>
      {action}
    </div>
  )
}

/** The Connect prompt. A Viewer can look, and can't connect: they are told that instead. */
function Prompt({ words }: { words: string }) {
  const mayConnect = useCanWrite('calendar.book')
  const adminName = usePlatformAdminName()
  return mayConnect ? (
    <Quiet action={<ConnectButton variant="outline" size="sm" />}>{words}</Quiet>
  ) : (
    <Quiet>{viewerReadOnlyWords(adminName)}</Quiet>
  )
}

/** The row's second line, always one line: its first mark, else where it is. */
function Under({ event }: { event: CalendarEvent }) {
  const [mark] = marksOf(event)
  if (mark === undefined) {
    return event.place ? (
      <span className="truncate text-caption text-muted-foreground">{event.place}</span>
    ) : null
  }
  const { icon: Icon, label } = MARKS[mark]
  return (
    <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className={cn('shrink-0', mark === 'booked' && 'font-semibold text-accent-ink')}>
        {label}
      </span>
      {mark === 'booked' && event.company_name ? (
        <span className="truncate">for {event.company_name}</span>
      ) : null}
    </span>
  )
}

function Row({ row, zone }: { row: HomeRow; zone: string }) {
  const { event, when } = row
  return (
    <li className={ROW}>
      <span aria-hidden="true" className="w-18 shrink-0 text-ui text-muted-foreground tabular-nums">
        {when}
      </span>
      <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            'truncate text-ui font-semibold',
            event.busy ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {event.title}
        </span>
        <Under event={event} />
      </span>
      {/* One line for a screen reader: the name, when, where and its marks. */}
      <span className="sr-only">{eventSummary(event, zone)}</span>
    </li>
  )
}

function Day({ name, rows, zone }: { name: string; rows: readonly HomeRow[]; zone: string }) {
  const more = rows.length - HOME_ROWS
  return (
    <div className={BODY}>
      <h3 id="home-calendar-day" className={DAY_LINE}>
        <span className="mb-0.5">{name}</span>
      </h3>
      <ul aria-labelledby="home-calendar-day" className="flex flex-col divide-y">
        {rows.slice(0, HOME_ROWS).map((row) => (
          <Row key={row.key} row={row} zone={zone} />
        ))}
      </ul>
      {more > 0 ? (
        <p className="border-t px-6 py-2 text-caption text-muted-foreground">{moreWords(more)}</p>
      ) : null}
    </div>
  )
}

function Connected({ week, pending }: { week: CalendarWeek; pending: ReactNode }) {
  const now = useMinute()
  const zone = safeZone(week.time_zone)
  const today = wallTime(now, zone)
  const todayDay = today?.day ?? null
  const nextDay = todayDay === null ? null : nextWorkingDay(todayDay)

  // Today's own week, when the kept one is last week's (a tab left open past Sunday night).
  const todayHere = todayDay !== null && holds(week, todayDay, zone)
  const own = useCalendarWeek(
    todayDay === null ? null : mondayOf(todayDay),
    todayDay !== null && !todayHere,
  )
  const base = todayHere ? week : own.data
  const left =
    base && base.state === 'connected' && today
      ? leftToday(base, today.day, today.minutes, zone)
      : null

  // The next working day's week, asked for only when today has nothing left and it isn't here.
  const nextHere = base !== undefined && nextDay !== null && holds(base, nextDay, zone)
  const needNext = left !== null && left.length === 0 && nextDay !== null && !nextHere
  const later = useCalendarWeek(nextDay === null ? null : mondayOf(nextDay), needNext)

  if (today === null || nextDay === null) return <Quiet>{HOME_FAILED}</Quiet>
  if (base === undefined) return own.isError ? <Quiet>{HOME_FAILED}</Quiet> : pending
  if (left === null) return <Quiet>{HOME_FAILED}</Quiet>
  if (left.length > 0) return <Day name={TODAY} rows={left} zone={zone} />

  const nextWeek = nextHere ? base : later.data
  if (nextWeek === undefined) return later.isError ? <Quiet>{HOME_FAILED}</Quiet> : pending
  const next = nextWeek.state === 'connected' ? rowsOn(nextWeek.events, nextDay, zone) : []
  const name = dayName(nextDay, today.day)
  if (next.length > 0) return <Day name={name} rows={next} zone={zone} />
  return <Quiet>{nothingOn(name)}</Quiet>
}

export default function CalendarLines({ pending }: CalendarLinesProps) {
  const week = useCalendarWeek(null)
  const data = week.data
  if (data === undefined) return week.isError ? <Quiet>{HOME_FAILED}</Quiet> : pending
  switch (data.state) {
    case 'off':
      return <Quiet>{data.error ?? OFF_TITLE}</Quiet>
    case 'not_connected':
      return <Prompt words={HOME_CONNECT_WORDS} />
    case 'reconnect':
      return <Prompt words={data.error ?? RECONNECT_WORDS} />
    case 'connected':
      return <Connected week={data} pending={pending} />
  }
}
