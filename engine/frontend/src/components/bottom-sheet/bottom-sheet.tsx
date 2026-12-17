import { XIcon } from 'lucide-react'
import { useCallback, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useStill } from '@/components/motion/use-still'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { MAIN_ID } from '@/shell/in-frame'
import { useBackStep } from './back-step'
import { LeaveContext, type Leave } from './leave'

export interface BottomSheetProps {
  /**
   * Open or closed. Keep the sheet drawn while it is closed and change this, so it can add its step
   * to the browser's history as it opens.
   */
  open: boolean
  /**
   * Called with false as it closes: the phone's Back button, Esc, a tap outside, its close button,
   * or a link inside it. Set `open` from it.
   */
  onOpenChange: (open: boolean) => void
  /** Its title, at the top. A screen reader says it as the sheet's name. */
  title: string
  /** One plain sentence under the title. Optional. */
  description?: string
  /**
   * What gets the focus as it opens, like a search field. Optional: without it, its first control
   * that isn't a link does (its close button, if nothing else comes first).
   */
  initialFocus?: RefObject<HTMLElement | null>
  /**
   * Where the focus goes as it closes, when the button that opened it can't have it (it is gone,
   * it is leaving, like a task's row that fades out once the task is done, or nothing had the
   * focus, as after Ctrl+K). Optional: without it, the focus goes nowhere. After going to another
   * page, the focus goes to that page instead (see below).
   */
  returnFocus?: () => HTMLElement | null
  /**
   * Called as Esc is pressed, before it closes. Optional: `event.preventDefault()` keeps it open,
   * for a form inside it that takes Esc for itself, like a project's Edit (`PanelFrame`).
   */
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  /** Classes for the sheet's box, like a smaller height. */
  className?: string
  children: ReactNode
}

/** Whether the button that opened the sheet can have the focus back: not gone, and not leaving. */
function canTakeFocus(element: HTMLElement): boolean {
  // A row that is leaving is inert while it fades (`ListExit`): the focus would go nowhere.
  return element.isConnected && element.closest('[inert]') === null
}

/** A plain click on a link to a page of this site, which the sheet takes over (see below). */
function pageLinkOf(event: MouseEvent): HTMLAnchorElement | null {
  if (event.defaultPrevented || event.button !== 0) return null
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!(link instanceof HTMLAnchorElement)) return null
  if ((link.target !== '' && link.target !== '_self') || link.hasAttribute('download')) return null
  if (link.origin !== window.location.origin || link.pathname.startsWith('/api/')) return null
  return link
}

/** Whether a tap or the focus landed in the toasts (Sonner's own mark), not on the page. */
function inToast(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-sonner-toaster]') !== null
}

/**
 * A panel that comes up from the bottom of a phone (PLAN-V33 T5-3, choice 35), like the Menu,
 * "Needs you today" and "Find a company". It is the shared `Sheet`, from the bottom, with:
 *
 * - **Back closes it.** Opening it adds a step to the browser's history; the phone's Back button
 *   takes the step away and closes it. Esc, a tap outside and its close button close it too, and
 *   take the step away, so Back never shows the same page twice (`back-step.ts`). A form inside it
 *   can keep Esc for itself (`onEscapeKeyDown`).
 * - **Links inside it leave cleanly.** A plain click on a link to another page closes the sheet,
 *   takes its step away, then goes, so Back from that page comes back here. A link to the page
 *   you are on only closes it. A part that leaves in code uses `useLeaveSheet()`. A click with Ctrl
 *   or Cmd, or a link that opens a new tab, keeps the browser's own way.
 * - **The focus** goes into it as it opens (`initialFocus`, or its first control that isn't a link),
 *   and back to the button that opened it as it closes (or to `returnFocus`). After going to
 *   another page (a link, or `useLeaveSheet()`), it goes to the page itself, where "Skip to the
 *   page" puts it (`MAIN_ID`), so Tab starts from the new page's top, not from the button that
 *   opened the sheet, like the Menu at the foot of a phone page.
 * - **A toast stays usable over it** (PLAN-V35 T6-4): a press on a toast's Undo or link does what
 *   it says and leaves the sheet open (a toast takes presses over any sheet, `index.css`).
 * - **Motion:** it rises 40px and fades in over 250ms, and goes in 150ms, as every sheet does. With
 *   reduced motion it is simply there, with no slide (`data-still`).
 * - **Its size:** the phone's width, at most 85% of its height (the rest scrolls inside), with 10px
 *   corners at the top, room for the iPhone's home bar, and a 44px close button on touch.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  initialFocus,
  returnFocus,
  onEscapeKeyDown,
  className,
  children,
}: BottomSheetProps) {
  const still = useStill()
  const navigate = useNavigate()
  const location = useLocation()
  const step = useBackStep(open, () => {
    onOpenChange(false)
  })
  // The control that had the focus as it opened, to give it back as it closes.
  const opener = useRef<HTMLElement | null>(null)
  // True once it closes to go to another page: the focus then goes to that page.
  const leaving = useRef(false)
  const leave = useCallback<Leave>(
    (then) => {
      leaving.current = true
      step(then)
    },
    [step],
  )

  const onClickCapture = (event: MouseEvent<HTMLDivElement>): void => {
    const link = pageLinkOf(event)
    if (!link) return
    // The link's own click handlers still run, but the router no longer goes: the sheet does.
    event.preventDefault()
    const to = `${link.pathname}${link.search}${link.hash}`
    const here = `${location.pathname}${location.search}${location.hash}`
    // A link to the page you are on only closes it, and the focus goes back to its button.
    if (to === here) {
      onOpenChange(false)
      return
    }
    leave(() => {
      void navigate(to)
    })
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        data-slot="bottom-sheet"
        data-still={still ? 'true' : undefined}
        // No description: say so, so the dialog isn't described by nothing.
        {...(description ? {} : { 'aria-describedby': undefined })}
        className={cn(
          'max-h-[85dvh] gap-0 rounded-t-lg border-x pb-[max(1rem,env(safe-area-inset-bottom))]',
          still && 'animate-none!',
          className,
        )}
        onOpenAutoFocus={(event) => {
          leaving.current = false
          // Still the control that opened it: the sheet takes the focus right after this.
          const active = document.activeElement
          opener.current = active instanceof HTMLElement && active !== document.body ? active : null
          const first = initialFocus?.current
          if (first) {
            event.preventDefault()
            first.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const before = opener.current
          opener.current = null
          // Gone to another page: the page itself (the frame's, which stays as the page changes).
          const page = leaving.current ? document.getElementById(MAIN_ID) : null
          leaving.current = false
          if (page) {
            page.focus({ preventScroll: true })
            return
          }
          const target = before && canTakeFocus(before) ? before : (returnFocus?.() ?? null)
          target?.focus()
        }}
        onEscapeKeyDown={onEscapeKeyDown}
        // A tap on a toast (its Undo) is for the toast: the sheet stays open under it.
        onInteractOutside={(event) => {
          if (inToast(event.target)) event.preventDefault()
        }}
        onClickCapture={onClickCapture}
      >
        <div className="flex items-center justify-between gap-2 py-2 pr-2 pl-4">
          <SheetTitle>{title}</SheetTitle>
          <SheetClose asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Close">
              <XIcon aria-hidden="true" />
            </Button>
          </SheetClose>
        </div>
        {description ? (
          <SheetDescription className="px-4 pb-2">{description}</SheetDescription>
        ) : null}
        <LeaveContext value={leave}>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2">
            {children}
          </div>
        </LeaveContext>
      </SheetContent>
    </Sheet>
  )
}
