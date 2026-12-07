/**
 * The box Finance's panels open in (PLAN-V35 T2-3): a sheet from the bottom on a phone
 * (`BottomSheet`, DESIGN.md "Sheets from the bottom"), and a side panel from the right from 640px
 * up, 576px wide like a task's and call prep's (DESIGN.md "List and detail"). The New claim form
 * and one claim's panel both use it, so they open, close and take the focus the same way.
 *
 * - **Beside the list** (`beside`): on a laptop the list stays usable while a claim is open, so a
 *   click on another row swaps the claim. The form is not beside anything: it holds the focus
 *   until it is sent or closed.
 * - Esc, the close button and (on a phone) Back close it. The focus goes back to `returnFocus`.
 * - **On a phone the sheet's history step goes first,** then the page hears that it closed. A page
 *   keeps the open claim in the address (`?claim=`), and takes it out as the panel closes: done
 *   while the step was still there, that would change the step and leave the claim in the entry
 *   under it, so Back would open the claim again. A part inside closes it the same way
 *   (`useClosePanel`).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/bottom-sheet'
import { onSheetStep } from '@/components/bottom-sheet/back-step'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { PanelCloseContext } from './panel-close'

/** The longest the page waits for the sheet's history step to go before it hears of the close. */
const STEP_WAIT_MS = 500

/** 576px from a tablet up, as a task's panel. */
const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

export interface PanelShellProps {
  open: boolean
  onClose: () => void
  title: string
  /** One plain sentence under the title. */
  description?: string
  /** The list stays usable beside it on a laptop (one claim's panel). */
  beside?: boolean
  /** Where the focus goes as it closes, when the control that opened it can't take it. */
  returnFocus?: () => HTMLElement | null
  /** A name for tests and the browser script. */
  slot: string
  children: ReactNode
}

export function PanelShell({
  open,
  onClose,
  title,
  description,
  beside = false,
  returnFocus,
  slot,
  children,
}: PanelShellProps) {
  const onPhone = useMediaQuery(PHONE)
  // The sheet is shut and its history step is going: the page hears of it once the step is gone.
  const [held, setHeld] = useState(false)
  const waiting = useRef<(() => void) | null>(null)
  const closed = useRef(onClose)
  useEffect(() => {
    closed.current = onClose
  })
  useEffect(
    () => () => {
      waiting.current?.()
    },
    [],
  )
  // The page has closed it: the next time it opens, it shows.
  if (held && !open) setHeld(false)
  if (onPhone) {
    const close = (): void => {
      // Back took the step away already: nothing to wait for.
      if (!onSheetStep()) {
        onClose()
        return
      }
      if (waiting.current) return
      const done = (): void => {
        window.removeEventListener('popstate', done)
        clearTimeout(timer)
        waiting.current = null
        // The sheet stays shut until the page has taken the panel out of the address (below):
        // the router changes the address a moment after it is asked to, and a sheet let open
        // again meanwhile would add a new step.
        closed.current()
      }
      const timer = setTimeout(done, STEP_WAIT_MS)
      window.addEventListener('popstate', done)
      waiting.current = () => {
        window.removeEventListener('popstate', done)
        clearTimeout(timer)
        waiting.current = null
      }
      setHeld(true)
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
      >
        <div className="pt-2 pb-4" data-slot={slot}>
          <PanelCloseContext value={close}>{children}</PanelCloseContext>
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
          <div className="flex flex-col gap-1 border-b p-5 pr-14">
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
        </div>
      </SheetContent>
    </Sheet>
  )
}
