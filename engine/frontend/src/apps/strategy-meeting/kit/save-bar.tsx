/**
 * Status updates' save bar (PLAN-V38 choice 31 and the prototype's Status updates frame): the
 * page's title, how many of your projects are ready, and the one button that saves them to
 * HubSpot. Once saved, what happened ("Saved to HubSpot at 4:12 pm", with its tick) and its
 * buttons (Undo, "See key projects").
 *
 * - **It floats on the bar's glass** (`glass-bar`, a still 14px blur) while the drafts scroll
 *   under it, and is solid with reduced transparency or where the browser can't blur. One of the
 *   two floating bars this tab has; everything else stays solid (choice 32).
 * - **On a laptop and a tablet** it is the page's header, held at the top under the top bar.
 * - **On a phone** the title stays at the top of the page, and the bar is pinned at the bottom,
 *   with its button the full width. What the keyboard lands on scrolls up above it
 *   (`useBarRoom`), and the page ends above it, so its last draft is never under it.
 *
 * Presentational: the page gives the words and the button, and keeps what was saved.
 */
import type { ReactNode } from 'react'
import { TickIn } from '@/components/motion/tick-in'
import { Progress } from '@/components/ui/progress'
import { useBarRoom } from '@/lib/use-bar-room'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { readyWords, SAVE_YOUR_UPDATES, YOUR_PROJECTS } from './words'

export interface SaveBarSaved {
  /** "Saved to HubSpot at 4:12 pm". */
  line: string
  /** Its buttons: Undo for a short while, and "See key projects". */
  actions?: ReactNode
}

export interface SaveBarProps {
  /** The page's title, its one `h1`: "Status updates". */
  title: string
  /** One line under it: when the meeting is, and what the page is for. */
  line?: ReactNode
  /** How many of the person's projects are ready, of all of theirs. */
  ready: number
  total: number
  /** The bar's one button: "Save 2 updates to HubSpot". */
  action: ReactNode
  /** Once saved: what happened, in place of the count and the button. */
  saved?: SaveBarSaved | null
  /** The page under the bar: the drafts. */
  children: ReactNode
}

/** "Your projects 2 of 4 ready", and a thin bar that fills. The words say it, so the bar is quiet. */
function Ready({ ready, total }: { ready: number; total: number }) {
  const share = total > 0 ? Math.round((Math.min(ready, total) / total) * 100) : 0
  return (
    <div data-slot="save-bar-ready" className="flex w-full flex-col gap-1.5 sm:w-48">
      <p className="flex justify-between gap-3 text-caption">
        <span className="font-semibold">{YOUR_PROJECTS}</span>
        <span className="tabular-nums">{readyWords(ready, total)}</span>
      </p>
      <Progress aria-hidden="true" value={share} className="h-1.5" />
    </div>
  )
}

function Saved({ saved }: { saved: SaveBarSaved }) {
  return (
    <>
      <p role="status" className="flex items-center gap-2 text-body font-semibold text-foreground">
        <TickIn className="size-5 text-pass-ink" />
        {saved.line}
      </p>
      {saved.actions ? <div className="flex flex-wrap gap-2">{saved.actions}</div> : null}
    </>
  )
}

function Title({ title, line }: { title: string; line?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h1 className="text-title font-semibold text-balance text-foreground">{title}</h1>
      {line ? <p className="text-ui text-pretty text-muted-foreground">{line}</p> : null}
    </div>
  )
}

export function SaveBar({ title, line, ready, total, action, saved, children }: SaveBarProps) {
  const phone = useMediaQuery(PHONE)
  const room = useBarRoom(phone)
  const what = saved ? <Saved saved={saved} /> : <Ready ready={ready} total={total} />

  if (phone) {
    return (
      <>
        <Title title={title} line={line} />
        {children}
        {/* The page ends above the bar: its count, a 44px button and the phone's safe area. */}
        <div
          aria-hidden="true"
          data-slot="save-bar-room"
          className="h-[calc(8rem+env(safe-area-inset-bottom))] shrink-0"
        />
        <div
          ref={room}
          role="region"
          aria-label={SAVE_YOUR_UPDATES}
          data-slot="save-bar"
          className="glass-bar fixed inset-x-0 bottom-0 z-20 flex flex-col gap-3 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {what}
          {saved ? null : <div className="flex flex-col [&>*]:w-full">{action}</div>}
        </div>
      </>
    )
  }

  return (
    <>
      <div
        data-slot="save-bar"
        // Edge to edge of the page, held under the app's top bar (56px).
        className="glass-bar sticky top-14 z-10 -mx-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-b px-4 py-4 sm:-mx-6 sm:px-6"
      >
        <div className="min-w-0 flex-[1_1_18rem]">
          <Title title={title} line={line} />
        </div>
        {/* The count and the button keep together, and go under the title as one when short of room. */}
        <div
          role="region"
          aria-label={SAVE_YOUR_UPDATES}
          className="flex flex-wrap items-center gap-x-6 gap-y-3"
        >
          {what}
          {saved ? null : action}
        </div>
      </div>
      {children}
    </>
  )
}
