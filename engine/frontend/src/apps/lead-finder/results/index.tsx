/**
 * Results: every lead, in a table or as a list beside a map.
 *
 * - The filters, sort, page, view and the open lead live in the address (`params.ts`), so a link
 *   or Back shows the same list. A filter change goes back to page 1.
 * - One filter bar (`filter-bar.tsx`): the search and the three filters used most, a Filters panel
 *   for the rest, and the filters in use as chips under it.
 * - Table (F3a): sort by any column header, compact rows, CSV download of what matches.
 * - Map (F3b): the list and the map side by side, with a divider to drag (on a phone, the map
 *   above the list). Pins are coloured by result and sit at an approximate place.
 * - A click on a row or a pin opens the lead card in a side panel. J and K move through the rows,
 *   Enter opens the active one and Esc closes the panel.
 * - New leads only (PLAN-V27 choice 6): the leads HubSpot has hide behind the "In HubSpot (8)"
 *   chip under the filter bar, which shows them too (`params.ts`).
 * - For one run (`?run_id=...`, the link in the run email) it is the review page (PLAN-V9 C3):
 *   tick boxes, and a bar to approve leads for HubSpot, reject them or watch them.
 * - Elsewhere, people who may send a lead to HubSpot get tick boxes too (PLAN-V27 T3-2), with
 *   "Select all on this page" in the Company header, and a bar to add the ticked leads to HubSpot
 *   in one batch (`send-bar.tsx`). The ticks stay while you page or filter, until cleared or sent.
 * - Would call and Wouldn't call (PLAN-V29 T1-4): each row shows its mark, and a person who may
 *   change the results marks it from the row (`mark-cell.tsx`). Under the filters, the marks of
 *   every lead that matches: "Would call 12 · Wouldn't call 5 · Not marked 13", and why not
 *   (`mark-counts.tsx`).
 */
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import { Download, Map as MapIcon, Table2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  fetchLeadsCsv,
  leadMapQueryOptions,
  leadQueryOptions,
  useLeadFacets,
  useLeadMap,
  useLeads,
} from '@/api/hooks'
import type { LeadPage, MapOut } from '@/api/types'
import { useCanWrite, useIsAdmin } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { CityMap } from '@/components/city-map'
import { DataTable, DensityToggle } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Pending } from '@/components/skeletons'
import { whenIdle } from '@/lib/idle'
import { saveFile } from '@/lib/download'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { useIsMobile } from '@/lib/use-mobile'
import { formatNumber, pluralise } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { sparing } from '@/shell/preload'
import { MarkCounts } from '../mark-counts'
import { listColumns, tableColumns, type Tick, type TickMode } from './columns'
import { FilterBar } from './filter-bar'
import { LeadPanel } from './lead-panel'
import { ReviewBar } from './review-bar'
import { RowMarksContext, type RowMarks } from './row-marks'
import { SendBar } from './send-bar'
import { TickContext } from './tick-context'
import { loadCalendar, loadMapSplit } from './lazy-parts'
import {
  activeFilterCount,
  exportQuery,
  filterQuery,
  hidesInHubSpot,
  inHubSpotCount,
  FIRST_ORDER,
  listQuery,
  NO_FILTERS,
  PAGE_SIZE,
  readResults,
  SORT_KEYS,
  writeResults,
  type LeadFilters,
  type ResultsState,
} from './params'
import { spreadOverCities } from './map-fit'

const COMPACT_KEY = 'lead-finder.results.compact'

function savedCompact(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_KEY) === 'true'
  } catch {
    return false
  }
}

function saveCompact(compact: boolean): void {
  try {
    window.localStorage.setItem(COMPACT_KEY, String(compact))
  } catch {
    // A browser that blocks storage just forgets the choice.
  }
}

interface EmptyProps {
  filtered: boolean
  onClear: () => void
  /** How many leads HubSpot has, or may have (PLAN-V36), that the "In HubSpot" chip hides now. 0
   * when none are hidden. */
  hidden: number
  onShowHidden: () => void
}

function Empty({ filtered, onClear, hidden, onShowHidden }: EmptyProps) {
  const canStart = useCanWrite('lead_finder.start_run')
  if (!filtered && hidden > 0) {
    return (
      <EmptyState
        title="No new leads yet."
        description={`${pluralise(hidden, 'lead')} already in HubSpot, or possible matches, ${hidden === 1 ? 'is' : 'are'} hidden.`}
        headingLevel={3}
        action={
          <Button type="button" variant="outline" onClick={onShowHidden}>
            Show them
          </Button>
        }
      />
    )
  }
  return filtered ? (
    <EmptyState
      title="No leads match these filters."
      description="Clear a filter or two to see more."
      headingLevel={3}
      action={
        <Button type="button" variant="outline" onClick={onClear}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      title="No leads yet."
      description="Start a run to see companies here."
      headingLevel={3}
      action={
        canStart ? (
          <Button asChild>
            <Link to="/start">Start a run</Link>
          </Button>
        ) : undefined
      }
    />
  )
}

function MapNote({ map }: { map: MapOut | undefined }) {
  if (!map || map.total <= map.items.length) {
    return null
  }
  return (
    <p className="text-caption text-muted-foreground">
      The map shows {formatNumber(map.items.length)} of {pluralise(map.total, 'lead')}. Narrow the
      filters to see the rest.
    </p>
  )
}

const MapSplit = lazy(loadMapSplit)

/** The room the list and the map take, while the code that divides it downloads. */
function MapSplitPending() {
  return (
    <Pending label="Loading the map view.">
      <div className="min-h-[36rem] rounded-lg border bg-card" />
    </Pending>
  )
}

function ResultsContent() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const canReviewWrite = useCanWrite('lead_finder.results')
  const canSendHubSpot = useCanWrite('lead_finder.send_to_hubspot')
  const admin = useIsAdmin()
  const state = readResults(params, { admin })
  const [compact, setCompact] = useState(savedCompact)
  const [active, setActive] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const isMobile = useIsMobile()
  const phone = useMediaQuery(PHONE)
  // The rows' marks (PLAN-V29 T1-4): in their own column, or under the name on a phone. A Viewer
  // sees them as words.
  const rowMarks: RowMarks = useMemo(
    () => ({ place: phone ? 'name' : 'column', canMark: canReviewWrite }),
    [phone, canReviewWrite],
  )
  const queryClient = useQueryClient()

  const go = (next: ResultsState): void => {
    setParams(writeResults(next), { replace: true, preventScrollReset: true })
  }
  const changeFilters = (change: Partial<LeadFilters>): void => {
    go({ ...state, filters: { ...state.filters, ...change }, page: 0 })
  }
  const clearFilters = (): void => {
    go({ ...state, filters: NO_FILTERS, page: 0 })
  }
  const openLead = (id: string): void => {
    setActive(id)
    go({ ...state, lead: id })
  }
  // A pointer resting on a row: the card it opens starts loading (PLAN-V7 C2).
  const startLead = (id: string): void => {
    if (!sparing()) {
      void queryClient.prefetchQuery(leadQueryOptions(id))
    }
  }
  const closeLead = (): void => {
    if (state.lead !== null) {
      go({ ...state, lead: null })
    }
  }

  // The full page opens after the list has dropped the panel from its address, so Back returns to
  // the list as it was (same filters and sort), not to the list with the panel open.
  const openFullPage = (href: string): void => {
    void (async () => {
      await navigate(
        { search: writeResults({ ...state, lead: null }).toString() },
        { replace: true, preventScrollReset: true },
      )
      await navigate(href)
    })()
  }

  const filtersQuery = filterQuery(state.filters)
  const leads = useLeads(listQuery(state))
  const facets = useLeadFacets(filtersQuery)
  const mapView = state.view === 'map'
  // Up to 2,000 pins: asked for in the map view only. A pointer resting on the Map button, or the
  // browser being idle after the page shows, starts it, so the map view opens with its pins.
  const map = useLeadMap(filtersQuery, { enabled: mapView })
  const startMap = (): void => {
    if (!sparing()) {
      void queryClient.prefetchQuery(leadMapQueryOptions(filtersQuery))
    }
  }
  const startParts = useEffectEvent((): void => {
    void loadMapSplit()
    void loadCalendar()
    startMap()
  })
  useEffect(() => (sparing() ? undefined : whenIdle(startParts)), [])
  const filtered = activeFilterCount(state.filters) > 0
  const hiddenInHubSpot = hidesInHubSpot(state.filters) ? (inHubSpotCount(facets.data) ?? 0) : 0
  const activeRow = state.lead ?? active

  const sorting: SortingState = [{ id: state.sort, desc: state.order === 'desc' }]
  const onSortingChange: OnChangeFn<SortingState> = (updater) => {
    const next = typeof updater === 'function' ? updater(sorting) : updater
    const key = SORT_KEYS.find((item) => item === next[0]?.id)
    if (!key) {
      return
    }
    const order = key === state.sort ? (state.order === 'desc' ? 'asc' : 'desc') : FIRST_ORDER[key]
    go({ ...state, sort: key, order, page: 0 })
  }

  const download = async (): Promise<void> => {
    setExporting(true)
    try {
      const file = await fetchLeadsCsv(exportQuery(state))
      saveFile(file.blob, file.filename)
    } catch (error) {
      toastProblem(error)
    } finally {
      setExporting(false)
    }
  }

  const page: LeadPage | undefined = leads.data
  // A lead's row in the list, by its name: where the keyboard goes as the side panel closes.
  const rowOf = (leadId: string): HTMLElement | null =>
    document.querySelector<HTMLElement>(
      `[data-row-id="${CSS.escape(leadId)}"] [data-slot="row-name"]`,
    )
  // A Delete in the side panel takes the lead's row away: the next row becomes the active one (the
  // one before, when it was the last), and the keyboard goes to its name once the panel has closed.
  const leadDeleted = (leadId: string): HTMLElement | null => {
    const rows = page?.items ?? []
    const at = rows.findIndex((row) => row.id === leadId)
    const next = at === -1 ? undefined : (rows[at + 1] ?? rows[at - 1])
    setActive(next?.id ?? null)
    return next ? rowOf(next.id) : null
  }

  // The review page: one run's leads, with tick boxes (PLAN-V9 C3). The ticks stay while you page
  // through the run, and go when you leave it. Each tick keeps whether its lead was sent to
  // HubSpot, for the Delete box's numbers (PLAN-V34 choice 9). A deleted lead can't be ticked.
  const reviewRun = state.filters.run_id
  const [ticked, setTicked] = useState<{
    run: string | null
    ids: ReadonlySet<string>
    sent: ReadonlySet<string>
  }>({ run: null, ids: new Set(), sent: new Set() })
  const selected = useMemo(
    () => (ticked.run === reviewRun ? ticked.ids : new Set<string>()),
    [ticked, reviewRun],
  )
  const sentTicked = useMemo(
    () => (ticked.run === reviewRun ? ticked.sent : new Set<string>()),
    [ticked, reviewRun],
  )
  const pageIds = useMemo(
    () => (page?.items ?? []).filter((row) => !row.deleted_at).map((row) => row.id),
    [page],
  )
  const sentOnPage = useMemo(
    () => new Set((page?.items ?? []).filter((row) => row.status === 'sent').map((row) => row.id)),
    [page],
  )
  const tick: Tick | undefined = useMemo(
    () =>
      reviewRun
        ? {
            selected,
            pageIds,
            onToggle: (id, on) => {
              const next = new Set(selected)
              const sent = new Set(sentTicked)
              if (on) {
                next.add(id)
                if (sentOnPage.has(id)) sent.add(id)
              } else {
                next.delete(id)
                sent.delete(id)
              }
              setTicked({ run: reviewRun, ids: next, sent })
            },
            onTogglePage: (on) => {
              const next = new Set(selected)
              const sent = new Set(sentTicked)
              for (const id of pageIds) {
                if (on) {
                  next.add(id)
                  if (sentOnPage.has(id)) sent.add(id)
                } else {
                  next.delete(id)
                  sent.delete(id)
                }
              }
              setTicked({ run: reviewRun, ids: next, sent })
            },
          }
        : undefined,
    [reviewRun, selected, sentTicked, pageIds, sentOnPage],
  )
  const untick = (ids: string[]): void => {
    const next = new Set(selected)
    const sent = new Set(sentTicked)
    for (const id of ids) {
      next.delete(id)
      sent.delete(id)
    }
    setTicked({ run: reviewRun, ids: next, sent })
  }
  // The bulk add to HubSpot (PLAN-V27 T3-2): every page but the review page, for people who may
  // send. A lead already sent can't be ticked, so "Select all on this page" leaves it out.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set())
  const sendableIds = useMemo(
    () =>
      (page?.items ?? [])
        .filter((row) => row.status !== 'sent' && !row.deleted_at)
        .map((row) => row.id),
    [page],
  )
  const sendTick: Tick | undefined = useMemo(
    () =>
      canSendHubSpot && !reviewRun
        ? {
            selected: chosen,
            pageIds: sendableIds,
            forSending: true,
            onToggle: (id, on) => {
              setChosen((now) => {
                const next = new Set(now)
                if (on) next.add(id)
                else next.delete(id)
                return next
              })
            },
            onTogglePage: (on) => {
              setChosen((now) => {
                const next = new Set(now)
                for (const id of sendableIds) {
                  if (on) next.add(id)
                  else next.delete(id)
                }
                return next
              })
            },
          }
        : undefined,
    [canSendHubSpot, reviewRun, chosen, sendableIds],
  )
  const unchoose = (ids: string[]): void => {
    setChosen((now) => {
      const next = new Set(now)
      for (const id of ids) next.delete(id)
      return next
    })
  }
  const rowTick = reviewRun ? (canReviewWrite ? tick : undefined) : sendTick
  const tickMode: TickMode = rowTick ? (rowTick.forSending ? 'send' : 'review') : 'none'
  const mapPart = (
    <div className="flex flex-col gap-2">
      {map.error ? (
        <ErrorState error={map.error} context="The map couldn't be loaded." />
      ) : (
        <CityMap
          label="Leads on the map"
          points={map.data?.items ?? []}
          activePointId={activeRow}
          onSelectPoint={openLead}
          approximate
          // All of Australia when the leads are spread over cities, else the one city (T3-5).
          wholeCountry={spreadOverCities(map.data?.items ?? [])}
          fitToPoints
        />
      )}
      <MapNote map={map.data} />
    </div>
  )
  const table = (columns: ReturnType<typeof tableColumns>, label: string, dense: boolean) => (
    <TickContext value={rowTick}>
      <RowMarksContext value={rowMarks}>
        <DataTable
          label={label}
          columns={columns}
          data={page?.items ?? []}
          getRowId={(row) => row.id}
          sorting={sorting}
          onSortingChange={onSortingChange}
          page={{ pageIndex: state.page, pageSize: PAGE_SIZE, total: page?.total ?? 0 }}
          onPageChange={(pageIndex) => {
            go({ ...state, page: pageIndex })
          }}
          compact={dense}
          activeRowId={activeRow}
          onActiveRowChange={setActive}
          onOpenRow={openLead}
          onRowIntent={startLead}
          onEscape={closeLead}
          loading={leads.isFetching}
          empty={
            <Empty
              filtered={filtered}
              onClear={clearFilters}
              hidden={hiddenInHubSpot}
              onShowHidden={() => {
                changeFilters({ show_in_hubspot: true })
              }}
            />
          }
        />
      </RowMarksContext>
    </TickContext>
  )

  return (
    <>
      <PageHeader
        icon={Table2}
        tone="lead"
        title="Results"
        description="Every lead, best first. Open one to see why it fits, rule by rule."
        actions={
          <>
            <Segmented
              size="sm"
              aria-label="Show as"
              value={state.view}
              options={[
                { value: 'table', label: 'Table', icon: Table2 },
                {
                  value: 'map',
                  label: 'Map',
                  icon: MapIcon,
                  onPointerEnter: startMap,
                  onFocus: startMap,
                },
              ]}
              onChange={(view) => {
                go({ ...state, view })
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting || (page?.total ?? 0) === 0}
              onClick={() => void download()}
            >
              <Download aria-hidden="true" />
              {exporting ? 'Preparing the CSV.' : 'Download CSV'}
            </Button>
          </>
        }
      />
      {reviewRun && tick ? (
        <ReviewBar
          runId={reviewRun}
          tick={tick}
          inHubSpot={[...selected].filter((id) => sentTicked.has(id)).length}
          onDone={untick}
        />
      ) : null}
      {sendTick ? (
        <SendBar
          selected={chosen}
          onClear={() => {
            setChosen(new Set())
          }}
          onDone={unchoose}
        />
      ) : null}
      {/* The marks sit under the filters' own lines, as one more line about the list. */}
      <div className="flex flex-col gap-2">
        <FilterBar
          filters={state.filters}
          facets={facets.data}
          onChange={changeFilters}
          onClear={clearFilters}
          total={page?.total}
          trailing={
            mapView ? null : (
              <DensityToggle
                compact={compact}
                onCompactChange={(next) => {
                  setCompact(next)
                  saveCompact(next)
                }}
              />
            )
          }
        />
        {/* Nothing to count while the list failed or has no lead: its own box says so. */}
        {leads.error || page?.total === 0 ? null : <MarkCounts query={filtersQuery} />}
      </div>
      {leads.error ? (
        <ErrorState
          error={leads.error}
          context="The leads couldn't be loaded."
          onRetry={() => void leads.refetch()}
        />
      ) : mapView ? (
        isMobile ? (
          // A phone has no room for two columns: the map comes first, then the list.
          <div className="flex flex-col gap-4">
            {mapPart}
            {table(listColumns(tickMode), 'Leads beside the map', true)}
          </div>
        ) : (
          <Suspense fallback={<MapSplitPending />}>
            <MapSplit
              list={table(listColumns(tickMode), 'Leads beside the map', true)}
              map={mapPart}
            />
          </Suspense>
        )
      ) : (
        table(tableColumns(tickMode), 'Leads', compact)
      )}
      {/* On a phone the bulk add's bar is fixed at the bottom: room for it under the page. */}
      {sendTick && isMobile && chosen.size > 0 ? <div aria-hidden="true" className="h-32" /> : null}
      <LeadPanel
        leadId={state.lead}
        onClose={closeLead}
        onOpenFullPage={openFullPage}
        rows={page?.items}
        onDeleted={leadDeleted}
        rowOf={rowOf}
      />
    </>
  )
}

export default function ResultsPage() {
  return (
    <FeatureGuard feature="lead_finder.results" page="Results">
      <ResultsContent />
    </FeatureGuard>
  )
}
