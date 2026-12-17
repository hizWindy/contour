/**
 * Each built module's view, by its key (PLAN-V30 T3-1, T4-1 to T4-3), in the switcher's order. A
 * module drops in as one more entry here, and its key in `BUILT_MODULES` (`params.ts`, read by the
 * prefetch without this file's code). A key with no view here shows "This report isn't built
 * yet", and is never asked for.
 */
import type { ReactNode } from 'react'
import type { DashboardsOut } from '@/api/types'
import { CardCodingView } from './card-coding-view'
import { ClaimsView } from './claims-view'
import { LeadsWorkedCard } from './leads-worked'
import { LEADS_WORKED } from './leads-worked-words'
import { OpsView } from './ops-view'
import { TEAM_TITLE } from '@/apps/assistant/weekly/words'
import { OverviewView } from './overview-view'
import type { ReportChart } from './report-layout'
import { SalesView } from './sales-view'
import { StandardView, type ViewProps } from './standard-view'
import { StrategyView } from './strategy-view'
import { TeamWeeksCard } from './team-weeks'

export interface ModuleView {
  /** Draws the module's dashboard. */
  draw: (props: ViewProps) => ReactNode
  /**
   * It offers Whole team and Just me (the server says so too, `DashboardOut.scopes`): while it is
   * counted, the page keeps the switch's room, so nothing jumps when the numbers come.
   */
  scoped: boolean
  /** Its shape while it is counted: how many KPI cards (from the list, for the Overview), and charts. */
  cards: (list: DashboardsOut | undefined) => number
  charts: boolean
}

/**
 * After the BD pipeline's charts: Leads that worked (PLAN-V35 T5-6), then everyone's past weekly
 * reports (T5-2).
 */
const BD_EXTRA: readonly ReportChart[] = [
  {
    key: 'leads-worked',
    title: LEADS_WORKED,
    draw: (compact) => <LeadsWorkedCard compact={compact} />,
  },
  {
    key: 'weekly-reports',
    title: TEAM_TITLE,
    draw: (compact) => <TeamWeeksCard compact={compact} />,
  },
]

/** The Overview's cards: one for each other dashboard on the list. */
function otherModules(list: DashboardsOut | undefined): number {
  return list ? list.modules.filter((module) => module.key !== 'overview').length : 3
}

export const VIEWS: Readonly<Record<string, ModuleView>> = {
  overview: {
    draw: (props) => <OverviewView {...props} />,
    scoped: true,
    cards: otherModules,
    charts: false,
  },
  // The BD pipeline, with Leads that worked and everyone's past weekly reports after its charts
  // (PLAN-V35 T5-6 and T5-2).
  bd: {
    draw: (props) => <StandardView {...props} extra={BD_EXTRA} />,
    scoped: true,
    cards: () => 4,
    charts: true,
  },
  sales: { draw: (props) => <SalesView {...props} />, scoped: true, cards: () => 4, charts: true },
  // Claims (PLAN-V35 T2-5) is for the whole team only: a claim has no HubSpot owner.
  claims: {
    draw: (props) => <ClaimsView {...props} />,
    scoped: false,
    cards: () => 4,
    charts: true,
  },
  // Card coding (PLAN-V35 T3-5) is for the whole team only: a card line has no HubSpot owner.
  card_coding: {
    draw: (props) => <CardCodingView {...props} />,
    scoped: false,
    cards: () => 4,
    charts: true,
  },
  // The whole team only: its jobs have a project manager, not a HubSpot owner (`params.ts`).
  ops: { draw: (props) => <OpsView {...props} />, scoped: false, cards: () => 4, charts: true },
  // The Strategy meeting (PLAN-V38 T7-1), the whole team only: the key projects are the team's.
  strategy: {
    draw: (props) => <StrategyView {...props} />,
    scoped: false,
    cards: () => 4,
    charts: true,
  },
}

/** The module's view, or null when this website hasn't built it. */
export function viewOf(key: string): ModuleView | null {
  return Object.hasOwn(VIEWS, key) ? (VIEWS[key] ?? null) : null
}
