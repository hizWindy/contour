/**
 * Actions (`/strategy-meeting/actions`, PLAN-V38 Part 5): "Who does what, and by when?". For now
 * (T1-1) it has its title, its question and the tile of my actions due this week. Part 5 fills
 * this folder: late, due this week and done, with "Looks done" and "Replaced".
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonCard } from '@/components/skeletons'
import { QuickTile, TileRow } from '../kit'
import { ACTIONS, ACTIONS_QUESTION, STRATEGY_MEETING, STRATEGY_TICKS, TAB_ICONS } from '../names'
import { LOADING_NOW, NOW_FAILED, yoursThisWeek } from '../now-words'

/** My open actions due this week, and when the next meeting is. */
function YoursTile() {
  const now = useStrategyNow()
  if (now.error) return <ErrorState error={now.error} context={NOW_FAILED} />
  if (!now.data) {
    return (
      <Pending label={LOADING_NOW}>
        <SkeletonCard lines={2} />
      </Pending>
    )
  }
  const words = yoursThisWeek(now.data)
  return <QuickTile name="yours" title={words.title} figure={words.figure} line={words.line} />
}

function Actions() {
  return (
    <>
      <PageHeader icon={TAB_ICONS.actions} title={ACTIONS} description={ACTIONS_QUESTION} />
      {/* One tile until Part 5 adds the others: a tile's width, not the page's. */}
      <TileRow className="max-w-sm">
        <YoursTile />
      </TileRow>
      <EmptyState
        title="This page is still being built."
        description="Every action agreed in a meeting will show here, late, due this week and done, each with its owner and its date."
      />
    </>
  )
}

export default function ActionsPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <Actions />
    </FeatureGuard>
  )
}
