/**
 * The Strategy meeting's own entries in Ctrl+K (PLAN-V38 choice 41), after its pages:
 *
 * - **Open Key projects,** for anyone with either tick, a Viewer too: the words Home's card has.
 * - **Start meeting,** for the Run tick and not a Viewer, as Key projects' own button: only while
 *   the list has a project, or a meeting is on. It opens the meeting screen with
 *   `START_MEETING_STATE`, which starts the meeting, or opens the one already on.
 *
 * Whether the list has a project comes from the free read Home's card and the menu's count share
 * (`GET /strategy-meeting/now`): nothing here asks AI or HubSpot. Loaded late, with the menu
 * (`module.tsx`).
 */
import { useNavigate } from 'react-router'
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCanWrite } from '@/auth/can'
import { CommandItem } from '@/components/ui/command'
import type { CommandsProps } from '@/shell/nav'
import { ICONS } from './kit/icons'
import { START_MEETING } from './meeting/words'
import {
  KEY_PROJECTS_KEYWORDS,
  MEETING_PATH,
  OPEN_KEY_PROJECTS,
  RUN_TICK,
  STRATEGY_MEETING_PATH,
} from './names'
import { START_MEETING_STATE } from './start-meeting'

const START_KEYWORDS = ['strategy meeting', 'begin the meeting', 'run the meeting', 'chair']

export default function StrategyMeetingCommands({ go, run }: CommandsProps) {
  const navigate = useNavigate()
  const canRun = useCanWrite(RUN_TICK)
  const now = useStrategyNow(canRun).data
  const canStart = canRun && now !== undefined && (now.meeting_open || now.projects > 0)
  return (
    <>
      <CommandItem
        value={OPEN_KEY_PROJECTS}
        keywords={KEY_PROJECTS_KEYWORDS}
        onSelect={() => {
          go(STRATEGY_MEETING_PATH)
        }}
      >
        <ICONS.keyProjects aria-hidden="true" />
        {OPEN_KEY_PROJECTS}
      </CommandItem>
      {canStart ? (
        <CommandItem
          value={START_MEETING}
          keywords={START_KEYWORDS}
          onSelect={() => {
            run(() => {
              void navigate(MEETING_PATH, { state: START_MEETING_STATE })
            })
          }}
        >
          <ICONS.startMeeting aria-hidden="true" />
          {START_MEETING}
        </CommandItem>
      ) : null}
    </>
  )
}
