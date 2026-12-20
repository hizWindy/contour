/**
 * Key projects' header (PLAN-V38 choice 18, PLAN-V40 choice 40). Its buttons, in order: Sync with
 * HubSpot, Export to Excel, the Meeting settings icon button and Start meeting, the page's one Navy
 * button. They wrap on a phone. How fresh the list is ("Up to date: today, 6:00 am", from the last
 * HubSpot copy) sits under the page's subtitle (`UpToDate`), to leave the buttons their room.
 *
 * - **Sync with HubSpot** is Companies' own (`apps/companies/hubspot-sync.tsx`), not a second one:
 *   it shows to whoever may sync (the Companies tick, not a Viewer), runs in the background, and
 *   reads the list again when it is done.
 * - **Export to Excel** (`export.tsx`) is right after it, for either tick, a Viewer's too, once the
 *   list has a project.
 * - **Meeting settings and Start meeting** are the Run tick's, never a Viewer's. Meeting settings
 *   stands alone as an icon, with its name as a tooltip and for a screen reader (choice 35).
 * - **Start meeting** is a link to the meeting screen that starts the meeting, or opens the one
 *   already open (`START_MEETING_STATE`). An empty list has none: the first step is Set up.
 * - **HubSpot down:** the line keeps saying when the copy is from, with an Ochre mark, never
 *   colour alone; the page says the rest under the header.
 */
import { TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import type { StrategyProjects } from '@/api/hooks/strategy-projects'
import { HubSpotSync } from '@/apps/companies/hubspot-sync'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ICONS } from '../kit'
import { MEETING_PATH } from '../names'
import { START_MEETING_STATE } from '../start-meeting'
import { ExportButton } from './export'
import { MEETING_SETTINGS, START_MEETING, upToDateWords } from './words'

/** What a finished sync reads again: the whole tab. */
const AFTER_SYNC = [strategyKeys.all] as const

/** "Up to date: today, 6:00 am", under the page's subtitle. `stale`: HubSpot down, the copy is old. */
export function UpToDate({ list, stale }: { list: StrategyProjects; stale: boolean }) {
  return (
    <p
      data-slot="up-to-date"
      className="flex items-center gap-1.5 text-caption text-muted-foreground tabular-nums"
    >
      {stale ? (
        <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0 text-review" />
      ) : null}
      {upToDateWords(list.copied_at, list.today)}
    </p>
  )
}

export interface HeaderActionsProps {
  list: StrategyProjects | undefined
  /** The Run tick, not a Viewer. */
  canRun: boolean
  onSettings: () => void
  /** The pointer or the focus is on Meeting settings: its code can start to load. */
  onSettingsNear?: () => void
}

export function HeaderActions({ list, canRun, onSettings, onSettingsNear }: HeaderActionsProps) {
  return (
    <>
      <HubSpotSync quiet size="default" refresh={AFTER_SYNC} />
      {/* An empty list has nothing to export: the first step is Set up. */}
      {list && list.count > 0 ? <ExportButton today={list.today} /> : null}
      {canRun ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={MEETING_SETTINGS}
              data-slot="meeting-settings-button"
              onClick={onSettings}
              onPointerEnter={onSettingsNear}
              onFocus={onSettingsNear}
            >
              <ICONS.meetingSettings aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{MEETING_SETTINGS}</TooltipContent>
        </Tooltip>
      ) : null}
      {canRun && list && list.count > 0 ? (
        <Button asChild>
          <Link to={MEETING_PATH} state={START_MEETING_STATE}>
            <ICONS.startMeeting aria-hidden="true" />
            {START_MEETING}
          </Link>
        </Button>
      ) : null}
    </>
  )
}
