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
 *
 * Booking (PLAN-V35 T6-4, T6-7 and T6-8), each part loaded only when it is opened (`booking/`):
 *
 * - **"Book a meeting"** is the page's one Navy button, for someone connected who may change
 *   things. It opens the booking card, and so does the address `?book=1` (Home's quick action and
 *   Ctrl+K). Not connected, the Connect prompt is the page's next step instead.
 * - **A booked event** has Brief, Move and Cancel (`event-box.tsx`). Move opens the booking card
 *   on that booking; Cancel asks once. The focus goes back to the event after.
 * - **`?booking=<id>`** opens the brief before a meeting, and **`?follow_up=<id>`** opens "How did
 *   it go?": Today's two items link here. Closing one cleans the address, so a reload doesn't
 *   open it again.
 * - **Bookings to finish** (Outlook never confirmed, or HubSpot's half is missing) sit above the
 *   week until they are done.
 * - **A booking on its way** (PLAN-V41 T1-2) is on the week from the moment the server's check has
 *   its time, marked "Booking…". Its card has closed: the message at the foot of the page follows
 *   it, on every page (`booking/on-its-way.ts`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import {
  Suspense,
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useSearchParams } from 'react-router'
import { outlookReadAgain } from '@/api/hooks/bookings'
import {
  syncWeek,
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
import { eventButton, EventActionsContext, type EventActions } from './booking/event-actions'
import { BookingDialog, BriefPanel, CancelDialog, FollowUpPanel } from './booking/late'
import { openAgain, useOnItsWay, wayOf } from './booking/on-its-way'
import { withOnItsWay } from './booking/on-the-week'
import type { BookingStart } from './booking/start'
import { UnfinishedBookings } from './booking/unfinished'
import { warmBooking } from './booking/warm'
import { isUnderway, offWords } from './booking/way'
import { ConnectButton } from './connect'
import { bookingIdFrom, BRIEF_PARAM, FOLLOW_UP_PARAM, WEEK_PARAM, weekFrom } from './params'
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
  BOOK_A_MEETING,
  BOOK_PARAM,
  CALENDAR,
  CALENDAR_PATH,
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
  const client = useQueryClient()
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
  // Outlook itself is asked again, and so is what else came from it: free times, and a clash.
  const sync = (): void => {
    void syncWeek(client, target)
      .catch((error: unknown) => {
        toastProblem(error)
      })
      .finally(() => {
        outlookReadAgain(client)
      })
  }

  // --- Booking: the card, a booked event's Move and Cancel, the brief and "How did it go?" -------
  const canWrite = useCanWrite('calendar.book')
  const bookButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // The event whose Move or Cancel was pressed last, or null when it came from the brief or the
  // page's own button: where the focus goes back to.
  const lastEvent = useRef<string | null>(null)
  // The card opened from a booked event (a move): which booking, and which event gets the focus.
  const [moving, setMoving] = useState<{ bookingId: string; eventId: string | null } | null>(null)
  const [cancelling, setCancelling] = useState<{
    bookingId: string
    eventId: string | null
  } | null>(null)
  const booking = allowed && canWrite && params.get(BOOK_PARAM) !== null
  const briefId = allowed ? bookingIdFrom(params, BRIEF_PARAM) : null
  const followUpId = allowed ? bookingIdFrom(params, FOLLOW_UP_PARAM) : null
  const setParam = (name: string, value: string | null): void => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value === null) next.delete(name)
        else next.set(name, value)
        return next
      },
      { replace: true },
    )
  }
  // One start per opening, so the card keeps its key, fields and draft while the page redraws.
  const start = useMemo<BookingStart | null>(
    () =>
      moving
        ? { source: 'calendar', bookingId: moving.bookingId }
        : booking
          ? { source: 'calendar' }
          : null,
    [moving, booking],
  )
  // A part's code is asked for the first time it is opened, and it stays for its closing.
  const [wanted, setWanted] = useState({
    card: false,
    cancel: false,
    brief: false,
    followUp: false,
  })
  const want = {
    card: wanted.card || start !== null,
    cancel: wanted.cancel || cancelling !== null,
    brief: wanted.brief || briefId !== null,
    followUp: wanted.followUp || followUpId !== null,
  }
  if (
    want.card !== wanted.card ||
    want.cancel !== wanted.cancel ||
    want.brief !== wanted.brief ||
    want.followUp !== wanted.followUp
  ) {
    setWanted(want)
  }
  const openMove = useCallback((bookingId: string, eventId: string | null): void => {
    lastEvent.current = eventId
    // Its new time waits to be fixed: that card opens, with what was typed and its key.
    const waits = wayOf((way) => way.bookingId === bookingId && way.phase === 'fix')
    if (waits) openAgain(waits.key)
    else setMoving({ bookingId, eventId })
  }, [])
  // The bookings on their way, drawn a moment after the press: the card starts to leave first.
  const ways = useDeferredValue(useOnItsWay())
  const offFor = useCallback(
    (bookingId: string): string | null =>
      offWords(ways.find((way) => way.bookingId === bookingId && isUnderway(way)) ?? null),
    [ways],
  )
  const actions = useMemo<EventActions>(
    () => ({
      canWrite,
      now: now.getTime(),
      offWords: offFor,
      briefHref: (bookingId) => {
        const next = new URLSearchParams(params)
        next.delete(BOOK_PARAM)
        next.delete(FOLLOW_UP_PARAM)
        next.set(BRIEF_PARAM, bookingId)
        return `${CALENDAR_PATH}?${next.toString()}`
      },
      move: openMove,
      cancel: (bookingId, eventId) => {
        lastEvent.current = eventId
        setCancelling({ bookingId, eventId })
      },
    }),
    [canWrite, now, params, openMove, offFor],
  )
  // Where the focus goes after a box closes: the event it was about, else the page's own button,
  // else the week's heading (Today's link opened it, so nothing on this page did).
  // The event is read as the box closes, from the last Move or Cancel: by then the page's own
  // state has already let go of it.
  const focusOnPage = useCallback(
    (): HTMLElement | null => bookButton.current ?? heading.current,
    [],
  )
  const focusOnEvent = useCallback(
    (): HTMLElement | null =>
      (lastEvent.current ? eventButton(lastEvent.current) : null) ??
      bookButton.current ??
      heading.current,
    [],
  )
  // Keyed, and under the same parent on every branch below, so an open card stays the same card
  // (its fields, its key, the focus) when the page goes from loading to a week, or to Connect.
  const overlays = (
    <Suspense key="overlays" fallback={null}>
      {want.card ? (
        <BookingDialog
          start={start}
          returnFocus={focusOnEvent}
          onClose={() => {
            if (moving) setMoving(null)
            else setParam(BOOK_PARAM, null)
          }}
        />
      ) : null}
      {want.cancel ? (
        <CancelDialog
          bookingId={cancelling?.bookingId ?? null}
          returnFocus={focusOnEvent}
          onClose={() => {
            setCancelling(null)
          }}
        />
      ) : null}
      {want.brief ? (
        <BriefPanel
          bookingId={briefId}
          returnFocus={focusOnPage}
          onClose={() => {
            setParam(BRIEF_PARAM, null)
          }}
          onMove={(booked) => {
            setParam(BRIEF_PARAM, null)
            openMove(booked.id, null)
          }}
          onCancel={(booked) => {
            setParam(BRIEF_PARAM, null)
            lastEvent.current = null
            setCancelling({ bookingId: booked.id, eventId: null })
          }}
          off={briefId === null ? null : offFor(briefId)}
        />
      ) : null}
      {want.followUp ? (
        <FollowUpPanel
          bookingId={followUpId}
          returnFocus={focusOnPage}
          onClose={() => {
            setParam(FOLLOW_UP_PARAM, null)
          }}
        />
      ) : null}
    </Suspense>
  )

  // The page's one Navy button, kept from the first paint so nothing moves when the week comes.
  const showBook = canWrite && (state === undefined || state === 'connected')
  const header = (
    <PageHeader
      title={CALENDAR}
      icon={CalendarDays}
      description={PAGE_DESCRIPTION}
      actions={
        showBook ? (
          <Button
            ref={bookButton}
            type="button"
            onPointerEnter={warmBooking}
            onFocus={warmBooking}
            onClick={() => {
              lastEvent.current = null
              setParam(BOOK_PARAM, '1')
            }}
          >
            <CalendarPlus aria-hidden="true" />
            {BOOK_A_MEETING}
          </Button>
        ) : undefined
      }
    />
  )

  if (state !== undefined && state !== 'connected') {
    return (
      <EventActionsContext value={actions}>
        {header}
        {note}
        <NoWeek state={state} words={data?.error ?? known?.error ?? null} />
        {overlays}
      </EventActionsContext>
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
        events={data ? withOnItsWay(data.events, ways, days, zone) : []}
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
    <EventActionsContext value={actions}>
      {header}
      {note}
      <UnfinishedBookings enabled={allowed && state === 'connected'} canWrite={canWrite} />
      <section aria-labelledby="calendar-week" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2
            ref={heading}
            tabIndex={-1}
            id="calendar-week"
            aria-live="polite"
            className="rounded-sm text-section font-semibold text-foreground tabular-nums"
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
      {overlays}
    </EventActionsContext>
  )
}

export default function CalendarPage() {
  return (
    <FeatureGuard feature="calendar.book" page={CALENDAR}>
      <Calendar />
    </FeatureGuard>
  )
}
