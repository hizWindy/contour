/**
 * The box around a booked meeting's panels (PLAN-V35 T6-7 and T6-8), the brief and "How did it
 * go?": a side panel from the right on a laptop (576px, as call prep's and a job's, with the week
 * still usable beside it), and a sheet from the bottom on a phone (DESIGN.md "Sheets from the
 * bottom"). It stays the one it opened as, so a phone that is turned keeps what was typed
 * (`box-kind.ts`).
 *
 * The focus goes to the panel as it opens, so a stray Enter does nothing and a screen reader
 * starts at its title. As it closes it goes back to what opened it, or to `returnFocus` (Today's
 * link is on another page, so the Calendar tab gives its own heading).
 *
 * The address keeps which one is open, so on a phone it is `PanelFrame`'s sheet (PLAN-V41 T2-7):
 * the sheet's own Back step goes before the page hears that it closed. Changed sooner, the address
 * would leave the panel in the entry under it, and Back would open it again.
 */
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useBoxOnPhone } from '@/components/bottom-sheet/box-kind'
import { PanelFrame } from '@/components/panel-frame'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'

const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

export interface PanelShellProps {
  open: boolean
  onClose: () => void
  /** A short name for tests and the browser check, like "brief". */
  slot: string
  icon: LucideIcon
  title: string
  description?: string
  /** Where the focus goes as it closes, when what opened it can't have it. */
  returnFocus?: () => HTMLElement | null
  /** It blocks the page under it: for a panel that sends something. */
  modal?: boolean
  children: ReactNode
}

export function PanelShell({
  open,
  onClose,
  slot,
  icon: Icon,
  title,
  description,
  returnFocus,
  modal = false,
  children,
}: PanelShellProps) {
  const onPhone = useBoxOnPhone(open)
  if (onPhone) {
    return (
      <PanelFrame
        open={open}
        onClose={onClose}
        title={title}
        description={description}
        returnFocus={returnFocus}
        slot={`${slot}-panel`}
        // The sheet's own padding, for a button row that stays in view (`follow-up-panel.tsx`).
        sheetClassName="pb-0 [--card-pad-b:0.5rem] [--card-pad-x:1rem]"
      >
        {children}
      </PanelFrame>
    )
  }
  return (
    <Sheet
      open={open}
      modal={modal}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="right"
        data-slot={`${slot}-panel`}
        className={SIDE_PANEL}
        {...(description ? {} : { 'aria-describedby': undefined })}
        // A click on the week beside it must not close it, and neither must a press on a toast.
        onInteractOutside={(event) => {
          event.preventDefault()
        }}
        // Esc in a small box of its own ("Add a follow-up") shuts that box, and the panel stays, as
        // on a phone (`PanelFrame`).
        onEscapeKeyDown={(event) => {
          if (event.target instanceof Element && event.target.closest('[data-holds-escape]')) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.()
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start gap-3 border-b p-5 pr-14">
            <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-col gap-1">
              <SheetTitle className="break-words">{title}</SheetTitle>
              {description ? (
                <SheetDescription className="break-words">{description}</SheetDescription>
              ) : null}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5 [--card-pad-b:1.25rem] [--card-pad-x:1.25rem]">
            {children}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
