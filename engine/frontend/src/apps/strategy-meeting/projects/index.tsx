/**
 * Key projects (`/strategy-meeting`, PLAN-V38 Part 2), the tab's first page: "What's on the list,
 * and what needs talking about?". For now (T1-1) it has its title, its question and the Now tile
 * (choice 15). Part 2 fills this folder: the tiles beside Now, the list in its five sections,
 * "Talk about these first", the panel and the Excel export.
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { TileRow } from '../kit'
import {
  KEY_PROJECTS,
  KEY_PROJECTS_QUESTION,
  STRATEGY_MEETING,
  STRATEGY_TICKS,
  TAB_ICONS,
} from '../names'
import { NowTile } from './now-tile'

function KeyProjects() {
  return (
    <>
      <PageHeader
        icon={TAB_ICONS.keyProjects}
        title={KEY_PROJECTS}
        description={KEY_PROJECTS_QUESTION}
      />
      {/* One tile until Part 2 adds the others: a tile's width, not the page's. */}
      <TileRow className="max-w-sm">
        <NowTile />
      </TileRow>
      <EmptyState
        title="This page is still being built."
        description="The key projects will show here in their sections, each with its value, its date and its status, and what to talk about first."
      />
    </>
  )
}

export default function KeyProjectsPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <KeyProjects />
    </FeatureGuard>
  )
}
