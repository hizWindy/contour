/**
 * "Do this week" (PLAN-V32 choice 13): one box at the top of a deal's page, two halves side by
 * side, that stack on a phone (choice 21).
 *
 * - **Left, the action:** the rating's badge ("Off track") and the heading; one sentence, the
 *   action then its reason (Claude writes both in `this_week.text`); its plain source line; Since
 *   your last contact, when there is news; and its button, the page's one Navy button (choice
 *   18), whose kind it follows.
 * - **Right, "Where it stands":** up to 3 points from the calls (`review.tsx`). Before Claude's
 *   review is ready, the "AI is working" piece, or why no review comes.
 *
 * **Before Claude's review,** the left shows the quick review's This week (the top flag's action,
 * or the stage's first playbook step), marked "From the deal's checks. Claude's review is on its
 * way.", or "From the deal's checks." when none will come. Its kind comes from the deal's row: Call
 * now is a call, anything else a task. **A This week the server made from the checks**
 * (`from_checks`, choice 20), or a review with none, is marked "From the deal's checks", never
 * with the AI-made mark.
 */
import type { DealOut } from '@/api/types'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { StepButton } from './actions'
import { actionPlanOf, thisWeekOf, type ActionAccess, type OpenTask } from './page-data'
import { RatingMark } from './rating'
import { WhereItStands } from './review'
import { hasPending, type ReviewView } from './review-view'
import { Sourced } from './sources'
import { SinceLast } from './since'
import { QUICK_COMING, QUICK_NOTHING, QUICK_ONLY } from './words'
import { DO_THIS_WEEK } from './page-words'

export function DoThisWeek({
  deal,
  view,
  access,
  today,
  onEmail,
  onTask,
}: {
  deal: DealOut
  view: ReviewView
  access: ActionAccess
  today: string
  onEmail: (opener: HTMLElement) => void
  onTask: OpenTask
}) {
  const line = thisWeekOf(deal, view)
  // Claude's own line has its sources; a line from the checks has their mark instead.
  const claudes = line !== null && view.ready !== null && line.from_checks !== true
  const mark = claudes ? null : view.ready || !view.coming ? QUICK_ONLY : QUICK_COMING
  const hasRight = view.ready
    ? !view.body || (view.body.where_it_stands ?? []).length > 0
    : hasPending(view)
  const since = deal.since_last_contact
  return (
    <Card
      role="region"
      aria-labelledby="deal-week-title"
      data-slot="deal-week"
      className={cn('grid gap-0 py-0', hasRight && 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]')}
    >
      <div data-half="action" className="flex min-w-0 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <RatingMark rating={deal.deal.rating} />
          <h2 id="deal-week-title" className="text-section font-semibold text-balance">
            {DO_THIS_WEEK}
          </h2>
        </div>
        {line ? (
          <p className="flex max-w-prose flex-col text-body">
            {claudes ? (
              <Sourced
                id="deal-week-line"
                text={line.text}
                ids={line.sources}
                sources={view.sources}
              />
            ) : (
              <span id="deal-week-line">{line.text}</span>
            )}
          </p>
        ) : (
          <p className="text-ui text-muted-foreground">{QUICK_NOTHING}</p>
        )}
        {mark ? (
          <p data-slot="quick-mark" className="text-caption text-muted-foreground">
            {mark}
          </p>
        ) : null}
        {since ? <SinceLast since={since} today={today} /> : null}
        {line ? (
          <div className="flex flex-wrap gap-2 empty:hidden">
            <StepButton
              plan={actionPlanOf(line.kind, access)}
              step={line}
              deal={deal}
              main
              describedBy="deal-week-line"
              onEmail={onEmail}
              onTask={onTask}
            />
          </div>
        ) : null}
      </div>
      {hasRight ? (
        <div
          data-half="stands"
          className="flex min-w-0 flex-col gap-3 border-t p-4 lg:border-t-0 lg:border-l"
        >
          <WhereItStands view={view} />
        </div>
      ) : null}
    </Card>
  )
}
