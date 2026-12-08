/**
 * The run page's goal (PLAN-V16 T3-3): "12 of 20" good leads found, as the biggest number on the
 * card with a bar, and how the run ended against it; and where its leads came from (the web, the
 * two property tools, and Core Signal when it found any). The Progress panel (PLAN-V36 T3-4) puts
 * each step of the run in order, with why companies were set aside or left out.
 */
import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useId } from 'react'
import type { Run, RunCounts } from '@/api/types'
import { Progress } from '@/components/ui/progress'
import type { FeedItem } from '@/hooks/run-events'
import { formatNumber } from '@/lib/format'
import { FunnelLine } from './details'
import { skipReasons, type SkipReason } from './details-data'
import { leadSources, type GoalProgress } from './goal-data'

export function GoalBlock({ progress }: { progress: GoalProgress }) {
  const { state, goal, found, share, why } = progress
  const words = `${formatNumber(found)} of ${formatNumber(goal)}`
  return (
    // A line under it keeps its bar apart from the companies bar that follows.
    <div data-slot="run-goal" className="flex flex-col gap-2 border-b pb-4">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-title font-semibold tabular-nums">{words}</span>
        <span className="text-ui text-muted-foreground">good leads found</span>
      </p>
      <Progress
        value={share}
        aria-label="Good leads found"
        aria-valuetext={`${words} good leads found`}
      />
      {state === 'met' ? (
        <p className="flex items-start gap-2 text-ui text-pass-ink">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          It met its goal.
        </p>
      ) : null}
      {state === 'short' && why ? (
        <p className="flex items-start gap-2 text-ui text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {why}
        </p>
      ) : null}
    </div>
  )
}

/**
 * "Where the leads came from: The web 9, Property Daily 2, Arealytics 1", and "Core Signal 3" when
 * it found any (PLAN-V30 T2-2). Nothing with none.
 */
export function LeadSourcesLine({ run }: { run: Run }) {
  const sources = leadSources(run)
  if (sources.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1">
      <p id="run-lead-sources" className="text-caption text-muted-foreground">
        Where the leads came from
      </p>
      <ul aria-labelledby="run-lead-sources" className="flex flex-wrap gap-x-4 gap-y-1 text-ui">
        {sources.map((source) => (
          <li key={source.id}>
            {source.label}{' '}
            <span className="font-semibold tabular-nums">{formatNumber(source.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReasonList({
  title,
  about,
  reasons,
  empty,
}: {
  title: string
  about: string
  reasons: readonly SkipReason[]
  empty: string
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-ui font-semibold">
        {title}
      </h3>
      <p className="text-caption text-muted-foreground">{about}</p>
      {reasons.length > 0 ? (
        <ul className="flex flex-col gap-1 text-ui">
          {reasons.map((item) => (
            <li key={item.reason} className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 break-words">
                {item.reason.charAt(0).toUpperCase() + item.reason.slice(1)}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {formatNumber(item.count)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ui text-muted-foreground">{empty}</p>
      )}
    </section>
  )
}

/**
 * The Progress panel: the run's steps in one line ("9 searches of 9, 75 finds, 60 companies after
 * merging, 42 chosen to research"), the finds that search set aside, the companies left out and
 * why, from the log, and where the leads came from.
 */
export function ProgressSteps({
  counts,
  feed,
  run,
}: {
  counts: RunCounts
  feed: readonly FeedItem[]
  run: Run
}) {
  const id = useId()
  const { setAside, leftOut } = skipReasons(feed, counts.left_out)
  return (
    <>
      <section aria-labelledby={id} className="flex flex-col gap-2">
        <h3 id={id} className="text-ui font-semibold">
          Steps
        </h3>
        <FunnelLine counts={counts} empty="Nothing searched or chosen yet." />
      </section>
      {setAside.length > 0 ? (
        <ReasonList
          title="Set aside while searching"
          about="Finds it couldn't use as a company, so they aren't in Found."
          reasons={setAside}
          empty=""
        />
      ) : null}
      <ReasonList
        title="Left out"
        about="Companies it found and didn't research, and why."
        reasons={leftOut}
        empty="None so far."
      />
      <LeadSourcesLine run={run} />
    </>
  )
}
