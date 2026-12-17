/**
 * The Now tile on Key projects (PLAN-V38 choice 15): what is live in the meeting's week for the
 * person looking, from `GET /strategy-meeting/now` (the words are `now-words.ts`'s, as Home's
 * card says them). It has the row's quiet accent edge (`now`). This quarter and Changed sit beside
 * it (`tiles.tsx`). On the day, the Run tick gets "Start meeting": the same way into the meeting
 * screen as the header's button (`START_MEETING_STATE`), which starts the meeting or opens the one
 * already open.
 *
 * While it loads it keeps a tile's room, still and grey only after 200ms. A failed read says so
 * in the app's words, with Try again.
 */
import { Link } from 'react-router'
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCanWrite } from '@/auth/can'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonCard } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { ICONS, QuickTile } from '../kit'
import { MEETING_PATH, STRATEGY_TICKS } from '../names'
import { LOADING_NOW, NOW_FAILED, nowWords } from '../now-words'
import { START_MEETING_STATE } from '../start-meeting'
import { START_MEETING } from './words'

export function NowTile() {
  const now = useStrategyNow()
  const canWrite = useCanWrite(...STRATEGY_TICKS)
  if (now.error) return <ErrorState error={now.error} context={NOW_FAILED} />
  if (!now.data) {
    return (
      <Pending label={LOADING_NOW}>
        <SkeletonCard lines={2} />
      </Pending>
    )
  }
  const words = nowWords(now.data, { canWrite })
  const start = now.data.phase === 'day' && now.data.can_run
  return (
    <QuickTile
      name="now"
      now
      title={words.title}
      figure={words.figure}
      line={words.line}
      action={
        start ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={MEETING_PATH} state={START_MEETING_STATE}>
              <ICONS.startMeeting aria-hidden="true" />
              {START_MEETING}
            </Link>
          </Button>
        ) : words.go ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={words.to}>{words.go}</Link>
          </Button>
        ) : null
      }
    />
  )
}
