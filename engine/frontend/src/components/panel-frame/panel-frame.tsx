/**
 * The box a page's panel opens in, for a page that keeps its open panel in the address (PLAN-V35
 * T2-3, PLAN-V38 choice 16): a sheet from the bottom on a phone (`BottomSheet`, DESIGN.md "Sheets
 * from the bottom"), and a side panel from the right from 640px up, 576px wide like a task's and
 * call prep's (DESIGN.md "List and detail"). Finance's panels (a claim, New claim, a card line and
 * the two loads) and a Key project's panel open in it, so they open, close and take the focus the
 * same way. It stays the one it opened as, so a phone that is turned keeps what was typed
 * (`bottom-sheet/box-kind.ts`).
 *
 * - **Beside the list** (`beside`): on a laptop the list stays usable while a panel is open, so a
 *   click on another row swaps it, and a click on the list never closes it. A form that isn't
 *   beside anything holds the focus until it is sent or closed.
 * - Esc, the close button and (on a phone) Back close it. The focus goes back to `returnFocus`.
 *   Inside a form marked `data-holds-escape` (a Key project's Edit, or its handover note), Esc is
 *   the form's: it leaves the form, and the panel stays, on a phone too.
 * - **On a phone the sheet's history step goes first,** then the page hears that it closed, and
 *   takes the panel out of the address (`?claim=`, `?project=`). Why: `bottom-sheet/after-step.ts`.
 *   A part inside closes it the same way (`useClosePanel`).
 * - **Its parts:** the title and one plain sentence under it; over the title an `eyebrow` (a Key
 *   project's group and section); and a `foot`, always in sight on a laptop (the ways out).
 */
import { useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/bottom-sheet'
import { useAfterStep } from '@/components/bottom-sheet/after-step'
import { useBoxOnPhone } from '@/components/bottom-sheet/box-kind'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { toastsAbove } from '@/lib/toasts-above'
import { cn } from '@/lib/utils'
import { PanelCloseContext } from './close'

/** Esc inside a form marked `data-holds-escape` is the form's, and the panel stays. */
function holdEscape(event: KeyboardEvent): void {
  if (event.target instanceof Element && event.target.closest('[data-holds-escape]')) {
    event.preventDefault()
  }
}

/** 576px from a tablet up, as a task's panel. */
const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

export interface PanelFrameProps {
  open: boolean
  onClose: () => void
  title: string
  /** One plain sentence under the title. */
  description?: string
  /** Over the title: a Key project's group and section, with its colour mark. */
  eyebrow?: ReactNode
  /** Its foot: the ways out ("Open the deal page"), always in sight on a laptop. */
  foot?: ReactNode
  /** The list stays usable beside it on a laptop (a claim's panel, a Key project's). */
  beside?: boolean
  /** Where the focus goes as it closes, when the control that opened it can't take it. */
  returnFocus?: () => HTMLElement | null
  /** A name for tests and the browser scripts. */
  slot: string
  /** Classes for the side panel's head, like a wider gap under the eyebrow. */
  headClassName?: string
  /** Classes for what is inside the phone's sheet, like a gap between its parts. */
  sheetClassName?: string
  children: ReactNode
}

export function PanelFrame({
  open,
  onClose,
  title,
  description,
  eyebrow,
  foot,
  beside = false,
  returnFocus,
  slot,
  headClassName,
  sheetClassName,
  children,
}: PanelFrameProps) {
  const onPhone = useBoxOnPhone(open)
  // The sheet is shut and its history step is going: the page hears of it once the step is gone.
  const [held, setHeld] = useState(false)
  const afterStep = useAfterStep(onClose)
  // The page has closed it: the next time it opens, it shows.
  if (held && !open) setHeld(false)

  if (onPhone) {
    const close = (): void => {
      // The sheet stays shut until the page has taken the panel out of the address (above): the
      // router changes the address a moment after it is asked to, and a sheet let open again
      // meanwhile would add a new step.
      if (afterStep()) setHeld(true)
    }
    return (
      <BottomSheet
        open={open && !held}
        onOpenChange={(next) => {
          if (!next) close()
        }}
        title={title}
        description={description}
        returnFocus={returnFocus}
        onEscapeKeyDown={holdEscape}
        keepsScroll
      >
        <div className={cn('pt-2 pb-4', sheetClassName)} data-slot={slot}>
          {eyebrow}
          <PanelCloseContext value={close}>{children}</PanelCloseContext>
          {foot ? <div className="border-t pt-4">{foot}</div> : null}
        </div>
      </BottomSheet>
    )
  }

  return (
    <Sheet
      open={open}
      modal={!beside}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="right"
        data-slot={slot}
        className={SIDE_PANEL}
        onInteractOutside={(event) => {
          // Beside the list, a click on another row must not close it. A toast is never "outside".
          const target = event.target instanceof Element ? event.target : null
          if (beside || target?.closest('[data-sonner-toaster]')) event.preventDefault()
        }}
        onEscapeKeyDown={holdEscape}
        onOpenAutoFocus={(event) => {
          // The panel itself takes the focus: a stray Enter does nothing, and a screen reader
          // starts at its title.
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onCloseAutoFocus={(event) => {
          const to = returnFocus?.()
          if (to) {
            event.preventDefault()
            to.focus()
          }
        }}
        tabIndex={-1}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className={cn('flex flex-col gap-1 border-b p-5 pr-14', headClassName)}>
            {eyebrow}
            <SheetTitle className="break-words">{title}</SheetTitle>
            {description ? (
              <SheetDescription className="break-words">{description}</SheetDescription>
            ) : (
              <SheetDescription className="sr-only">{title}</SheetDescription>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <PanelCloseContext value={onClose}>{children}</PanelCloseContext>
          </div>
          {foot ? (
            <div ref={toastsAbove} className="border-t px-5 py-4">
              {foot}
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
