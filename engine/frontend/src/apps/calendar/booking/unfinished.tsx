/**
 * Bookings to finish, on the Calendar tab (PLAN-V35 T6-4): a meeting Outlook never confirmed, one
 * Outlook refused, or one whose HubSpot half is missing. A toast can be missed, so each stays
 * here, with why in the server's words and Finish, until it is done.
 *
 * Finish sends only what is missing, and never a second invite (the server looks in the calendar
 * first). It is safe to press twice. Nothing shows while there is none, so the page doesn't move
 * for most people; the list sits above the week, which keeps its own size.
 */
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useFinishBooking, useMyBookings, type Booking } from '@/api/hooks/bookings'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import {
  BOOKED,
  bookingLine,
  FINISH,
  FINISHING,
  TO_FINISH_NOTE,
  toFinishTitle,
  unfinishedWords,
} from './words'

function Row({ booking, canWrite }: { booking: Booking; canWrite: boolean }) {
  const finish = useFinishBooking()
  return (
    <li
      data-slot="unfinished-booking"
      data-status={booking.status}
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold break-words">{bookingLine(booking)}</span>
        <span className="break-words">{unfinishedWords(booking)}</span>
      </span>
      {canWrite ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={finish.isPending}
          aria-busy={finish.isPending || undefined}
          onClick={() => {
            finish.mutate(booking.id, {
              onSuccess: (now) => {
                if (!now.needs_finish) toast.success(BOOKED, { description: bookingLine(now) })
              },
              onError: toastProblem,
            })
          }}
        >
          {finish.isPending ? FINISHING : FINISH}
          <span className="sr-only">: {bookingLine(booking)}</span>
        </Button>
      ) : null}
    </li>
  )
}

export function UnfinishedBookings({ enabled, canWrite }: { enabled: boolean; canWrite: boolean }) {
  const bookings = useMyBookings('upcoming', enabled)
  const waiting = (bookings.data?.items ?? []).filter(
    (booking) => booking.needs_finish && booking.status !== 'cancelled',
  )
  if (waiting.length === 0) return null
  return (
    <section
      aria-labelledby="calendar-to-finish"
      data-slot="unfinished-bookings"
      className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-4 text-ui text-review-ink"
    >
      <h2 id="calendar-to-finish" className="flex items-center gap-2 font-semibold">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        {toFinishTitle(waiting.length)}
      </h2>
      <ul className="flex flex-col gap-3">
        {waiting.map((booking) => (
          <Row key={booking.id} booking={booking} canWrite={canWrite} />
        ))}
      </ul>
      <p className="text-caption">{TO_FINISH_NOTE}</p>
    </section>
  )
}
