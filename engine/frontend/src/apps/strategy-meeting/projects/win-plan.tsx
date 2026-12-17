/**
 * A project's Win plan tab (PLAN-V38 T6-1 and T6-2, choices 14 and 43; the prototype's panel).
 *
 * - **The win plan,** written ahead each morning by AI from the company's Research report, its
 *   calls and its news: who decides, what to pitch and the main risk, each with its source in one
 *   quiet line, then up to 2 questions to ask in the meeting, with `AiMadeMark`.
 * - **Its sources:** a report opens the report (for the Research tick), a call or a meeting opens
 *   it in HubSpot (not for someone with no HubSpot user), and news names its site: the news item
 *   itself, with its link, is in the Status tab's "In the news".
 * - **When there is none,** the server's words say why, in the serif voice, never a gap: no
 *   Research report yet (with Research's own button for a person who may start one), not written
 *   yet, switched off, AI couldn't, or Research couldn't be read just now (with Try again).
 * - **The handover note** follows it on a project that moved from BD to CR (`handover.tsx`).
 * - **Nothing here asks AI:** the panel's one read brings it all.
 */
import { Link } from 'react-router'
import type {
  StrategyHandover,
  StrategyResearch,
  StrategyWinPlan,
  StrategyWinPlanLine,
} from '@/api/hooks/strategy-projects'
import { reportPath } from '@/apps/research/params'
import { ResearchButton } from '@/apps/research/research-link'
import { useCan } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { EmptyState } from '@/components/empty-state'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AskList, ICONS, QUIET_LINK, WinPlanLines } from '../kit'
import { ASK_IN_THE_MEETING } from '../kit/words'
import { HandoverNote } from './handover'
import { Part } from './panel-part'
import { HOW_WE_WIN, NO_REPORT_LINE, NO_RESEARCH_HERE, NO_WIN_PLAN, TRY_AGAIN } from './panel-words'

/** A line's source: a link where the person may open it, else its words. */
function LineSource({
  line,
  research,
}: {
  line: StrategyWinPlanLine
  research: StrategyResearch | null
}) {
  const canResearch = useCan('companies.research')
  const opensHubSpot = useOpensHubSpot()
  if (line.source_kind === 'report') {
    const reportId = research?.report_id
    if (!canResearch || !reportId) return line.source
    return (
      <Link
        to={reportPath(reportId)}
        className={cn(
          QUIET_LINK,
          'inline-flex max-w-full items-center gap-1 rounded-sm underline underline-offset-4 touch:min-h-11',
        )}
      >
        <span className="text-pretty">{line.source}</span>
        <span aria-hidden="true">→</span>
      </Link>
    )
  }
  if ((line.source_kind === 'call' || line.source_kind === 'meeting') && opensHubSpot) {
    return <SourceLink href={line.source_url} label={line.source} wrap className={QUIET_LINK} />
  }
  return line.source
}

/** The company, as Research's button asks about it: by its HubSpot id when it has one. */
function researchCompany(research: StrategyResearch) {
  return {
    key: research.hubspot_id ?? research.company_name,
    name: research.company_name,
    city: research.city,
    domain: research.domain,
  }
}

function WinPlan({
  plan,
  onRetry,
}: {
  plan: StrategyWinPlan | null | undefined
  onRetry: () => void
}) {
  if (!plan) {
    return (
      <EmptyState
        icon={ICONS.winPlan}
        title={NO_WIN_PLAN}
        description={NO_RESEARCH_HERE}
        headingLevel={3}
      />
    )
  }
  if (plan.state === 'ready') {
    return (
      <div data-slot="win-plan" className="flex flex-col gap-5">
        <Part title={HOW_WE_WIN}>
          <WinPlanLines
            lines={plan.lines}
            source={(line) => <LineSource line={line} research={plan.research} />}
          />
        </Part>
        {plan.questions.length > 0 ? (
          <Part title={ASK_IN_THE_MEETING}>
            <AskList questions={plan.questions} />
          </Part>
        ) : null}
        {plan.ai_written ? <AiMadeMark use /> : null}
      </div>
    )
  }
  if (plan.state === 'no_report') {
    const research = plan.can_research ? plan.research : null
    return (
      <EmptyState
        icon={ICONS.winPlan}
        title={plan.words ?? NO_WIN_PLAN}
        description={NO_REPORT_LINE}
        headingLevel={3}
        action={
          research ? (
            <ResearchButton company={researchCompany(research)} again={false} />
          ) : undefined
        }
      />
    )
  }
  // Waiting, switched off, AI couldn't, or Research couldn't be read: the server says which.
  return (
    <EmptyState
      icon={ICONS.winPlan}
      title={NO_WIN_PLAN}
      description={plan.words ?? undefined}
      headingLevel={3}
      action={
        plan.state === 'unavailable' ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {TRY_AGAIN}
          </Button>
        ) : undefined
      }
    />
  )
}

export interface WinPlanTabProps {
  projectId: string
  plan: StrategyWinPlan | null | undefined
  handover: StrategyHandover | null | undefined
  /** Reads the panel again: Research couldn't be read just now. */
  onRetry: () => void
}

export function WinPlanTab({ projectId, plan, handover, onRetry }: WinPlanTabProps) {
  return (
    <div className="flex flex-col gap-5 pt-2">
      <WinPlan plan={plan} onRetry={onRetry} />
      {handover ? <HandoverNote projectId={projectId} handover={handover} /> : null}
    </div>
  )
}
