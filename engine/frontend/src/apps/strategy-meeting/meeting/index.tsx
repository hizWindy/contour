/**
 * The meeting screen (`/strategy-meeting/meeting`, PLAN-V38 choices 23 and 24): outside the app
 * frame, in `router.tsx`, so the list fills a shared screen. It is the Run tick's (choice 2):
 * anyone else, a Join tick's holder too, is told "You don't have access to Strategy meeting.".
 *
 * For now (T1-1) it is the kit's frame with no meeting open: the next meeting's day in its title,
 * the way back to Key projects, and what will fill it. Part 4 fills this folder: Start meeting
 * opens it on the first project, with the agenda, "So far", Talk and End meeting.
 */
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCan } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { melbourneDate } from '@/lib/format'
import { ICONS, MeetingFrame } from '../kit'
import { dayWords } from '../kit/words'
import { RUN_TICK, STRATEGY_MEETING, STRATEGY_MEETING_PATH } from '../names'
import {
  AGENDA_LATER,
  NO_MEETING_NEXT,
  NO_MEETING_OPEN,
  NOTHING_DISCUSSED,
  SO_FAR_LATER,
} from './words'

function MeetingScreen() {
  const now = useStrategyNow()
  // "Strategy meeting · Tue 22 Dec", the day the week is heading to; the name alone until it comes.
  const title = now.data
    ? `${STRATEGY_MEETING} · ${dayWords(now.data.meeting_on, melbourneDate())}`
    : STRATEGY_MEETING
  return (
    <MeetingFrame
      title={title}
      backHref={STRATEGY_MEETING_PATH}
      progress={NOTHING_DISCUSSED}
      agenda={<p className="text-ui text-muted-foreground">{AGENDA_LATER}</p>}
      soFar={<p className="text-ui text-muted-foreground">{SO_FAR_LATER}</p>}
    >
      <EmptyState icon={ICONS.startMeeting} title={NO_MEETING_OPEN} description={NO_MEETING_NEXT} />
    </MeetingFrame>
  )
}

export default function MeetingPage() {
  // Outside the app frame, the refusal keeps a page's margin; the screen itself reaches the edges.
  const refused = !useCan(RUN_TICK)
  return (
    <div className={refused ? 'p-4 sm:p-6' : undefined}>
      <FeatureGuard feature={RUN_TICK} page={STRATEGY_MEETING}>
        <MeetingScreen />
      </FeatureGuard>
    </div>
  )
}
