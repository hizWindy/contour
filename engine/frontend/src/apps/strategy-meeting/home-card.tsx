/**
 * The Strategy meeting's card on Home (PLAN-V38 T1-5, choice 41): when the next meeting is, and
 * the Now line, which opens where its work is ("Your updates for tomorrow · 2 to check" opens
 * Status updates). For a person with either tick. Part 7 adds this quarter's total.
 *
 * - **One free read,** where the meeting's week is (`GET /strategy-meeting/now`): counts from
 *   Contour HQ's own tables and its copy of HubSpot. No AI and no HubSpot request when Home opens
 *   (choice 21). Home starts it while its code downloads (`now-prefetch.ts`), and the Now tile on
 *   Key projects and the menu's count share it.
 * - **It comes late** (`HomeCard.late`), after the other cards, so its coming moves none of them,
 *   and it fades and rises once as it comes. Its code loads late too, so the first visit doesn't
 *   carry it.
 * - **Its colour is Stone,** like the tab's (choice 35).
 *
 * **The first visit:** like the Assistant's card, it draws the Card part's own classes and takes
 * Reveal from the motion kit's index: importing those by their own files from a late file split
 * small parts of the first visit into files of their own.
 */
import { ArrowRight, ChevronRight, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { useStrategyNow, type StrategyNow } from '@/api/hooks/strategy-meeting'
import { useCan, useCanWrite } from '@/auth/can'
import { Reveal } from '@/components/motion'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import {
  ACTIONS_PATH,
  MINUTES_PATH,
  STRATEGY_MEETING,
  STRATEGY_MEETING_PATH,
  STRATEGY_TICKS,
  TAB_ICONS,
  UPDATES_PATH,
} from './names'
import { LOADING_NOW, meetingWhen, NEXT_MEETING, NOW_FAILED, nowWords } from './now-words'

const TITLE_ID = 'home-strategy-meeting'
export const OPEN_KEY_PROJECTS = 'Open Key projects'

/** The Card part's own classes (`components/ui/card.tsx`): see "The first visit" above. */
const CARD =
  'flex h-full flex-col gap-4 overflow-hidden rounded-lg border bg-card py-6 text-ui text-card-foreground'

/**
 * The Now row's room: two lines (58px), in every phase. The day before and on the day the row has
 * the team's line under its sentence, and the rest of the week one line; the room stays the same,
 * so the card is one size from its first frame, its skeleton too (T1-6's review). On a touch
 * screen it is taller than a tap needs (48px).
 */
const NOW_ROW = 'min-h-14.5'

/** A link to another page, which ends in an arrow (DESIGN.md "Home"). */
const LINK =
  'inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline'

/**
 * The line's icon by the page it opens (choice 35), as Today's item for it has: the page's own,
 * and the tab's for the meeting on the day, whose line names the tab.
 */
const PAGE_ICONS: Readonly<Record<string, LucideIcon>> = {
  [STRATEGY_MEETING_PATH]: TAB_ICONS.tab,
  [UPDATES_PATH]: TAB_ICONS.statusUpdates,
  [ACTIONS_PATH]: TAB_ICONS.actions,
  [MINUTES_PATH]: TAB_ICONS.minutes,
}

/** When the next meeting is, then the Now line as a row that opens where its work is. */
function NowLines({ now }: { now: StrategyNow }) {
  const canWrite = useCanWrite(...STRATEGY_TICKS)
  const words = nowWords(now, { canWrite })
  const Icon = PAGE_ICONS[words.to] ?? TAB_ICONS.tab
  return (
    <>
      <p data-slot="next-meeting" className="flex flex-wrap gap-x-2 px-6 text-ui">
        <span className="text-muted-foreground">{NEXT_MEETING}</span>
        <span className="font-semibold text-foreground tabular-nums">{meetingWhen(now)}</span>
      </p>
      <ul className="flex flex-col divide-y border-y">
        <li>
          <Link
            to={words.to}
            data-slot="now-line"
            className={cn(
              'flex items-center gap-3 px-6 py-2.5 transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
              NOW_ROW,
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold text-foreground">{words.sentence}</span>
              {words.homeLine ? (
                <span className="text-caption text-muted-foreground">{words.homeLine}</span>
              ) : null}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      </ul>
    </>
  )
}

/** The lines' room while they come: still, and grey only after 200ms. */
function NowPending() {
  const shown = useAfter()
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{LOADING_NOW}</span>
      <span aria-hidden="true" className="flex h-5 items-center px-6">
        <span className={cn('block h-4 w-1/2 rounded-sm', shown ? 'bg-muted' : 'invisible')} />
      </span>
      {/* As tall as the row that comes, whichever phase it is: its room (`NOW_ROW`) inside the
          list's two borders, as the row has them. */}
      <span aria-hidden="true" className="block border-y">
        <span data-slot="now-line-pending" className={cn('flex items-center px-6', NOW_ROW)}>
          <span className={cn('block h-5 w-2/3 rounded-sm', shown ? 'bg-muted' : 'invisible')} />
        </span>
      </span>
    </div>
  )
}

function Body() {
  const now = useStrategyNow()
  if (now.data) return <NowLines now={now.data} />
  if (now.isError) return <p className="px-6 text-ui text-muted-foreground">{NOW_FAILED}</p>
  return <NowPending />
}

export function StrategyHomeCard() {
  // Home draws it only for someone who sees the tab; the tick is checked here too.
  if (!useCan(...STRATEGY_TICKS)) return null
  return (
    <Reveal className="h-full">
      <section data-slot="card" aria-labelledby={TITLE_ID} className={CARD}>
        <div className="flex items-center gap-3 px-6">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
          >
            <TAB_ICONS.tab className="size-5" />
          </span>
          <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
            {STRATEGY_MEETING}
          </h2>
          <Link to={STRATEGY_MEETING_PATH} aria-label={OPEN_KEY_PROJECTS} className={LINK}>
            Open
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <Body />
      </section>
    </Reveal>
  )
}
