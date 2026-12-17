/**
 * Status updates (`/strategy-meeting/updates`, PLAN-V38 Part 3): "What must I do before the
 * meeting, and is the team ready?". For now (T1-1) it has its title, its question and the tile of
 * who is ready (the prototype's first tile). Part 3 fills this folder: my updates with their
 * drafts, the team's progress with Remind, and the save bar.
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
import {
  STATUS_UPDATES,
  STATUS_UPDATES_QUESTION,
  STRATEGY_MEETING,
  STRATEGY_TICKS,
  TAB_ICONS,
} from '../names'
import { LOADING_NOW, NOW_FAILED, readiness } from '../now-words'

/** How many key projects are ready for the next meeting, and what ready means. */
function ReadyTile() {
  const now = useStrategyNow()
  if (now.error) return <ErrorState error={now.error} context={NOW_FAILED} />
  if (!now.data) {
    return (
      <Pending label={LOADING_NOW}>
        <SkeletonCard lines={2} />
      </Pending>
    )
  }
  const words = readiness(now.data)
  return <QuickTile name="ready" title={words.title} figure={words.figure} line={words.line} />
}

function StatusUpdates() {
  return (
    <>
      <PageHeader
        icon={TAB_ICONS.statusUpdates}
        title={STATUS_UPDATES}
        description={STATUS_UPDATES_QUESTION}
      />
      {/* One tile until Part 3 adds the others: a tile's width, not the page's. */}
      <TileRow className="max-w-sm">
        <ReadyTile />
      </TileRow>
      <EmptyState
        title="This page is still being built."
        description="Your key projects will show here with a draft of each update to check, and the team's progress before the meeting."
      />
    </>
  )
}

export default function StatusUpdatesPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <StatusUpdates />
    </FeatureGuard>
  )
}
