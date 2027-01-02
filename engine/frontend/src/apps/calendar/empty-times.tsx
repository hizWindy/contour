/**
 * An empty time is a way to book it (PLAN-V41 T2-10, choice 26), for someone who can book.
 *
 * - **A click on an empty half hour** in Day or Week opens the booking form on it. The pointer
 *   shows which one first: "Book 10:30 am". A time that has passed shows nothing, and does nothing.
 * - **A click on a day's empty room** in Month opens the form on that day.
 * - **With a keyboard,** each day's heading has its own "Book", from today on. In the grid it shows
 *   once it has the focus, or the pointer is on the heading, so seven of them don't fill the row. On
 *   touch, and in the day list, it always shows. Month has none: 42 stops would hide its events, and
 *   N and Day do the same.
 * - **Events keep their own click,** and a click that closes an event's small card only does that
 *   (`use-empty-click.ts`).
 */
import { useState, type MouseEvent, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isAhead, slotAt, SLOT_MINUTES, timeOn, type BookAt, type GridNow } from './book-time'
import { warmBooking } from './booking/warm'
import { longDay, timeWords } from './time'
import { useEmptyClick } from './use-empty-click'
import { BOOK, onDay } from './view-words'

/** A day's column under its events: its empty half hours. */
export function EmptyTimes({
  day,
  hourPx,
  now,
  onBook,
}: {
  day: string
  /** An hour's height on the grid. */
  hourPx: number
  now: GridNow
  onBook: BookAt
}) {
  const [shown, setShown] = useState<number | null>(null)
  const at = ({ clientY, currentTarget }: MouseEvent<HTMLElement>): number | null => {
    const minutes = slotAt(clientY - currentTarget.getBoundingClientRect().top, hourPx)
    return isAhead(day, minutes, now) ? minutes : null
  }
  const click = useEmptyClick((event) => {
    const minutes = at(event)
    if (minutes !== null) onBook(timeOn(day, minutes))
  })
  // The time can pass while the pointer rests on it.
  const slot = shown !== null && isAhead(day, shown, now) ? shown : null
  return (
    <div
      data-slot="empty-times"
      className={cn('@container absolute inset-0', slot !== null && 'cursor-pointer')}
      onPointerMove={(event: PointerEvent<HTMLElement>) => {
        // A finger has no pointer to rest: its tap opens the form at once.
        if (event.pointerType !== 'touch') setShown(at(event))
      }}
      onPointerLeave={() => {
        setShown(null)
      }}
      {...click}
    >
      {slot === null ? null : (
        <span
          aria-hidden="true"
          data-slot="empty-time"
          className="pointer-events-none absolute inset-x-0 pr-0.5 pb-px"
          style={{ top: (slot / 60) * hourPx, height: (SLOT_MINUTES / 60) * hourPx }}
        >
          <span className="flex size-full items-center rounded-md border border-input bg-card px-1.5 text-caption text-foreground">
            <span className="truncate">
              <span className="@max-[6.5rem]:hidden">{BOOK} </span>
              {timeWords(slot)}
            </span>
          </span>
        </span>
      )}
    </div>
  )
}

/** "Book" in a day's own heading: the form opens on that day. */
export function BookDay({
  day,
  onBook,
  size = 'xs',
  className,
}: {
  day: string
  onBook: BookAt
  size?: 'xs' | 'sm'
  className?: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      data-slot="book-day"
      className={className}
      onPointerEnter={warmBooking}
      onFocus={warmBooking}
      onClick={() => {
        onBook({ day })
      }}
    >
      {BOOK} <span className="sr-only">{onDay(longDay(day))}</span>
    </Button>
  )
}
