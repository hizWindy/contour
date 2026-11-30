/**
 * A research while it runs (PLAN-V29 T3-3, choice 21): each finding as it arrives, from the
 * report's findings stream (`use-findings.ts`), with its source's link. New lines join at the end,
 * so nothing moves while it is read. The report follows on the same page when the research ends.
 *
 * - **Status:** a still dot in the progress colour, and when it started and who started it
 *   (DESIGN.md: nothing pulses).
 * - **A company it couldn't research** (the run's `company_failed` or `company_skipped`) says so
 *   with the run's own reason. The page then shows the report as failed, with why.
 * - **A screen reader** hears the page's one live line (`report.tsx`), never each finding.
 */
import { CircleAlert } from 'lucide-react'
import { useId } from 'react'
import type { ReportRow } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { Card } from '@/components/ui/card'
import type { FeedItem } from '@/hooks/run-events'
import { useFindings, type FindingsCheck } from './use-findings'
import {
  checkingWords,
  couldNotWords,
  FILLING,
  FINDINGS_SO_FAR,
  FIRST_FINDING,
  foundWords,
  LOST,
  researchingWords,
  startedLine,
} from './words'

/** The lines a research shows as it runs: its findings, and a company it couldn't research. */
const SHOWN: ReadonlySet<string> = new Set(['finding', 'company_failed', 'company_skipped'])

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** "Found: ... (news.example.com). Now checking: ...", its source a link. */
function Finding({ item, name }: { item: FeedItem; name: string }) {
  const data = record(item.event.data)
  if (item.type !== 'finding') {
    return (
      <li className="flex gap-2 text-pretty text-foreground">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
        <span>{couldNotWords(text(data.name) || name, text(data.reason))}</span>
      </li>
    )
  }
  const url = text(data.source_url)
  const next = text(data.next_question)
  return (
    <li data-slot="research-finding" className="text-pretty text-foreground">
      {foundWords(text(data.text))}
      {url ? (
        <>
          {' ('}
          <SourceLink href={url} className="text-caption" />
          {').'}
        </>
      ) : (
        '.'
      )}
      {next ? <span className="text-muted-foreground">{` ${checkingWords(next)}`}</span> : null}
    </li>
  )
}

export function ResearchRunning({
  row,
  check,
}: {
  row: ReportRow
  /** Reads the report again (see `use-findings.ts`). */
  check: () => Promise<FindingsCheck>
}) {
  const titleId = useId()
  const { state, lost } = useFindings(row.id, { enabled: true, check })
  const lines = state.feed.filter((item) => SHOWN.has(item.type))
  return (
    <Card role="region" aria-labelledby={titleId} className="gap-4 px-6">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-xs bg-progress" />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={titleId} className="text-section font-semibold text-balance text-foreground">
            {researchingWords(row.company)}
          </h2>
          <p className="text-caption text-muted-foreground">{startedLine(row)}</p>
        </div>
      </div>
      {lines.length > 0 ? (
        <ul
          aria-label={FINDINGS_SO_FAR}
          data-slot="research-findings"
          className="flex max-w-prose flex-col gap-2 text-ui"
        >
          {lines.map((item) => (
            <Finding key={item.seq} item={item} name={row.company} />
          ))}
        </ul>
      ) : (
        <p className="text-ui text-muted-foreground">{FIRST_FINDING}</p>
      )}
      {lost ? (
        <p className="text-ui text-muted-foreground">{LOST}</p>
      ) : state.finished ? (
        <p className="text-ui text-muted-foreground">{FILLING}</p>
      ) : null}
    </Card>
  )
}
