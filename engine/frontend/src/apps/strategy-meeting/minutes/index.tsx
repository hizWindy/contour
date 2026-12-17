/**
 * Minutes (`/strategy-meeting/minutes`, PLAN-V38 Part 4): "What happened, and is it sent?". For
 * now (T1-1) it has its title and its question. Part 4 fills this folder: the four tiles, the
 * latest meeting and the earlier ones, what goes out, and the one button that sends it.
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { MINUTES, MINUTES_QUESTION, STRATEGY_MEETING, STRATEGY_TICKS, TAB_ICONS } from '../names'

function Minutes() {
  return (
    <>
      <PageHeader icon={TAB_ICONS.minutes} title={MINUTES} description={MINUTES_QUESTION} />
      <EmptyState
        title="This page is still being built."
        description="Each meeting's minutes will show here: who came, what changed and what was agreed, ready to check and send."
      />
    </>
  )
}

export default function MinutesPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <Minutes />
    </FeatureGuard>
  )
}
