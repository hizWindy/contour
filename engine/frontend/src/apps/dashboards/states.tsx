/**
 * What the Reporting tab shows when there is no dashboard to draw yet (PLAN-V30 T3-1): while it is
 * counted, when a module isn't built or isn't yours, when Just me can't be used, when nothing is
 * open to you yet, and when a read failed (PLAN-V15's words). Each sits on a frosted card, as every
 * card of the tab does (DESIGN.md "Dashboards"), and an empty state speaks in the serif voice.
 */
import { LayoutDashboard, Lock, UserRound, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { isApiProblem, toApiProblem, type ApiProblem } from '@/api/client'
import { noAccessWords, platformAdminAsker, usePlatformAdminName } from '@/auth/can'
import { DashCard, KpiGrid, ScopeSwitch } from '@/components/dashboards'
import { ErrorState } from '@/components/error-state'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { REPORTING_NAME } from './names'
import { REPORTING_PATH } from './params'
import {
  DASHBOARD_FAILED,
  GO_TO_REPORTING,
  LIST_FAILED,
  LOADING,
  NO_ACCESS_TITLE,
  noneDetail,
  NONE_TITLE,
  NOT_BUILT_DETAIL,
  NOT_BUILT_TITLE,
  SHOW_WHOLE_TEAM,
} from './words'

/** A frosted card with an icon, a title in the serif voice, a line, and the next step. */
function DashNotice({
  icon: Icon,
  title,
  description,
  action,
  slot,
}: {
  icon: LucideIcon
  title: string
  description?: ReactNode
  action?: ReactNode
  slot: string
}) {
  return (
    <DashCard data-slot={slot} className="items-start gap-2 px-6">
      <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
      <h2 className="font-serif text-section text-foreground">{title}</h2>
      {description ? (
        <p className="max-w-prose text-ui text-pretty text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </DashCard>
  )
}

/** A module this website hasn't built, an unknown address, or one the server says isn't built. */
export function NotBuilt() {
  return (
    <DashNotice
      slot="dashboard-not-built"
      icon={LayoutDashboard}
      title={NOT_BUILT_TITLE}
      description={NOT_BUILT_DETAIL}
      action={
        <Button asChild variant="outline">
          <Link to={REPORTING_PATH}>{GO_TO_REPORTING}</Link>
        </Button>
      }
    />
  )
}

/** A module, or the whole tab, without its tick: who to ask. */
export function NoAccess({ name }: { name: string }) {
  const asker = usePlatformAdminName()
  return (
    <DashNotice
      slot="dashboard-no-access"
      icon={Lock}
      title={NO_ACCESS_TITLE}
      description={noAccessWords(name, asker)}
    />
  )
}

/** Just me refused (no HubSpot user, or a module that shows the whole team only): one click back. */
function ScopeRefused({ problem, onWholeTeam }: { problem: ApiProblem; onWholeTeam: () => void }) {
  return (
    <DashNotice
      slot="dashboard-scope-refused"
      icon={UserRound}
      title={problem.title}
      description={problem.detail}
      action={
        <Button type="button" variant="outline" onClick={onWholeTeam}>
          {SHOW_WHOLE_TEAM}
        </Button>
      }
    />
  )
}

/** Nothing is open to this person yet: their ticks open modules that aren't built. */
export function NoneOpen() {
  const asker = usePlatformAdminName()
  return (
    <DashNotice
      slot="dashboard-none"
      icon={LayoutDashboard}
      title={NONE_TITLE}
      description={noneDetail(platformAdminAsker(asker))}
    />
  )
}

/** A refused Just me (409), which the page can put right in one click. */
function isScopeRefusal(error: unknown): error is ApiProblem {
  return (
    isApiProblem(error) &&
    error.status === 409 &&
    (error.code === 'no_hubspot_link' || error.code === 'scope_not_offered')
  )
}

/** One module's failed read, in plain words: not built, not yours, Just me refused, or the rest. */
export function ModuleProblem({
  error,
  name,
  onWholeTeam,
}: {
  error: unknown
  name: string
  onWholeTeam: () => void
}) {
  const problem = toApiProblem(error)
  if (problem.status === 404) return <NotBuilt />
  if (problem.status === 403) return <NoAccess name={name} />
  if (isScopeRefusal(problem)) return <ScopeRefused problem={problem} onWholeTeam={onWholeTeam} />
  return <ErrorState error={error} context={DASHBOARD_FAILED} />
}

/** The list of modules' failed read: not yours, Just me refused, or the rest. */
export function ListProblem({ error, onWholeTeam }: { error: unknown; onWholeTeam: () => void }) {
  const problem = toApiProblem(error)
  if (problem.status === 403) return <NoAccess name={REPORTING_NAME} />
  if (isScopeRefusal(problem)) return <ScopeRefused problem={problem} onWholeTeam={onWholeTeam} />
  return <ErrorState error={error} context={LIST_FAILED} />
}

/** A card's still shape while it loads, at about its real size. */
function CardShape({ lines, className }: { lines: number; className?: string }) {
  return (
    <DashCard className={className}>
      <div className="flex flex-col gap-3 px-(--card-spacing)">
        <Skeleton className="h-5 w-1/3" />
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton key={index} className={index % 2 === 0 ? 'h-4 w-full' : 'h-4 w-4/5'} />
        ))}
      </div>
    </DashCard>
  )
}

/**
 * Whose numbers, while the dashboard is counted: the switch itself, unseen, keeps its real height on
 * every screen (taller for a finger), with a grey block where it will be. On one screen it sits in
 * the title's row.
 */
export function ScopeShape() {
  return (
    <div className="relative">
      <div className="invisible">
        <ScopeSwitch value="team" onChange={() => undefined} />
      </div>
      <Skeleton className="absolute inset-y-0 left-0 w-52" />
    </div>
  )
}

export interface DashboardSkeletonProps {
  /** It offers Whole team and Just me: the switch's room is kept. */
  scoped?: boolean
  /** How many KPI cards: four on BD and Sales, one for each other dashboard on the Overview. */
  cards?: number
  /** Its two charts (none on the Overview). */
  charts?: boolean
  /**
   * One screen's shape (PLAN-V31 choice 28): the question's strip, the KPI cards in one row, then
   * the charts and Do next side by side to the screen's foot.
   */
  oneScreen?: boolean
}

/** One screen's shape while it is counted, as `report-layout.tsx` lays the report out. */
function OneScreenShape({ cards }: { cards: number }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <CardShape lines={1} className="min-h-24" />
      {cards > 0 ? (
        <KpiGrid compact>
          {Array.from({ length: cards }, (_, index) => (
            <CardShape key={index} lines={2} className="min-h-32" />
          ))}
        </KpiGrid>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4">
        <CardShape lines={5} className="min-h-0" />
        <CardShape lines={5} className="min-h-0" />
      </div>
    </div>
  )
}

/**
 * A dashboard while it is counted: the shape of whose numbers (for a module that offers both), the
 * question, the numbers, the two charts and Do next, still and grey, after 200 ms (DESIGN.md
 * "Motion", "Loading"), so nothing jumps when the numbers come. A screen reader hears one line.
 */
export function DashboardSkeleton({
  scoped = true,
  cards = 4,
  charts = true,
  oneScreen = false,
}: DashboardSkeletonProps) {
  if (oneScreen) {
    return (
      // Its shapes fill the screen's height, as the report will.
      <Pending
        label={LOADING}
        className="flex min-h-0 flex-1 flex-col [&>div]:flex [&>div]:min-h-0 [&>div]:flex-1 [&>div]:flex-col"
      >
        <OneScreenShape cards={cards} />
      </Pending>
    )
  }
  return (
    <Pending label={LOADING} className="flex flex-col">
      <div className="flex flex-col gap-6">
        {scoped ? <ScopeShape /> : null}
        <CardShape lines={2} className="min-h-40" />
        {cards > 0 ? (
          <KpiGrid>
            {Array.from({ length: cards }, (_, index) => (
              <CardShape key={index} lines={4} className="min-h-56" />
            ))}
          </KpiGrid>
        ) : null}
        {charts ? (
          <div className="@container">
            <div className="grid grid-cols-1 gap-6 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <CardShape lines={6} className="min-h-80" />
              <CardShape lines={6} className="min-h-80" />
            </div>
          </div>
        ) : null}
        <CardShape lines={5} className="min-h-72" />
      </div>
    </Pending>
  )
}
