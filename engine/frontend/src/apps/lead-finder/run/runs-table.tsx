/**
 * The table of runs, newest first: when it started (with "Scheduled" under it when a schedule
 * started it), what kind it was, its status, what it found, its good leads and what each cost
 * (PLAN-V9 D2), and what it cost. A row opens the run. The Runs page shows it.
 *
 * Reset and Delete (PLAN-V34 T1-5, choices 7, 9 and 10): someone who may Watch and Reject ticks
 * runs, then "Reset 3 runs" or "Delete": one box for all of them, with the numbers from a preview,
 * then Undo in the toast. A run that is still going can't be ticked, and says why. A reset run
 * shows "Reset 6 Dec by Jo Sample" with Restore. Admins see deleted runs with "Show deleted", each
 * marked "Deleted" with Restore. A Viewer sees the table alone. After a change the focus goes to
 * the bar's line, which says what is ticked, and after a row's Restore to the row's run (the T1-6
 * check found it on the page's body).
 *
 * Test spend (choice 3): a test set run's or a reset run's cost per good lead says "Test spend",
 * because cost per good lead leaves it out. Its cost stays in the Cost column.
 *
 * 7 Dec 2026 (Al-khair's ask): two tabs, "All runs" and "Reset runs" (`?view=reset`), the second
 * with a badge of how many runs are reset now (`reset_total`, which every page of runs carries).
 * Each row that can be reset has its own Reset button, which opens the same Reset box for that
 * run. On the Reset tab the ticks restore: "Restore 3 runs" asks once, then restores them all.
 */
import { createColumnHelper } from '@tanstack/react-table'
import { ListChecks, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useRuns } from '@/api/hooks'
import type { Run } from '@/api/types'
import { useCanWrite, useIsAdmin } from '@/auth/can'
import { DataTable } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { TabIndicator } from '@/components/motion'
import { ScheduledMark } from '@/components/scheduled-mark'
import { StatusBadge } from '@/components/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDateTime, formatNumber, shortId } from '@/lib/format'
import { RUN_MODE_LABELS } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { costPerGoodLead, goodLeads, NO_GOOD_LEADS } from '../good-leads-data'
import { DeleteRunsBox, ResetBox, RestoreResetBox } from '../reset-delete/boxes'
import { RunMarks } from '../reset-delete/run-marks'
import {
  ALL_RUNS_TAB,
  CLEAR,
  DELETE,
  NO_RESET_RUNS,
  NO_RESET_RUNS_NOTE,
  RESET_ROW,
  RESET_RUNS_TAB,
  resetCountWords,
  resetRowWords,
  resetRunsWords,
  restoreRunsWords,
  runGoingWords,
  runsTickedWords,
  SHOW_DELETED,
  TEST_SPEND,
  TICK_PAGE_OF_RUNS,
  TICK_RESET_RUNS,
  TICK_RUNS,
  tickRunWords,
} from '../reset-delete/words'
import { RUNS_PAGE_SIZE } from './runs-query'

const PAGE_SIZE = RUNS_PAGE_SIZE

/** A run that is still going: it can be reset or deleted once it ends (the backend's 409). */
const GOING: ReadonlySet<Run['status']> = new Set(['queued', 'running'])

/** The two tabs: every run, or only the reset ones (`?view=reset`). */
type RunsView = 'all' | 'reset'

function readView(params: URLSearchParams): RunsView {
  return params.get('view') === 'reset' ? 'reset' : 'all'
}

/** The id of a row's start link, where the focus goes after that row's Reset. */
function startId(run: Run): string {
  return `run-start-${run.id}`
}

/** What the rows may do, and the ticks. Null ticks: this person may not Reset or Delete. */
interface RowsAccess {
  ticks: {
    selected: ReadonlySet<string>
    /** The page's runs that can be ticked. */
    pageIds: readonly string[]
    onToggle: (id: string, on: boolean) => void
    onTogglePage: (on: boolean) => void
  } | null
  canChange: boolean
  canRestoreDeleted: boolean
  /** A row's Reset button: opens the Reset box for that run. */
  onReset: (run: Run) => void
}

const RowsContext = createContext<RowsAccess>({
  ticks: null,
  canChange: false,
  canRestoreDeleted: false,
  onReset: () => undefined,
})

/** Stops the row's own click (which opens the run) when the tick box is clicked. */
function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

function nameOf(run: Run): string {
  return `the run of ${formatDateTime(run.created_at)}`
}

/** The box for the whole page, in the Started header. */
function PageTick() {
  const { ticks } = useContext(RowsContext)
  if (!ticks) return null
  const ticked = ticks.pageIds.filter((id) => ticks.selected.has(id)).length
  const all = ticked > 0 && ticked === ticks.pageIds.length
  return (
    <Checkbox
      aria-label={TICK_PAGE_OF_RUNS}
      checked={all ? true : ticked > 0 ? 'indeterminate' : false}
      disabled={ticks.pageIds.length === 0}
      onCheckedChange={(next) => {
        ticks.onTogglePage(next === true)
      }}
    />
  )
}

/** A row's box. A deleted run has none; a run still going has one it can't tick, saying why. */
function RowTick({ run }: { run: Run }) {
  const { ticks } = useContext(RowsContext)
  if (!ticks) return null
  if (run.deleted_at) return <span aria-hidden="true" className="w-4 shrink-0" />
  const started = formatDateTime(run.created_at)
  const going = GOING.has(run.status)
  return (
    <span className="pt-0.5" onClick={stop} onKeyDown={stop}>
      <Checkbox
        aria-label={going ? runGoingWords(started) : tickRunWords(started)}
        title={going ? runGoingWords(started) : undefined}
        disabled={going}
        checked={!going && ticks.selected.has(run.id)}
        onCheckedChange={(next) => {
          ticks.onToggle(run.id, next === true)
        }}
      />
    </span>
  )
}

/** When the run started, which opens it, with its marks. A Restore leaves the focus on the run. */
function Started({ run }: { run: Run }) {
  const { canChange, canRestoreDeleted } = useContext(RowsContext)
  const link = useRef<HTMLAnchorElement>(null)
  return (
    <span className="flex items-start gap-3">
      <RowTick run={run} />
      <span className="flex flex-col items-start gap-1">
        <Link
          ref={link}
          id={startId(run)}
          to={`/runs/${run.id}`}
          className="font-semibold underline-offset-4 hover:underline"
        >
          {formatDateTime(run.created_at)}
        </Link>
        {run.schedule_id ? <ScheduledMark /> : null}
        <RunMarks
          run={run}
          name={nameOf(run)}
          canChange={canChange}
          canRestoreDeleted={canRestoreDeleted}
          focusAfter={() => [link.current]}
        />
      </span>
    </span>
  )
}

/**
 * A row's own Reset (7 Dec 2026): for someone who may Reset, on a run that ended and isn't reset
 * or deleted. It opens the same box as the bar's Reset, for this run alone.
 */
function RowReset({ run }: { run: Run }) {
  const { canChange, onReset } = useContext(RowsContext)
  if (!canChange || run.reset_at || run.deleted_at || GOING.has(run.status)) return null
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={resetRowWords(formatDateTime(run.created_at))}
      onClick={(event) => {
        stop(event)
        onReset(run)
      }}
      onKeyDown={stop}
    >
      <RotateCcw aria-hidden="true" />
      {RESET_ROW}
    </Button>
  )
}

const help = createColumnHelper<Run>()
const columns = [
  help.accessor('created_at', {
    header: 'Started',
    enableSorting: false,
    meta: { headStart: <PageTick /> },
    cell: (info) => <Started run={info.row.original} />,
  }),
  help.accessor('id', {
    header: 'Run',
    enableSorting: false,
    meta: { hideBelow: 'sm' },
    cell: (info) => shortId(info.getValue()),
  }),
  help.accessor('mode', {
    header: 'Kind',
    enableSorting: false,
    meta: { hideBelow: 'sm' },
    cell: (info) => RUN_MODE_LABELS[info.getValue()] ?? info.getValue(),
  }),
  help.accessor('status', {
    header: 'Status',
    enableSorting: false,
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
  help.accessor((run) => run.counts.researched, {
    id: 'researched',
    header: 'Researched',
    enableSorting: false,
    meta: { align: 'right', hideBelow: 'md' },
    cell: (info) => formatNumber(info.getValue()),
  }),
  help.accessor((run) => goodLeads(run.counts), {
    id: 'good',
    header: 'Good leads',
    enableSorting: false,
    meta: { align: 'right', hideBelow: 'sm' },
    cell: (info) => formatNumber(info.getValue()),
  }),
  help.accessor('cost_usd', {
    header: 'Cost',
    enableSorting: false,
    meta: { align: 'right' },
    cell: (info) => <Money value={info.getValue()} />,
  }),
  help.accessor((run) => costPerGoodLead(run.cost_usd, goodLeads(run.counts)), {
    id: 'per_good',
    header: 'Per good lead',
    enableSorting: false,
    meta: { align: 'right', hideBelow: 'md' },
    cell: (info) => {
      if (info.row.original.test_spend) {
        return <span className="text-muted-foreground">{TEST_SPEND}</span>
      }
      const each = info.getValue()
      return each === null ? (
        <span className="text-muted-foreground">{NO_GOOD_LEADS}</span>
      ) : (
        <Money value={each} />
      )
    },
  }),
  help.display({
    id: 'actions',
    header: () => <span className="sr-only">Actions</span>,
    meta: { align: 'right', hideBelow: 'sm' },
    cell: (info) => <RowReset run={info.row.original} />,
  }),
]

/** Over the table: how many runs are ticked, Reset, Delete and Clear, and Show deleted for admins. */
function TickBar({
  view,
  ticked,
  onClear,
  showDeleted,
  onShowDeleted,
  canChange,
  isAdmin,
}: {
  view: RunsView
  ticked: readonly string[]
  onClear: () => void
  showDeleted: boolean
  onShowDeleted: (on: boolean) => void
  canChange: boolean
  isAdmin: boolean
}) {
  const [box, setBox] = useState<'reset' | 'delete' | 'restore' | null>(null)
  // The bar's line: the focus lands here after a change, which clears the ticks.
  const status = useRef<HTMLSpanElement>(null)
  const focusAfter = (): (HTMLElement | null)[] => [status.current]
  const count = ticked.length
  const none = count === 0
  return (
    <>
      {canChange ? (
        view === 'reset' ? (
          <div
            role="group"
            aria-label="Restore the ticked runs"
            className="flex min-h-9 flex-wrap items-center gap-2"
          >
            <span
              ref={status}
              tabIndex={-1}
              aria-live="polite"
              className={cn(
                'rounded-sm text-ui',
                none ? 'text-muted-foreground' : 'font-semibold tabular-nums',
              )}
            >
              {none ? TICK_RESET_RUNS : runsTickedWords(count)}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={none}
              onClick={() => {
                setBox('restore')
              }}
            >
              <Undo2 aria-hidden="true" />
              {restoreRunsWords(count)}
            </Button>
            {none ? null : (
              <Button type="button" variant="ghost" onClick={onClear}>
                {CLEAR}
              </Button>
            )}
            <RestoreResetBox
              runIds={ticked}
              open={box === 'restore'}
              onOpenChange={(open) => {
                setBox(open ? 'restore' : null)
              }}
              onDone={onClear}
              focusAfter={focusAfter}
            />
          </div>
        ) : (
          <div
            role="group"
            aria-label="Reset or delete the ticked runs"
            className="flex min-h-9 flex-wrap items-center gap-2"
          >
            <span
              ref={status}
              tabIndex={-1}
              aria-live="polite"
              className={cn(
                'rounded-sm text-ui',
                none ? 'text-muted-foreground' : 'font-semibold tabular-nums',
              )}
            >
              {none ? TICK_RUNS : runsTickedWords(count)}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={none}
              onClick={() => {
                setBox('reset')
              }}
            >
              <RotateCcw aria-hidden="true" />
              {resetRunsWords(count)}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={none}
              onClick={() => {
                setBox('delete')
              }}
            >
              <Trash2 aria-hidden="true" />
              {DELETE}
            </Button>
            {none ? null : (
              <Button type="button" variant="ghost" onClick={onClear}>
                {CLEAR}
              </Button>
            )}
            <ResetBox
              runIds={ticked}
              open={box === 'reset'}
              onOpenChange={(open) => {
                setBox(open ? 'reset' : null)
              }}
              onDone={onClear}
              focusAfter={focusAfter}
            />
            <DeleteRunsBox
              runIds={ticked}
              open={box === 'delete'}
              onOpenChange={(open) => {
                setBox(open ? 'delete' : null)
              }}
              onDone={onClear}
              focusAfter={focusAfter}
            />
          </div>
        )
      ) : null}
      {isAdmin ? (
        <div className="ml-auto flex items-center gap-2">
          <Switch id="runs-show-deleted" checked={showDeleted} onCheckedChange={onShowDeleted} />
          <Label htmlFor="runs-show-deleted" className="font-normal">
            {SHOW_DELETED}
          </Label>
        </div>
      ) : null}
    </>
  )
}

/** "All runs" and "Reset runs", the second with its count in a badge. */
function ViewTabs({
  view,
  resetCount,
  onView,
}: {
  view: RunsView
  resetCount: number | undefined
  onView: (view: RunsView) => void
}) {
  return (
    <Tabs
      value={view}
      onValueChange={(next) => {
        onView(next === 'reset' ? 'reset' : 'all')
      }}
    >
      <TabsList aria-label="Which runs" className="w-full justify-start">
        <TabsTrigger value="all" className="flex-none touch:min-h-11">
          {ALL_RUNS_TAB}
          <TabIndicator group="runs-tabs" active={view === 'all'} />
        </TabsTrigger>
        <TabsTrigger value="reset" className="flex-none touch:min-h-11">
          {RESET_RUNS_TAB}
          {resetCount ? (
            <Badge
              variant="outline"
              className="tabular-nums"
              aria-label={resetCountWords(resetCount)}
            >
              {formatNumber(resetCount)}
            </Badge>
          ) : null}
          <TabIndicator group="runs-tabs" active={view === 'reset'} />
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

export function RunsTable() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  const canChange = useCanWrite('lead_finder.results')
  const isAdmin = useIsAdmin()
  const [pageIndex, setPageIndex] = useState(0)
  const [active, setActive] = useState<string | null>(null)
  const [showDeleted, setShowDeleted] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [resetting, setResetting] = useState<Run | null>(null)
  const withDeleted = isAdmin && showDeleted
  // The first page of All runs asks for exactly what the early request did (`FIRST_RUNS_PAGE`),
  // so they share.
  const runs = useRuns({
    limit: PAGE_SIZE,
    offset: pageIndex * PAGE_SIZE,
    ...(withDeleted ? { include_deleted: true } : {}),
    ...(view === 'reset' ? { reset_only: true } : {}),
  })
  const items = useMemo(() => runs.data?.items ?? [], [runs.data])
  const pageIds = useMemo(
    () => items.filter((run) => !run.deleted_at && !GOING.has(run.status)).map((run) => run.id),
    [items],
  )
  // The badge keeps its last number while the other tab's first page is on its way.
  const resetCount = runs.data?.reset_total
  const pickView = (next: RunsView): void => {
    if (next === view) return
    setSelected(new Set())
    setPageIndex(0)
    setParams(
      (current) => {
        const changed = new URLSearchParams(current)
        if (next === 'reset') changed.set('view', 'reset')
        else changed.delete('view')
        return changed
      },
      { replace: true, preventScrollReset: true },
    )
  }
  const access: RowsAccess = useMemo(
    () => ({
      ticks: canChange
        ? {
            selected,
            pageIds,
            onToggle: (id, on) => {
              const next = new Set(selected)
              if (on) next.add(id)
              else next.delete(id)
              setSelected(next)
            },
            onTogglePage: (on) => {
              const next = new Set(selected)
              for (const id of pageIds) {
                if (on) next.add(id)
                else next.delete(id)
              }
              setSelected(next)
            },
          }
        : null,
      canChange,
      canRestoreDeleted: canChange && isAdmin,
      onReset: setResetting,
    }),
    [canChange, isAdmin, selected, pageIds],
  )
  if (runs.error) {
    return (
      <ErrorState
        error={runs.error}
        context="The runs couldn't be loaded."
        onRetry={() => void runs.refetch()}
      />
    )
  }
  return (
    <RowsContext value={access}>
      <ViewTabs view={view} resetCount={resetCount} onView={pickView} />
      <ResetBox
        runIds={resetting ? [resetting.id] : []}
        open={resetting !== null}
        onOpenChange={(open) => {
          if (!open) setResetting(null)
        }}
        focusAfter={() => [resetting ? document.getElementById(startId(resetting)) : null]}
      />
      <DataTable
        label={view === 'reset' ? 'Reset runs' : 'Runs'}
        columns={columns}
        data={items}
        getRowId={(run) => run.id}
        page={{ pageIndex, pageSize: PAGE_SIZE, total: runs.data?.total ?? 0 }}
        onPageChange={setPageIndex}
        activeRowId={active}
        onActiveRowChange={setActive}
        onOpenRow={(id) => {
          void navigate(`/runs/${id}`)
        }}
        loading={runs.isFetching}
        toolbar={
          canChange || isAdmin ? (
            <TickBar
              view={view}
              ticked={[...selected]}
              onClear={() => {
                setSelected(new Set())
              }}
              showDeleted={showDeleted}
              onShowDeleted={(on) => {
                setShowDeleted(on)
                setPageIndex(0)
              }}
              canChange={canChange}
              isAdmin={isAdmin}
            />
          ) : undefined
        }
        empty={
          view === 'reset' ? (
            <EmptyState icon={RotateCcw} title={NO_RESET_RUNS} description={NO_RESET_RUNS_NOTE} />
          ) : (
            <EmptyState
              icon={ListChecks}
              title="No runs yet."
              description="Start a run to find companies with a sign of an office change."
            />
          )
        }
      />
    </RowsContext>
  )
}
