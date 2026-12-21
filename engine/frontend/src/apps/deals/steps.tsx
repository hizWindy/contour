/**
 * The left column's first two parts on a deal's page (PLAN-V32 choice 14):
 *
 * - **Next steps:** up to 3 rows, each with the step, one quiet line of why that ends with its
 *   plain source line, and its own button (`actions.tsx`, an outline: the Navy one is "Do this
 *   week"'s). Like "Send
 *   the revised proposal with a Green Star option." / "They asked about Green Star on the 19 Oct
 *   call." / Draft the email. Before Claude's review, the quick review's steps (the other flags'
 *   actions, then the playbook's), each with Make it a task.
 * - **Ask on the next call:** Claude's 2 or 3 questions that fill the gaps, each with its source
 *   line. None before Claude's review, or on a review saved before PLAN-V32.
 * - **Ask {owner}** (PLAN-V40 T3-3, choice 12): on someone else's deal (`mine` false), the review's
 *   2 or 3 questions for a check-in with its owner, "Ask Priya", each with its source line. It
 *   takes Ask on the next call's place, so the left column is Next steps and Ask {owner} (choice
 *   15; TBC at the look). Never on your own deal, and not from a server that doesn't say whose
 *   deal it is, nor a review saved before PLAN-V40: Ask on the next call shows, as before.
 */
import type { DealOut, ReviewLine } from '@/api/types'
import { SourceLine, type PlainSource } from '@/components/sources'
import { StepButton } from './actions'
import { actionPlanOf, stepsOf, type ActionAccess, type OpenTask } from './page-data'
import { plainSourcesOf } from './review-data'
import type { ReviewView } from './review-view'
import { SourceAfter, Sourced } from './sources'
import { ASK_NEXT, askOwnerTitle, NEXT_STEPS } from './page-words'

/**
 * A step's one quiet line under it: its why, then its plain source line, "They asked about Green
 * Star on the 19 Oct call. · Call, 19 Oct". The source line wraps under the why when it doesn't fit.
 */
function QuietLine({ why, sources }: { why: string | undefined; sources: PlainSource[] }) {
  if (!why) return <SourceLine sources={sources} />
  return (
    <span className="text-caption text-muted-foreground">
      {why}
      <SourceAfter sources={sources} />
    </span>
  )
}

export function NextSteps({
  deal,
  view,
  access,
  onEmail,
  onTask,
}: {
  deal: DealOut
  view: ReviewView
  access: ActionAccess
  onEmail: (opener: HTMLElement) => void
  onTask: OpenTask
}) {
  const steps = stepsOf(deal, view)
  if (steps.length === 0) return null
  return (
    <section aria-labelledby="deal-steps" className="flex flex-col gap-2">
      <h2 id="deal-steps" className="text-section font-semibold text-balance">
        {NEXT_STEPS}
      </h2>
      <ul className="flex flex-col divide-y rounded-lg border bg-card">
        {steps.map((step, index) => {
          const id = `deal-step-${String(index)}`
          const why = step.why?.trim()
          return (
            <li
              key={`${String(index)}-${step.text}`}
              className="flex flex-col gap-2 px-4 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
            >
              <div className="flex min-w-0 flex-col gap-0.5 text-ui">
                <span id={id}>{step.text}</span>
                <QuietLine why={why} sources={plainSourcesOf(step.sources, view.sources)} />
              </div>
              <div className="flex shrink-0 empty:hidden">
                <StepButton
                  plan={actionPlanOf(step.kind, access)}
                  step={{ text: step.text, why }}
                  deal={deal}
                  describedBy={id}
                  onEmail={onEmail}
                  onTask={onTask}
                />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** A titled list of the review's questions, each with its plain source line after it. */
function Questions({
  id,
  title,
  questions,
  view,
}: {
  id: string
  title: string
  questions: readonly ReviewLine[]
  view: ReviewView
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-section font-semibold text-balance">
        {title}
      </h2>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ui">
        {questions.map((question, index) => (
          <li key={`${String(index)}-${question.text}`}>
            <Sourced inline text={question.text} ids={question.sources} sources={view.sources} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Ask {owner} on someone else's deal, else Ask on the next call. */
export function AskNext({ deal, view }: { deal: DealOut; view: ReviewView }) {
  const forOwner = deal.mine === false ? (view.body?.ask_owner ?? []) : []
  if (forOwner.length > 0) {
    return (
      <Questions
        id="deal-ask-owner"
        title={askOwnerTitle(deal.deal.owner)}
        questions={forOwner}
        view={view}
      />
    )
  }
  const questions = view.body?.ask_next ?? []
  if (questions.length === 0) return null
  return <Questions id="deal-ask" title={ASK_NEXT} questions={questions} view={view} />
}
