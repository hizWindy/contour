/**
 * Everyone's past weekly reports, under Reporting's BD pipeline (PLAN-V35 T5-2, choice 33): by
 * week, the newest first, each person with code's four numbers and whether their report is sent.
 *
 * - **A sent report** opens in place to its three answers, as the person sent them. An answer
 *   left empty says "No answer.".
 * - **A report that isn't sent** says "Not sent", with an icon and words, never a colour alone,
 *   and never as empty answers: the server sends none until it is sent, and the row can't open.
 *   Until the week's Friday at noon it says "Not due yet" (PLAN-V41 T3-6): AI fills a report in
 *   from Monday on, so it is on this list before it is due, and nobody is late.
 * - **The team's total** has one line a week, against the week before (PLAN-V41 T3-2): the calls,
 *   first meetings and pre-reads sent of the people on that week's list. Nobody is ranked.
 * - **Paged:** four weeks at first, "Show earlier weeks" for four more, up to half a year.
 * - **Where it sits:** on one screen it is a tab of the report's chart card, asked for only when
 *   its tab opens, and it scrolls inside the card. On a narrower screen it is a card of its own,
 *   as wide as the page, under the charts.
 *
 * Reading it is free: saved rows only, with no Claude and no HubSpot. Behind the BD pipeline tick,
 * as the report around it.
 */
import { ChevronRight, CircleCheck, CircleDashed } from 'lucide-react'
import { useId, useState } from 'react'
import {
  TEAM_WEEKS_MOST,
  TEAM_WEEKS_PAGE,
  useTeamWeeks,
  type TeamReport,
  type TeamWeek,
} from '@/api/hooks/weekly-reports'
import {
  LOADING_WEEKS,
  NO_ANSWER,
  NO_TEAM_WEEKS,
  NO_TEAM_WEEKS_NEXT,
  NOT_DUE,
  NOT_SENT,
  numbersLine,
  QUESTION_FALLBACKS,
  LOADING_TEAM,
  sentDayWords,
  sentOfWords,
  SHOW_EARLIER,
  teamCutWords,
  TEAM_FAILED,
  TEAM_HOW,
  teamChangeWords,
  TEAM_TITLE,
  weekRange,
} from '@/apps/assistant/weekly/words'
import { ChartCard } from '@/components/dashboards'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

const ROW = 'flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left touch:min-h-12'

/** An answer's question, or its plain name for a report that has none. */
function questionOf(answer: TeamReport['answers'][number]): string {
  const fallback = Object.hasOwn(QUESTION_FALLBACKS, answer.key)
    ? QUESTION_FALLBACKS[answer.key as keyof typeof QUESTION_FALLBACKS]
    : ''
  return answer.question.trim() || fallback
}

/**
 * Who, whether their report is sent, and under both their week in code's four numbers: the
 * numbers take the row's whole width, so they stay on one line or two on a phone.
 */
function Person({ report, due }: { report: TeamReport; due: boolean }) {
  return (
    <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
      <span className="truncate text-ui font-semibold text-foreground">{report.person}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
        {report.sent ? (
          <CircleCheck aria-hidden="true" className="size-4 text-pass-ink" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-4" />
        )}
        {report.sent ? sentDayWords(report.sent_at) : due ? NOT_SENT : NOT_DUE}
      </span>
      <span className="col-span-full text-caption text-pretty text-muted-foreground">
        {numbersLine(report.numbers)}
      </span>
    </span>
  )
}

/** `due`: the week's Friday at noon has passed. */
function PersonRow({ report, due }: { report: TeamReport; due: boolean }) {
  const [open, setOpen] = useState(false)
  if (!report.sent) {
    return (
      <li data-slot="team-report" data-sent="false" className={ROW}>
        {/* The chevron's room, so the names line up with the reports that open. */}
        <span aria-hidden="true" className="size-4 shrink-0" />
        <Person report={report} due={due} />
      </li>
    )
  }
  return (
    <li data-slot="team-report" data-sent="true">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          className={cn(
            ROW,
            'transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
              open && 'rotate-90',
            )}
          />
          <Person report={report} due={due} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <dl className="flex flex-col gap-3 pt-1 pr-3 pb-4 pl-10">
            {report.answers.map((answer) => (
              <div key={answer.key} className="flex flex-col gap-0.5">
                <dt className="text-caption font-semibold text-foreground">{questionOf(answer)}</dt>
                <dd
                  className={cn(
                    'max-w-prose text-ui text-pretty whitespace-pre-line',
                    answer.text.trim() ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {answer.text.trim() || NO_ANSWER}
                </dd>
              </div>
            ))}
          </dl>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/** True once the week's reports are due, Friday at noon. True as well when the server doesn't say. */
function isDue(week: TeamWeek, now: number = Date.now()): boolean {
  return !week.due_at || now >= Date.parse(week.due_at)
}

function Week({ week }: { week: TeamWeek }) {
  const titleId = useId()
  const due = isDue(week)
  return (
    <section aria-labelledby={titleId} data-slot="team-week" className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 id={titleId} className="text-ui font-semibold text-foreground">
          {weekRange(week.week_start, week.week_end)}
        </h4>
        <p className="text-caption text-muted-foreground tabular-nums">
          {sentOfWords(week.sent, week.people)}
        </p>
      </div>
      {week.change ? (
        <p data-slot="team-change" className="text-caption text-pretty text-muted-foreground">
          {teamChangeWords(week.change)}
        </p>
      ) : null}
      <ul
        aria-labelledby={titleId}
        className="flex flex-col divide-y overflow-hidden rounded-lg border"
      >
        {week.reports.map((report) => (
          <PersonRow key={report.id} report={report} due={due} />
        ))}
      </ul>
    </section>
  )
}

function TeamWeeksBody() {
  const [limit, setLimit] = useState(TEAM_WEEKS_PAGE)
  const weeks = useTeamWeeks(limit)
  const { data } = weeks
  if (weeks.error && !data) {
    return (
      <ErrorState error={weeks.error} context={TEAM_FAILED} onRetry={() => void weeks.refetch()} />
    )
  }
  if (!data) {
    return (
      <Pending label={LOADING_TEAM}>
        <SkeletonLines count={5} />
      </Pending>
    )
  }
  if (data.weeks.length === 0) {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-serif text-ui text-foreground">{NO_TEAM_WEEKS}</p>
        <p className="text-caption text-muted-foreground">{NO_TEAM_WEEKS_NEXT}</p>
      </div>
    )
  }
  const more = data.total > data.weeks.length
  const cut = more && data.weeks.length >= TEAM_WEEKS_MOST
  return (
    <div className="flex flex-col gap-4">
      {data.weeks.map((week) => (
        <Week key={week.week_start} week={week} />
      ))}
      {more && !cut ? (
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            disabled={weeks.isPlaceholderData}
            onClick={() => {
              setLimit((now) => Math.min(now + TEAM_WEEKS_PAGE, TEAM_WEEKS_MOST))
            }}
          >
            {SHOW_EARLIER}
          </Button>
          <span role="status" className="text-caption text-muted-foreground">
            {weeks.isPlaceholderData ? LOADING_WEEKS : null}
          </span>
        </div>
      ) : null}
      {cut ? (
        <p className="text-caption text-muted-foreground">{teamCutWords(data.weeks.length)}</p>
      ) : null}
    </div>
  )
}

/** The past weeks in a chart's place: compact in one screen's tab, else a card as wide as the page. */
export function TeamWeeksCard({ compact }: { compact: boolean }) {
  return (
    <ChartCard
      title={TEAM_TITLE}
      howToRead={TEAM_HOW}
      compact={compact}
      className={compact ? undefined : 'col-span-full'}
    >
      <TeamWeeksBody />
    </ChartCard>
  )
}
