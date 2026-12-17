/**
 * The box a project's panel opens in (PLAN-V38 choice 16, "Screen sizes"): at the side on a tablet
 * and a laptop, 576px wide like a task's and a job's, and a sheet from the bottom on a phone
 * (DESIGN.md "List and detail", "Sheets from the bottom"). Its shape is Finance's panels' own
 * (`apps/finance/claims/shell.tsx`), for a page that keeps its open panel in the address.
 *
 * - **Beside the list:** on a laptop the list stays usable while a project is open, so a click on
 *   another row swaps the project. It doesn't block the page, and a click on the list never
 *   closes it.
 * - Esc, its close button and (on a phone) Back close it. The focus goes back to the project's row
 *   (`returnFocus`). Inside a form marked `data-holds-escape` (Edit, the handover note), Esc is
 *   the form's: it leaves the form, and the panel stays, on a phone too.
 * - **On a phone the sheet's history step goes first,** then the page hears that it closed. The
 *   page keeps the open project in the address (`?project=`), and takes it out as the panel
 *   closes: done while the step was still there, that would change the step and leave the project
 *   in the entry under it, so Back would open it again.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/bottom-sheet'
import { onSheetStep } from '@/components/bottom-sheet/back-step'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'

/** Esc inside a form marked `data-holds-escape` is the form's, and the panel stays. */
function holdEscape(event: KeyboardEvent): void {
  if (event.target instanceof Element && event.target.closest('[data-holds-escape]')) {
    event.preventDefault()
  }
}

/** The longest the page waits for the sheet's history step to go before it hears of the close. */
const STEP_WAIT_MS = 500

/** 576px from a tablet up, as a task's panel. */
const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

export interface PanelFrameProps {
  open: boolean
  onClose: () => void
  /** The company. */
  title: string
  /** The project and its place. */
  description?: string
  /** Over the title: the group and the section, with its colour mark. */
  eyebrow?: ReactNode
  /** Where the focus goes as it closes. */
  returnFocus?: () => HTMLElement | null
  /** Its foot: the ways out ("Open the deal page", "Open in HubSpot"), always in sight on a laptop. */
  foot?: ReactNode
  children: ReactNode
}

export function PanelFrame({
  open,
  onClose,
  title,
  description,
  eyebrow,
  returnFocus,
  foot,
  children,
}: PanelFrameProps) {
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
        onEscapeKeyDown={holdEscape}
      >
        <div className="flex flex-col gap-4 pt-1 pb-4" data-slot="project-panel">
          {eyebrow}
          {children}
          {foot ? <div className="border-t pt-4">{foot}</div> : null}
        </div>
      </BottomSheet>
    )
  }

  return (
    <Sheet
      open={open}
      modal={false}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="right"
        data-slot="project-panel"
        className={SIDE_PANEL}
        onInteractOutside={(event) => {
          // Beside the list: a click on another row, a tab or a filter never closes it.
          event.preventDefault()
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
          <div className="flex flex-col gap-1.5 border-b p-5 pr-14">
            {eyebrow}
            <SheetTitle className="break-words">{title}</SheetTitle>
            {description ? (
              <SheetDescription className="break-words">{description}</SheetDescription>
            ) : (
              <SheetDescription className="sr-only">{title}</SheetDescription>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
          {foot ? <div className="border-t px-5 py-4">{foot}</div> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
