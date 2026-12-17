/**
 * The meeting screen's frame (PLAN-V38 choices 23, 24 and 31, "Screen sizes", and the prototype's
 * "in the meeting" frame): a page outside the app's frame, with no menu, so the list fills a
 * shared screen. Made for a meeting room's 1920 by 1080 first, and for a laptop's 1366 by 768.
 *
 * - **Its top bar** floats on the bar's glass (`glass-bar`, a still 14px blur) while the project
 *   scrolls under it, and is solid with reduced transparency: "Key projects" to go back, the
 *   meeting's name with "The menu is hidden so the list fills a shared screen.", when it started
 *   and its clock, how far it has got, and the button that ends it.
 * - **From 1280px:** three columns, the agenda, the project and "So far", in a readable width
 *   that doesn't stretch past 1600px.
 * - **Under 1280px:** one column, the project. The agenda and "So far" open from the top bar: a
 *   side panel from 640px (the agenda from the left, "So far" from the right), and a sheet from
 *   the bottom on a phone.
 * - **On a phone** the bar keeps only the way back and the two panels, so it stays one line; the
 *   meeting's name, its clock, how far it has got and the end button come first in its main part.
 *
 * Presentational: its route and its guard come with Part 4. The page gives every line, the clock
 * and the end button, and the agenda's and "So far"'s own contents.
 */
import { useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { BottomSheet } from '@/components/bottom-sheet/bottom-sheet'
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
import { MARK_ICONS } from './icons'
import { AGENDA, KEY_PROJECTS, MENU_HIDDEN, SO_FAR } from './words'

/** Three columns from here: a laptop of 1280px and the meeting room's screen. */
export const WIDE = '(min-width: 1280px)'

export interface MeetingFrameProps {
  /** The meeting's name, the page's one `h1`: "Strategy meeting · Tue 15 Dec". */
  title: string
  /** Back to the list: Key projects. */
  backHref: string
  /** "Started 9:00 am", beside the live mark. None while no meeting is open: no mark either. */
  started?: string
  /** Its clock, kept by the page: "22:14". */
  clock?: string
  /** How far it has got: "4 of 18 discussed · 3 actions". */
  progress: string
  /**
   * The button that ends it, "End meeting": an outline button, as the prototype has it, since its
   * Next is the screen's one Navy button. None while no meeting is open.
   */
  end?: ReactNode
  /** The agenda's list. */
  agenda: ReactNode
  /** "So far": what was discussed and agreed. */
  soFar: ReactNode
  /** The project on screen. */
  children: ReactNode
}

/** A panel the top bar opens under 1280px: from a side from 640px, from the bottom on a phone. */
function PanelButton({
  label,
  side,
  phone,
  children,
}: {
  label: string
  side: 'left' | 'right'
  phone: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const trigger = (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      onClick={() => {
        setOpen(true)
      }}
    >
      {label}
    </Button>
  )
  if (phone) {
    return (
      <>
        {trigger}
        <BottomSheet
          open={open}
          onOpenChange={setOpen}
          title={label}
          returnFocus={() => button.current}
        >
          <div className="pt-2 pb-4">{children}</div>
        </BottomSheet>
      </>
    )
  }
  return (
    <>
      {trigger}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={side}
          className="w-full gap-0 overflow-y-auto p-0"
          // The button isn't the sheet's own trigger, so the focus is given back to it here.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            button.current?.focus()
          }}
        >
          <SheetHeader className="pr-12">
            <SheetTitle>{label}</SheetTitle>
            <SheetDescription className="sr-only">{`${label}, for this meeting.`}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">{children}</div>
        </SheetContent>
      </Sheet>
    </>
  )
}

export function MeetingFrame({
  title,
  backHref,
  started,
  clock,
  progress,
  end,
  agenda,
  soFar,
  children,
}: MeetingFrameProps) {
  const phone = useMediaQuery(PHONE)
  const wide = useMediaQuery(WIDE)
  const soFarId = useId()

  const name = (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h1 className="text-section font-semibold text-balance text-foreground">{title}</h1>
      <p className="text-caption text-pretty text-muted-foreground">{MENU_HIDDEN}</p>
    </div>
  )
  const time = started ? (
    <p className="flex items-center gap-2 text-ui whitespace-nowrap">
      <MARK_ICONS.live aria-hidden="true" className="size-4 shrink-0 text-accent-strong" />
      {started}
      {clock ? (
        <>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span className="font-semibold tabular-nums">{clock}</span>
        </>
      ) : null}
    </p>
  ) : null
  const done = <p className="text-caption text-muted-foreground">{progress}</p>
  const panels = wide ? null : (
    <div className="flex items-center gap-2">
      <PanelButton label={AGENDA} side="left" phone={phone}>
        {agenda}
      </PanelButton>
      <PanelButton label={SO_FAR} side="right" phone={phone}>
        {soFar}
      </PanelButton>
    </div>
  )

  return (
    <div
      data-slot="meeting-frame"
      className="flex min-h-dvh flex-col bg-background text-foreground"
    >
      <header data-slot="meeting-bar" className="glass-bar sticky top-0 z-20 border-b">
        <div
          className={cn(
            'mx-auto flex min-h-16 w-full max-w-[100rem] items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-6 xl:px-8',
            phone ? 'justify-between' : 'flex-wrap',
          )}
        >
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link to={backHref}>
              <MARK_ICONS.back aria-hidden="true" />
              {KEY_PROJECTS}
            </Link>
          </Button>
          {phone ? (
            panels
          ) : (
            <>
              {name}
              {time}
              <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
                {done}
                {panels}
                {end}
              </div>
            </>
          )}
        </div>
      </header>

      <div
        className={cn(
          'mx-auto grid w-full max-w-[100rem] flex-1 items-start gap-6 px-4 py-4 sm:px-6 sm:py-6 xl:px-8',
          wide && 'grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)_minmax(15rem,20rem)]',
        )}
      >
        {wide ? (
          <nav aria-label={AGENDA} className="rounded-lg border bg-card p-4">
            <h2 className="pb-2 text-body font-semibold">{AGENDA}</h2>
            {agenda}
          </nav>
        ) : null}
        <main data-slot="meeting-main" className="flex min-w-0 flex-col gap-4">
          {phone ? (
            <div data-slot="meeting-head" className="flex flex-col gap-3 pb-2">
              {name}
              {time}
              {done}
              {end ? <div className="flex flex-col [&>*]:w-full">{end}</div> : null}
            </div>
          ) : null}
          {children}
        </main>
        {wide ? (
          <aside aria-labelledby={soFarId} className="rounded-lg border bg-card p-4">
            <h2 id={soFarId} className="pb-2 text-body font-semibold">
              {SO_FAR}
            </h2>
            {soFar}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
