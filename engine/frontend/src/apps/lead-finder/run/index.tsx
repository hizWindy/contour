/**
 * One run, live: what it is doing, what it has found, what it has cost against its cap (and where
 * the money went), the companies it researched, what it was asked to do, and the feed of events. Stop asks the run to stop (it says "Stopping." until it has). Resume continues an
 * interrupted or failed run. Nothing resumes by itself.
 *
 * Its progress opens with the shared "AI is working" piece (PLAN-V31 T2-3): "Researching new leads
 * in Perth", as the top bar names it (`runSubject`), "Waiting to start" while it is queued, that you
 * can leave, and the wait at Claude for a Research again. A run counts no steps there: its own bar
 * and feed say how far along it is. Once it is done, the piece says so while the page stays open;
 * a run that ended any other way says why in its own lines (the error, "Stopped early").
 *
 * The numbers come from the live events (`useRunEvents`). The run row (`useRun`) gives the start:
 * the kind of run, its caps and its status, and the final truth once the run has ended.
 *
 * Once it has ended, Reset run and Delete run sit in the header (PLAN-V34 T1-5), and a reset or
 * deleted run says so under it, with Restore. Its reset leads show with "Show reset leads". A reset
 * or deleted run has no Resume (the server says no too, 409 `run_not_resumable`), and Resume's
 * icon is its own, apart from Reset run's (the T1-6 check). An admin sees a deleted run's leads
 * too, marked Deleted: the ones its Restore brings back.
 */
import {
  CircleCheck,
  CircleDot,
  Clock,
  Coins,
  ListChecks,
  Play,
  Square,
  Table2,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ApiProblem } from '@/api/client'
import { refreshLeads, useCancelRun, useLeads, useResumeRun, useRun } from '@/api/hooks'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import { queryKeys } from '@/api/query'
import type { Run, RunCounts } from '@/api/types'
import { useCan, useCanWrite, useIsAdmin, useIsPlatformAdmin } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { AiWorking, aiTask, type AiWorkState } from '@/components/ai-working'
import { CostMeter } from '@/components/cost-meter'
import { PendingDetail, SkeletonLines } from '@/components/skeletons'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useRunEvents, type RunConnection } from '@/hooks/useRunEvents'
import { initialRunEventsState, type RunEventsState } from '@/hooks/run-events'
import { formatDateTime, formatNumber, pluralise, shortId } from '@/lib/format'
import { EVERY_TIER, GOOD_LEADS_LABEL, isTerminalRunStatus, RUN_MODE_LABELS } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { GoodLeadsLine } from '../good-leads'
import { goodLeads } from '../good-leads-data'
import { RunChangeButtons, RunChangeNotices } from '../reset-delete/run-page-parts'
import {
  DELETED_LEADS_HIDDEN,
  NO_PER_GOOD_FOR_TEST_SPEND,
  TEST_LEADS_HIDDEN,
} from '../reset-delete/words'
import { RunCostSplit, RunLeadsBody, RunSetupBody } from './details'
import {
  endedLine,
  lookedForLine,
  runSubject,
  runTally,
  skipReasons,
  tallyLine,
  timingLines,
  type SkipReason,
} from './details-data'
import { FeedPending, FullLog, LatestEvents, LATEST_EVENTS } from './feed'
import { GoalBlock, ProgressSteps } from './goal'
import { ShowAll } from './panel'
import { goalProgress } from './goal-data'
import { Fact, GoodLeadsList, OtherGroups, StoryFunnel } from './story'
import { storySentence } from './story-data'

const CONNECTION_WORDS: Record<RunConnection, string> = {
  live: 'Live',
  reconnecting: 'Reconnecting',
  closed: 'Not live',
}

/**
 * The live line's words. While the backend answers 503 on purpose (a deploy's new backend takes
 * over the runs: "Runs are restarting"), it says why, in the backend's own words, instead of a
 * bare "Reconnecting". The page keeps trying by itself either way.
 */
function connectionWords(connection: RunConnection, error: ApiProblem | null): string {
  if (connection === 'reconnecting' && error?.status === 503) {
    return `Reconnecting. ${error.title}.`
  }
  return CONNECTION_WORDS[connection]
}

/** How often a Research again is read while it goes, for its wait at Claude. */
const WAIT_POLL_MS = 2000

/**
 * How far along the run is: the bar and its words. While a discovery run sweeps (PLAN-V21 T3-4),
 * the bar is its companies so far against its target, "Sweep 2 of 4: 31 of 50 companies". Once
 * it has chosen its companies, the bar is the ones researched.
 */
function progressOf(state: RunEventsState): { value: number; words: string } | null {
  const { counts, sweep } = state
  const done = counts.researched + counts.failed
  if (counts.chosen > 0) {
    return {
      value: Math.min(100, (done / counts.chosen) * 100),
      words: `${done} of ${counts.chosen} companies`,
    }
  }
  if (sweep && sweep.of > 1) {
    const head = `Sweep ${String(sweep.sweep)} of ${String(sweep.of)}`
    const target = sweep.target ?? counts.target
    if (target !== null && target > 0) {
      return {
        value: Math.min(100, (sweep.companies / target) * 100),
        words: `${head}: ${String(sweep.companies)} of ${String(target)} companies`,
      }
    }
    const swept = sweep.running ? sweep.sweep - 1 : sweep.sweep
    return {
      value: Math.min(100, (swept / sweep.of) * 100),
      words: `${head}: ${pluralise(sweep.companies, 'company', 'companies')}`,
    }
  }
  const total = state.plan?.companies ?? 0
  if (total > 0) {
    return { value: Math.min(100, (done / total) * 100), words: `${done} of ${total} companies` }
  }
  if (counts.slices > 0) {
    const done = counts.slices_done + counts.slices_failed
    return {
      value: Math.min(100, (done / counts.slices) * 100),
      words: `${done} of ${counts.slices} searches for companies`,
    }
  }
  return null
}

function RunView({ runId, run }: { runId: string; run: Run }) {
  const queryClient = useQueryClient()
  const canManageRuns = useCanWrite('lead_finder.start_run')
  const canResults = useCan('lead_finder.results')
  const showAdmin = useIsPlatformAdmin()
  // Resume goes on with a run whose stream had closed at its end, so the stream opens again.
  const [streamKey, setStreamKey] = useState(0)
  // An ended run reads its events in one go, with no stream; a running one streams (T3-1).
  const events = useRunEvents(runId, { restartKey: streamKey, run })
  // "We'll tell you when it's done" only when the top bar follows it: the person's own run, not a
  // schedule's or a teammate's.
  const followed = useAiWorkFollows('lead_finder_run', runId)
  // Research again on a lead: someone waits for it, so its wait at Claude shows (PLAN-V26 T1-2).
  // The stream doesn't carry the wait, so only such a run is read again while it goes.
  const watched =
    run.mode === 'company' &&
    run.params.recheck === true &&
    !isTerminalRunStatus(events.status ?? run.status)
  useRun(runId, { refetchInterval: watched ? WAIT_POLL_MS : false })
  const cancel = useCancelRun()
  const resume = useResumeRun()
  const { state, connection } = events

  const status = events.status ?? run.status
  const ended = isTerminalRunStatus(status)
  // Once the stream says the run has ended, read the row for the final totals.
  useEffect(() => {
    if (state.finished) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.runs.detail(runId) })
      // Its status and cost show in the runs list and on Home, and its leads in the counts.
      void queryClient.invalidateQueries({ queryKey: queryKeys.runs.lists() })
      refreshLeads(queryClient)
    }
  }, [state.finished, queryClient, runId])

  // The run row that has ended: the last poll's, or the page's own read. Until one is in hand, a
  // run the stream saw end keeps its live numbers, so nothing reads 0 for a moment (T3-5).
  const endedRow = [events.run, run].find((row) => row && isTerminalRunStatus(row.status)) ?? null
  const final = endedRow ?? events.run ?? run
  // Live numbers while it runs; the ended row's own, final ones once it is in hand.
  const live = state.lastSeq > 0 && endedRow === null
  const counts = live ? state.counts : final.counts
  const cost = live ? state.costUsd : final.cost_usd
  const caps = state.caps ?? final.caps
  // An ended run's bar comes from its final counts only, so it is drawn once and never moves when
  // the saved events come in.
  const measured = progressOf(ended ? { ...initialRunEventsState, counts } : { ...state, counts })
  // A finished run's bar is full: it is over, whatever it skipped (T3-1).
  const progress = measured && status === 'done' ? { ...measured, value: 100 } : measured
  const stopping = (cancel.isPending || final.cancel_requested_at !== null) && !ended
  // A reset or deleted run is restored first, if at all.
  const canResume =
    (status === 'interrupted' || status === 'failed') && !run.reset_at && !run.deleted_at
  // The goal of good leads (PLAN-V16 T3-3): the live results while it runs, then the backend's
  // own count. Its "ended short" line says why, so the stop reason isn't repeated under it. Only an
  // automatic run has one, to report against its share of the round's goal. A run a person
  // starts has none, and an old one's goal of 20 is not shown either (PLAN-V20: no goal stops a
  // run, so a bar that reads 0 of 20 says nothing).
  const goal = final.schedule_id
    ? goalProgress({ ...final, status }, endedRow ? endedRow.good_leads : goodLeads(counts), ended)
    : null
  const whyShown = goal?.state === 'short'
  // The piece over the progress: waiting or working while the run goes, and done while the page
  // that watched it stays open (as the pre-read's draft). Another end says why in its own lines.
  const [sawLive, setSawLive] = useState(!ended)
  if (!ended && !sawLive) setSawLive(true)
  const work: AiWorkState | null =
    status === 'queued'
      ? 'waiting'
      : !ended
        ? 'working'
        : status === 'done' && sawLive
          ? 'done'
          : null

  // The one line that adds up (PLAN-V36 T3-3)
  const tally = runTally(counts, ended, goodLeads(counts))

  // A company finished: the list of companies and the cost split read it again.
  const researched = counts.researched
  useEffect(() => {
    if (researched > 0) {
      refreshLeads(queryClient)
      void queryClient.invalidateQueries({ queryKey: queryKeys.searches.all })
    }
  }, [researched, queryClient])

  // The run's state in words: live or not while it goes, how it ended once it has.
  const stateLine = (
    <p data-slot="run-state" className="flex items-center gap-2 text-caption text-muted-foreground">
      <CircleDot
        aria-hidden="true"
        className={cn('size-4 shrink-0', connection === 'live' && 'text-primary')}
      />
      {ended ? endedLine(final, status) : connectionWords(connection, events.error)}
    </p>
  )

  // The funnel's and the side card's left-out reasons, from the log
  const leftOutReasons = skipReasons(state.feed, counts.left_out).leftOut
  const leftOut = tally.parts.find((item) => item.label === 'Left out')?.value ?? 0
  const timing = timingLines(final)
  const took = timing.find((line) => line.label === 'Took' || line.label === 'Running for')
  // An ended run's state line already says when it ended; a running one's says Live.
  const when = ended ? undefined : timing[0]

  const happened = (
    <Box
      id="events"
      title="What happened"
      fill
      action={
        state.feed.length > LATEST_EVENTS ? (
          <ShowAll
            title="What happened"
            description="Every event of the run, newest first."
            label="Show the full log"
            slot="run-panel-events"
          >
            <FullLog feed={state.feed} />
          </ShowAll>
        ) : null
      }
    >
      {/* Beside the good leads, its list takes the room the column has left and adds none of
          its own, so the box ends level with the good leads; in one column, the last 5 show. */}
      <div className="flex min-h-0 flex-1 flex-col @min-[54rem]:relative @min-[54rem]:min-h-28">
        {events.reading ? (
          <div className="@min-[54rem]:absolute @min-[54rem]:inset-0 @min-[54rem]:overflow-hidden">
            <FeedPending />
          </div>
        ) : state.feed.length === 0 ? (
          <p className="text-ui text-muted-foreground">
            {ended ? 'This run has no events to show.' : 'Waiting for the first event.'}
          </p>
        ) : (
          <LatestEvents
            feed={state.feed}
            className="@max-[54rem]:[&>li:nth-child(n+6)]:hidden @min-[54rem]:absolute @min-[54rem]:inset-0"
          />
        )}
      </div>
    </Box>
  )

  return (
    // The run story, then its companies (Al-khair's pick of 9 Dec 2026, design 2C): a short
    // scroll is fine, so long as the researched companies show.
    <div data-slot="run-page" className="flex flex-col gap-6">
      <PageHeader
        icon={ListChecks}
        tone="lead"
        title={`Run ${shortId(runId)}`}
        description={`${RUN_MODE_LABELS[final.mode] ?? final.mode}. Started ${formatDateTime(final.created_at)}.`}
        actions={
          <>
            <StatusBadge status={status} />
            {canManageRuns && !ended ? (
              <Button
                type="button"
                variant="outline"
                disabled={stopping}
                onClick={() => {
                  cancel.mutate(runId)
                }}
              >
                <Square aria-hidden="true" />
                {stopping ? 'Stopping.' : 'Stop'}
              </Button>
            ) : null}
            {canManageRuns && canResume ? (
              <Button
                type="button"
                disabled={resume.isPending}
                onClick={() => {
                  resume.mutate(runId, {
                    onSuccess: () => {
                      setStreamKey((key) => key + 1)
                    },
                  })
                }}
              >
                <Play aria-hidden="true" />
                {resume.isPending ? 'Resuming.' : 'Resume'}
              </Button>
            ) : null}
            <RunChangeButtons run={run} ended={ended} />
          </>
        }
      />
      <RunChangeNotices run={run} />
      {cancel.error ? <ErrorState error={cancel.error} /> : null}
      {resume.error ? <ErrorState error={resume.error} /> : null}
      {final.error && ended ? (
        <ErrorState
          error={
            new ApiProblem({
              title: final.stop_reason ?? 'The run stopped',
              detail: final.error,
              status: 0,
              code: 'run_failed',
            })
          }
          context={final.error_id ? `Error id ${final.error_id}, for the backend log.` : undefined}
        />
      ) : null}

      {/* How the run went: the funnel that adds up, with the cost and the time beside it */}
      <Box
        id="story"
        title={ended ? 'How the run went' : 'How the run is going'}
        action={
          <ShowAll
            title="Progress"
            description="Each step of the run, and why companies were left out."
            slot="run-panel-progress"
          >
            <ProgressSteps counts={counts} feed={state.feed} run={final} />
          </ShowAll>
        }
        size="default"
      >
        <div className="flex flex-wrap gap-6">
          <div className="flex min-w-0 flex-[999_1_32rem] flex-col gap-4">
            <p className="text-ui">{storySentence(tally, ended)}</p>
            {work ? (
              <AiWorking
                {...aiTask('lead_finder_run', runSubject(final))}
                state={work}
                canLeave={followed}
                // The stream doesn't carry the wait: only a Research again is read for it.
                ahead={watched ? run.waiting_ahead : null}
              />
            ) : null}
            {goal ? <GoalBlock progress={goal} /> : null}
            <StoryFunnel tally={tally} counts={counts} leftOutReasons={leftOutReasons} />
            {/* The funnel's numbers in the run's one line (PLAN-V36 T3-3), for a screen reader:
                the bars are hidden from it. */}
            <p data-slot="run-tally" className="sr-only">
              {tallyLine(tally)}
            </p>
            {!ended && progress ? (
              <div className="flex flex-col gap-2">
                <Progress value={progress.value} aria-label="Progress" />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <p className="text-caption text-muted-foreground">{progress.words}</p>
                  {stateLine}
                </div>
              </div>
            ) : !ended ? (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className="text-ui text-muted-foreground">Planning the run.</p>
                {stateLine}
              </div>
            ) : (
              stateLine
            )}
            {final.stop_reason && !final.error && !whyShown ? (
              <p className="text-ui text-muted-foreground">Stopped early: {final.stop_reason}</p>
            ) : null}
            {state.capReached && !whyShown ? (
              <p className="flex items-start gap-2 text-ui text-review-ink">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {state.capReached.detail}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui">
              <p className="min-w-0">
                <span className="text-muted-foreground">Looked for:</span> {lookedForLine(final)}
              </p>
              <ShowAll
                title="What it looked for"
                description="What the run was asked to do, and when it ran."
                slot="run-panel-setup"
              >
                <RunSetupBody run={final} />
              </ShowAll>
            </div>
          </div>
          <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-4 border-border lg:border-l lg:pl-6">
            <Fact
              icon={Coins}
              label="Cost"
              action={
                <ShowAll
                  title="Cost"
                  description="What the run asked Claude, and where the money went."
                  slot="run-panel-cost"
                >
                  <p className="text-ui">
                    {formatNumber(live ? state.claudeRequests : final.claude_requests)} Claude
                    requests, {formatNumber(live ? state.webSearches : final.web_searches)} web
                    searches.
                  </p>
                  {canResults ? (
                    <RunCostSplit runId={runId} researched={counts.researched} />
                  ) : null}
                  {showAdmin ? (
                    <div>
                      <Button asChild variant="outline">
                        <Link to={`/admin/searches?run_id=${encodeURIComponent(runId)}`}>
                          <ListChecks aria-hidden="true" />
                          Its search log
                        </Link>
                      </Button>
                    </div>
                  ) : null}
                </ShowAll>
              }
            >
              <CostMeter cost={cost} cap={caps.run_cap_usd} status={status} />
            </Fact>
            <Fact icon={CircleCheck} label="Each good lead">
              <p className="text-ui">
                {GOOD_LEADS_LABEL}:{' '}
                <GoodLeadsLine
                  counts={counts}
                  cost={cost}
                  testSpend={run.test_spend === true}
                  named={false}
                  className="font-semibold"
                />
              </p>
              {run.test_spend ? (
                <p className="text-caption text-muted-foreground">{NO_PER_GOOD_FOR_TEST_SPEND}</p>
              ) : null}
            </Fact>
            {took ? (
              <Fact icon={Clock} label={took.label} value={took.value}>
                {when ? (
                  <p className="text-caption text-muted-foreground">
                    {when.label} {when.value}
                  </p>
                ) : null}
              </Fact>
            ) : null}
          </div>
        </div>
      </Box>

      {canResults ? (
        <RunCompanies
          runId={runId}
          run={run}
          final={final}
          counts={counts}
          ended={ended}
          leftOut={leftOut}
          leftOutReasons={leftOutReasons}
          happened={happened}
        />
      ) : (
        happened
      )}
    </div>
  )
}

/**
 * The run's companies, design 2C: the good leads ranked on the left, with "Review this run's
 * leads" (the screen's one Navy button), and beside them the rest in three short groups and what
 * happened last. "Show all" opens every company in the panel, as before.
 */
function RunCompanies({
  runId,
  run,
  final,
  counts,
  ended,
  leftOut,
  leftOutReasons,
  happened,
}: {
  runId: string
  run: Run
  final: Run
  counts: RunCounts
  ended: boolean
  leftOut: number
  leftOutReasons: SkipReason[]
  happened: ReactNode
}) {
  // The same query as the companies' panel, so the two share one answer: an admin sees a deleted
  // run's leads too (the ones its Restore brings back), and nobody else asks for them.
  const isAdmin = useIsAdmin()
  const withDeleted = Boolean(run.deleted_at) && isAdmin
  const leads = useLeads({
    run_id: runId,
    tier: [...EVERY_TIER],
    ...(withDeleted ? { include_deleted: true } : {}),
    sort: 'score',
    order: 'desc',
    limit: 100,
  })
  const items = leads.data?.items ?? []
  const good = items.filter((lead) => lead.result === 'pass' || lead.result === 'director_review')
  const goodCount = goodLeads(counts)
  const pass = counts.by_result.pass ?? 0
  const review = counts.by_result.director_review ?? 0
  const researched = Math.max(0, counts.researched - (counts.failed_saved ?? 0))
  const others = Math.max(0, researched - goodCount) + leftOut
  const empty =
    run.deleted_at && !withDeleted
      ? DELETED_LEADS_HIDDEN
      : run.test_spend === true || run.reset_at
        ? TEST_LEADS_HIDDEN
        : ended
          ? 'No good leads in this run.'
          : 'No good leads yet.'
  return (
    // Two columns from 54rem, 3 to 2, both ending on one line (Al-khair's ask of 10 Dec 2026):
    // the good leads, and beside them The other N, then What happened in the room left.
    <div data-slot="run-companies" className="@container">
      <div className="grid gap-4 @min-[54rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Box
          id="good"
          title={goodCount === 1 ? '1 good lead' : `${formatNumber(goodCount)} good leads`}
          flush
          ghostAction={false}
          action={
            <Button asChild>
              <Link to={`/results?run_id=${encodeURIComponent(runId)}`}>
                <Table2 aria-hidden="true" />
                Review this run's leads
              </Link>
            </Button>
          }
          sub={
            goodCount > 0
              ? `${formatNumber(pass)} Pass and ${formatNumber(review)} Director review, best first.`
              : undefined
          }
        >
          {leads.isPending ? (
            <div className="px-4">
              <SkeletonLines count={3} />
            </div>
          ) : good.length > 0 ? (
            <GoodLeadsList leads={good} />
          ) : (
            <p className="px-4 text-ui text-muted-foreground">{empty}</p>
          )}
        </Box>
        <div className="flex min-w-0 flex-col gap-4">
          <Box
            id="companies"
            title={`The other ${formatNumber(others)}`}
            action={
              <ShowAll
                title="Companies from this run"
                description="Every company it researched, the good leads first."
                slot="run-panel-companies"
                wide
              >
                <RunLeadsBody
                  runId={runId}
                  markTopUp={final.mode === 'discovery'}
                  hasTestLeads={run.test_spend === true}
                  deleted={Boolean(run.deleted_at)}
                />
              </ShowAll>
            }
          >
            <OtherGroups
              leads={items}
              counts={counts}
              leftOut={leftOut}
              leftOutReasons={leftOutReasons}
            />
          </Box>
          {happened}
        </div>
      </div>
    </div>
  )
}

/**
 * One card of the run page: a region named by its title, with its action at the top right (a
 * "Show all", or the run's one Navy button). `sub`: a line under the title. `flush`: its body
 * runs to the card's edges (the ranked list). `fill`: beside the good leads, it takes the room its
 * column has left, and what doesn't fit scrolls inside it.
 */
function Box({
  id,
  title,
  sub,
  action,
  className,
  size = 'sm',
  fill = false,
  flush = false,
  ghostAction = true,
  children,
}: {
  id: string
  title: string
  sub?: string
  action?: ReactNode
  className?: string
  size?: 'sm' | 'default'
  fill?: boolean
  flush?: boolean
  /** The action is a ghost button, whose words line up with the card's edge. */
  ghostAction?: boolean
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <Card
      size={size}
      role="region"
      aria-labelledby={titleId}
      data-box={id}
      className={cn('min-w-0', fill && 'min-h-0 @min-[54rem]:flex-1', className)}
    >
      <CardHeader className="items-center">
        <CardTitle className="min-w-0">
          <h2 id={titleId} className="text-section font-semibold">
            {title}
          </h2>
          {sub ? <p className="text-ui font-normal text-muted-foreground">{sub}</p> : null}
        </CardTitle>
        {action ? (
          <CardAction className={cn('self-center', ghostAction && '-mr-3')}>{action}</CardAction>
        ) : null}
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-4', fill && 'min-h-0 flex-1', flush && 'px-0')}>
        {children}
      </CardContent>
    </Card>
  )
}

function RunContent() {
  const { runId = '' } = useParams()
  // Done is done (PLAN-V36 T3-1): the run is asked for first, fresh, and only then does the page
  // choose. A kept copy that says it ended is final; one that says it is going waits for the
  // server's answer, so a run that ended while the page was away opens ended, with no replay.
  const run = useRun(runId, { missingIsPage: true, askOnOpen: true })
  if (run.error) {
    return (
      <>
        <PageHeader title={`Run ${shortId(runId)}`} />
        <ErrorState
          error={run.error}
          context="This run couldn't be loaded."
          onRetry={() => void run.refetch()}
        />
      </>
    )
  }
  if (!run.data || (!isTerminalRunStatus(run.data.status) && !run.isFetchedAfterMount)) {
    return <PendingDetail label="Loading the run." />
  }
  return <RunView runId={runId} run={run.data} />
}

export default function RunPage() {
  return (
    <FeatureGuard feature={['lead_finder.start_run', 'lead_finder.results']} page="Runs">
      <RunContent />
    </FeatureGuard>
  )
}
