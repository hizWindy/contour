/**
 * The Calendar tab (PLAN-V35 T6-9, choices 44 and 47): a person's own week in Outlook, with the
 * client meetings booked here marked. Behind the "Book meetings in Outlook" tick.
 *
 * One read decides the page (`GET /calendar/week`), and it says its state in plain words:
 *
 * - **connected:** the week view (`week.tsx`), with Previous week, This week and Next week, and
 *   Sync with when it was last read. The week is in the address (`?week=2026-12-14`, a Monday;
 *   this week has none), so a link or a reload shows the same week. A change replaces the address,
 *   so Back leaves the page.
 * - **not connected:** the Connect prompt, with the page's one Navy button.
 * - **reconnect:** Microsoft refused the saved sign-in, so the person signs in again.
 * - **off:** Calendar isn't set up yet. Plain words, and no button, since none could work.
 * - **Outlook didn't answer** (503): the server's words, with Try again. The week's buttons stay,
 *   so another week can be tried.
 * - **no access:** the shared "Not open to you" page, for someone without the tick.
 *
 * While the week is on its way the grid's own shape shows, so nothing jumps when it comes. If the
 * frame already knows the person isn't connected (`frame.tsx` reads that once a visit), the
 * prompt shows at once instead of a grid that would only be swapped out.
 *
 * Times are the person's Outlook time zone's. When that isn't the browser's clock, the page says
 * which zone it is. A Viewer may look, but can't connect: connecting changes something.
 */
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  useCalendarWeek,
  useOutlookConnection,
  type CalendarWeek,
  type OutlookState,
} from '@/api/hooks/calendar'
import { useCan, useCanWrite, usePlatformAdminName, viewerReadOnlyWords } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { useMinute } from '@/lib/use-minute'
import { ConnectButton } from './connect'
import { WEEK_PARAM, weekFrom } from './params'
import { ReturnNote } from './return-note'
import {
  addDays,
  browserZone,
  clockMinutes,
  mondayOf,
  safeZone,
  sameClock,
  timeWords,
  wallTime,
  weekDays,
  weekWords,
  zoneWords,
} from './time'
import { useReturnWords } from './use-return-words'
import { WeekView } from './week'
import {
  CALENDAR,
  CHANGE_WEEK,
  checkedWords,
  CONNECT_TITLE,
  CONNECT_WORDS,
  NEXT_WEEK,
  OFF_TITLE,
  PAGE_DESCRIPTION,
  PREVIOUS_WEEK,
  RECONNECT_TITLE,
  RECONNECT_WORDS,
  SYNC,
  SYNCING,
  THIS_WEEK,
  underTitle,
  WEEK_FAILED,
  zoneNote,
} from './words'

/** The Connect prompt, also for signing in again. A Viewer gets the words and no button. */
function ConnectPrompt({ title, words }: { title: string; words: string }) {
  const mayConnect = useCanWrite('calendar.book')
  const adminName = usePlatformAdminName()
  return (
    <EmptyState
      icon={CalendarDays}
      title={title}
      description={mayConnect ? words : `${words} ${viewerReadOnlyWords(adminName)}`}
      action={mayConnect ? <ConnectButton /> : undefined}
    />
  )
}

/** What the page shows for a state that has no week: off, not connected, or sign in again. */
function NoWeek({
  state,
  words,
}: {
  state: Exclude<OutlookState, 'connected'>
  words: string | null
}) {
  if (state === 'off') {
    return (
      <EmptyState
        icon={CalendarDays}
        title={OFF_TITLE}
        description={underTitle(OFF_TITLE, words) ?? undefined}
      />
    )
  }
  if (state === 'reconnect') {
    return <ConnectPrompt title={RECONNECT_TITLE} words={words ?? RECONNECT_WORDS} />
  }
  return <ConnectPrompt title={CONNECT_TITLE} words={CONNECT_WORDS} />
}

function Calendar() {
  const back = useReturnWords()
  const note = back.note ? <ReturnNote result={back.note} onClose={back.close} /> : null
  const [params, setParams] = useSearchParams()
  const asked = weekFrom(params)
  const now = useMinute()
  // What the frame already read, if it did: no request from here.
  const known = useOutlookConnection(false).data

  // Asked for only once the tick is known, so someone without it sends nothing.
  const allowed = useCan('calendar.book')

  // With no week in the address, the server says which week this is, in the person's own zone.
  const served = useCalendarWeek(null, allowed && asked === null)
  // A page left open past Sunday night still holds last week under "this week". Then today's own
  // week is asked for by its Monday, so the week on screen is never the wrong one.
  const servedZone = served.data ? safeZone(served.data.time_zone) : null
  const servedFirst =
    served.data && servedZone ? (wallTime(served.data.starts_at, servedZone)?.day ?? null) : null
  const servedToday = servedZone ? wallTime(now, servedZone) : null
  const moved =
    asked === null &&
    served.data?.state === 'connected' &&
    servedFirst !== null &&
    servedToday !== null &&
    mondayOf(servedToday.day) !== servedFirst
  const target = asked ?? (moved ? mondayOf(servedToday.day) : null)
  const named = useCalendarWeek(target, allowed && target !== null)
  const week = target === null ? served : named

  const data: CalendarWeek | undefined = week.data
  const state: OutlookState | undefined = data?.state ?? known?.state
  const zone = safeZone(data?.time_zone ?? known?.time_zone ?? browserZone())
  const today = wallTime(now, zone)
  const thisMonday = today ? mondayOf(today.day) : null
  // The week on screen: the one asked for, else the one the server sent, else this week by the
  // clock here until the server says.
  const answered = data && target === null ? (wallTime(data.starts_at, zone)?.day ?? null) : null
  const first = target ?? answered ?? thisMonday
  const days = first === null ? [] : weekDays(first)
  const label = first === null ? '' : weekWords(first)
  const onThisWeek = first !== null && first === thisMonday

  const show = (target: string | null): void => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (target === null || target === thisMonday) next.delete(WEEK_PARAM)
        else next.set(WEEK_PARAM, target)
        return next
      },
      { replace: true },
    )
  }
  const sync = (): void => {
    void week.refetch().then((result) => {
      if (result.isError) toastProblem(result.error)
    })
  }

  const header = <PageHeader title={CALENDAR} icon={CalendarDays} description={PAGE_DESCRIPTION} />

  if (state !== undefined && state !== 'connected') {
    return (
      <>
        {header}
        {note}
        <NoWeek state={state} words={data?.error ?? known?.error ?? null} />
      </>
    )
  }

  const failed = week.isError && data === undefined
  const pending = data === undefined && !failed
  const todayHere = today !== null && days.includes(today.day)
  // Say the zone only when its clock isn't this browser's during the week shown. Before the week
  // comes, the frame's read says the zone, so the note's line is there from the start.
  const zoneKnown = data !== undefined || Boolean(known?.time_zone)
  const ownClock =
    !zoneKnown || sameClock(zone, browserZone(), data ? [data.starts_at, data.ends_at] : [now])
  const checked = week.dataUpdatedAt > 0 ? wallTime(week.dataUpdatedAt, zone) : null

  let body: ReactNode
  if (failed) {
    body = (
      <ErrorState
        error={week.error}
        context={WEEK_FAILED}
        onRetry={() => {
          void week.refetch()
        }}
      />
    )
  } else {
    body = (
      <WeekView
        days={days}
        events={data?.events ?? []}
        zone={zone}
        dayStart={data ? clockMinutes(data.day_start) : null}
        dayEnd={data ? clockMinutes(data.day_end) : null}
        today={todayHere ? today.day : null}
        nowMinutes={todayHere ? today.minutes : null}
        pending={pending}
        label={label}
      />
    )
  }

  return (
    <>
      {header}
      {note}
      <section aria-labelledby="calendar-week" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2
            id="calendar-week"
            aria-live="polite"
            className="text-section font-semibold text-foreground tabular-nums"
          >
            {label}
          </h2>
          <div role="group" aria-label={CHANGE_WEEK} className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={PREVIOUS_WEEK}
              title={PREVIOUS_WEEK}
              disabled={first === null}
              onClick={() => {
                if (first !== null) show(addDays(first, -7))
              }}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={onThisWeek}
              onClick={() => {
                show(null)
              }}
            >
              {THIS_WEEK}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={NEXT_WEEK}
              title={NEXT_WEEK}
              disabled={first === null}
              onClick={() => {
                if (first !== null) show(addDays(first, 7))
              }}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {checked ? (
              <span className="text-caption text-muted-foreground tabular-nums">
                {checkedWords(timeWords(checked.minutes))}
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={week.isFetching}
              onClick={sync}
            >
              <RefreshCw aria-hidden="true" />
              {week.isFetching && !pending ? SYNCING : SYNC}
            </Button>
          </div>
        </div>
        {ownClock ? null : (
          <p data-slot="zone-note" className="text-caption text-muted-foreground">
            {zoneNote(zoneWords(zone, data?.starts_at ?? now))}
          </p>
        )}
        {body}
      </section>
    </>
  )
}

export default function CalendarPage() {
  return (
    <FeatureGuard feature="calendar.book" page={CALENDAR}>
      <Calendar />
    </FeatureGuard>
  )
}
