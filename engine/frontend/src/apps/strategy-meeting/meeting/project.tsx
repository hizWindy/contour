/**
 * One project, as the room reads it (PLAN-V38 choices 24 and 34, the prototype's middle column):
 *
 * - **Where it is:** its section's mark and name, and its place ("BD this quarter · 2 of 19").
 * - **What it is:** the company at 36px, read across a meeting room, the deal's name and its
 *   location under it ("Two floors · Melbourne"), and why it's talked about first ("Talk first:
 *   Strategy date passed 12 days ago.").
 * - **Four large facts:** the value (36px too), the strategy date (BD) or the contract date (CR),
 *   the rating and the rep.
 * - **Under them:** on the left the status update, the next action, what changed since the last
 *   meeting (as Key projects' panel says it, "Value went from A$3.8M to A$4.2M"), what earlier
 *   meetings left open and the news that matters (T6-4); on the right AI's win plan (T6-1): who
 *   decides, what to pitch and the main risk, each with its source, and what to ask in the
 *   meeting. Both are written ahead and marked as AI's. With no win plan (none written, or AI's is
 *   switched off) the left side takes the whole width: no gap, and no empty box for the room to
 *   read. A project marked "In the news" whose items aren't here shows the mark alone.
 *
 * Read-only: what the room agrees goes in "What did we agree?" under it.
 */
import { useId, type ReactNode } from 'react'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { centsOrNull } from '@/lib/money'
import { cn } from '@/lib/utils'
import {
  AskList,
  ICONS,
  MARK_ICONS,
  NewsList,
  SECTION_TONES,
  SectionMark,
  WinPlanLines,
} from '../kit'
import {
  ASK_IN_THE_MEETING,
  CONTRACT_BY,
  dayWords,
  dueWords,
  IN_THE_NEWS,
  listChangeWords,
  NO_NEXT,
  NO_REP,
  NO_STATUS,
  NO_VALUE,
  noChangesSince,
  NOT_SET,
  SINCE_LAST_MEETING,
  WIN_PLAN,
} from '../kit/words'
import type { MeetingItem } from './api'
import { nameOf } from './items'
import {
  NEXT_ACTION,
  NOT_READY,
  placeWords,
  RATING,
  ratingWords,
  REP,
  SECTION_TITLES,
  STATUS_UPDATE,
  STILL_OPEN,
  STRATEGY_BY,
  TALK_FIRST,
  VALUE,
} from './words'

function Fact({ label, big, children }: { label: string; big?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'font-semibold break-words',
          big ? 'text-display leading-tight' : 'text-title leading-snug',
        )}
      >
        {children}
      </dd>
    </div>
  )
}

export interface ProjectCardProps {
  item: MeetingItem
  step: number
  steps: number
  today: string
  /** The day of the meeting before this one, which "Since the last meeting" counts from: none yet. */
  sinceOn: string | null
}

/** AI's win plan, beside the update: only one written (the server sends no other here). */
function WinPlanSide({ plan }: { plan: NonNullable<MeetingItem['win_plan']> }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="meeting-win-plan"
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <h3 id={titleId} className="flex items-center gap-1.5 text-body font-semibold">
          <ICONS.winPlan aria-hidden="true" className="size-4 shrink-0" />
          {WIN_PLAN}
        </h3>
        {plan.ai_written ? <AiMadeMark brief /> : null}
      </div>
      <WinPlanLines lines={plan.lines} />
      {plan.questions.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t pt-3">
          <h3 className="text-ui font-semibold">{ASK_IN_THE_MEETING}</h3>
          <AskList questions={plan.questions} />
        </div>
      ) : null}
    </section>
  )
}

export function ProjectCard({ item, step, steps, today, sinceOn }: ProjectCardProps) {
  const titleId = useId()
  const newsId = useId()
  const bd = item.section.startsWith('bd')
  const company = item.company_name?.trim()
  const date = bd ? item.strategy_on : item.close_on
  const rep = bd ? item.owner_name : (item.cr_rep_name ?? item.owner_name)
  const value = centsOrNull(item.amount_cents)
  // The deal's name when the company has the title, then where it is.
  const where = [company ? item.deal_name : null, item.location].filter(Boolean).join(' · ')
  const plan =
    item.win_plan?.state === 'ready' && item.win_plan.lines.length > 0 ? item.win_plan : null
  const news = item.news && item.news.items.length > 0 ? item.news : null
  return (
    <section
      aria-labelledby={titleId}
      data-slot="meeting-project"
      className="@container flex flex-col gap-5 rounded-lg border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-ui text-muted-foreground">
          <SectionMark tone={SECTION_TONES[item.section]} />
          <span>
            {SECTION_TITLES[item.section]} · {placeWords(step, steps)}
          </span>
        </p>
        <div className="flex flex-col gap-1">
          <h2
            id={titleId}
            // A move takes the focus here when it was in the project that left.
            tabIndex={-1}
            data-slot="meeting-project-name"
            className="text-display leading-tight font-semibold text-balance break-words"
          >
            {nameOf(item)}
          </h2>
          {where ? (
            <p
              data-slot="meeting-project-where"
              className="text-body text-pretty text-muted-foreground"
            >
              {where}
            </p>
          ) : null}
        </div>
        {item.flags.length > 0 ? (
          <Badge
            variant="review"
            className="h-auto min-h-7 max-w-full justify-start py-1 text-left text-ui whitespace-normal"
          >
            <ICONS.talkFirst aria-hidden="true" />
            <span className="text-pretty">{`${TALK_FIRST}: ${item.flags.join(' ')}`}</span>
          </Badge>
        ) : null}
      </div>

      <dl
        data-slot="meeting-facts"
        className="grid grid-cols-2 gap-x-6 gap-y-4 border-y py-4 @xl:grid-cols-[minmax(max-content,1.2fr)_repeat(3,minmax(0,1fr))]"
      >
        <Fact label={VALUE} big>
          {value === null ? (
            NO_VALUE
          ) : (
            <Money data-slot="meeting-project-value" value={value} currency="AUD" compact />
          )}
        </Fact>
        <Fact label={bd ? STRATEGY_BY : CONTRACT_BY}>{date ? dayWords(date, today) : NOT_SET}</Fact>
        <Fact label={RATING}>{item.rating === null ? NOT_SET : ratingWords(item.rating)}</Fact>
        <Fact label={REP}>{rep ?? NO_REP}</Fact>
      </dl>

      <div
        className={cn(
          'grid items-start gap-6',
          plan && '@3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]',
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-body font-semibold">{STATUS_UPDATE}</h3>
            <p className="max-w-prose text-body text-pretty">{item.status_text ?? NO_STATUS}</p>
            {item.ready ? null : <p className="text-caption text-muted-foreground">{NOT_READY}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
            <p className="text-pretty">
              <span className="font-semibold">{NEXT_ACTION}</span> {item.next_action ?? NO_NEXT}
            </p>
            {item.next_action && item.next_action_on ? (
              item.next_action_late ? (
                <Badge variant="destructive">
                  <MARK_ICONS.datePassed aria-hidden="true" />
                  {dueWords(item.next_action_on, null, true, today)}
                </Badge>
              ) : (
                <span className="text-caption text-muted-foreground">
                  {dueWords(item.next_action_on, null, false, today)}
                </span>
              )
            ) : null}
          </div>
          {sinceOn ? (
            <div data-slot="meeting-since" className="flex flex-col gap-2 border-t pt-3">
              <h3 className="text-ui font-semibold">{SINCE_LAST_MEETING}</h3>
              {item.changes.length === 0 ? (
                <p className="text-ui text-muted-foreground">{noChangesSince(sinceOn, today)}</p>
              ) : (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-ui marker:text-muted-foreground">
                  {item.changes.map((change) => (
                    <li key={`${change.kind}-${String(change.to_cents)}-${String(change.to_on)}`}>
                      {listChangeWords(change, sinceOn, SECTION_TITLES, today)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          {item.in_the_news && !news ? (
            <p data-slot="meeting-news">
              <Badge variant="outline">
                <ICONS.inTheNews aria-hidden="true" />
                {IN_THE_NEWS}
              </Badge>
            </p>
          ) : null}
          {item.open_actions.length > 0 ? (
            <div className="flex flex-col gap-2 border-t pt-3">
              <h3 className="text-ui font-semibold">{STILL_OPEN}</h3>
              <ul className="flex flex-col gap-1.5 text-ui">
                {item.open_actions.map((action) => (
                  <li key={action.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-pretty">{action.what}</span>
                    {action.late ? (
                      <Badge variant="destructive">
                        <MARK_ICONS.datePassed aria-hidden="true" />
                        {dueWords(action.due_on, action.owner?.name ?? null, true, today)}
                      </Badge>
                    ) : (
                      <span className="text-caption text-muted-foreground">
                        {dueWords(action.due_on, action.owner?.name ?? null, false, today)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {news ? (
            <section aria-labelledby={newsId} className="flex flex-col gap-2 border-t pt-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <h3 id={newsId} className="flex items-center gap-1.5 text-ui font-semibold">
                  <ICONS.inTheNews aria-hidden="true" className="size-4 shrink-0" />
                  {IN_THE_NEWS}
                </h3>
                {news.ai_written ? <AiMadeMark brief /> : null}
              </div>
              <NewsList items={news.items} today={today} />
            </section>
          ) : null}
        </div>
        {plan ? <WinPlanSide plan={plan} /> : null}
      </div>
    </section>
  )
}
