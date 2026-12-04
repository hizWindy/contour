/**
 * The Overview (PLAN-V30 T4-3, choice 26; numbers only since PLAN-V31 T3-3, choice 26): "Is the
 * business on track, and where should I look first?" For Levi, every morning. Built, waiting for a
 * look (TBC).
 *
 * 1. **The question** and today's answer: the verdict over the dashboards, then where to look first
 *    and why ("Not yet. Look first at BD pipeline: ...").
 * 2. **One card for each dashboard this person may see**, the one to look at first first: its
 *    headline number as that dashboard shows it (status, target, trend), named by the dashboard
 *    over it, its answer line as its one line of why, and a link that opens it in the same scope.
 *
 * Its "Needs you today" moved to Home, Core Signal's newest big move with it (PLAN-V31 T3-2 and
 * T3-3): Home is "my day", and Reporting is "how are we doing". Each dashboard keeps its own Do
 * next. No charts. With no other dashboard open to this person, the answer and the notices say
 * so, and nothing else shows.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { KpiCard, KpiGrid, QuestionCard } from '@/components/dashboards'
import { answerOf, kpisOf } from './map'
import { dashboardHref } from './params'
import type { ViewProps } from './standard-view'
import { useTargetHitOnce } from './target-hit'
import { useModuleTitle } from './use-view'
import { countedWords, openModuleWords } from './words'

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
  const titleOf = useModuleTitle(scope)
  const sayOnce = useTargetHitOnce(dashboard, scope)
  const cards = dashboard.kpis
  // Each dashboard's headline, with at most one lit across them, and "Target hit" said once.
  const shown = sayOnce(kpisOf(cards))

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
          {cards.map((kpi, index) => {
            const module = kpi.module ?? null
            const title = module === null ? null : titleOf(module)
            const card = shown[index]
            if (!card) return null
            return (
              <KpiCard
                key={`${module ?? ''}:${kpi.key}`}
                kpi={card}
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
    </>
  )
}
