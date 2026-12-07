/**
 * The booking card in its box (PLAN-V35 T6-4): a dialog in the middle on a laptop, and a sheet
 * from the bottom on a phone (DESIGN.md "Sheets from the bottom"). It opens from Calendar's "Book
 * a meeting", a free time in call prep, a call note's meeting and Move on a booked event, each
 * with what it already knows (`start.ts`).
 *
 * - **The focus** goes to the card as it opens, so Enter books and a screen reader starts at its
 *   title. As it closes it goes back to what opened it, or to `returnFocus` when that is gone
 *   (an event's small card closes as Move is pressed).
 * - **Esc** undoes the 5-second hold first, and closes the card only after. While the server is
 *   answering, the card stays: closing then would hide what happened.
 * - **A toast stays usable over it:** a press on a toast never closes the card.
 * - **Its keys stay inside it.** The panel under it may have keys of its own (call prep's L).
 *
 * Its code loads late (`late.tsx`): the first visit, the week view and call prep don't carry it.
 */
import { useRef, useState } from 'react'
import type { Booking } from '@/api/hooks/bookings'
import { BottomSheet } from '@/components/bottom-sheet/bottom-sheet'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { BOOK_A_MEETING } from '../words'
import { BookingFlow, type BookingFlowHandle } from './booking-flow'
import type { BookingStart } from './start'
import { CARD_LEAD, MOVE_LEAD, MOVE_TITLE, withCompany } from './words'

export interface BookingDialogProps {
  /** What the card starts from. Null: closed. */
  start: BookingStart | null
  onClose: () => void
  /** Booked, moved or finished, as the card closes. */
  onDone?: (booking: Booking) => void
  /** The page under it is Calendar, so its toast needs no link there. */
  onCalendar?: boolean
  /** Where the focus goes as it closes, when what opened it can't have it. */
  returnFocus?: () => HTMLElement | null
  holdMs?: number
}

/** A press on a toast (its Undo, its link) is not a press outside the card. */
function onToast(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-sonner-toaster]') !== null
}

export default function BookingDialog({
  start,
  onClose,
  onDone,
  onCalendar,
  returnFocus,
  holdMs,
}: BookingDialogProps) {
  const onPhone = useMediaQuery(PHONE)
  const flow = useRef<BookingFlowHandle>(null)
  const card = useRef<HTMLDivElement>(null)
  // While it slides shut, it keeps showing what it had.
  const [shown, setShown] = useState(start)
  if (start !== null && start !== shown) setShown(start)
  const open = start !== null
  const moving = Boolean(shown?.bookingId)
  const title = moving ? MOVE_TITLE : withCompany(BOOK_A_MEETING, shown?.companyName)
  const lead = moving ? MOVE_LEAD : CARD_LEAD
  const close = (): void => {
    if (flow.current?.busy()) return
    onClose()
  }
  const body =
    open && shown ? (
      <BookingFlow
        // Another start is another card: its own key, fields and draft.
        key={startKey(shown)}
        ref={flow}
        focusRef={card}
        start={shown}
        onClose={onClose}
        onDone={onDone}
        onCalendar={onCalendar}
        holdMs={holdMs}
      />
    ) : null

  if (onPhone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next) close()
        }}
        title={title}
        description={lead}
        initialFocus={card}
        returnFocus={returnFocus}
      >
        <div
          // The sheet's own padding, for the card's button row (`booking-flow.tsx`).
          className="[--card-pad-b:0.5rem] [--card-pad-x:1rem]"
          onKeyDown={(event) => {
            event.stopPropagation()
          }}
        >
          {body}
        </div>
      </BottomSheet>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent
        data-slot="booking-dialog"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto [--card-pad-b:1.5rem] [--card-pad-x:1.5rem] sm:max-w-xl"
        onKeyDown={(event) => {
          event.stopPropagation()
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          card.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.()
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
        onEscapeKeyDown={(event) => {
          if (flow.current?.escape() || flow.current?.busy()) event.preventDefault()
        }}
        onInteractOutside={(event) => {
          // Radix's own event: the press itself is inside it.
          if (onToast(event.detail.originalEvent.target) || flow.current?.busy()) {
            event.preventDefault()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{lead}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  )
}

/** One card for one start: a free time pressed after another opens a new card. */
function startKey(start: BookingStart): string {
  return [
    start.source,
    start.sourceRef ?? '',
    start.bookingId ?? '',
    start.companyId ?? '',
    start.contactId ?? '',
    start.startsAt ?? '',
    start.day ?? '',
    start.time ?? '',
  ].join('|')
}
