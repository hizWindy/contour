/**
 * The Reporting tab (PLAN-V30 T3-1 and T4-1 to T4-3; "Decided in chat" 1 to 6; choices 2 and 18
 * to 27; named Reporting, at `/reporting`, since PLAN-V31 T3-1): the Overview, the BD pipeline and
 * the Sales pipeline. Built, waiting for Al-khair's look against the design canvas's page 3 (TBC).
 *
 * - **Which dashboards:** the ones the server lists for my ticks (`GET /dashboards`), Overview
 *   first. One means no switcher: the page opens straight on it, with its own name as the title.
 *   Two or more get the switcher (tabs, with their status), and the star at its end makes the open
 *   one open first (`PUT /dashboards/star`; hidden while nobody can be signed in).
 * - **`/reporting`** opens my star, else the server's first (one this website has built), and
 *   moves on to its own address.
 * - **Whose numbers:** "Whole team" or "Just me", for a module that offers both, kept in the
 *   address (`?scope=me`). Without a HubSpot user, "Just me" is greyed out with the server's reason.
 * - **One request for each dashboard** (`GET /dashboards/{module}`), started with the page's code
 *   (`prefetch.ts`). Each module's view is in `views.tsx`: a module this website hasn't built says
 *   so plainly, and is never asked for.
 * - **Every state:** a still skeleton while it is counted, the errors in plain words (not built,
 *   not yours, Just me refused, the rest with PLAN-V15's error box), and empty states in the serif
 *   voice.
 *
 * - **One screen** (PLAN-V31 choice 28, `one-screen.ts`): on a laptop's screen the title, the tabs
 *   and Whose numbers share one row, and BD and Sales fill the screen's height and no more
 *   (`report-layout.tsx`). The row stays one line: the tabs take the room the rest leave, and
 *   scroll sideways inside it with the open tab in view, as tabs that don't fit do elsewhere (7
 *   reports for a Platform admin don't fit at 1280px). Narrower, each is a row of its own and the
 *   page scrolls, as before.
 *
 * - **Ask your numbers** (PLAN-V35 T5-5, `ask.tsx`): a button in the title's row opens a side
 *   panel with the fixed questions and a box. Nothing shows while the helper is switched off.
 *
 * Everything sits on the tab's own ground, soft colour fields and contour lines under frosted cards
 * (`DashboardSurface`, DESIGN.md "Dashboards").
 */
import { LayoutDashboard } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useDashboard, useDashboards, useStarDashboard } from '@/api/hooks/dashboards'
import type { DashboardKey, DashboardScope, DashboardsOut } from '@/api/types'
import { DASHBOARD_FEATURES } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import {
  DashboardSurface,
  dashboardWords,
  ModuleSwitcher,
  ScopeSwitch,
  type DashModule,
} from '@/components/dashboards'
import { PageHeader } from '@/components/page-header'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { AskNumbers } from './ask'
import { REPORTING_NAME } from './names'
import { useOneScreen } from './one-screen'
import {
  dashboardHref,
  isBuilt,
  moduleName,
  openingOf,
  readScope,
  scopeFor,
  writeScope,
} from './params'
import {
  DashboardSkeleton,
  ListProblem,
  ModuleProblem,
  NoneOpen,
  NotBuilt,
  ScopeShape,
} from './states'
import { viewOf } from './views'
import { opensFirstWords, UNDO } from './words'

/**
 * The page's frame: the tab's ground, its title (with the tabs and Whose numbers beside it on one
 * screen, `actions`), then what the page shows. `fits`: the page is the screen's height, under the
 * top bar and the page's own padding (24px above and below), so the report fills it and the page
 * never scrolls. `oneLine`: the title and its row never wrap, and the row takes the room left.
 */
function Frame({
  title,
  actions,
  fits = false,
  oneLine = false,
  children,
}: {
  title: string
  actions?: ReactNode
  fits?: boolean
  oneLine?: boolean
  children: ReactNode
}) {
  const oneScreen = useOneScreen()
  return (
    <DashboardSurface
      className={cn(oneScreen && 'gap-4', fits && 'h-[calc(100svh-6.5rem)] min-h-0 flex-none')}
    >
      <PageHeader
        icon={LayoutDashboard}
        title={title}
        actions={actions}
        className={oneLine ? 'flex-nowrap' : undefined}
        actionsClassName={oneLine ? 'min-w-0 flex-1 justify-end' : undefined}
      />
      {children}
    </DashboardSurface>
  )
}

/**
 * `/reporting`: my star, else the server's first (a built one, `openingOf`), at its own address,
 * keeping whose numbers.
 */
function OpensFirst({ scope }: { scope: DashboardScope }) {
  const [search, setSearch] = useSearchParams()
  const list = useDashboards(scope)
  const opening = list.data ? openingOf(list.data) : null
  if (opening !== null) {
    return <Navigate to={dashboardHref(opening, scope)} replace />
  }
  const wholeTeam = (): void => {
    setSearch(writeScope(search, 'team'), { replace: true, preventScrollReset: true })
  }
  return (
    <Frame title={REPORTING_NAME}>
      {list.data ? (
        <NoneOpen />
      ) : list.error ? (
        <ListProblem error={list.error} onWholeTeam={wholeTeam} />
      ) : (
        <DashboardSkeleton />
      )}
    </Frame>
  )
}

/** The switcher's tabs, from the server's list. */
function tabsOf(list: DashboardsOut | undefined): DashModule[] {
  return (list?.modules ?? []).map((module) => ({
    key: module.key,
    label: module.title,
    status: module.status,
    amber: module.amber,
  }))
}

/** The star: at once, with Undo; a refusal puts the old one back and says why. */
function useStar(list: DashboardsOut | undefined): ((key: string | null) => void) | null {
  const star = useStarDashboard()
  if (!list?.can_star) return null
  const titleOf = (key: DashboardKey | null): string | null =>
    list.modules.find((module) => module.key === key)?.title ?? null
  const save = (module: DashboardKey | null, undo: DashboardKey | null | undefined): void => {
    star.mutate(
      { module },
      {
        onSuccess: (saved) => {
          const title = titleOf(saved.opens)
          if (!title || undo === undefined) return
          toast(opensFirstWords(title), {
            action: {
              label: UNDO,
              onClick: () => {
                save(undo, undefined)
              },
            },
          })
        },
        onError: toastProblem,
      },
    )
  }
  return (key) => {
    // Only a module on the list can be starred: its key, as the server types it.
    const module = key === null ? null : (list.modules.find((one) => one.key === key)?.key ?? null)
    if (key !== null && module === null) return
    save(module, list.star)
  }
}

/** `/reporting/{module}`: one dashboard, with the switcher when there are two or more. */
function ModulePage({ moduleKey, scope }: { moduleKey: string; scope: DashboardScope }) {
  const [search, setSearch] = useSearchParams()
  const list = useDashboards(scope)
  const view = viewOf(moduleKey)
  const built = view !== null && isBuilt(moduleKey)
  // A team-only report (Ops) is the whole team's, whatever the address says.
  const asked = scopeFor(moduleKey, scope)
  const dashboard = useDashboard(built ? moduleKey : null, asked)
  const onStar = useStar(list.data)

  const tabs = tabsOf(list.data)
  const listed = list.data?.modules.find((module) => module.key === moduleKey)
  const name = dashboard.data?.title ?? listed?.title ?? moduleName(moduleKey)
  // With the switcher, the tabs name the open dashboard, as Admin's do.
  const title = tabs.length >= 2 ? REPORTING_NAME : name
  const setScope = (next: DashboardScope): void => {
    setSearch(writeScope(search, next), { replace: true, preventScrollReset: true })
  }
  const justMeReason =
    list.data && !list.data.just_me
      ? (list.data.just_me_note ?? dashboardWords.NO_HUBSPOT_USER)
      : null
  // On one screen the tabs and Whose numbers sit in the title's row; BD and Sales fit the screen.
  const oneScreen = useOneScreen()
  const fits = oneScreen && built && view.charts
  const scoped = dashboard.data ? dashboard.data.scopes.length > 1 : null
  const scopeSwitch =
    scoped === true ? (
      <ScopeSwitch value={scope} onChange={setScope} justMeReason={justMeReason} />
    ) : null
  const switcher =
    tabs.length >= 2 ? (
      <ModuleSwitcher
        modules={tabs}
        value={moduleKey}
        hrefFor={(key) => dashboardHref(key, scope)}
        starred={list.data?.star ?? null}
        onStar={onStar}
        // In the title row it gives way: its tabs scroll sideways in the room the rest leave.
        className={oneScreen ? 'min-w-0 border-b-0' : undefined}
      />
    ) : null
  // Ask your numbers (PLAN-V35 T5-5): a button in the title's row, so a report stays on one
  // screen. It comes first in the row, so the tabs and the switch never move when it shows.
  const ask = <AskNumbers />
  // While the numbers are counted, the switch's room is kept beside the tabs.
  const waitingScope =
    oneScreen && built && !dashboard.data && !dashboard.error && view.scoped ? <ScopeShape /> : null

  let body: ReactNode
  if (!built) {
    body = <NotBuilt />
  } else if (dashboard.error) {
    body = (
      <ModuleProblem
        error={dashboard.error}
        name={name}
        onWholeTeam={() => {
          setScope('team')
        }}
      />
    )
  } else if (dashboard.data) {
    const waiting = dashboard.isPlaceholderData
    body = (
      <>
        {oneScreen ? null : scopeSwitch}
        <div
          aria-busy={waiting || undefined}
          data-slot="dashboard-body"
          className={cn(
            'flex flex-col transition-opacity duration-150',
            oneScreen ? 'gap-4' : 'gap-6',
            fits && 'min-h-0 flex-1',
            waiting && 'opacity-60',
          )}
        >
          {/* A new module or scope starts the view afresh: no step stays picked. */}
          <Fragment key={`${moduleKey}:${asked}`}>
            {view?.draw({ dashboard: dashboard.data, scope: asked })}
          </Fragment>
        </div>
      </>
    )
  } else {
    body = (
      <DashboardSkeleton
        // On one screen the switch's room is kept in the title's row instead.
        scoped={oneScreen ? false : view?.scoped}
        cards={view?.cards(list.data)}
        charts={view?.charts}
        oneScreen={fits}
      />
    )
  }

  // One screen's title row: one line, whatever the number of reports.
  const titleRow = oneScreen && Boolean(switcher || scopeSwitch || waitingScope)

  return (
    <Frame
      title={title}
      fits={fits}
      oneLine={titleRow}
      actions={
        titleRow ? (
          <div
            data-slot="title-row"
            className={cn(
              'flex min-w-0 flex-1 justify-end gap-x-4',
              // Just me's reason wraps under the switch: the row's controls stay level at its top.
              scopeSwitch && justMeReason ? 'items-start' : 'items-center',
            )}
          >
            {ask}
            {switcher}
            {scopeSwitch ?? waitingScope}
          </div>
        ) : (
          ask
        )
      }
    >
      {oneScreen ? null : switcher}
      {/* The list's failure, unless the dashboard already says the same thing. */}
      {list.error && !dashboard.error ? (
        <ListProblem
          error={list.error}
          onWholeTeam={() => {
            setScope('team')
          }}
        />
      ) : null}
      {body}
    </Frame>
  )
}

function Dashboards() {
  const { module } = useParams()
  const [search] = useSearchParams()
  const scope = readScope(search)
  return module === undefined ? (
    <OpensFirst scope={scope} />
  ) : (
    <ModulePage moduleKey={module} scope={scope} />
  )
}

export default function DashboardsPage() {
  return (
    <FeatureGuard feature={DASHBOARD_FEATURES} page={REPORTING_NAME}>
      <Dashboards />
    </FeatureGuard>
  )
}
