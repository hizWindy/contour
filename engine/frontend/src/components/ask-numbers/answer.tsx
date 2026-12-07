/**
 * One answer of Ask your numbers (PLAN-V35 T5-5, choice 36), as Reporting's panel and the
 * Assistant's card both show it. The server counted it and wrote every sentence; this only lays
 * it out.
 *
 * - **Answered:** the question as the list words it, the number as its report shows it (24px and
 *   600, like a report's own card), its name, its period, whose it is and when it is for, then
 *   the server's sentence, its extra lines, and a link to the report.
 * - **Every other status** is the server's sentence with an icon, never a colour alone:
 *   not on the list, no access, switched off, too many at once, or it failed. The list of what
 *   can be asked is the caller's to show under it (`questions.tsx`).
 * - **AI picked the question:** one quiet line says so, with the Cpu icon. AI never counts.
 * - **Nothing to send:** it is an answer to read, so it has no AI-made mark about sending.
 */
import {
  ArrowRight,
  Ban,
  CircleHelp,
  Cpu,
  Info,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import type { NumbersAnswer, NumbersStatus } from '@/api/hooks/report-helpers'
import { appPath } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { AI_PICKED, openReportWords, SCOPE_WORDS, WHEN_WORDS } from './words'

const STATUS_ICONS: Readonly<Record<Exclude<NumbersStatus, 'answered'>, LucideIcon>> = {
  not_on_list: CircleHelp,
  no_access: Ban,
  off: Info,
  limit: Info,
  failed: TriangleAlert,
}

export interface NumbersAnswerViewProps {
  answer: NumbersAnswer
  /** The link to the report was followed: the panel or the card closes. */
  onOpenReport?: () => void
  className?: string
}

/** Its name, its period, whose it is and, when it isn't today's, when: one quiet line. */
function factsOf(answer: NumbersAnswer): string[] {
  return [
    answer.name,
    answer.period,
    answer.scope ? SCOPE_WORDS[answer.scope] : null,
    answer.when === 'week_ago' ? WHEN_WORDS.week_ago : null,
  ].filter((part): part is string => typeof part === 'string' && part.trim() !== '')
}

function ReportLink({ answer, onOpen }: { answer: NumbersAnswer; onOpen?: () => void }) {
  const href = appPath(answer.link)
  if (href === null || !answer.report) return null
  return (
    <Link
      to={href}
      onClick={onOpen}
      className="inline-flex min-h-6 items-center gap-1 self-start rounded-sm text-ui text-link underline-offset-4 hover:underline touch:min-h-11"
    >
      {openReportWords(answer.report)}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  )
}

export function NumbersAnswerView({ answer, onOpenReport, className }: NumbersAnswerViewProps) {
  if (answer.status !== 'answered') {
    const Icon = STATUS_ICONS[answer.status]
    return (
      <div
        data-slot="numbers-answer"
        data-status={answer.status}
        className={cn('flex flex-col gap-2', className)}
      >
        <p className="flex items-start gap-2 text-ui text-pretty text-foreground">
          <Icon
            aria-hidden="true"
            className={cn(
              'mt-0.5 size-4 shrink-0',
              answer.status === 'failed' ? 'text-destructive-ink' : 'text-muted-foreground',
            )}
          />
          <span>{answer.text}</span>
        </p>
        {/* A count that failed may still name its report: "or open the report". */}
        <ReportLink answer={answer} onOpen={onOpenReport} />
      </div>
    )
  }
  const facts = factsOf(answer)
  const lines = answer.lines.filter((line) => line.trim() !== '')
  return (
    <div
      data-slot="numbers-answer"
      data-status="answered"
      className={cn('flex flex-col gap-2', className)}
    >
      {answer.asked ? (
        <p data-slot="numbers-asked" className="text-caption text-pretty text-muted-foreground">
          {answer.asked}
        </p>
      ) : null}
      {answer.value_text ? (
        <p
          data-slot="numbers-value"
          className="text-title font-semibold text-foreground tabular-nums"
        >
          {answer.value_text}
        </p>
      ) : null}
      {facts.length > 0 ? (
        <p data-slot="numbers-facts" className="text-caption text-muted-foreground">
          {facts.join(' · ')}
        </p>
      ) : null}
      <p className="max-w-prose text-ui text-pretty text-foreground">{answer.text}</p>
      {lines.length > 0 ? (
        <ul
          data-slot="numbers-lines"
          className="flex max-w-prose flex-col gap-0.5 text-caption text-pretty text-muted-foreground"
        >
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      {answer.ai_picked ? (
        <p
          data-slot="numbers-ai-picked"
          className="flex items-start gap-1.5 text-caption text-pretty text-muted-foreground"
        >
          <Cpu aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {AI_PICKED}
        </p>
      ) : null}
      <ReportLink answer={answer} onOpen={onOpenReport} />
    </div>
  )
}
