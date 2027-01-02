/**
 * The Calendar tab's controls (PLAN-V41 T2-2, choices 10 and 28): the two switches, Look and Time,
 * then the days on the screen with Previous, Next and Today, and Sync at the end.
 *
 * - **Both switches are the app's sliding switch** (`Segmented`). A look is offered only when this
 *   person can have more than one: without the Meetings tick there is only the Time switch.
 * - **The days are the page's second heading.** The row has room for them in short ("7 to 13 Dec");
 *   a screen reader hears them whole, and again when they change. They keep their width, so the two
 *   arrows never move under the pointer.
 * - **Each key is on its button:** D, W, M and T (`page-keys.ts` listens for them).
 * - **On a phone** the switches are a row each, their parts share its width, and everything is at
 *   least 44px tall. Sync is its icon alone, with its name.
 * - **"Checked 10:15 am"** is beside Sync where the row has the room. It is always Sync's tooltip,
 *   and a screen reader hears it with the button.
 */
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useId, type RefObject } from 'react'
import { Segmented, type SegmentedOption } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ViewControls } from './use-view'
import { periodWords, shortPeriodWords, SPANS, type Look, type Span } from './view'
import {
  CHANGE_DAYS,
  LOOK_LABEL,
  LOOK_WORDS,
  NEXT,
  PREVIOUS,
  SPAN_WORDS,
  TIME_LABEL,
} from './view-words'
import { SYNC, SYNCING, TODAY } from './words'

/** A switch on a phone: the row's whole width, its parts shared evenly. */
const FILL_ON_PHONE = 'max-sm:flex max-sm:w-full max-sm:*:flex-1'

const SPAN_KEYS: Readonly<Record<Span, string>> = { day: 'D', week: 'W', month: 'M' }

const SPAN_OPTIONS: readonly SegmentedOption<Span>[] = SPANS.map((span) => ({
  value: span,
  label: SPAN_WORDS[span],
  shortcut: SPAN_KEYS[span],
}))

export interface SyncControl {
  /** A read is running: a press does nothing. */
  busy: boolean
  /** The days are still on their way: the button doesn't say "Syncing" for that. */
  loading: boolean
  press: () => void
  /** "Checked 10:15 am", or null while nothing was read. */
  checked: string | null
}

export function Views({
  view: { look, period, setLook, setSpan, go },
  looks,
  today,
  onToday,
  heading,
  sync,
  onWarm,
}: {
  view: ViewControls
  /** The looks this person can have. */
  looks: readonly Look[]
  today: string
  /** Back to now, or null while today is right there. */
  onToday: (() => void) | null
  heading: RefObject<HTMLHeadingElement | null>
  /** Null: there is nothing to sync. */
  sync: SyncControl | null
  /** Starts a look's download ahead of the press, from its hover or focus. */
  onWarm?: (look: Look) => void
}) {
  const { span } = period
  const checkedId = useId()
  const syncWord = sync !== null && sync.busy && !sync.loading ? SYNCING : SYNC
  return (
    <div className="@container">
      <div data-slot="calendar-views" className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {looks.length > 1 ? (
          <Segmented
            aria-label={LOOK_LABEL}
            options={looks.map((value) => ({
              value,
              label: LOOK_WORDS[value],
              onPointerEnter: () => onWarm?.(value),
              onFocus: () => onWarm?.(value),
            }))}
            className={FILL_ON_PHONE}
            value={look}
            onChange={setLook}
          />
        ) : null}
        <Segmented
          aria-label={TIME_LABEL}
          options={SPAN_OPTIONS}
          className={FILL_ON_PHONE}
          value={span}
          onChange={setSpan}
        />
        <div
          role="group"
          aria-label={CHANGE_DAYS[span]}
          className="flex min-w-0 items-center gap-1 max-sm:flex-1"
        >
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={PREVIOUS[span]}
            title={PREVIOUS[span]}
            onClick={() => {
              go(-1)
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <h2
            ref={heading}
            tabIndex={-1}
            id="calendar-days"
            aria-live="polite"
            className="min-w-34 rounded-sm px-1 text-center text-ui font-semibold text-foreground tabular-nums max-sm:min-w-0 max-sm:flex-1"
          >
            <span aria-hidden="true">{shortPeriodWords(period, today)}</span>
            <span className="sr-only">{periodWords(period)}</span>
          </h2>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={NEXT[span]}
            title={NEXT[span]}
            onClick={() => {
              go(1)
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-2 max-sm:ml-1"
            aria-keyshortcuts="T"
            disabled={onToday === null}
            onClick={onToday ?? undefined}
          >
            {TODAY}
            <Kbd aria-hidden="true" className="h-5 min-w-5 px-1 touch:hidden">
              T
            </Kbd>
          </Button>
        </div>
        {sync ? (
          <div className="ml-auto flex items-center gap-3">
            {sync.checked ? (
              <span
                id={checkedId}
                className="text-caption whitespace-nowrap text-muted-foreground tabular-nums @max-[66rem]:sr-only"
              >
                {sync.checked}
              </span>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={syncWord}
                  aria-disabled={sync.busy || undefined}
                  aria-describedby={sync.checked ? checkedId : undefined}
                  className="aria-disabled:opacity-50 max-sm:size-11 max-sm:px-0"
                  onClick={() => {
                    if (!sync.busy) sync.press()
                  }}
                >
                  <RefreshCw aria-hidden="true" />
                  {/* The longer word is there unseen, so the button keeps its width. */}
                  <span className="grid text-left max-sm:hidden">
                    <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                      {SYNCING}
                    </span>
                    <span className="col-start-1 row-start-1">{syncWord}</span>
                  </span>
                </Button>
              </TooltipTrigger>
              {sync.checked ? <TooltipContent>{sync.checked}</TooltipContent> : null}
            </Tooltip>
          </div>
        ) : null}
      </div>
    </div>
  )
}
