/**
 * The team's summary of a week (PLAN-V41 T3-7, choice 39), in everyone's weekly reports under
 * Reporting's BD pipeline. AI writes it on the Monday after the week, from the reports people
 * sent, in three short parts: the wins, where people need help, and the focus for the next week.
 *
 * - **Each line says whose report it comes from,** and the part says how many were read: "From 7
 *   of 9 reports." So a line can be checked: each person's own report is in its week, below.
 * - **The newest one is open, over the weeks** (`NewestSummary`), with its week's dates. An older
 *   week keeps its own as the first row of its list, and it opens there (`SummaryRow`).
 * - **All three parts in view:** in a laptop's chart card the wins are on the left, with the help
 *   and the focus beside them. A wider card has three columns, and a phone one.
 * - **Marked "Written by AI"** (`AiMadeMark`, the short form: nothing is sent from here).
 * - **With its switch off it isn't there:** the server sends none, and the card is as it was.
 * - **With no lines,** the server's one plain sentence says why, like too few reports sent. While
 *   AI adds a late report, the lines from before stay, and one sentence says so.
 *
 * Reading it is free: it is saved, and opening the page asks AI nothing.
 */
import { useId } from 'react'
import type { TeamSummary, TeamWeek } from '@/api/hooks/weekly-reports'
import {
  fromReportsWords,
  NOTHING_TO_SHOW,
  summaryParts,
  summaryStateWords,
  TEAM_SUMMARY,
  teamSummaryTitle,
} from '@/apps/assistant/weekly/words'
import { AiMadeMark } from '@/components/ai-working'
import { cn } from '@/lib/utils'
import { asOfWords } from './note'
import { TeamRow } from './team-row'

type Lines = TeamSummary['wins']

function hasLines(summary: TeamSummary): boolean {
  return summary.wins.length + summary.help.length + summary.focus.length > 0
}

/** One part: its name, then each line over the people whose reports say it. */
function Part({ title, lines }: { title: string; lines: Lines }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="team-summary-part"
      className="flex min-w-0 flex-col gap-1.5"
    >
      <h5 id={titleId} className="text-caption font-semibold text-foreground">
        {title}
      </h5>
      {lines.length === 0 ? (
        <p className="text-ui text-muted-foreground">{NOTHING_TO_SHOW}</p>
      ) : (
        <ul aria-labelledby={titleId} className="flex max-w-prose flex-col gap-2">
          {lines.map((line, index) => (
            <li key={index}>
              <p className="text-ui text-pretty text-foreground">{line.text}</p>
              <p className="text-caption text-pretty text-muted-foreground">
                <span className="sr-only">From </span>
                {line.people.join(', ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Who wrote it and when, what there is to say about it, and its three parts. */
function SummaryBody({ week, summary }: { week: TeamWeek; summary: TeamSummary }) {
  const lines = hasLines(summary)
  const state = summaryStateWords(summary) ?? (lines ? null : NOTHING_TO_SHOW)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
        {lines ? <AiMadeMark brief /> : null}
        {lines && summary.written_at ? <p>{asOfWords(summary.written_at)}</p> : null}
        {state ? (
          <p data-slot="team-summary-state" className="text-pretty">
            {state}
          </p>
        ) : null}
      </div>
      {lines ? (
        <div className="@container">
          <div
            className={cn(
              'grid gap-x-6 gap-y-4',
              // The first part takes the left column, both rows of it.
              '@md:grid-cols-2 @md:grid-rows-[auto_1fr] @md:*:first:row-span-2',
              '@3xl:grid-cols-3 @3xl:grid-rows-none @3xl:*:first:row-span-1',
            )}
          >
            {summaryParts(week.week_start).map(({ key, title }) => (
              <Part key={key} title={title} lines={summary[key]} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** "From 7 of 9 reports.", once it has been written from some. */
function From({ summary }: { summary: TeamSummary }) {
  return summary.written_at === null ? null : (
    <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
      {fromReportsWords(summary)}
    </span>
  )
}

/** The newest summary, open, over the weeks. */
export function NewestSummary({ week, summary }: { week: TeamWeek; summary: TeamSummary }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="team-summary"
      className="flex flex-col gap-1 border-b pb-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 id={titleId} className="text-ui font-semibold text-foreground">
          {teamSummaryTitle(week.week_start, week.week_end)}
        </h4>
        <From summary={summary} />
      </div>
      <SummaryBody week={week} summary={summary} />
    </section>
  )
}

/** An older week's summary: a row of that week's list, which opens in place. */
export function SummaryRow({ week }: { week: TeamWeek }) {
  const { summary } = week
  if (!summary || !hasLines(summary)) return null
  return (
    <li data-slot="team-summary-row">
      <TeamRow
        head={
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
            <span className="text-ui font-semibold text-foreground">{TEAM_SUMMARY}</span>
            <From summary={summary} />
          </span>
        }
      >
        <SummaryBody week={week} summary={summary} />
      </TeamRow>
    </li>
  )
}
