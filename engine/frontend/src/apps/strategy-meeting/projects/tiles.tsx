/**
 * Key projects' tiles beside Now (PLAN-V38 choice 15), in the prototype's order, on the kit's row
 * of faint glass (`TileRow`). The monthly check (Part 6) is a fourth; without one the row has
 * three, with no gap.
 *
 * - **This quarter, BD and CR:** the total (it rolls, `RollingMoney`), then "9 projects" and the
 *   change since the last meeting ("+A$2.62M since 9 Dec"). Projects with no value are counted out
 *   loud, as they add nothing to the total. Part 6 adds the likely range and its "Why?" at the
 *   tile's foot (`likely.tsx`), only while there is one.
 * - **Changed since the last meeting:** "6 projects", the server's line ("2 new, 2 values up and 2
 *   dates moved."), and "Show only these", which then says "Show all projects". Before the first
 *   meeting: "No meeting yet", and no button.
 * - **The monthly check** (T6-3): what is still to do ("2 to add, 1 to drop", or "All done"), when
 *   it checked, and "Review", which opens "Keep the list right" (`list-check.tsx`). Only for the
 *   Run tick, a Viewer's too, and only once a check is saved: the server sends it then.
 */
import type { StrategyListCheckTile } from '@/api/hooks/strategy-check'
import type { StrategyProjects } from '@/api/hooks/strategy-projects'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { centsToDecimal } from '@/lib/money'
import { ICONS, QuickTile, RollingMoney } from '../kit'
import { projectsWords } from '../kit/words'
import { CHECK_TITLE, checkTileLine, REVIEW } from './check-words'
import { LikelyRange } from './likely'
import {
  CHANGES_AFTER_FIRST,
  changedTitle,
  NO_CHANGES,
  NO_MEETING_FIGURE,
  QUARTER_TITLE,
  quarterChangeWords,
  quarterLine,
  SHOW_ALL_PROJECTS,
  SHOW_ONLY_THESE,
} from './words'

export interface QuarterTileProps {
  list: StrategyProjects
  /** Opens a project's panel: the likely range's projects most at risk. */
  onOpenProject?: (projectId: string) => void
}

export function QuarterTile({ list, onOpenProject }: QuarterTileProps) {
  const quarter = list.this_quarter
  const since = list.changes?.since_on ?? null
  const change = quarter.change_cents
  return (
    <QuickTile
      name="this-quarter"
      title={QUARTER_TITLE}
      figure={<RollingMoney value={centsToDecimal(quarter.total_cents)} />}
      line={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{quarterLine(quarter.count, quarter.no_value)}</span>
          {change !== null && since ? (
            // On a phone's half-width tile it takes two lines rather than run past the tile.
            <Badge
              variant="outline"
              className="h-auto min-h-6 max-w-full py-0.5 text-left whitespace-normal tabular-nums"
            >
              <ICONS.changed aria-hidden="true" />
              {quarterChangeWords(centsToDecimal(change), change === 0, since, list.today)}
            </Badge>
          ) : null}
        </span>
      }
    >
      <LikelyRange total={list.realistic_total} onOpenProject={onOpenProject} />
    </QuickTile>
  )
}

export interface CheckTileProps {
  check: StrategyListCheckTile
  today: string
  onReview: () => void
  /** The pointer or the focus is on Review: the pop-up's code and its check can start to load. */
  onReviewNear?: () => void
}

export function CheckTile({ check, today, onReview, onReviewNear }: CheckTileProps) {
  return (
    <QuickTile
      name="list-check"
      title={CHECK_TITLE}
      figure={check.words}
      line={checkTileLine(check.checked_on, today)}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          data-slot="list-check-button"
          onClick={onReview}
          onPointerEnter={onReviewNear}
          onFocus={onReviewNear}
        >
          {REVIEW}
        </Button>
      }
    />
  )
}

export interface ChangedTileProps {
  list: StrategyProjects
  /** "Show only these" is on. */
  on: boolean
  onToggle: () => void
}

export function ChangedTile({ list, on, onToggle }: ChangedTileProps) {
  const changes = list.changes
  if (!changes) {
    return (
      <QuickTile
        name="changed"
        title={changedTitle(null, list.today)}
        figure={NO_MEETING_FIGURE}
        line={CHANGES_AFTER_FIRST}
      />
    )
  }
  return (
    <QuickTile
      name="changed"
      title={changedTitle(changes.since_on, list.today)}
      figure={changes.projects > 0 ? projectsWords(changes.projects) : NO_CHANGES}
      line={changes.words}
      action={
        changes.projects > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            // Its words say what a press does, so it carries no pressed state too (WAI-ARIA).
            data-on={on || undefined}
            onClick={onToggle}
          >
            {on ? SHOW_ALL_PROJECTS : SHOW_ONLY_THESE}
          </Button>
        ) : null
      }
    />
  )
}
