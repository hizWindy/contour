/**
 * Keep the list right (PLAN-V38 T6-3, AI task 7, choice 9): the monthly check's suggestions, in
 * the list's own pop-up (`PopUp`, as Set up Key projects), from the fourth tile's "Review".
 *
 * - **What it says:** when it checked and how many deals, the five rules by their names, who
 *   checks which (when AI judged its three), and why AI's part is missing when AI was on and
 *   didn't finish. Then the suggestions in two groups, To add then To drop, in the server's order.
 * - **Each suggestion:** its company, place and value, its project, its reason (with the AI-made
 *   mark when AI wrote it), the rules in one line ("Meets 4 of 5: no good connection yet."), and
 *   its button: "Add to this quarter", "Add to next quarter" or "Take it off".
 * - **Nothing joins or leaves the list without a click,** and each click can be undone in place:
 *   "Added to the list" or "Taken off the list", then Undo. The button stays the same button as
 *   its words change, so the focus stays on it. Nothing goes to HubSpot: the list is Contour HQ's
 *   own until S2, so the words never say HubSpot.
 * - **A refusal** says what happened in the row, in plain words, and the check is read again, so
 *   the row shows the list as it is now.
 * - **A Viewer reads** it whole, and sees no button that changes the list.
 * - **The focus:** it opens on its first lines (a long list keeps its top in view, as WAI-ARIA's
 *   dialog asks), and goes back to the tile's Review as it closes (`PopUp`).
 */
import { CircleCheck, Info } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toApiProblem } from '@/api/client'
import {
  useListCheck,
  useTakeSuggestion,
  useUndoSuggestion,
  type StrategyListCheck,
  type StrategyListSuggestion,
} from '@/api/hooks/strategy-check'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { centsOrNull } from '@/lib/money'
import { changeDetail } from '@/lib/problems'
import { ICONS } from '../kit'
import {
  ADDED_TO_LIST,
  ADDING,
  addWords,
  AI_PART,
  CHECK_FAILED,
  CHECK_PROBLEMS,
  checkedWords,
  DONE,
  KEEP_THE_LIST_RIGHT,
  LOADING_CHECK,
  NOTHING_TO_DO,
  rulesLine,
  TAKE_IT_OFF,
  TAKEN_OFF_LIST,
  TAKING_OFF,
  TO_ADD,
  TO_DROP,
  UNDO,
  withProject,
} from './check-words'
import { PopUp } from './pop-up'

/** A refusal in plain words: this pop-up's own where the server's would send the person away. */
function problemWords(error: unknown): string {
  const problem = toApiProblem(error)
  const ours = problem.code ? CHECK_PROBLEMS[problem.code] : undefined
  return ours ?? [problem.title, changeDetail(problem)].filter(Boolean).join('. ')
}

/** What a screen reader hears after a press: "Added to the list: Northwind Traders." */
function saidWords(onList: boolean, name: string): string {
  return `${onList ? ADDED_TO_LIST : TAKEN_OFF_LIST}: ${name}.`
}

interface RowProps {
  item: StrategyListSuggestion
  /** The Run tick, not a Viewer: the button and Undo. */
  canChange: boolean
  /** Tells a screen reader what a press did. */
  onSaid: (words: string) => void
}

function SuggestionRow({ item, canChange, onSaid }: RowProps) {
  const take = useTakeSuggestion()
  const undo = useUndoSuggestion()
  const [problem, setProblem] = useState<string | null>(null)
  const nameId = useId()
  const name = item.company_name ?? item.deal_name
  const value = centsOrNull(item.amount_cents)
  const busy = take.isPending || undo.isPending
  const doneWords = item.kind === 'add' ? ADDED_TO_LIST : TAKEN_OFF_LIST
  const takeWords = item.kind === 'add' ? addWords(item.quarter) : TAKE_IT_OFF
  const words = take.isPending
    ? item.kind === 'add'
      ? ADDING
      : TAKING_OFF
    : item.done
      ? UNDO
      : takeWords

  const press = (): void => {
    if (busy) return
    setProblem(null)
    const move = item.done ? undo : take
    move.mutate(
      { hubspot_deal_id: item.hubspot_deal_id, version: item.version },
      {
        onSuccess: (state) => {
          onSaid(saidWords(state.on_list, name))
        },
        onError: (error) => {
          setProblem(problemWords(error))
        },
      },
    )
  }

  return (
    <li
      data-deal-id={item.hubspot_deal_id}
      data-kind={item.kind}
      data-done={item.done || undefined}
      className="flex flex-col gap-2 px-3 py-3 sm:px-4"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
          <span id={nameId} className="text-ui font-semibold text-pretty break-words">
            {name}
            {item.location ? ` · ${item.location}` : null}
            {value === null ? null : (
              <>
                {' · '}
                <Money value={value} currency="AUD" compact decimals={0} />
              </>
            )}
          </span>
          {item.company_name ? (
            <span className="text-caption break-words text-muted-foreground">{item.deal_name}</span>
          ) : null}
        </div>
        {item.done || canChange ? (
          <div className="flex flex-wrap items-center gap-2">
            {item.done ? (
              <Badge variant="pass">
                <CircleCheck aria-hidden="true" />
                {doneWords}
              </Badge>
            ) : null}
            {canChange ? (
              // One button, whatever it says, so the focus stays on it as Add turns into Undo.
              <Button
                key="move"
                type="button"
                variant={item.done ? 'ghost' : 'outline'}
                size="sm"
                className="touch:h-11"
                aria-label={withProject(words, name)}
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                onClick={press}
              >
                {item.done && !busy ? <ICONS.undo aria-hidden="true" /> : null}
                {words}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="text-ui text-pretty break-words text-foreground">{item.why}</p>
      {item.ai_written ? <AiMadeMark brief /> : null}
      <p className="text-caption text-pretty text-muted-foreground">{item.rules_words}</p>
      {problem ? (
        <p role="alert" className="text-caption text-pretty text-destructive-ink">
          {problem}
        </p>
      ) : null}
    </li>
  )
}

interface GroupProps {
  title: string
  items: readonly StrategyListSuggestion[]
  canChange: boolean
  onSaid: (words: string) => void
}

function Group({ title, items, canChange, onSaid }: GroupProps) {
  const headingId = useId()
  if (items.length === 0) return null
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-ui font-semibold text-foreground">
        {title}
      </h3>
      <ul aria-labelledby={headingId} className="flex flex-col divide-y rounded-lg border">
        {items.map((item) => (
          <SuggestionRow
            key={item.hubspot_deal_id}
            item={item}
            canChange={canChange}
            onSaid={onSaid}
          />
        ))}
      </ul>
    </section>
  )
}

function CheckBody({
  check,
  today,
  canChange,
}: {
  check: StrategyListCheck
  today: string
  canChange: boolean
}) {
  const [said, setSaid] = useState('')
  const adds = check.suggestions.filter((item) => item.kind === 'add')
  const drops = check.suggestions.filter((item) => item.kind === 'drop')
  return (
    <div className="flex flex-col gap-5">
      <div
        data-slot="list-check-head"
        className="flex flex-col gap-1 text-caption text-pretty text-muted-foreground"
      >
        <p className="flex items-center gap-1.5 tabular-nums">
          <ICONS.monthlyCheck aria-hidden="true" className="size-4 shrink-0" />
          {checkedWords(check.checked_on, check.deals_checked, today)}
        </p>
        {check.ai ? <p>{AI_PART}</p> : null}
        {check.ai_note ? (
          <p role="note" className="flex gap-1.5">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{check.ai_note}</span>
          </p>
        ) : null}
      </div>
      {check.suggestions.length === 0 ? (
        <p className="font-serif text-section text-foreground">{NOTHING_TO_DO}</p>
      ) : (
        <>
          <Group title={TO_ADD} items={adds} canChange={canChange} onSaid={setSaid} />
          <Group title={TO_DROP} items={drops} canChange={canChange} onSaid={setSaid} />
        </>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  )
}

export interface KeepTheListRightProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  today: string
  /** The Run tick, not a Viewer: the buttons that change the list. */
  canChange: boolean
}

export function KeepTheListRight({ open, onOpenChange, today, canChange }: KeepTheListRightProps) {
  const check = useListCheck(open)
  // Where the focus goes as it opens: the top of what it says, there from the first frame, so a
  // long list keeps its top in view and Tab goes on to the first button.
  const top = useRef<HTMLDivElement>(null)
  const missing = check.error ? toApiProblem(check.error) : null

  const body = check.data ? (
    <CheckBody check={check.data} today={today} canChange={canChange} />
  ) : missing?.code === 'no_list_check' ? (
    // Not a fault: the check hasn't run yet. The server's own calm words.
    <div className="flex flex-col gap-1">
      <p className="font-serif text-section text-foreground">{missing.title}</p>
      {missing.detail ? <p className="text-ui text-muted-foreground">{missing.detail}</p> : null}
    </div>
  ) : check.error ? (
    <ErrorState error={check.error} context={CHECK_FAILED} onRetry={() => void check.refetch()} />
  ) : (
    <Pending label={LOADING_CHECK}>
      <SkeletonLines count={6} />
    </Pending>
  )

  return (
    <PopUp
      open={open}
      onOpenChange={onOpenChange}
      title={KEEP_THE_LIST_RIGHT}
      description={check.data ? rulesLine(check.data.rules.map((rule) => rule.name)) : undefined}
      initialFocus={top}
      slot="keep-the-list-right"
      wide
    >
      <div className="flex flex-col gap-5">
        <div ref={top} tabIndex={-1} data-slot="list-check-body" className="outline-none">
          {body}
        </div>
        <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            className="touch:h-11"
            onClick={() => {
              onOpenChange(false)
            }}
          >
            {DONE}
          </Button>
        </div>
      </div>
    </PopUp>
  )
}
