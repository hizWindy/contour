/**
 * The BD pipeline's dashboard (PLAN-V30 T3-2): the standard view, with two cards after its charts.
 * It has its own file so `views.tsx` exports only its list.
 */
import { TEAM_TITLE } from '@/apps/assistant/weekly/words'
import { useIsHidden } from '@/auth/can'
import { LeadsWorkedCard } from './leads-worked'
import { LEADS_WORKED } from './leads-worked-words'
import type { ReportChart } from './report-layout'
import { StandardView, type ViewProps } from './standard-view'
import { TeamWeeksCard } from './team-weeks'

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

const BD_NO_WEEKS = BD_EXTRA.filter((card) => card.key !== 'weekly-reports')

/**
 * The BD pipeline. The weekly reports are the Assistant's: while the demo site hides the
 * Assistant their card is left out (PLAN-V39 T4-3). On live the list is `BD_EXTRA`, as it was.
 */
export function BdView(props: ViewProps) {
  const noAssistant = useIsHidden('assistant')
  return <StandardView {...props} extra={noAssistant ? BD_NO_WEEKS : BD_EXTRA} />
}
