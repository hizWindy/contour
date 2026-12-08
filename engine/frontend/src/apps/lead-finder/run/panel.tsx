/**
 * "Show all" on a box of the run page, and the panel it opens (PLAN-V36 T3-4, choice 13). Each box
 * answers its question in one line; the panel has the rest. From 640px up it is a side panel from
 * the right, 576px wide like a task's (DESIGN.md "List and detail"), or 768px for the companies'
 * tables; on a phone it is a sheet from the bottom (DESIGN.md "Sheets from the bottom"). Esc, the
 * close button and (on a phone) Back close it, and the focus goes back to "Show all". The panel's
 * parts are drawn only while it is open, so what they read is asked for only then.
 */
import { useRef, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/bottom-sheet'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'

const SIDE_PANEL =
  'w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

export interface ShowAllProps {
  /** The panel's title, and what a screen reader hears after the button's words. */
  title: string
  /** One plain sentence under the title. */
  description?: string
  /** The button's words: "Show all", or "Show the full log". */
  label?: string
  /** 768px from 640px up, for tables. */
  wide?: boolean
  /** A name for tests and the browser script: `data-slot` on the panel's body. */
  slot: string
  children: ReactNode
}

export function ShowAll({
  title,
  description,
  label = 'Show all',
  wide = false,
  slot,
  children,
}: ShowAllProps) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const onPhone = useMediaQuery(PHONE)
  const trigger = (
    <Button
      ref={button}
      type="button"
      variant="ghost"
      size="sm"
      aria-haspopup="dialog"
      onClick={() => {
        setOpen(true)
      }}
    >
      {label}
      <span className="sr-only">, {title}</span>
    </Button>
  )
  // The sheet from the bottom pads its own body; the side panel's body lines up with its title.
  const body = (
    <div data-slot={slot} className={cn('flex flex-col gap-6 pb-6', !onPhone && 'px-4')}>
      {children}
    </div>
  )
  if (onPhone) {
    return (
      <>
        {trigger}
        <BottomSheet
          open={open}
          onOpenChange={setOpen}
          title={title}
          description={description}
          returnFocus={() => button.current}
        >
          <div className="pt-2">{body}</div>
        </BottomSheet>
      </>
    )
  }
  return (
    <>
      {trigger}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className={cn(
            SIDE_PANEL,
            wide ? 'data-[side=right]:sm:max-w-3xl' : 'data-[side=right]:sm:max-w-xl',
          )}
          // The button isn't the sheet's own trigger, so the focus is given back to it here.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            button.current?.focus()
          }}
        >
          <SheetHeader className="gap-1 pr-12">
            <SheetTitle>{title}</SheetTitle>
            {description ? (
              <SheetDescription>{description}</SheetDescription>
            ) : (
              <SheetDescription className="sr-only">{title}, in full.</SheetDescription>
            )}
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    </>
  )
}
