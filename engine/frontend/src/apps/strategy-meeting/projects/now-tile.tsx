/**
 * The Now tile on Key projects (PLAN-V38 choice 15): what is live in the meeting's week for the
 * person looking, from `GET /strategy-meeting/now` (the words are `now-words.ts`'s, as Home's
 * card says them). It has the row's quiet accent edge (`now`). Part 2 puts This quarter and
 * Changed beside it, and Part 4 adds "Start meeting" on the day, for the Run tick.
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
import { QuickTile } from '../kit'
import { STRATEGY_TICKS } from '../names'
import { LOADING_NOW, NOW_FAILED, nowWords } from '../now-words'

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
  return (
    <QuickTile
      name="now"
      now
      title={words.title}
      figure={words.figure}
      line={words.line}
      action={
        words.go ? (
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <Link to={words.to}>{words.go}</Link>
          </Button>
        ) : null
      }
    />
  )
}
