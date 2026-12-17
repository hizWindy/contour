/**
 * Actions' four tiles (PLAN-V38 choice 29), on the kit's `TileRow` (faint glass, choice 30), for
 * the view on screen: Late, Due this week, Looks done and Done on time. The server writes each
 * tile's line and button, so they always agree with the rows and the morning job.
 *
 * - **Late:** how many are past their day, and "Close both" (or "Close it", "Close all 3") for
 *   the late ones a newer action replaces, that I may close.
 * - **Due this week:** how many are open from today to Sunday, and how many are due tomorrow.
 * - **Looks done** (AI task 5): how many AI found proof for, and "Mark 2 done". With AI task 5
 *   off, there is no tile and no gap: the row has three.
 * - **Done on time:** "26 of 32" since the first meeting, and "5 of 7" from the last one.
 *
 * A tile's button never changes anything by itself: it asks the page to confirm first (a person
 * always confirms a button that changes several at once). A Viewer gets no button.
 */
import { Button } from '@/components/ui/button'
import { QuickTile, TileRow } from '../kit'
import type { ActionTiles } from './queries'
import {
  DONE_ON_TIME,
  DUE_THIS_WEEK,
  LATE,
  LOOKS_DONE,
  NONE_DUE_YET,
  NOTHING_LATE,
  onTimeWords,
  openWords,
} from './words'

/** What a tile's button asks for: the change, the actions and its own words. */
export interface ManyAsk {
  change: 'done' | 'close'
  ids: readonly string[]
  /** The button's words, which the confirm's own button says too: "Close both". */
  label: string
}

export function ActionTileRow({
  tiles,
  readOnly,
  onAsk,
}: {
  tiles: ActionTiles
  /** A Viewer: no buttons. */
  readOnly: boolean
  onAsk: (ask: ManyAsk) => void
}) {
  const { late, due_this_week: week, looks_done: looks, done_on_time: onTime } = tiles
  const closeLabel = late.button
  const markLabel = looks.button
  return (
    <TileRow>
      <QuickTile
        name="late"
        title={LATE}
        figure={late.count > 0 ? String(late.count) : NOTHING_LATE}
        line={late.words}
        action={
          !readOnly && closeLabel && late.close_ids.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onAsk({ change: 'close', ids: late.close_ids, label: closeLabel })
              }}
            >
              {closeLabel}
            </Button>
          ) : null
        }
      />
      <QuickTile
        name="week"
        title={DUE_THIS_WEEK}
        figure={openWords(week.count)}
        line={week.words}
      />
      {looks.ai_on ? (
        <QuickTile
          name="looks-done"
          title={LOOKS_DONE}
          figure={looks.count_words}
          line={looks.words}
          action={
            !readOnly && markLabel && looks.mark_ids.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onAsk({ change: 'done', ids: looks.mark_ids, label: markLabel })
                }}
              >
                {markLabel}
              </Button>
            ) : null
          }
        />
      ) : null}
      <QuickTile
        name="on-time"
        title={DONE_ON_TIME}
        figure={
          onTime.since_first.of > 0
            ? onTimeWords(onTime.since_first.on_time, onTime.since_first.of)
            : NONE_DUE_YET
        }
        line={onTime.words}
      />
    </TileRow>
  )
}
