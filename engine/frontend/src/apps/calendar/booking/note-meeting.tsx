/**
 * A meeting agreed on a call, on the call's note card (PLAN-V35 T6-6): "They agreed to meet
 * Tuesday at 10" puts this part next to the call. "Book it" opens the booking card with the
 * company, the person, the day and the time already filled in, and the card is the only confirm.
 *
 * - **Nothing** when no meeting was agreed (`meeting` is null), or without the Calendar tick.
 * - **What was said, as code read it:** the day and the time in the rep's own time zone, the
 *   length and the place when they were said. A day or a time that wasn't said is named, and the
 *   server's own words say what still needs a pick (`why`). Code never picks a time.
 * - **A Viewer reads it** and can't book.
 * - **Booked:** the part says so, with the time and a link to the brief, on every device: a
 *   booking carries the note it came from (`source_ref`), and my bookings are read once for all
 *   the cards on the page. The server wins. This browser's own memory (`note-bookings.ts`) is
 *   the fast path: it shows "Booked" before the list arrives, and stands in while the list has
 *   no booking for the note (the list holds my newest 100).
 * - **Cancelled:** the server says so, and "Book it" comes back, whatever this browser remembers.
 * - **Not finished** (Outlook hasn't confirmed it, or refused it): the part says so and points to
 *   Calendar, where Finish is. It offers no second booking, so the meeting is never booked twice.
 * - **On its way** (PLAN-V41 T1-2): "Book it" closes the card at once, and this part's button is off
 *   and says "Booking…" until it ends. A second card would have a second key, and the server would
 *   book the meeting twice. One that waits to be fixed opens its own card again.
 *
 * The booking card loads late (`late.tsx`): Call logs doesn't carry it.
 */
import { CalendarCheck, CalendarPlus, TriangleAlert } from 'lucide-react'
import { Suspense, useCallback, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMyBookings, type Booking } from '@/api/hooks/bookings'
import type { CallNoteOut } from '@/api/types'
import { useCan, useCanWrite } from '@/auth/can'
import { Button } from '@/components/ui/button'
import { BRIEF_PARAM } from '../params'
import {
  browserZone,
  clockMinutes,
  sameClock,
  shortDay,
  timeWords,
  wallTime,
  zoneWords,
} from '../time'
import { CALENDAR_PATH } from '../words'
import { useHandFocus } from './hand-focus'
import { BookingDialog } from './late'
import { useNoteBooking, type NoteBooking } from './note-bookings'
import { openAgain, useWay } from './on-its-way'
import { SourceButton } from './source-button'
import { hubspotIdOf, type BookingStart } from './start'
import { warmBooking } from './warm'
import { offWords, type OnItsWay } from './way'
import {
  BOOK_THIS_MEETING,
  FINISH_IN_CALENDAR,
  lengthWords,
  MEETING_AGREED,
  NO_DAY_SAID,
  NO_TIME_SAID,
  NOTE_BOOKED,
  NOTE_NOT_FINISHED,
  OPEN_BRIEF,
  PLACE_WORDS,
  saidWhen,
  theMeetingWith,
} from './words'

type NoteMeetingData = NonNullable<CallNoteOut['meeting']>

/** "Tue 8 Dec, 10:00 am · 1 hour · Their office", with what wasn't said named. */
function meetingLine(meeting: NoteMeetingData): string {
  const zone = meeting.time_zone
  // The exact start wins: it is the day and the time together, in the rep's own zone.
  const start = meeting.starts_at ? wallTime(meeting.starts_at, zone) : null
  const day = start?.day ?? meeting.day
  const minutes = start?.minutes ?? clockMinutes(meeting.time)
  const said = saidWhen(meeting.day_words, meeting.time_words)
  const when =
    day !== null && minutes !== null
      ? `${shortDay(day)}, ${timeWords(minutes)}`
      : day !== null
        ? `${shortDay(day)}, ${meeting.time_words.trim() || NO_TIME_SAID}`
        : minutes !== null
          ? `${meeting.day_words.trim() || NO_DAY_SAID}, ${timeWords(minutes)}`
          : said
  const elsewhere =
    meeting.starts_at && !sameClock(zone, browserZone(), [meeting.starts_at])
      ? zoneWords(zone, meeting.starts_at)
      : null
  return [
    when || null,
    elsewhere,
    meeting.minutes ? lengthWords(meeting.minutes) : null,
    meeting.place_kind ? PLACE_WORDS[meeting.place_kind] : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** How the note's meeting stands: booked, or a booking Outlook hasn't confirmed or refused. */
interface Standing {
  id: string
  when: string
  finished: boolean
}

/**
 * The note's meeting, as the server and this browser know it. A live booking on the server wins.
 * With none there, this browser's memory stands, unless the server says that very booking was
 * cancelled.
 */
function standingOf(
  mine: readonly Booking[] | undefined,
  noteId: string,
  local: NoteBooking | null,
): Standing | null {
  const fromNote = (mine ?? []).filter(
    (booking) => booking.source === 'call_note' && booking.source_ref === noteId,
  )
  const live = fromNote.find((booking) => booking.status !== 'cancelled')
  if (live) {
    return {
      id: live.id,
      when: live.when_label,
      finished: live.status !== 'sending' && live.status !== 'failed',
    }
  }
  if (local === null || fromNote.some((booking) => booking.id === local.id)) return null
  return { id: local.id, when: local.when, finished: true }
}

export function NoteMeeting({ note, readOnly }: { note: CallNoteOut; readOnly?: boolean }) {
  const canSee = useCan('calendar.book')
  const canBook = useCanWrite('calendar.book') && !readOnly
  const title = useId()
  const button = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [start, setStart] = useState<BookingStart | null>(null)
  const [opened, setOpened] = useState(false)
  const local = useNoteBooking(note.id)
  const way = useWay(
    useCallback(
      (one: OnItsWay) => one.start.source === 'call_note' && one.start.sourceRef === note.id,
      [note.id],
    ),
  )
  // "Book it" goes once it is booked: the part's title takes the focus then, if the button had it.
  const buttonRef = useHandFocus<HTMLButtonElement>(() => heading.current, button)
  const meeting = note.meeting
  // One read for every card on the page (the same query), and only where a meeting was agreed.
  const mine = useMyBookings('all', canSee && Boolean(meeting))
  if (!meeting || !canSee) return null
  const booked = standingOf(mine.data?.items, note.id, local)
  const unfinished = booked !== null && !booked.finished
  const off = offWords(way)
  const company = note.company_name?.trim() || null
  const line = meetingLine(meeting)

  const open = (): void => {
    // It waits to be fixed: its own card opens, with what was typed and its key.
    if (way?.phase === 'fix') {
      openAgain(way.key)
      return
    }
    setOpened(true)
    setStart({
      source: 'call_note',
      sourceRef: note.id,
      companyId: hubspotIdOf(note.company_key),
      companyName: company,
      contactId: note.person?.id ?? null,
      who: note.person?.name ?? null,
      startsAt: meeting.starts_at,
      // What code read wins; else the rep's own words, which the server reads again.
      day: meeting.day ?? (meeting.day_words.trim() || null),
      time: meeting.time ?? (meeting.time_words.trim() || null),
      saidAt: note.called_at,
      minutes: meeting.minutes,
      placeKind: meeting.place_kind,
    })
  }

  const bookIt = (
    <SourceButton
      ref={buttonRef}
      off={off}
      className="touch:h-11"
      aria-label={company ? `${off ?? BOOK_THIS_MEETING}: ${theMeetingWith(company)}` : undefined}
      aria-haspopup="dialog"
      onPointerEnter={warmBooking}
      onFocus={warmBooking}
      onClick={open}
    >
      {BOOK_THIS_MEETING}
    </SourceButton>
  )

  return (
    <section
      data-slot="note-meeting"
      aria-labelledby={title}
      className="flex flex-col gap-2 rounded-lg border bg-background p-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3
            ref={heading}
            id={title}
            tabIndex={-1}
            className="flex items-center gap-2 font-semibold outline-none"
          >
            {unfinished ? (
              <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-review-ink" />
            ) : booked ? (
              <CalendarCheck aria-hidden="true" className="size-4 shrink-0 text-pass-ink" />
            ) : (
              <CalendarPlus aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            )}
            {unfinished ? NOTE_NOT_FINISHED : booked ? NOTE_BOOKED : MEETING_AGREED}
          </h3>
          <p className="tabular-nums">{booked ? booked.when : line}</p>
        </div>
        {off !== null && canBook ? (
          bookIt
        ) : unfinished ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={CALENDAR_PATH}>{FINISH_IN_CALENDAR}</Link>
          </Button>
        ) : booked ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={`${CALENDAR_PATH}?${BRIEF_PARAM}=${encodeURIComponent(booked.id)}`}>
              {OPEN_BRIEF}
            </Link>
          </Button>
        ) : canBook ? (
          bookIt
        ) : null}
      </div>
      {!booked && meeting.why ? <p className="text-muted-foreground">{meeting.why}</p> : null}
      {canBook ? (
        <Suspense fallback={null}>
          {opened ? (
            <BookingDialog
              start={start}
              // "Book it" is gone once it is booked: the part's title takes the focus then.
              returnFocus={() => button.current ?? heading.current}
              onClose={() => {
                setStart(null)
              }}
            />
          ) : null}
        </Suspense>
      ) : null}
    </section>
  )
}
