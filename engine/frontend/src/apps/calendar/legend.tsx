/**
 * The one line under a grid of the Calendar look: what each mark on it means, each said once, or
 * that there is nothing on these days; and the keys for the events. Its height is the same either
 * way, so nothing on the page moves. A client meeting's step is named only: its own card says what
 * it means, and the line stays one line.
 */
import { Kbd } from '@/components/ui/kbd'
import { eventsOn, type WeekLayout } from './layout'
import { MARKS, marksShown } from './marks'
import { STEPS } from './steps'
import { ENTER_HINT, MOVE_KEYS_HINT } from './view-words'

export function UnderTheGrid({
  layout,
  pending,
  empty,
}: {
  layout: WeekLayout
  pending: boolean
  /** What to say when nothing is on these days. */
  empty: string
}) {
  const events = eventsOn(layout)
  const marks = marksShown(events)
  const named = marks.some((id) => id in STEPS)
  return (
    <div className="@container shrink-0">
      <div className="flex min-h-6 flex-wrap items-center gap-x-5 gap-y-1 text-caption text-muted-foreground">
        {!pending && events.length === 0 ? (
          <p className="font-serif text-ui text-foreground">{empty}</p>
        ) : null}
        {marks.map((id) => {
          const { icon: Icon, label, words } = MARKS[id]
          return (
            <span key={id} data-mark={id} className="inline-flex items-center gap-1.5">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span>
                <span className="font-semibold text-foreground">{label}</span>
                {/* What each mark means, where the row has the room for it on one line. */}
                <span className={named ? 'sr-only' : '@max-5xl:sr-only'}>: {words}</span>
              </span>
            </span>
          )
        })}
        <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap touch:hidden">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
          <span>{MOVE_KEYS_HINT}</span>
          <Kbd className="ml-2">Enter</Kbd>
          <span>{ENTER_HINT}</span>
        </span>
      </div>
    </div>
  )
}
