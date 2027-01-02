/**
 * The Board look (PLAN-V41 T2-4, choices 12, 14 and 15): what each client meeting needs next, in
 * three lists: To prepare, Ready and Needs follow-up. It loads the first time it is opened, ahead
 * of the press where it can (`warm-looks.ts`).
 *
 * - **Cards move by themselves.** The server says each meeting's step, and a list is a step
 *   (`board-lists.ts`). When a pre-read gets ready, a follow-up is sent, or a meeting is moved or
 *   called off, the next answer has its card in the right list: it fades out of one and shows in
 *   the other. Nobody drags anything.
 * - **A message says what happened.** "Northwind is ready." is said here, for my own meetings. The
 *   panels that send a follow-up or call a meeting off say their own.
 * - **"Needs follow-up" is always the last 7 days,** whatever days are on the screen, so Monday has
 *   Friday's. Under it: "3 done this week."
 * - **8 cards a list,** then "Show all".
 * - **J, K and Enter** go through the cards, list by list. The focus follows a card that moves
 *   (`focus-after.ts`).
 * - **On a phone** one list shows at a time, with a switch that has the counts. Which one is in the
 *   address (`?list=`), as whose meetings are.
 * - **Other days** dim the first two lists until theirs come. Other people show the shape of the
 *   cards, never somebody else's.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { MeetingRange, MeetingRangeItem } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import { ShowAll } from '@/apps/companies/show-all'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { ListExit, ListExitItem, Segmented } from '@/components/motion'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { aiWorkToast } from '@/shell/ai-work-toast'
import { meetingFrom } from './address'
import { BoardCard } from './board-card'
import {
  BOARD_LISTS,
  boardRows,
  CARDS_SHOWN,
  gotReady,
  listFrom,
  stepsOf,
  withList,
  type BoardList,
  type BoardRows,
  type Steps,
} from './board-lists'
import { ClientLines } from './client-lines'
import { emptyBoardList, emptyList, type ClientListProps } from './client-list'
import { listWhen } from './event-words'
import { useFocusAfter } from './focus-after'
import { KeysHint } from './keys-hint'
import { useEventKeys } from './page-keys'
import { useAddress } from './use-address'
import type { Period } from './view'
import {
  BOARD_LIST_LABEL,
  doneThisWeek,
  LOADING_MEETINGS,
  meetingCount,
  meetingName,
  MEETINGS_FAILED,
  MOVE_MEETINGS_HINT,
  nowReady,
  STEP_WORDS,
} from './view-words'

/** Three lists side by side, or one under the other where a laptop's window is this narrow. */
const GRID = 'grid items-start gap-4 @min-[38rem]:grid-cols-3'

/** What the lists show, with the days and the people it is of. */
interface Shown {
  who: MeetingWho
  period: Period
  range: MeetingRange
  rows: BoardRows
}

/** A list's name and how many it has. On a phone the switch over it says both. */
function ListHeading({
  id,
  list,
  count,
  hidden,
}: {
  id: string
  list: BoardList
  count: number
  hidden: boolean
}) {
  return (
    <h3
      id={id}
      tabIndex={-1}
      className={
        hidden
          ? 'sr-only'
          : 'flex items-baseline gap-2 self-start rounded-sm text-ui font-semibold text-foreground'
      }
    >
      {STEP_WORDS[list]}
      <span aria-hidden="true" className="font-normal text-muted-foreground tabular-nums">
        {count}
      </span>
      <span className="sr-only">{`, ${meetingCount(count)}`}</span>
    </h3>
  )
}

function CardList({
  list,
  shown: { who, period, range, rows },
  zone,
  headingId,
  onPhone,
  loading,
}: {
  list: BoardList
  shown: Shown
  zone: string
  headingId: string
  onPhone: boolean
  /** These are another day's or week's: this one's are on their way. */
  loading: boolean
}) {
  const listId = useId()
  const [all, setAll] = useState(false)
  const items = rows[list]
  return (
    // No name of its own: three landmarks would be three stops too many.
    <section data-slot="board-list" data-list={list} className="flex min-w-0 flex-col gap-2">
      <ListHeading id={headingId} list={list} count={items.length} hidden={onPhone} />
      {items.length === 0 ? (
        <EmptyState
          title={emptyBoardList(range, period, list)}
          headingLevel={4}
          className={cn('p-3.5 transition-opacity', loading && 'opacity-60')}
        />
      ) : null}
      <ListExit
        // Other days, or "Show less", are another list. Only a card whose step changed fades out.
        key={`${who} ${period.span} ${period.first} ${String(all)}`}
        id={listId}
        aria-labelledby={headingId}
        aria-busy={loading || undefined}
        className={cn(
          'flex flex-col gap-2 transition-opacity empty:hidden',
          loading && 'opacity-60',
        )}
      >
        {(all ? items : items.slice(0, CARDS_SHOWN)).map((item) => (
          <ListExitItem key={item.key} data-row-id={item.key} data-row-list={list}>
            <BoardCard
              item={item}
              when={listWhen(item.starts_at, period, zone)}
              withWhose={who !== 'mine'}
            />
          </ListExitItem>
        ))}
      </ListExit>
      {items.length > CARDS_SHOWN ? (
        <ShowAll
          open={all}
          onChange={setAll}
          controls={listId}
          what={meetingCount(items.length)}
          shown={CARDS_SHOWN}
          focusIn="[data-calendar-event]"
        />
      ) : null}
      {list === 'needs_follow_up' && range.done_this_week > 0 ? (
        <p className="text-caption text-muted-foreground">{doneThisWeek(range.done_this_week)}</p>
      ) : null}
    </section>
  )
}

/** The lists' own shape, while the first answer is on its way. */
function BoardPending({ lists }: { lists: readonly BoardList[] }) {
  return (
    <Pending label={LOADING_MEETINGS}>
      <div className={GRID}>
        {lists.map((list) => (
          <div key={list} className="flex flex-col gap-2">
            <Skeleton className="h-5 w-28 max-sm:hidden" />
            {[1, 2].map((card) => (
              <div key={card} className="flex flex-col gap-1 rounded-lg border bg-card p-3.5">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="mt-1.5 h-8 w-28 touch:h-11" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Pending>
  )
}

/**
 * Says it when one of my meetings goes from "To prepare" to "Ready" while Board is open. The top
 * bar's notice about the same pre-read takes this one's place, or this one takes its.
 */
function useReadyMessage(items: readonly MeetingRangeItem[] | undefined, open: string | null) {
  const before = useRef<Steps>(new Map())
  useEffect(() => {
    if (items === undefined) return
    for (const item of gotReady(before.current, items)) {
      // Its own panel is open, and says so itself.
      if (item.key === open) continue
      toast.success(nowReady(meetingName(item)), { id: aiWorkToast(item.pre_read?.id ?? item.key) })
    }
    before.current = stepsOf(items)
  }, [items, open])
}

export default function BoardLook({
  period,
  zone,
  who,
  range,
  failed,
  whose,
  book,
  lastFocus,
}: ClientListProps) {
  const ids = useId()
  const onPhone = useMediaQuery(PHONE)
  const [params, change] = useAddress()
  const picked = listFrom(params)

  const now: Shown | null =
    range === undefined ? null : { who, period, range, rows: boardRows(range, period, zone) }
  // The last lists of the same people stay, dimmed, while other days are on their way.
  const [kept, setKept] = useState<{ who: MeetingWho; period: Period; range: MeetingRange } | null>(
    null,
  )
  if (
    range !== undefined &&
    (kept?.range !== range ||
      kept.period.first !== period.first ||
      kept.period.span !== period.span)
  ) {
    setKept({ who, period, range })
  }
  const shown =
    now ?? (kept?.who === who ? { ...kept, rows: boardRows(kept.range, kept.period, zone) } : null)

  useReadyMessage(range?.items, meetingFrom(params)?.key ?? null)
  const headingId = (list: string): string => `${ids}-${list}`
  const { box, onFocus, onBlur } = useEventKeys()
  useFocusAfter({
    lastRef: lastFocus,
    box,
    heading: (list) => document.getElementById(headingId(list)),
  })

  const lists = onPhone ? [picked] : BOARD_LISTS
  // Nobody knows what is in them, and the server says why: one answer, not three empty lists.
  const why = now !== null && BOARD_LISTS.every((list) => now.rows[list].length === 0)
  const none = why && now.range.sentence?.trim() ? emptyList(now.range, period) : null
  return (
    <div data-slot="board-view" className="@container flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {whose}
        <KeysHint move={MOVE_MEETINGS_HINT} className="ml-auto @max-[46rem]:hidden" />
      </div>
      <ClientLines range={range} period={period} said={none !== null} />
      {failed ? (
        <ErrorState error={failed.error} context={MEETINGS_FAILED} onRetry={failed.again} />
      ) : none !== null ? (
        <EmptyState
          title={none.title}
          description={none.why ?? undefined}
          headingLevel={3}
          action={none.book && book ? book : undefined}
        />
      ) : (
        <>
          {onPhone ? (
            <Segmented
              aria-label={BOARD_LIST_LABEL}
              options={BOARD_LISTS.map((list) => ({
                value: list,
                label:
                  shown === null
                    ? STEP_WORDS[list]
                    : `${STEP_WORDS[list]} ${String(shown.rows[list].length)}`,
              }))}
              className="flex w-full *:flex-auto *:px-2"
              value={picked}
              onChange={(list) => {
                change((current) => withList(current, list), {
                  replace: true,
                  preventScrollReset: true,
                })
              }}
            />
          ) : null}
          {shown === null ? (
            <BoardPending lists={lists} />
          ) : (
            <div ref={box} onFocus={onFocus} onBlur={onBlur} className={GRID}>
              {lists.map((list) => (
                <CardList
                  key={list}
                  list={list}
                  shown={shown}
                  zone={zone}
                  headingId={headingId(list)}
                  onPhone={onPhone}
                  // The last 7 days are the same ones on any days.
                  loading={now === null && list !== 'needs_follow_up'}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
