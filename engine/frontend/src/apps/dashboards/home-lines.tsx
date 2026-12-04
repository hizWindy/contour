/**
 * The lines of Home's Reporting card (PLAN-V31 T3-2, choice 25), loaded late inside its frame
 * (`home-card.tsx`): one for each module this person may open, in the server's order (Overview
 * first), with its status and a link into it, whole team.
 *
 * - **The list of modules** (`GET /dashboards?scope=team`), the same request as the tab's switcher,
 *   so opening Reporting from here finds it waiting. Free: counted from our copies and kept on the
 *   server for 5 minutes.
 * - **The status** is the KPI cards' own mark: its word and its icon. A module with no status (its
 *   target is blank) shows none.
 * - **The headline number** is the module's headline KPI as its card shows it (`headline_value`),
 *   right-aligned before the status, with that KPI's name under the module's (`headline_name`). The
 *   server leaves both empty when it couldn't count them just now: the line then has no number.
 * - **While the list comes,** the frame's own room shows (`pending`): this file never imports the
 *   frame, so the build keeps the first visit as it is (`home-shape.ts`).
 */
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { useDashboards } from '@/api/hooks/dashboards'
import type { DashboardModule } from '@/api/types'
import { canOpenDashboard } from '@/auth/can'
// By its own file: the shared pieces' index brings every chart.
import { StatusPill } from '@/components/dashboards/status-pill'
import { cn } from '@/lib/utils'
import { LINE } from './home-shape'
import { dashboardHref, isBuilt } from './params'
import { NONE_TITLE, REPORTING_FAILED } from './words'

function Quiet({ children }: { children: string }) {
  return <p className="border-y px-6 py-3 text-ui text-muted-foreground">{children}</p>
}

/** One module: its name, its headline number and what that counts, and its status. */
function ModuleLine({ module }: { module: DashboardModule }) {
  const name = module.headline_name
  const value = module.headline_value
  const headline = name && value ? { name, value } : null
  return (
    <li>
      <Link
        to={dashboardHref(module.key)}
        className={cn(
          LINE,
          'transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold break-words text-foreground">{module.title}</span>
          {headline ? (
            <span className="text-caption break-words text-muted-foreground">
              <span className="sr-only">, </span>
              {headline.name}
            </span>
          ) : null}
        </span>
        {headline ? (
          <span className="shrink-0 font-semibold text-foreground tabular-nums">
            <span className="sr-only">: </span>
            {headline.value}
          </span>
        ) : null}
        {module.status ? (
          <>
            <span className="sr-only">, </span>
            <StatusPill status={module.status} className="shrink-0" />
          </>
        ) : null}
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}

export interface ReportingLinesProps {
  /** The frame's room for the lines, shown while the list comes. */
  pending: ReactNode
}

export default function ReportingLines({ pending }: ReportingLinesProps) {
  const list = useDashboards('team')
  const me = useMe().data
  if (list.isPending) return pending
  if (list.isError) return <Quiet>{REPORTING_FAILED}</Quiet>
  const modules = list.data.modules.filter(
    (module) => isBuilt(module.key) && canOpenDashboard(me, module.key),
  )
  if (modules.length === 0) return <Quiet>{`${NONE_TITLE}.`}</Quiet>
  return (
    <ul className="flex flex-col divide-y border-y">
      {modules.map((module) => (
        <ModuleLine key={module.key} module={module} />
      ))}
    </ul>
  )
}
