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
 * - **Booked:** the part says so, with the time and a link to the brief. The booking's answer
 *   doesn't carry its note, so this browser remembers it (`note-bookings.ts`).
 *
 * The booking card loads late (`late.tsx`): Call logs doesn't carry it.
 */
import { CalendarCheck, CalendarPlus } from 'lucide-react'
import { Suspense, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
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
import { BookingDialog } from './late'
import { warmBooking } from './warm'
import { noteBooking, rememberNoteBooking, type NoteBooking } from './note-bookings'
import { hubspotIdOf, type BookingStart } from './start'
import {
  BOOK_THIS_MEETING,
  bookNoteMeeting,
  lengthWords,
  MEETING_AGREED,
  NO_DAY_SAID,
  NO_TIME_SAID,
  NOTE_BOOKED,
  OPEN_BRIEF,
  PLACE_WORDS,
  saidWhen,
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

export function NoteMeeting({ note, readOnly }: { note: CallNoteOut; readOnly?: boolean }) {
  const canSee = useCan('calendar.book')
  const canBook = useCanWrite('calendar.book') && !readOnly
  const title = useId()
  const button = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [start, setStart] = useState<BookingStart | null>(null)
  const [opened, setOpened] = useState(false)
  const [booked, setBooked] = useState<NoteBooking | null>(() => noteBooking(note.id))
  const meeting = note.meeting
  if (!meeting || !canSee) return null
  const company = note.company_name?.trim() || null
  const line = meetingLine(meeting)

  const open = (): void => {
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
            {booked ? (
              <CalendarCheck aria-hidden="true" className="size-4 shrink-0 text-pass-ink" />
            ) : (
              <CalendarPlus aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            )}
            {booked ? NOTE_BOOKED : MEETING_AGREED}
          </h3>
          <p className="tabular-nums">{booked ? booked.when : line}</p>
        </div>
        {booked ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={`${CALENDAR_PATH}?${BRIEF_PARAM}=${encodeURIComponent(booked.id)}`}>
              {OPEN_BRIEF}
            </Link>
          </Button>
        ) : canBook ? (
          <Button
            ref={button}
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            aria-label={company ? bookNoteMeeting(company) : undefined}
            aria-haspopup="dialog"
            onPointerEnter={warmBooking}
            onFocus={warmBooking}
            onClick={open}
          >
            {BOOK_THIS_MEETING}
          </Button>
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
              onDone={(booking) => {
                const kept = { id: booking.id, when: booking.when_label }
                rememberNoteBooking(note.id, kept)
                setBooked({ ...kept, at: Date.now() })
              }}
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
