/**
 * Cancel a booked meeting (PLAN-V35 T6-4): it asks once, because a cancel leaves Contour (Outlook
 * tells the guest) and can't be undone (DESIGN.md "A real confirmation"). "Keep it" has the focus,
 * so a stray Enter cancels nothing.
 *
 * One cancel, under one key made as the box opens: a second press changes nothing. The box closes
 * once the server has answered. If Outlook didn't confirm in time, the booking says so on the
 * Calendar tab, with Finish.
 */
import { useState } from 'react'
import { toast } from 'sonner'
import { newBookingKey, useBooking, useCancelBooking } from '@/api/hooks/bookings'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toastProblem } from '@/lib/problems'
import {
  CANCEL_THE_MEETING,
  CANCEL_TITLE,
  CANCELLED,
  CANCELLING,
  cancelWords,
  KEEP_IT,
  SENDING_TITLE,
  unfinishedWords,
} from './words'

export interface CancelDialogProps {
  /** The booking to cancel. Null: closed. */
  bookingId: string | null
  onClose: () => void
  /** Where the focus goes as it closes, when what opened it can't have it. */
  returnFocus?: () => HTMLElement | null
}

function CancelBox({
  bookingId,
  onClose,
  returnFocus,
}: {
  bookingId: string
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}) {
  const booking = useBooking(bookingId)
  const cancel = useCancelBooking()
  const [changeKey] = useState(newBookingKey)
  const busy = cancel.isPending
  return (
    <AlertDialogContent
      onEscapeKeyDown={(event) => {
        // While the server answers, the box stays: closing would hide what happened.
        if (busy) event.preventDefault()
      }}
      onCloseAutoFocus={(event) => {
        const target = returnFocus?.()
        if (target) {
          event.preventDefault()
          target.focus()
        }
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>{CANCEL_TITLE}</AlertDialogTitle>
        <AlertDialogDescription>{cancelWords(booking.data)}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>{KEEP_IT}</AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={(event) => {
            // The box closes once the server has answered, not at the press.
            event.preventDefault()
            if (busy) return
            cancel.mutate(
              { id: bookingId, changeKey },
              {
                onSuccess: (now) => {
                  if (now.needs_finish) {
                    toast(SENDING_TITLE, { description: unfinishedWords(now) })
                  } else {
                    toast(CANCELLED)
                  }
                  onClose()
                },
                onError: toastProblem,
              },
            )
          }}
        >
          {busy ? CANCELLING : CANCEL_THE_MEETING}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}

export default function CancelDialog({ bookingId, onClose, returnFocus }: CancelDialogProps) {
  // While it closes, it keeps showing what it had.
  const [shown, setShown] = useState(bookingId)
  if (bookingId !== null && bookingId !== shown) setShown(bookingId)
  return (
    <AlertDialog
      open={bookingId !== null}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {shown ? (
        // Another booking is another cancel, under its own key.
        <CancelBox key={shown} bookingId={shown} onClose={onClose} returnFocus={returnFocus} />
      ) : null}
    </AlertDialog>
  )
}
