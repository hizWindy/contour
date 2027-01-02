/**
 * What opens over the Calendar tab (PLAN-V35 T6-4, T6-7 and T6-8; a meeting's panel since PLAN-V41
 * T2-2), each part loaded only when it is first opened: the booking card, "Cancel this meeting?",
 * the brief before a meeting, "How did it go?" after it, a client meeting's own panel, the week's
 * Summary (T2-7), my deals with no next meeting (T2-10), and Log meeting.
 *
 * - **The address opens them** (`address.ts`): `?book=1` (or a day and a time, `book-time.ts`),
 *   `?booking=`, `?follow_up=`, `?meeting=`, `?summary=` and `?deals=`. One is open at a time.
 *   Closing one cleans the address, so a reload doesn't open it again, and the look and the days stay.
 * - **Back closes a panel,** and one that is closed any other way leaves no step behind
 *   (`open-steps.ts`). The booking card is no panel: it opens and closes in the page's own step.
 * - **The focus goes back** to what opened it: the event a Move or a Cancel was about, else what was
 *   focused on the page last, else the page's own button or heading (a pasted link opened it, so
 *   nothing on this page did). It stays in a box that took the other's place.
 * - **They stay the same boxes** while the page under them changes, so an open card keeps its fields,
 *   its key and the focus.
 */
import { Suspense, useCallback, useMemo, useRef, useState, type FocusEvent } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import type { MeetingToLog } from '@/apps/companies/meetings/log-meeting'
import { useCan, useCanWrite } from '@/auth/can'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import {
  bookingIdFrom,
  BRIEF_PARAM,
  DEALS_TO_MEET,
  FOLLOW_UP_PARAM,
  linkDay,
  MEETING_DAY_PARAM,
  meetingFrom,
  SUMMARY_PARAM,
  withMeeting,
  withOpen,
} from './address'
import { bookValue, timeToBook, type BookAt } from './book-time'
import { eventButton, type EventActions } from './booking/event-actions'
import { BookingDialog, BriefPanel, CancelDialog, FollowUpPanel } from './booking/late'
import { openAgain, wayOf } from './booking/on-its-way'
import { guardPresses } from './booking/press-guard'
import type { BookingStart } from './booking/start'
import { isUnderway, offWords, waitsForOpen, type OnItsWay } from './booking/way'
import { LogMeetingSheet, MeetingPanel, NoNextMeetingPanel, WeekSummaryPanel } from './late'
import type { MeetingActions } from './meeting-actions'
import { useOpenSteps } from './open-steps'
import { summaryFrom } from './params'
import { nowIn, wallTime } from './time'
import { useAddress } from './use-address'
import { BOOK_PARAM, CALENDAR_PATH } from './words'

const QUIETLY = { replace: true, preventScrollReset: true } as const

/** Where the page puts the focus when nothing on it opened the box. */
export interface PageFocus {
  bookButton: RefObject<HTMLButtonElement | null>
  /** Summary's own button: what opens it, also for a link. */
  summaryButton: RefObject<HTMLButtonElement | null>
  heading: RefObject<HTMLHeadingElement | null>
  /**
   * What was focused last on the page itself, never in a box over it. A meeting that leaves its
   * list while it has the focus hands it on here (`focus-after.ts`).
   */
  lastRef: RefObject<HTMLElement | null>
}

/**
 * What has the focus in a box that is open: one that took the place of the box that is closing, as
 * Log meeting takes a meeting's, and a meeting the Summary's. The focus stays there.
 */
function focusInOpenBox(): HTMLElement | null {
  const now = document.activeElement
  return now instanceof HTMLElement && now.closest('[role=dialog][data-state=open]') ? now : null
}

/** True from the first time it is, so a part's code stays for its closing. */
function useOnce(now: boolean): boolean {
  const [once, setOnce] = useState(now)
  if (now && !once) setOnce(true)
  return once || now
}

export function useOverlays({
  zone,
  now,
  ways,
  known,
  missing,
  focus: { bookButton, summaryButton, heading, lastRef },
}: {
  zone: string
  now: Date
  /** The bookings on their way, for what Move says meanwhile. */
  ways: readonly OnItsWay[]
  /** A meeting the page has already, by its key. */
  known: (key: string) => MeetingRangeItem | undefined
  /** Why client meetings may be missing, in the server's words. */
  missing: string | null
  focus: PageFocus
}) {
  const [params, change] = useAddress()
  const onPhone = useMediaQuery(PHONE)
  const allowed = useCan('calendar.book')
  const canWrite = useCanWrite('calendar.book')
  const mayDraft = useCanWrite('companies.meetings')
  const mayLog = useCanWrite('companies.call_logs')

  // The event whose Move or Cancel was pressed last, or null when it came from the brief or the
  // page's own button: where the focus goes back to.
  const lastEvent = useRef<string | null>(null)
  // The card opened from a booked event (a move): which booking, and which event gets the focus.
  const [moving, setMoving] = useState<{ bookingId: string } | null>(null)
  const [cancelling, setCancelling] = useState<{ bookingId: string } | null>(null)
  const [logging, setLogging] = useState<MeetingToLog | null>(null)

  const booking = allowed && canWrite ? params.get(BOOK_PARAM) : null
  const briefId = allowed ? bookingIdFrom(params, BRIEF_PARAM) : null
  const followUpId = allowed ? bookingIdFrom(params, FOLLOW_UP_PARAM) : null
  const meeting = allowed ? meetingFrom(params) : null
  const summary = allowed ? summaryFrom(params) : null
  const deals = allowed && params.get(DEALS_TO_MEET.name) === DEALS_TO_MEET.value

  const { close, closeThen, closed } = useOpenSteps()
  /** Opens the booking card, in the page's own step. */
  const openCard = (value: string): void => {
    change((current) => withOpen(current, { name: BOOK_PARAM, value }), QUIETLY)
  }

  // One start per opening, so the card keeps its key, fields and draft while the page redraws.
  const start = useMemo<BookingStart | null>(
    () =>
      moving
        ? { source: 'calendar', bookingId: moving.bookingId }
        : booking !== null
          ? { source: 'calendar', ...timeToBook(booking) }
          : null,
    [moving, booking],
  )
  const want = {
    card: useOnce(start !== null),
    cancel: useOnce(cancelling !== null),
    brief: useOnce(briefId !== null),
    followUp: useOnce(followUpId !== null),
    meeting: useOnce(meeting !== null),
    summary: useOnce(summary !== null),
    deals: useOnce(deals),
    log: useOnce(logging !== null),
  }

  const openMove = useCallback((bookingId: string, eventId: string | null): void => {
    lastEvent.current = eventId
    // Its new time's card waits: that one opens, with what was typed and its key.
    const waits = wayOf((way) => way.bookingId === bookingId && waitsForOpen(way))
    if (!openAgain(waits)) setMoving({ bookingId })
  }, [])
  const offFor = useCallback(
    (bookingId: string): string | null =>
      offWords(ways.find((way) => way.bookingId === bookingId && isUnderway(way)) ?? null),
    [ways],
  )
  const hrefTo = useCallback(
    (name: string, value: string): string =>
      `${CALENDAR_PATH}?${withOpen(params, { name, value }).toString()}`,
    [params],
  )

  const events = useMemo<EventActions>(
    () => ({
      canWrite,
      now: now.getTime(),
      offWords: offFor,
      briefHref: (bookingId) => hrefTo(BRIEF_PARAM, bookingId),
      move: openMove,
      cancel: (bookingId, eventId) => {
        lastEvent.current = eventId
        setCancelling({ bookingId })
      },
    }),
    [canWrite, now, openMove, offFor, hrefTo],
  )
  const meetings = useMemo<MeetingActions>(
    () => ({
      hrefOf: (item) => {
        const day = linkDay(item, wallTime(item.starts_at, zone)?.day ?? null)
        return `${CALENDAR_PATH}?${withMeeting(params, item.key, day).toString()}`
      },
      briefHref: (bookingId) => hrefTo(BRIEF_PARAM, bookingId),
      followUpHref: (bookingId) => hrefTo(FOLLOW_UP_PARAM, bookingId),
      logMeeting: mayLog
        ? (item) => {
            const { meeting_id: id, title, starts_at, company_name } = item
            if (id === null) return
            // Its own panel gives way to this one.
            closeThen(() => {
              setLogging({
                company_name: company_name ?? '',
                meeting: { id, title, starts_at },
              })
            })
          }
        : null,
      mayDraft,
      mayFollowUp: canWrite,
    }),
    [params, zone, hrefTo, mayLog, mayDraft, canWrite, closeThen],
  )

  const focusOnPage = useCallback(
    (): HTMLElement | null =>
      focusInOpenBox() ??
      (lastRef.current?.isConnected ? lastRef.current : null) ??
      bookButton.current ??
      heading.current,
    [bookButton, heading, lastRef],
  )
  // The event is read as the box closes, from the last Move or Cancel: by then the page's own
  // state has already let go of it.
  const focusOnEvent = useCallback(
    (): HTMLElement | null =>
      focusInOpenBox() ??
      (lastEvent.current ? eventButton(lastEvent.current) : null) ??
      focusOnPage(),
    [focusOnPage],
  )

  const boxes: ReactNode = (
    <Suspense fallback={null}>
      {want.card ? (
        <BookingDialog
          start={start}
          returnFocus={focusOnEvent}
          onClose={() => {
            if (moving) setMoving(null)
            else closed()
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
          onClose={close}
          onMove={(booked) => {
            closeThen(() => {
              openMove(booked.id, null)
            })
          }}
          onCancel={(booked) => {
            closeThen(() => {
              lastEvent.current = null
              setCancelling({ bookingId: booked.id })
            })
          }}
          off={briefId === null ? null : offFor(briefId)}
        />
      ) : null}
      {want.followUp ? (
        <FollowUpPanel bookingId={followUpId} returnFocus={focusOnPage} onClose={close} />
      ) : null}
      {want.meeting ? (
        <MeetingPanel
          meeting={meeting}
          on={params.get(MEETING_DAY_PARAM)}
          zone={zone}
          known={known}
          returnFocus={focusOnPage}
          onClose={close}
        />
      ) : null}
      {want.summary ? (
        <WeekSummaryPanel
          week={summary}
          zone={zone}
          missing={missing}
          returnFocus={() => focusInOpenBox() ?? summaryButton.current ?? focusOnPage()}
          onClose={close}
        />
      ) : null}
      {want.deals ? (
        <NoNextMeetingPanel
          open={deals}
          today={nowIn(now, zone).day}
          returnFocus={focusOnPage}
          onClose={close}
        />
      ) : null}
      {want.log ? (
        <LogMeetingSheet
          target={logging}
          onPhone={onPhone}
          returnFocus={focusOnPage}
          onClose={() => {
            setLogging(null)
          }}
        />
      ) : null}
    </Suspense>
  )

  return {
    events,
    meetings,
    boxes,
    /** Opens the booking card, empty. */
    book: () => {
      lastEvent.current = null
      openCard('1')
    },
    /** Opens it on a day, or on an empty time that was clicked (T2-10). */
    bookAt: ((at) => {
      lastEvent.current = null
      // The second press of a double click isn't one beside the card, which would close it.
      guardPresses()
      openCard(bookValue(at))
    }) satisfies BookAt,
    /** Opens the Summary of this week, by its Monday. */
    sumUp: (week: string) => {
      // The header's buttons aren't in the page's own box. A meeting opened from the Summary gives
      // the focus back to its button too.
      lastRef.current = summaryButton.current
      change(
        (current) =>
          current.get(SUMMARY_PARAM) === week
            ? null
            : withOpen(current, { name: SUMMARY_PARAM, value: week }),
        { preventScrollReset: true },
      )
    },
    /** For the page's own box: remembers what was focused on it last. */
    onFocus: (event: FocusEvent<HTMLElement>): void => {
      // A box over the page is drawn elsewhere, and React still tells this one about its focus.
      if (event.currentTarget.contains(event.target)) lastRef.current = event.target
    },
  }
}
