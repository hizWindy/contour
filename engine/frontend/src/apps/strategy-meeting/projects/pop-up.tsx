/**
 * The list's pop-ups (PLAN-V38 T2-3): Set up Key projects, Add to Key projects and Meeting
 * settings. A dialog in the middle on a tablet and a laptop, and a sheet from the bottom on a phone
 * (DESIGN.md "Sheets from the bottom"), as Status updates' Edit is. Esc, its close button, a click
 * outside and (on a phone) Back close it, and the focus goes back to the button that opened it, or
 * to `returnFocus` when that button has gone (Set up's "Add to Key projects", once Set up closes).
 * A click on a message (an add's Undo) isn't a click outside: the message takes it, and the pop-up
 * stays open, as a sheet does.
 *
 * A foot that stays in view while the pop-up scrolls, like Set up's buttons, reads its padding from
 * three values: `--pop-pad-x` and `--pop-pad-b`, the scrolling box's own padding beside and below,
 * and `--pop-end`, all the room below the content (on a phone, the sheet's and this box's).
 */
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { BottomSheet } from '@/components/bottom-sheet'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'

export interface PopUpProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** One plain sentence under the title. */
  description?: string
  /** What takes the focus as it opens, like a search box. */
  initialFocus?: RefObject<HTMLElement | null>
  /** A name for tests and the browser check. */
  slot: string
  /** Wider on a laptop, for a list of deals. */
  wide?: boolean
  /** Where the focus goes as it closes when the button that opened it has gone. */
  returnFocus?: () => HTMLElement | null
  children: ReactNode
}

export function PopUp({
  open,
  onOpenChange,
  title,
  description,
  initialFocus,
  slot,
  wide = false,
  returnFocus,
  children,
}: PopUpProps) {
  const onPhone = useMediaQuery(PHONE)
  // What had the focus as it opened, to give it back as it closes: Radix gives it to its own
  // trigger, and these open from the page's buttons, not from one. Read before Radix moves it.
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
  }, [open])
  if (onPhone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description={description}
        initialFocus={initialFocus}
        returnFocus={returnFocus}
      >
        <div
          className="pt-1 pb-2 [--pop-end:1rem] [--pop-pad-b:0.5rem] [--pop-pad-x:1rem]"
          data-slot={slot}
        >
          {children}
        </div>
      </BottomSheet>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot={slot}
        className={cn(
          'max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto [--pop-end:1.5rem] [--pop-pad-b:1.5rem] [--pop-pad-x:1.5rem]',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}
        onInteractOutside={(event) => {
          const target = event.target instanceof Element ? event.target : null
          if (target?.closest('[data-sonner-toaster]')) event.preventDefault()
        }}
        onOpenAutoFocus={(event) => {
          const first = initialFocus?.current
          if (first) {
            event.preventDefault()
            first.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          const before = opener.current
          const back = before?.isConnected ? before : (returnFocus?.() ?? null)
          if (back) {
            event.preventDefault()
            back.focus()
          }
        }}
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
