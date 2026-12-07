/**
 * The Dashboards' shared pieces (PLAN-V30 T3-3; DESIGN.md "Dashboards"). Presentational only:
 * each takes plain props shaped like the server's JSON (./types), and the page wires the data,
 * the address and what a click does.
 *
 *   DashboardSurface  the ground: soft colour fields and contour lines behind frosted cards
 *   DashCard          a frosted card, for anything a dashboard adds of its own
 *   QuestionCard      "This report answers", the question, and today's answer
 *   KpiCard, KpiGrid  one number with its status, target, pace, change, trend and meaning
 *   StatusPill        On track, Watch, Behind or Needs you, with its icon (StatusIcon alone)
 *   TrendLine         the last 8 weeks, with the weeks in words for a screen reader
 *   TargetBar         a number against its target, with today's pace and a forecast
 *   FunnelChart       steps that can be picked, with the biggest drop marked
 *   BarRows           bars that can be picked, with a part, a tick or a lit row
 *   ChartCard         the frame and key (ChartKey) of any chart
 *   ChartTabs         one screen's charts: the main one open, each other a tab beside it
 *   DoNextList        rows with one-click next steps, and a button for a group
 *   DoNextGlance      one screen's top 3 rows, with "See all 8" opening the whole list
 *   ScopeSwitch       Whole team or Just me
 *   ModuleSwitcher    the dashboards as tabs, Overview first, and the star
 *
 * The Dashboards pages load late (by their route), so this one file is fine to import from.
 */
export { BarRows, type BarKeyWords, type BarRowsProps } from './bar-rows'
export { ChartCard, ChartKey, type ChartCardProps, type KeyItem, type KeyMark } from './chart-card'
export { ChartTabs, type ChartTab, type ChartTabsProps } from './chart-tabs'
export { DashCard, type DashCardProps } from './dash-card'
export {
  DoNextGroups,
  DoNextList,
  GroupHead,
  type DoNextGroupsProps,
  type DoNextListProps,
  type GroupHeadProps,
} from './do-next'
export { DoNextGlance, type DoNextGlanceProps } from './do-next-glance'
export { FunnelChart, type FunnelChartProps } from './funnel'
export { KpiCard, KpiGrid, type KpiCardProps, type KpiGridProps } from './kpi-card'
export { ModuleSwitcher, type ModuleSwitcherProps } from './module-switcher'
export {
  amountOf,
  biggestDropKey,
  scaleMax,
  shareOf,
  trendFormat,
  trendSummary,
  valueWords,
} from './numbers'
export { ProgressRows, type ProgressRowsProps } from './progress-rows'
export { QuestionCard, type QuestionCardProps } from './question-card'
export { ScopeSwitch, type ScopeSwitchProps } from './scope-switch'
export { isDashStatus, STATUS_META, STATUS_ORDER, statusLabel, type StatusMeta } from './status'
export { StatusIcon, StatusPill, type StatusIconProps, type StatusPillProps } from './status-pill'
export { DashboardSurface, type DashboardSurfaceProps } from './surface'
export { inSwitcherOrder, OVERVIEW } from './switcher'
export { TargetBar, type TargetBarProps } from './target-bar'
export { TrendLine, type TrendLineProps } from './trend-line'
export type * from './types'
export { DashNumber, type DashNumberProps } from './value'
export * as dashboardWords from './words'
