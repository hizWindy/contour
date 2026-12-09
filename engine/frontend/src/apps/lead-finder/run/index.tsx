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
import { CircleDot, ListChecks, Play, Square, Table2, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ApiProblem } from '@/api/client'
import { refreshLeads, useCancelRun, useResumeRun, useRun } from '@/api/hooks'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import { queryKeys } from '@/api/query'
import type { Run } from '@/api/types'
import { useCan, useCanWrite, useIsPlatformAdmin } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { AiWorking, aiTask, type AiWorkState } from '@/components/ai-working'
import { CostMeter } from '@/components/cost-meter'
import { PendingDetail } from '@/components/skeletons'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { ResultBadge } from '@/components/result-badge'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useRunEvents, type RunConnection } from '@/hooks/useRunEvents'
import { initialRunEventsState, type RunEventsState } from '@/hooks/run-events'
import { formatDateTime, formatNumber, pluralise, shortId } from '@/lib/format'
import { GOOD_LEADS_LABEL, isTerminalRunStatus, RESULT_ORDER, RUN_MODE_LABELS } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { GoodLeadsLine } from '../good-leads'
import { goodLeads } from '../good-leads-data'
import { RunChangeButtons, RunChangeNotices } from '../reset-delete/run-page-parts'
import { NO_PER_GOOD_FOR_TEST_SPEND } from '../reset-delete/words'
import { RunCostSplit, RunLeadsBody, RunSetupBody, TallyLine } from './details'
import { endedLine, lookedForLine, runSubject, runTally } from './details-data'
import { FeedPending, FullLog, LatestEvents, LATEST_EVENTS } from './feed'
import { GoalBlock, ProgressSteps } from './goal'
import { ShowAll } from './panel'
import { goalProgress } from './goal-data'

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
  const byResult = RESULT_ORDER.filter((result) => (counts.by_result[result] ?? 0) > 0)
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

  return (
    // One laptop screen (Al-khair's look, 9 Dec 2026): from 1280 by 700 the page is at most the
    // screen's height, so it doesn't scroll; the last events scroll inside their box instead.
    <div
      data-slot="run-page"
      className="flex flex-col gap-6 one-screen:max-h-[calc(100svh-6.5rem)]"
    >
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

      {/* The bento, short first (PLAN-V36 T3-4, choice 13): each box answers its question in one
          line, and "Show all" opens the rest in a panel. On one laptop screen (from 1280px, Al-khair's
          look of 9 Dec 2026) it fits the screen in two columns: Progress over What happened, and
          Companies, Cost and What it looked for beside them. From 1024px, two boxes to a row with
          What happened across both; one column on a phone. The order is the same everywhere. */}
      <div
        data-slot="run-bento"
        className={cn(
          'grid min-h-0 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]',
          canResults
            ? "xl:grid-rows-[auto_auto_minmax(auto,1fr)] xl:[grid-template-areas:'progress_companies'_'events_cost'_'events_setup']"
            : "xl:grid-rows-[auto_minmax(auto,1fr)] xl:[grid-template-areas:'progress_cost'_'events_setup']",
        )}
      >
        <Box
          id="progress"
          title="Progress"
          action={
            <ShowAll
              title="Progress"
              description="Each step of the run, and why companies were left out."
              slot="run-panel-progress"
            >
              <ProgressSteps counts={counts} feed={state.feed} run={final} />
            </ShowAll>
          }
        >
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
          {progress ? (
            <div className="flex flex-col gap-2">
              <Progress value={progress.value} aria-label="Progress" />
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className="text-caption text-muted-foreground">{progress.words}</p>
                {stateLine}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p className="text-ui text-muted-foreground">Planning the run.</p>
              {stateLine}
            </div>
          )}
          <TallyLine tally={tally} />
          {final.stop_reason && !final.error && !whyShown ? (
            <p className="text-ui text-muted-foreground">Stopped early: {final.stop_reason}</p>
          ) : null}
          {state.capReached && !whyShown ? (
            <p className="flex items-start gap-2 text-ui text-review-ink">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {state.capReached.detail}
            </p>
          ) : null}
        </Box>

        {canResults ? (
          <Box
            id="companies"
            title="Companies from this run"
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
            {byResult.length > 0 ? (
              <ul
                aria-label={ended ? 'Results' : 'Results so far'}
                className="flex flex-wrap gap-x-4 gap-y-2"
              >
                {byResult.map((result) => (
                  <li key={result} className="flex items-center gap-1.5 text-ui">
                    <ResultBadge result={result} />
                    <span className="font-semibold tabular-nums">
                      {formatNumber(counts.by_result[result] ?? 0)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ui text-muted-foreground">
                {ended ? 'No company was researched.' : 'No company researched yet.'}
              </p>
            )}
            <div>
              <Button asChild variant="outline">
                <Link to={`/results?run_id=${encodeURIComponent(runId)}`}>
                  <Table2 aria-hidden="true" />
                  Review this run's leads
                </Link>
              </Button>
            </div>
          </Box>
        ) : null}

        <Box
          id="cost"
          title="Cost"
          action={
            <ShowAll
              title="Cost"
              description="What the run asked Claude, and where the money went."
              slot="run-panel-cost"
            >
              <p className="text-ui">
                {formatNumber(live ? state.claudeRequests : final.claude_requests)} Claude requests,{' '}
                {formatNumber(live ? state.webSearches : final.web_searches)} web searches.
              </p>
              {canResults ? <RunCostSplit runId={runId} researched={counts.researched} /> : null}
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
          <p>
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
        </Box>

        <Box
          id="setup"
          title="What it looked for"
          action={
            <ShowAll
              title="What it looked for"
              description="What the run was asked to do, and when it ran."
              slot="run-panel-setup"
            >
              <RunSetupBody run={final} />
            </ShowAll>
          }
        >
          <p className="text-ui">{lookedForLine(final)}</p>
        </Box>

        <Box
          id="events"
          title="What happened"
          className="lg:col-span-2"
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
          {events.reading ? (
            <FeedPending />
          ) : state.feed.length === 0 ? (
            <p className="text-ui text-muted-foreground">
              {ended ? 'This run has no events to show.' : 'Waiting for the first event.'}
            </p>
          ) : (
            <LatestEvents feed={state.feed} />
          )}
        </Box>
      </div>
    </div>
  )
}

/** Where each box sits on one laptop screen (the bento's `grid-template-areas`). */
const AREA: Record<BoxId, string> = {
  progress: 'xl:[grid-area:progress]',
  companies: 'xl:[grid-area:companies]',
  cost: 'xl:[grid-area:cost]',
  setup: 'xl:[grid-area:setup]',
  events: 'xl:[grid-area:events]',
}

type BoxId = 'progress' | 'companies' | 'cost' | 'setup' | 'events'

/**
 * One box of the run page's bento (PLAN-V36 T3-4): a region named by its title, with its "Show
 * all" at the top right and its one line under it. 16px inside, so the page fits one laptop
 * screen (Al-khair's look, 9 Dec 2026). `fill`: its body takes the box's room, and what doesn't
 * fit scrolls inside it (What happened's events).
 */
function Box({
  id,
  title,
  action,
  className,
  fill = false,
  children,
}: {
  id: BoxId
  title: string
  action?: ReactNode
  className?: string
  fill?: boolean
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <Card
      size="sm"
      role="region"
      aria-labelledby={titleId}
      data-box={id}
      className={cn(AREA[id], fill && 'min-h-0', className)}
    >
      {/* The title and "Show all" share a centre line, and the button's words line up with the
          box's right edge (its own 12px of padding sits in the box's). */}
      <CardHeader className="items-center">
        <CardTitle>
          <h2 id={titleId} className="text-section font-semibold">
            {title}
          </h2>
        </CardTitle>
        {action ? <CardAction className="-mr-3 self-center">{action}</CardAction> : null}
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-4', fill && 'min-h-0 flex-1')}>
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
