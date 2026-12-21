/**
 * Key projects (`/strategy-meeting`, PLAN-V38 Part 2), the tab's first page: "What's on the list,
 * and what needs talking about?". Top to bottom, as the prototype has it:
 *
 * - **The header:** under the subtitle, how fresh the list is and the meeting it is for; at its
 *   right, Sync with HubSpot, Export to Excel, Meeting settings and Start meeting (`header.tsx`,
 *   PLAN-V40 choice 40).
 * - **The tiles** on faint glass: Now, This quarter (with Part 6's likely range, `likely.tsx`) and
 *   Changed since the last meeting, then the monthly check for the Run tick once there is one
 *   (`tiles.tsx`).
 * - **Talk about these first** (`talk-first.tsx`).
 * - **The list:** its two tabs, Everyone or Mine, the search with "Add to Key projects" beside it
 *   for the Run tick (PLAN-V40 choice 38), the sections and the rows (`list.tsx`), and the page's
 *   last lines: the deals not shown, and where a row is changed.
 * - **A project's panel** at `?project=<id>` (`panel.tsx`), with its tab at `?panel=`, and Previous
 *   and Next through the list as it shows, filters included (PLAN-V40 choice 42): a step changes
 *   the address, so Back steps back, and keeps the panel's tab. On a phone the panel is a sheet
 *   with a history step of its own, so there a step changes the address in place and Back closes
 *   the sheet, as it does on every sheet.
 * - **The Run tick's pop-ups:** Set up, Add, Meeting settings and Keep the list right (a Viewer
 *   reads the last), whose code loads only when one is near.
 * - **`?changed=1`** (the Strategy meeting report's Dates slipped, PLAN-V38 T7-1) opens it with
 *   "Show only these" on, when something changed since the last meeting.
 *
 * Every state (choice 37): loading (the app's skeletons, after 200ms), a failed read with Try
 * again, the first visit ("No key projects yet." with "Set up Key projects" for the Run tick), no
 * meeting yet, AI off (the cards keep code's reasons), no HubSpot user (Mine says why), HubSpot
 * down (the copy is old: the page says from when), and a Viewer or a Join tick alone, who reads.
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { prefetchListCheck } from '@/api/hooks/strategy-check'
import {
  projectPanelQueryOptions,
  useKeyProjects,
  type StrategyGroupKey,
  type StrategyProjects,
  type StrategySectionKey,
} from '@/api/hooks/strategy-projects'
import { useCan, useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { useNoHubSpotUser } from '@/auth/hubspot-user'
import { sheetStepState } from '@/components/bottom-sheet/back-step'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonCard } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAfter } from '@/lib/use-after'
import { TileRow } from '../kit'
import {
  KEY_PROJECTS,
  KEY_PROJECTS_QUESTION,
  RUN_TICK,
  STRATEGY_MEETING,
  STRATEGY_TICKS,
  TAB_ICONS,
} from '../names'
import { firstUsable, listPlace, makeFocusKeeper, placesAround } from './focus-keeper'
import { HeaderActions, UpToDate } from './header'
import { KeyProjectList } from './list'
import {
  copyIsStale,
  findProject,
  NO_FILTERS,
  shownIds,
  STARTS_FOLDED,
  stepsIn,
  type Filters,
} from './model'
import { NowTile } from './now-tile'
import { ProjectPanel } from './panel'
import {
  closePanel,
  openPanel,
  PROJECT_PARAM,
  readPanelTab,
  writePanelTab,
  type PanelTab,
} from './panel-tab'
import { TalkFirst } from './talk-first'
import { ChangedTile, CheckTile, QuarterTile } from './tiles'
import {
  EMPTY_JOIN_LINE,
  EMPTY_RUN_LINE,
  HUBSPOT_DOWN_LINE,
  hubspotDownTitle,
  LOADING_PROJECTS,
  meetingLine,
  NEVER_COPIED_LINE,
  NO_KEY_PROJECTS_YET,
  TO_CHANGE_A_ROW,
  notShownWords,
  PROJECTS_FAILED,
  SET_UP_KEY_PROJECTS,
  STALE_AFTER_HOURS,
} from './words'

const loadSetUp = () => import('./set-up')
const loadSettings = () => import('./settings')
const loadCheck = () => import('./list-check')
const SetUpKeyProjects = lazy(() =>
  loadSetUp().then((module) => ({ default: module.SetUpKeyProjects })),
)
const AddToKeyProjects = lazy(() =>
  loadSetUp().then((module) => ({ default: module.AddToKeyProjects })),
)
const MeetingSettings = lazy(() =>
  loadSettings().then((module) => ({ default: module.MeetingSettings })),
)
const KeepTheListRight = lazy(() =>
  loadCheck().then((module) => ({ default: module.KeepTheListRight })),
)

type PopUpName = 'set-up' | 'add' | 'settings' | 'check'

/** The page's shape under the tiles while the list loads: the cards, the tabs, then a section. */
function Loading() {
  return (
    <Pending label={LOADING_PROJECTS} className="flex flex-col gap-6">
      <Skeleton className="h-6 w-56" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-11 w-full max-w-md" />
      <SkeletonCard lines={6} />
    </Pending>
  )
}

/** A tile's room while the list loads, grey only after 200ms, as `Pending` keeps it. */
function TileRoom() {
  const shown = useAfter()
  return (
    <div aria-hidden="true" className="min-h-32">
      {shown ? <Skeleton className="h-full min-h-32 animate-in rounded-lg fade-in-0" /> : null}
    </div>
  )
}

/** HubSpot down: from when the copy is, and that the page still works from it. */
function HubSpotDown({ list }: { list: StrategyProjects }) {
  return (
    <div
      role="status"
      data-slot="hubspot-down"
      className="flex gap-3 rounded-lg border border-review bg-review-soft px-4 py-3 text-ui text-review-ink"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-semibold">{hubspotDownTitle(list.copied_at, list.today)}</p>
        <p className="text-pretty">{list.copied_at ? HUBSPOT_DOWN_LINE : NEVER_COPIED_LINE}</p>
      </div>
    </div>
  )
}

/** The page's last lines: the deals not shown, and where a row is changed. */
function LastLines({ list }: { list: StrategyProjects }) {
  return (
    <div className="flex flex-col gap-1 text-caption text-pretty text-muted-foreground">
      {list.not_shown && list.not_shown.count > 0 ? (
        <p data-slot="not-shown">{notShownWords(list.not_shown.count)}</p>
      ) : null}
      <p>{TO_CHANGE_A_ROW}</p>
    </div>
  )
}

function KeyProjects() {
  const projects = useKeyProjects()
  const list = projects.data
  const canRun = useCanWrite(RUN_TICK)
  // The Run tick, a Viewer's too: the server sends the monthly check's tile only to them.
  const runReads = useCan(RUN_TICK)
  const client = useQueryClient()
  const noHubSpotUser = useNoHubSpotUser()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const openId = params.get(PROJECT_PARAM)
  const tab: StrategyGroupKey = params.get('tab') === 'cr' ? 'cr' : 'bd'
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [folded, setFolded] = useState<ReadonlySet<StrategySectionKey>>(STARTS_FOLDED)
  // `?changed=1` (the Strategy meeting report's Dates slipped, PLAN-V38 T7-1) opens the list with
  // "Show only these" on, once it is read, when something changed since the last meeting.
  const [askedChanged, setAskedChanged] = useState(params.get('changed') === '1')
  if (askedChanged && list) {
    setAskedChanged(false)
    if ((list.changes?.projects ?? 0) > 0) {
      setFilters({ ...filters, changed: true })
      setFolded(new Set())
    }
  }
  const [popUp, setPopUp] = useState<PopUpName | null>(null)
  // A pop-up stays drawn once opened, so it closes with its own motion.
  const [seen, setSeen] = useState<ReadonlySet<PopUpName>>(new Set())
  // What opened the panel, to give the focus back to as it closes.
  const opener = useRef<HTMLElement | null>(null)
  const [lastOpen, setLastOpen] = useState<string | null>(openId)
  if (openId && openId !== lastOpen) setLastOpen(openId)
  // Where the focus goes when what had it goes: a row taken off, or Set up's button once the list
  // has projects. Each time the list comes again, a focus lost with them is put back.
  const [keeper] = useState(makeFocusKeeper)
  const setUpButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    keeper.settle()
  }, [keeper, list])

  const openPopUp = (name: PopUpName): void => {
    setSeen((all) => new Set(all).add(name))
    setPopUp(name)
  }

  const changeFilters = (next: Filters): void => {
    // A new search, Mine or "Show only these" opens every section again (choice 16).
    const narrower =
      (next.words.trim() !== '' && next.words !== filters.words) ||
      (next.who === 'mine' && filters.who !== 'mine') ||
      (next.changed && !filters.changed)
    if (narrower) setFolded(new Set())
    setFilters(next)
  }

  /** The address with this project's panel open, and its row in sight: its section, its tab. */
  const showProject = (id: string, keepTab: boolean): URLSearchParams => {
    const project = findProject(list, id)
    if (project && folded.has(project.section)) {
      setFolded((all) => {
        const open = new Set(all)
        open.delete(project.section)
        return open
      })
    }
    const next = openPanel(params, id, { keepTab })
    // Its row shows: on its group's tab.
    if (project?.group === 'cr') next.set('tab', 'cr')
    else if (project) next.delete('tab')
    return next
  }

  const openProject = (id: string, tab: PanelTab = 'status'): void => {
    const active = document.activeElement
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null
    // From a row or a card's name the panel opens on Status; "Open the action" on Actions.
    const next = writePanelTab(showProject(id, false), tab)
    if (id === openId && (tab === 'status' || readPanelTab(params) === tab)) return
    void navigate({ search: `?${next.toString()}` }, { preventScrollReset: true })
  }

  /**
   * Previous or Next: the panel shows that project, on the tab it is on. A step back for the
   * browser's Back button on a laptop. On a phone the panel's sheet has its own history step, so
   * the address changes in place there, and Back closes the sheet.
   */
  const stepTo = (id: string): void => {
    // The focus goes back to the row of the project that is open as the panel closes.
    opener.current = null
    const next = showProject(id, true)
    const step = sheetStepState()
    void navigate(
      { search: `?${next.toString()}` },
      { preventScrollReset: true, replace: step !== undefined, state: step },
    )
    // Its row comes into sight in the list beside the panel, once it is drawn.
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)
      if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
    })
  }

  const closeProject = (): void => {
    setParams(closePanel(params), { replace: true, preventScrollReset: true })
  }

  /**
   * Taken off the list: its row goes once the list comes again, so the focus moves on from it.
   * The panel closes itself right after, its own way (`take-off.tsx`).
   */
  const takenOff = (): void => {
    const around = openId ? placesAround(openId) : []
    keeper.hold('take-off', () => [...around, listPlace(), setUpButton.current])
    opener.current = null
  }

  const returnFocus = (): HTMLElement | null => {
    const before = opener.current
    if (before?.isConnected) return before
    const movedOn = keeper.place('take-off')
    if (movedOn) return movedOn
    return lastOpen
      ? document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(lastOpen)}"] button`)
      : null
  }

  /**
   * Where a pop-up gives the focus when the button that opened it has gone, as Set up's "Add to
   * Key projects" has once Set up closes: the list, or Set up on the first visit.
   */
  const popUpPlaces = (): (HTMLElement | null)[] => [listPlace(), setUpButton.current]
  const popUpReturn = (): HTMLElement | null => firstUsable(popUpPlaces())
  const popUpClosed = (): void => {
    // Once its deals are on the list, the first visit's Set up goes, and the list takes the focus.
    keeper.hold('pop-up', popUpPlaces)
  }

  // Previous and Next follow the list as it shows: both groups' sections, the filters included.
  const place = list ? stepsIn(shownIds(list, filters), openId) : null
  const steps = place
    ? {
        ...place,
        onStep: stepTo,
        onNear: (id: string) => void client.prefetchQuery(projectPanelQueryOptions(id)),
      }
    : null

  const stale = list ? copyIsStale(list.copied_at, STALE_AFTER_HOURS) : false
  const empty = list !== undefined && list.count === 0
  const failed = projects.error !== null && !list
  const loading = !failed && !list
  const full = list !== undefined && !empty

  return (
    <>
      <PageHeader
        icon={TAB_ICONS.keyProjects}
        title={KEY_PROJECTS}
        description={KEY_PROJECTS_QUESTION}
        meta={
          list ? (
            // Each on a line of its own: how fresh the list is, then the meeting it is for.
            <div className="flex min-w-0 flex-col gap-1">
              <UpToDate list={list} stale={stale} />
              <p className="text-caption text-pretty text-muted-foreground">
                {meetingLine(list.meeting_on, list.meeting_at, list.count, list.today)}
              </p>
            </div>
          ) : null
        }
        actions={
          <HeaderActions
            list={list}
            canRun={canRun}
            onSettings={() => {
              openPopUp('settings')
            }}
            onSettingsNear={() => void loadSettings()}
          />
        }
      />

      {list && stale ? <HubSpotDown list={list} /> : null}

      {/* The Now tile stays where it is whatever the list does: alone, a tile wide, while the
          list fails or is empty; with two tiles' room while it loads (three for the Run tick,
          whose row usually has the monthly check too); then with its tiles. */}
      <TileRow className={full || loading ? undefined : 'max-w-sm'}>
        <NowTile />
        {loading ? <TileRoom /> : null}
        {loading ? <TileRoom /> : null}
        {loading && runReads ? <TileRoom /> : null}
        {full ? <QuarterTile list={list} onOpenProject={openProject} /> : null}
        {full ? (
          <ChangedTile
            list={list}
            on={filters.changed}
            onToggle={() => {
              changeFilters({ ...filters, changed: !filters.changed })
            }}
          />
        ) : null}
        {full && list.list_check ? (
          <CheckTile
            check={list.list_check}
            today={list.today}
            onReview={() => {
              openPopUp('check')
            }}
            onReviewNear={() => {
              void loadCheck()
              prefetchListCheck(client)
            }}
          />
        ) : null}
      </TileRow>

      {failed ? (
        <ErrorState
          error={projects.error}
          context={PROJECTS_FAILED}
          onRetry={() => void projects.refetch()}
        />
      ) : !list ? (
        <Loading />
      ) : empty ? (
        <>
          <EmptyState
            icon={TAB_ICONS.keyProjects}
            title={NO_KEY_PROJECTS_YET}
            description={canRun ? EMPTY_RUN_LINE : EMPTY_JOIN_LINE}
            action={
              canRun ? (
                <Button
                  ref={setUpButton}
                  type="button"
                  onClick={() => {
                    openPopUp('set-up')
                  }}
                  onPointerEnter={() => void loadSetUp()}
                  onFocus={() => void loadSetUp()}
                >
                  {SET_UP_KEY_PROJECTS}
                </Button>
              ) : undefined
            }
          />
          <LastLines list={list} />
        </>
      ) : (
        <>
          <TalkFirst list={list} openId={openId} onOpen={openProject} />
          <KeyProjectList
            list={list}
            tab={tab}
            onTabChange={(next) => {
              const search = new URLSearchParams(params)
              if (next === 'bd') search.delete('tab')
              else search.set('tab', next)
              setParams(search, { replace: true, preventScrollReset: true })
            }}
            filters={filters}
            onFiltersChange={changeFilters}
            folded={folded}
            onFold={(section, open) => {
              setFolded((all) => {
                const next = new Set(all)
                if (open) next.delete(section)
                else next.add(section)
                return next
              })
            }}
            openId={openId}
            onOpen={openProject}
            noHubSpotUser={noHubSpotUser}
            canRun={canRun}
            onAdd={() => {
              openPopUp('add')
            }}
            onAddNear={() => void loadSetUp()}
          />
          <LastLines list={list} />
        </>
      )}

      <ProjectPanel
        projectId={openId}
        start={findProject(list, openId)}
        list={list}
        canRun={canRun}
        onClose={closeProject}
        onTakenOff={takenOff}
        returnFocus={returnFocus}
        steps={steps}
      />

      {canRun && list ? (
        <Suspense fallback={null}>
          {seen.has('set-up') ? (
            <SetUpKeyProjects
              open={popUp === 'set-up'}
              onOpenChange={(open) => {
                if (!open) popUpClosed()
                setPopUp(open ? 'set-up' : null)
              }}
              today={list.today}
              onAddInstead={() => {
                openPopUp('add')
              }}
              returnFocus={popUpReturn}
            />
          ) : null}
          {seen.has('add') ? (
            <AddToKeyProjects
              open={popUp === 'add'}
              onOpenChange={(open) => {
                if (!open) popUpClosed()
                setPopUp(open ? 'add' : null)
              }}
              today={list.today}
              returnFocus={popUpReturn}
            />
          ) : null}
          {seen.has('settings') ? (
            <MeetingSettings
              open={popUp === 'settings'}
              onOpenChange={(open) => {
                setPopUp(open ? 'settings' : null)
              }}
              list={list}
              today={list.today}
            />
          ) : null}
        </Suspense>
      ) : null}

      {/* Keep the list right: the Run tick's, and a Viewer with it reads. */}
      {list && seen.has('check') ? (
        <Suspense fallback={null}>
          <KeepTheListRight
            open={popUp === 'check'}
            onOpenChange={(open) => {
              setPopUp(open ? 'check' : null)
            }}
            today={list.today}
            canChange={canRun}
          />
        </Suspense>
      ) : null}
    </>
  )
}

export default function KeyProjectsPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <KeyProjects />
    </FeatureGuard>
  )
}
