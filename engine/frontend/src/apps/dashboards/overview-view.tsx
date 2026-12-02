/**
 * The Overview (PLAN-V30 T4-3, choice 26): "Is the business on track, and where should I look
 * first?" For Levi, every morning. Built, waiting for a look (TBC).
 *
 * 1. **The question** and today's answer: the verdict over the dashboards, then where to look first
 *    and why ("Not yet. Look first at BD pipeline: ...").
 * 2. **One card for each dashboard this person may see**, the one to look at first first: its
 *    headline number as that dashboard shows it (status, target, trend), named by the dashboard
 *    over it, its answer line as its one line of why, and a link that opens it in the same scope.
 * 3. **Needs you today:** the most urgent row of each dashboard, under the dashboard's name, with
 *    its buttons, which work as they do on the dashboard itself. Then Core Signal's newest big move
 *    (choice 15) under "Jump on this now", said as Today and My accounts say a move: the move with
 *    its icon, then "Core Signal" and its day, never a link to Core Signal (`moveReasonOf`).
 *
 * No charts. With no other dashboard open to this person, the answer and the notices say so, and
 * nothing else shows.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { ReasonLine } from '@/apps/research/reason'
import { DoNextList, KpiCard, KpiGrid, QuestionCard } from '@/components/dashboards'
import { moduleGroups, moveReasonOf } from './actions'
import { answerOf, kpiOf } from './map'
import { dashboardHref } from './params'
import type { ViewProps } from './standard-view'
import { useRowActions } from './use-row-actions'
import { useModuleTitle, useRowAccess } from './use-view'
import {
  countedWords,
  NEEDS_YOU_HINT,
  NEEDS_YOU_TODAY,
  NOTHING_NEEDS_YOU,
  openModuleWords,
} from './words'

/** Under a dashboard's card: its answer line, and the way into it. */
function CardFooter({ why, title, href }: { why: string | null; title: string; href: string }) {
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      {why ? <p className="text-ui text-pretty text-foreground">{why}</p> : null}
      <Link
        to={href}
        className="inline-flex items-center gap-1 self-start rounded-sm text-ui text-link underline-offset-4 hover:underline"
      >
        {openModuleWords(title)}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </div>
  )
}

export function OverviewView({ dashboard, scope }: ViewProps) {
  const access = useRowAccess()
  const actions = useRowActions(null)
  const titleOf = useModuleTitle(scope)
  const cards = dashboard.kpis
  const rows = dashboard.do_next

  return (
    <>
      <QuestionCard
        question={dashboard.question}
        answer={answerOf(dashboard.answer)}
        asOf={countedWords(dashboard.counted_at)}
        notes={dashboard.notices}
      />
      {cards.length > 0 ? (
        <KpiGrid>
          {cards.map((kpi) => {
            const module = kpi.module ?? null
            const title = module === null ? null : titleOf(module)
            return (
              <KpiCard
                key={`${module ?? ''}:${kpi.key}`}
                kpi={kpiOf(kpi)}
                eyebrow={title}
                footer={
                  module !== null && title !== null ? (
                    <CardFooter
                      why={kpi.why ?? null}
                      title={title}
                      href={dashboardHref(module, scope)}
                    />
                  ) : null
                }
              />
            )
          })}
        </KpiGrid>
      ) : null}
      {cards.length > 0 || rows.length > 0 ? (
        <DoNextList
          title={NEEDS_YOU_TODAY}
          hint={NEEDS_YOU_HINT}
          emptyText={NOTHING_NEEDS_YOU}
          groups={moduleGroups(rows, titleOf, access, scope, actions.busy)}
          onAction={(item, action) => {
            const row = rows.find((one) => one.key === item.key)
            if (row) actions.onRow(row, action.key)
          }}
          renderWhy={(item) => {
            const row = rows.find((one) => one.key === item.key)
            const reason = row ? moveReasonOf(row) : null
            return reason ? <ReasonLine reason={reason} /> : null
          }}
        />
      ) : null}
    </>
  )
}
