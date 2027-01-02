/**
 * "Free times" in call prep (PLAN-V35 T6-5, choice 41): my best 3 free times while I'm on the
 * call, so "how's Tuesday at 10?" takes one look. One press opens the booking card with that time,
 * the company and the person being called already filled in.
 *
 * - **Only with the Calendar tick.** Without it nothing is asked and nothing is drawn. Calendar
 *   switched off draws nothing either, and nor does a backend with no Calendar (a 404).
 * - **Outlook not connected** (or a sign-in that ran out): one line and "Connect Outlook calendar".
 * - **A Viewer reads the times** and can't book: they are plain words, not buttons.
 * - **Its room is kept** while the times come: a title and one row, grey only after 200ms.
 * - **The focus** comes back to the time that was pressed when the card closes. When that time is
 *   gone (it was just booked), it goes to the box's title.
 * - **A time that is being booked** is off and says "Booking…" until it ends (PLAN-V41 T1-2), so a
 *   second press can't book it twice. The others stay on.
 * - **A time that another booking of mine takes** isn't offered while that one is on its way (T1-6).
 * - **A card that waits,** to be fixed or because its tab was closed, opens again from its time, only
 *   for the company and the person it is for (T1-6). On another client's call the same time opens a
 *   new card: the one that waits would invite the wrong person.
 *
 * The times are read once a minute at most, and again after a booking (`bookingsChanged`). The
 * booking card itself loads late (`late.tsx`), so call prep doesn't carry it.
 */
import { Suspense, useId, useRef, useState } from 'react'
import { isMissing } from '@/api/client'
import { isOutlookDown } from '@/api/hooks/calendar'
import { useFreeTimes, type FreeSlot } from '@/api/hooks/bookings'
import { useCan, useCanWrite } from '@/auth/can'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConnectButton } from '../connect'
import { ownBookings, stillFree } from './clash'
import { useHandFocus } from './hand-focus'
import { BookingDialog } from './late'
import { openAgain, useOnItsWay } from './on-its-way'
import { SourceButton } from './source-button'
import { hubspotIdOf, type BookingStart } from './start'
import { warmBooking } from './warm'
import { isUnderway, offWords, waitsForOpen, type OnItsWay } from './way'
import {
  bookSlot,
  CONNECT_FOR_FREE_TIMES,
  FREE_TIMES,
  FREE_TIMES_FAILED,
  FREE_TIMES_LEAD,
  FREE_TIMES_READ_ONLY,
  FREE_TIMES_TAKEN,
  LOADING_FREE_TIMES,
  NO_FREE_TIMES,
  NOTE_BOOKED,
  OUTLOOK_DOWN_FREE_TIMES,
  TRY_AGAIN,
} from './words'

export interface FreeTimesBoxProps {
  /** The company on the call: HubSpot's id, or `lead:<id>` for one that isn't in HubSpot yet. */
  companyKey: string | undefined
  companyName: string
  /** Who the call is with. Null: a cold call, so the card opens with the company only. */
  person: { id: string; name: string } | null | undefined
}

const SLOT = 'data-free-time'

/** A new meeting at this time, as its card has it now. */
function isAt({ moving, meeting }: OnItsWay, { starts_at }: FreeSlot): boolean {
  return !moving && meeting.at === Date.parse(starts_at)
}

/** What a time says while it is off. My calendar has it once, whoever the meeting is with. */
function offAt(ways: readonly OnItsWay[], slot: FreeSlot): string | null {
  const here = ways.filter((way) => isAt(way, slot))
  const going = here.find(isUnderway)
  if (going) return offWords(going)
  // Booked, and still in the list until the list is read again.
  return here.some(({ phase }) => phase === 'booked' || phase === 'finish') ? NOTE_BOOKED : null
}

/** It is for the company and the person on this call, as its card has them now. */
function isForCall(
  { start, fields }: OnItsWay,
  { companyKey, companyName, person }: FreeTimesBoxProps,
): boolean {
  const company = hubspotIdOf(companyKey)
  const sameCompany =
    fields.companyId === company && (company !== null || fields.companyName === companyName)
  // A cold call knows nobody, and its card may have somebody picked since.
  return sameCompany && (person ? fields.contactId === person.id : !start.contactId)
}

/** One free time. It goes once its meeting is booked, and hands the focus to the box's title. */
function Slot({
  slot,
  off,
  onPress,
  onGone,
}: {
  slot: FreeSlot
  off: string | null
  onPress: () => void
  onGone: () => HTMLElement | null
}) {
  const ref = useHandFocus<HTMLButtonElement>(onGone)
  return (
    <SourceButton
      ref={ref}
      off={off}
      className="tabular-nums touch:h-11"
      aria-label={off === null ? bookSlot(slot.label) : `${off} ${slot.label}`}
      aria-haspopup="dialog"
      {...{ [SLOT]: slot.starts_at }}
      onPointerEnter={warmBooking}
      onFocus={warmBooking}
      onClick={onPress}
    >
      {slot.label}
    </SourceButton>
  )
}

export function FreeTimesBox(call: FreeTimesBoxProps) {
  const { companyKey, companyName, person } = call
  const canSee = useCan('calendar.book')
  const canBook = useCanWrite('calendar.book')
  const times = useFreeTimes(null, 'their_office', canSee)
  const [start, setStart] = useState<BookingStart | null>(null)
  // Once opened, the card stays mounted, so it can slide shut and hand the focus back.
  const [opened, setOpened] = useState(false)
  const pressed = useRef<string | null>(null)
  const box = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const title = useId()
  const ways = useOnItsWay()
  if (!canSee) return null
  const data = times.data
  if (data?.state === 'off') return null
  // A backend with no Calendar at all (the route isn't there) is the same as off.
  if (times.isError && isMissing(times.error)) return null

  const book = (slot: FreeSlot): void => {
    // This very meeting's card waits: that one opens, with what was typed and its key.
    const waits = ways.findLast(
      (way) => waitsForOpen(way) && isAt(way, slot) && isForCall(way, call),
    )
    if (openAgain(waits ?? null)) return
    pressed.current = slot.starts_at
    setOpened(true)
    setStart({
      source: 'call_prep',
      companyId: hubspotIdOf(companyKey),
      companyName,
      contactId: person?.id ?? null,
      who: person?.name ?? null,
      startsAt: slot.starts_at,
      minutes: data?.minutes ?? null,
      placeKind: 'their_office',
    })
  }
  // The time that was pressed, if it is still offered; else the box's title.
  const returnFocus = (): HTMLElement | null => {
    const again = pressed.current
      ? box.current?.querySelector<HTMLElement>(`[${SLOT}="${CSS.escape(pressed.current)}"]`)
      : null
    return again ?? heading.current
  }

  let body
  if (times.isPending) {
    body = (
      <Pending label={LOADING_FREE_TIMES}>
        <Skeleton className="h-8 w-full max-w-sm touch:h-11" />
      </Pending>
    )
  } else if (times.isError) {
    body = (
      <p
        role="status"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground"
      >
        <span>{isOutlookDown(times.error) ? OUTLOOK_DOWN_FREE_TIMES : FREE_TIMES_FAILED}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          disabled={times.isFetching}
          onClick={() => {
            void times.refetch()
          }}
        >
          {TRY_AGAIN}
        </Button>
      </p>
    )
  } else if (data?.state !== 'connected') {
    body = (
      <div
        data-slot="free-times-connect"
        className="flex flex-wrap items-center gap-x-3 gap-y-2 text-muted-foreground"
      >
        <p className="min-w-0">{data?.error ?? CONNECT_FOR_FREE_TIMES}</p>
        <ConnectButton variant="outline" size="sm" className="touch:h-11" />
      </div>
    )
  } else if (data.slots.length === 0) {
    body = <p className="text-muted-foreground">{data.error ?? NO_FREE_TIMES}</p>
  } else if (!canBook) {
    body = (
      <>
        <p className="text-caption text-muted-foreground">{FREE_TIMES_READ_ONLY}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-foreground">
          {data.slots.map((slot) => (
            <li key={slot.starts_at}>{slot.label}</li>
          ))}
        </ul>
      </>
    )
  } else {
    const free = stillFree(data.slots, ownBookings(ways))
    // The very time that is being booked stays, off: its button says how that goes.
    const offered = data.slots
      .map((slot) => ({ slot, off: offAt(ways, slot) }))
      .filter(({ slot, off }) => off !== null || free.includes(slot))
    body =
      offered.length === 0 ? (
        <p className="text-muted-foreground">{FREE_TIMES_TAKEN}</p>
      ) : (
        <>
          <p className="text-caption text-muted-foreground">{FREE_TIMES_LEAD}</p>
          <ul className="flex flex-wrap gap-2">
            {offered.map(({ slot, off }) => (
              <li key={slot.starts_at}>
                <Slot
                  slot={slot}
                  off={off}
                  onPress={() => {
                    book(slot)
                  }}
                  onGone={() => heading.current}
                />
              </li>
            ))}
          </ul>
        </>
      )
  }

  return (
    <section
      ref={box}
      data-slot="free-times"
      aria-labelledby={title}
      className="flex flex-col gap-1.5 text-ui"
    >
      <h3
        ref={heading}
        id={title}
        tabIndex={-1}
        className="font-semibold text-foreground outline-none"
      >
        {FREE_TIMES}
      </h3>
      {body}
      {canBook ? (
        <Suspense fallback={null}>
          {opened ? (
            <BookingDialog
              start={start}
              returnFocus={returnFocus}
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
