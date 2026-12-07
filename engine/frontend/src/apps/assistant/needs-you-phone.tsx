/**
 * "Needs you today" on the phone Home (PLAN-V33 T5-2, choices 31 and 32), inside its frame
 * (`needs-you.tsx`, which keeps the title and "See all in Today" in the first visit). It loads late,
 * like the laptop's rows, with Today's hooks and words.
 *
 * - **The big number** in `text-figure` ("4 things") counts Next up's list (`nextUpList`, choice
 *   22), each call to confirm counted, without the company worth a call (`needsYouCount`). Not
 *   now and its Undo on Today change nothing here: what was put off still needs you today.
 * - **The line under it** names the things, in Next up's order: "2 calls to confirm, 1 meeting at
 *   2:00 pm, 1 deal step" (`thingsLine`).
 * - **A screen reader** hears the number as one button, "4 things need you today", with the line
 *   as its description.
 * - **Tapping it** opens a sheet from the bottom with the top 3 of Next up's list, each with its
 *   one button: Done (a task), Confirm (the calls to confirm), Add a step (an Off track deal step,
 *   on the deal's page) or Open (a meeting, a pre-read or the company worth a call). A Viewer, who
 *   can't change HubSpot, gets Open for a task. Another project's item (PLAN-V35 T1-4) has its
 *   own word, else Open, to its own page; a link that isn't a page of this app draws no button.
 *   Then "See all in Today".
 * - **Done** closes the sheet first, so its toast's Undo can be reached, then marks the task done,
 *   as Today's Done does (`useTaskDone`). The number follows at once.
 * - **With nothing,** "Nothing needs you today." in the serif voice, and no number. While the
 *   tasks can't be read, the day isn't known to be empty: the server's sentence says why. If Today
 *   can't be read, it says so, and "See all in Today" stays.
 * - **While Today's answer comes,** the frame's room for the number shows (`pending`), as tall as
 *   the number and its line's two lines, so nothing below it moves when it comes. This file
 *   never imports the frame, so the build keeps the first visit as it is (`needs-you-shape.ts`).
 * - **Someone who can't open Today** (PLAN-V35 T1-4) gets the same number and sheet from their
 *   projects' items alone (`needs-you-open.tsx`), which takes `BigNumber` and `NeedsYouSheet`
 *   from here. Their sheet lists every item, with no "See all in Today": it is the only place
 *   they have for them (PLAN-V35 T1-5).
 */
import { ChevronRight } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAccountPicks } from '@/api/hooks/accounts'
import { useToday } from '@/api/hooks/assistant'
import type { TodayTask } from '@/api/types'
import { TODAY_PICKS } from '@/apps/research/params'
import { useCan, useIsViewer } from '@/auth/can'
import { BottomSheet } from '@/components/bottom-sheet'
import { RollingNumber } from '@/components/motion/rolling-number'
import { Button } from '@/components/ui/button'
import { melbourneDate } from '@/lib/format'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { lineOf, thingsLine, thingsNeedYou, thingsNoun, type NeedsYouLine } from './needs-you-lines'
import { RowIcon, RowWords } from './needs-you-rows'
import { NEEDS_YOU_COUNT, SEE_ALL_SLOT } from './needs-you-shape'
import { TODAY_PATH } from './paths'
import { useNotNowToday } from './today/not-now-today'
import {
  itemHref,
  needsYouCount,
  nextUpList,
  nothingToday,
  quietWordsOf,
  type NextUpItem,
} from './today/rows'
import { useTaskDone } from './today/use-done'
import { ADD_A_STEP, CONFIRM, DONE, NEEDS_YOU_FAILED, OPEN } from './today/words'
import { NEEDS_YOU_TODAY, SEE_ALL_IN_TODAY } from './words'

/** "See all in Today" in the frame: the focus goes there when the number has gone. */
function seeAllInToday(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-slot="${SEE_ALL_SLOT}"]`)
}

/** A quiet line in place of the number: nothing due, why the tasks can't show, or an error. */
function Quiet({ children, serif = false }: { children: string; serif?: boolean }) {
  return (
    <p className={cn('px-6 text-ui text-muted-foreground', serif && 'font-serif')}>{children}</p>
  )
}

/**
 * An item's one button: Done for a task (Open for a Viewer), Confirm for the calls to confirm,
 * Add a step for a deal step, and Open for the rest. Each is described by the item's title, so a
 * screen reader hears "Open, button, Northwind".
 */
function ItemButton({
  item,
  line,
  titleId,
  viewer,
  onDone,
}: {
  item: NextUpItem
  line: NeedsYouLine
  titleId: string
  viewer: boolean
  onDone: (task: TodayTask) => void
}) {
  const { row } = item
  if (row.kind === 'item') {
    // Another project's item: its own word, to its own page, or no button at all.
    const to = itemHref(row.item)
    if (!to) return null
    return (
      <Button asChild variant="outline" aria-describedby={titleId}>
        <Link to={to}>{row.item.button?.trim() || OPEN}</Link>
      </Button>
    )
  }
  if (row.kind === 'task' && !viewer) {
    return (
      <Button
        type="button"
        variant="outline"
        aria-describedby={titleId}
        onClick={() => {
          onDone(row.task)
        }}
      >
        {DONE}
      </Button>
    )
  }
  const words = row.kind === 'calls' ? CONFIRM : row.kind === 'step' ? ADD_A_STEP : OPEN
  // A link inside the sheet: the sheet closes, then goes (`BottomSheet`).
  return (
    <Button asChild variant="outline" aria-describedby={titleId}>
      <Link to={line.to}>{words}</Link>
    </Button>
  )
}

function SheetItem({
  item,
  line,
  viewer,
  onDone,
}: {
  item: NextUpItem
  line: NeedsYouLine
  viewer: boolean
  onDone: (task: TodayTask) => void
}) {
  const titleId = useId()
  return (
    <li className="flex items-center gap-3 py-3">
      <RowIcon line={line} />
      <RowWords line={line} titleId={titleId} />
      <ItemButton item={item} line={line} titleId={titleId} viewer={viewer} onDone={onDone} />
    </li>
  )
}

/**
 * The sheet: the top 3 of Next up's list, each with its one button, then "See all in Today", the
 * way to the rest. Without `seeAll`, for someone who can't open Today, it lists every item
 * instead, so none is left behind a count that leads nowhere (PLAN-V35 T1-5).
 */
export function NeedsYouSheet({
  open,
  onOpenChange,
  items,
  canCompanies,
  seeAll = true,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: readonly NextUpItem[]
  canCompanies: boolean
  seeAll?: boolean
}) {
  const viewer = useIsViewer()
  const done = useTaskDone()
  const day = melbourneDate()
  const shown = seeAll ? items.slice(0, NEEDS_YOU_COUNT) : items
  const onDone = (task: TodayTask): void => {
    // The sheet goes first: its toast's Undo can't be reached while a sheet covers the page.
    onOpenChange(false)
    done(task)
  }
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={NEEDS_YOU_TODAY}
      returnFocus={seeAllInToday}
    >
      <ul className="flex flex-col divide-y border-y">
        {shown.map((item) => {
          const line = lineOf(item.row, day, canCompanies)
          return line ? (
            <SheetItem key={item.id} item={item} line={line} viewer={viewer} onDone={onDone} />
          ) : null
        })}
      </ul>
      {seeAll ? (
        <Link
          to={TODAY_PATH}
          className="mt-1 inline-flex min-h-11 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          {SEE_ALL_IN_TODAY}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      ) : null}
    </BottomSheet>
  )
}

/**
 * The big number as one button: "4 things", the line that names them, and an arrow. It opens the
 * sheet. `lineId` names the line, the button's description.
 */
export function BigNumber({
  count,
  line,
  open,
  onOpen,
}: {
  count: number
  line: string
  open: boolean
  onOpen: () => void
}) {
  const lineId = useId()
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={thingsNeedYou(count)}
      aria-describedby={lineId}
      onClick={onOpen}
      className="press mx-3 flex items-end gap-3 rounded-lg px-3 py-1 text-left transition-colors duration-150 hover:bg-muted"
    >
      <span className="text-figure text-foreground">
        <RollingNumber value={count} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pb-1.5">
        <span className="text-section font-semibold text-foreground">{thingsNoun(count)}</span>
        {/* Room for two lines, as while it loads: one line or two, nothing moves. */}
        <span id={lineId} className="min-h-10 text-ui text-muted-foreground">
          {line}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="mb-2.5 size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

export interface NeedsYouPhoneBodyProps {
  /** The frame's room for the number, shown while Today's answer comes. */
  pending: ReactNode
}

export function NeedsYouPhoneBody({ pending }: NeedsYouPhoneBodyProps) {
  const today = useToday()
  const canCompanies = useCan('companies.companies')
  const canResearch = useCan('companies.research')
  const picked = useAccountPicks(TODAY_PICKS, { enabled: canResearch })
  const notNow = useNotNowToday()
  const [open, setOpen] = useState(false)
  // Its own clock, as Today's: a meeting joins the list two hours before it starts.
  const now = useMinute()
  if (today.isPending) return pending
  if (today.isError) return <Quiet>{NEEDS_YOU_FAILED}</Quiet>
  const picks = canResearch ? (picked.data?.items ?? []) : []
  const items = nextUpList(today.data, { picks, notNow, now })
  const count = needsYouCount(items)
  const sentence = today.data.tasks_sentence?.trim()
  return (
    <>
      {count > 0 ? (
        <BigNumber
          count={count}
          line={thingsLine(items)}
          open={open}
          onOpen={() => {
            setOpen(true)
          }}
        />
      ) : !nothingToday(today.data) && sentence ? (
        <Quiet>{sentence}</Quiet>
      ) : (
        // Today's Next up says the same words on the same day (`quietWordsOf`).
        <Quiet serif>{quietWordsOf(today.data)}</Quiet>
      )}
      {/* Drawn while closed too, so it can close with its own motion when the last thing goes. */}
      <NeedsYouSheet open={open} onOpenChange={setOpen} items={items} canCompanies={canCompanies} />
    </>
  )
}
