/**
 * Leads that worked, under Reporting's BD pipeline (PLAN-V35 T5-6, choice 37): which sources,
 * signs and industries brought the leads that became meetings and deals. A job counts it on the
 * 1st of each month and saves it; the card reads the saved months, so opening it asks AI nothing.
 *
 * - **Not enough data yet:** until three months are saved, the card says so in the serif voice,
 *   with how many months are saved of how many it needs. Nothing is ranked.
 * - **Ready:** the months counted; three numbers (sent, met, deals); the lines, marked "Written
 *   by AI" when AI wrote them (code's own have no mark, and say why); what the Lead Finder should
 *   look for more; then three tables, by source, by sign and by industry.
 * - **Small numbers say so.** A group with fewer leads than the server's floor has no share: its
 *   row says it is too few to judge, in the server's words. Tables, not bars: with this few
 *   leads a bar would look surer than the number is.
 * - **The best in a table** is marked in words with an icon, never by colour alone.
 * - **Where it sits:** as the weekly reports do. On one screen it is a tab of the report's chart
 *   card, asked for only when its tab opens, and it scrolls inside the card. On a narrower screen
 *   it is a card of its own, as wide as the page, under the charts.
 *
 * Behind the BD pipeline tick, as the report around it.
 */
import { CircleCheck } from 'lucide-react'
import { useId } from 'react'
import { useLeadsWorked, type LeadsWorked, type LeadsWorkedGroup } from '@/api/hooks/report-helpers'
import { AiMadeMark } from '@/components/ai-working'
import { ChartCard } from '@/components/dashboards'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatNumber } from '@/lib/format'
import {
  asOfWords,
  BEST,
  BY_INDUSTRY,
  BY_SIGN,
  BY_SOURCE,
  COL_DEALS,
  COL_MET,
  COL_SENT,
  COL_SHARE,
  dealWithinWords,
  LEADS_WORKED,
  LEADS_WORKED_FAILED,
  LEADS_WORKED_HOW,
  LOADING_LEADS_WORKED,
  LOOK_FOR,
  metWithinWords,
  monthsSavedWords,
  NO_GROUPS,
  NO_INDUSTRIES,
  NOT_ENOUGH,
  PICK_KINDS,
  SENT,
  TOO_FEW,
  tooSmallWords,
} from './leads-worked-words'

/**
 * A number's column: right-aligned, and its head may wrap ("Met share" on two lines), so the five
 * columns fit a phone's width and the table never scrolls sideways.
 */
const NUMBER = 'px-1.5 text-right tabular-nums whitespace-normal sm:px-2 sm:whitespace-nowrap'

/** One grouping as a table with real column heads: the groups the server could judge first. */
function GroupTable({
  title,
  groups,
  minLeads,
  empty,
}: {
  title: string
  groups: readonly LeadsWorkedGroup[]
  minLeads: number
  empty: string
}) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="leads-worked-table"
      className="flex flex-col gap-1"
    >
      <h4 id={titleId} className="text-ui font-semibold text-foreground">
        {title}
      </h4>
      {groups.length === 0 ? (
        <p className="font-serif text-ui text-muted-foreground">{empty}</p>
      ) : (
        <Table aria-labelledby={titleId} containerClassName="rounded-lg border">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="h-9 w-full px-1.5 pl-3 sm:px-2 sm:pl-3">
                <span className="sr-only">{title}</span>
              </TableHead>
              <TableHead scope="col" className={`h-auto min-h-9 py-1.5 align-bottom ${NUMBER}`}>
                {COL_SENT}
              </TableHead>
              <TableHead scope="col" className={`h-auto min-h-9 py-1.5 align-bottom ${NUMBER}`}>
                {COL_MET}
              </TableHead>
              <TableHead scope="col" className={`h-auto min-h-9 py-1.5 align-bottom ${NUMBER}`}>
                {COL_DEALS}
              </TableHead>
              <TableHead
                scope="col"
                className={`h-auto min-h-9 py-1.5 align-bottom ${NUMBER} pr-3 sm:pr-3`}
              >
                {COL_SHARE}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => {
              const small = !group.enough
              return (
                <TableRow
                  key={group.key}
                  data-group={group.key}
                  data-enough={group.enough}
                  className="h-auto hover:bg-transparent"
                >
                  <TableHead
                    scope="row"
                    className="h-auto w-full px-1.5 py-2 pl-3 font-normal whitespace-normal sm:px-2 sm:pl-3"
                  >
                    <span className="flex flex-col gap-0.5">
                      <span className="text-pretty text-foreground">{group.label}</span>
                      {small ? (
                        <span
                          data-slot="too-small"
                          className="text-caption text-pretty text-muted-foreground"
                        >
                          {group.note?.trim() || tooSmallWords(minLeads)}
                        </span>
                      ) : null}
                      {group.best ? (
                        <span
                          data-slot="best"
                          className="inline-flex items-center gap-1 text-caption text-muted-foreground"
                        >
                          <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
                          {BEST}
                        </span>
                      ) : null}
                    </span>
                  </TableHead>
                  <TableCell className={NUMBER}>{formatNumber(group.sent)}</TableCell>
                  <TableCell className={NUMBER}>{formatNumber(group.met)}</TableCell>
                  <TableCell className={NUMBER}>{formatNumber(group.deals)}</TableCell>
                  <TableCell className={`${NUMBER} pr-3 sm:pr-3`}>
                    {small || !group.met_share_text ? (
                      <span className="sr-only">{TOO_FEW}</span>
                    ) : (
                      group.met_share_text
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

/** Sent, met and deals: three numbers, each with its name over it. */
function Totals({ data }: { data: LeadsWorked }) {
  const totals: [string, number][] = [
    [SENT, data.sent],
    [metWithinWords(data.within_days), data.met],
    [dealWithinWords(data.within_days), data.deals],
  ]
  return (
    <dl data-slot="leads-worked-totals" className="grid grid-cols-3 gap-3">
      {totals.map(([name, value]) => (
        <div key={name} className="flex flex-col gap-0.5">
          <dt className="text-caption text-pretty text-muted-foreground">{name}</dt>
          <dd className="text-section font-semibold text-foreground tabular-nums">
            {formatNumber(value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** How it is counted, in the server's words: the small print at the card's foot. */
function HowCounted({ how }: { how: string }) {
  return how.trim() ? (
    <p
      data-slot="leads-worked-how"
      className="max-w-prose text-caption text-pretty text-muted-foreground"
    >
      {how}
    </p>
  ) : null
}

function NotEnough({ data }: { data: LeadsWorked }) {
  const words = data.status_words?.trim() || NOT_ENOUGH
  // The server's line says the same as the two lines here: only what adds to them shows.
  const more = data.lines.filter((line) => line.trim() !== '' && !line.startsWith(words))
  return (
    <div data-slot="leads-worked" data-status="not_enough" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="font-serif text-ui text-foreground">{words}</p>
        <p className="text-caption text-muted-foreground">
          {monthsSavedWords(data.months, data.months_needed)}
        </p>
      </div>
      {more.length > 0 ? (
        <ul className="flex max-w-prose flex-col gap-1 text-ui text-pretty text-foreground">
          {more.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      <HowCounted how={data.how} />
    </div>
  )
}

function Ready({ data }: { data: LeadsWorked }) {
  const lookId = useId()
  const lines = data.lines.filter((line) => line.trim() !== '')
  const reason = data.ai_written ? null : data.reason?.trim() || null
  return (
    <div data-slot="leads-worked" data-status="ready" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        {data.period_words ? (
          <p className="text-caption text-muted-foreground">{data.period_words}</p>
        ) : null}
        <Totals data={data} />
      </div>
      {lines.length > 0 ? (
        <div data-slot="leads-worked-lines" className="flex flex-col gap-1">
          <ul className="flex max-w-prose flex-col gap-1 text-ui text-pretty text-foreground">
            {lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            {data.ai_written ? <AiMadeMark brief /> : null}
            {data.made_at ? (
              <p className="text-caption text-muted-foreground">{asOfWords(data.made_at)}</p>
            ) : null}
            {reason ? (
              <p className="text-caption text-pretty text-muted-foreground">{reason}</p>
            ) : null}
          </div>
        </div>
      ) : null}
      {data.look_for.length > 0 ? (
        <section aria-labelledby={lookId} data-slot="look-for" className="flex flex-col gap-1">
          <h4 id={lookId} className="text-ui font-semibold text-foreground">
            {LOOK_FOR}
          </h4>
          <ol className="flex list-decimal flex-col gap-0.5 pl-5 text-ui text-foreground">
            {data.look_for.map((pick) => (
              <li key={`${pick.by}:${pick.key}`}>
                {pick.label}
                <span className="text-muted-foreground">, {PICK_KINDS[pick.by]}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <GroupTable
        title={BY_SOURCE}
        groups={data.by_source}
        minLeads={data.min_leads}
        empty={NO_GROUPS}
      />
      <GroupTable
        title={BY_SIGN}
        groups={data.by_sign}
        minLeads={data.min_leads}
        empty={NO_GROUPS}
      />
      <GroupTable
        title={BY_INDUSTRY}
        groups={data.by_industry}
        minLeads={data.min_leads}
        empty={NO_INDUSTRIES}
      />
      <HowCounted how={data.how} />
    </div>
  )
}

function LeadsWorkedBody() {
  const leads = useLeadsWorked()
  const { data } = leads
  if (leads.error && !data) {
    return (
      <ErrorState
        error={leads.error}
        context={LEADS_WORKED_FAILED}
        onRetry={() => void leads.refetch()}
      />
    )
  }
  if (!data) {
    return (
      <Pending label={LOADING_LEADS_WORKED}>
        <SkeletonLines count={5} />
      </Pending>
    )
  }
  return data.status === 'ready' ? <Ready data={data} /> : <NotEnough data={data} />
}

/** In a chart's place: compact in one screen's tab, else a card as wide as the page. */
export function LeadsWorkedCard({ compact }: { compact: boolean }) {
  return (
    <ChartCard
      title={LEADS_WORKED}
      howToRead={LEADS_WORKED_HOW}
      compact={compact}
      className={compact ? undefined : 'col-span-full'}
    >
      <LeadsWorkedBody />
    </ChartCard>
  )
}
