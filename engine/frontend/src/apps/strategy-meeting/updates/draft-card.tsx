/**
 * One update to check (PLAN-V38 choice 20, the prototype's draft card): a solid card, never glass.
 *
 * - **Its head:** its section with its colour mark (as Key projects shows it), the company, the
 *   deal, its value and its key date, and its state in words with an icon ("Will be saved",
 *   "Edited, will be saved", "Keeping the old update", "Not saved").
 * - **The draft:** AI's, with the AI-made mark and what it is mostly from, or the person's own
 *   ("Edited by you"). With AI off, code's draft, with no mark, and why AI's isn't there.
 * - **What is there now** ("In HubSpot now, updated 10 Dec", or kept in Contour HQ).
 * - **AI's fill of an empty field,** with its source and "Don't fill" or "Fill it", and the
 *   person's own changes from Edit.
 * - **Its foot:** the next action, Edit and "Keep the old one" (or "Use the draft").
 * - **A quick change keeps the keyboard's focus** ("Don't fill", "Fill it", "Keep the old one",
 *   "Use the draft"): while it is on its way, its button is marked as off and a press does
 *   nothing, but it is never `disabled`, which would drop the focus to the page itself. Once the
 *   card comes back, the same button says its other word (PLAN-V38 T3-5).
 *
 * A Viewer, or someone else's card, has no buttons. On a phone it is the one draft on screen
 * ("Draft 1 of 2"), with Edit and Keep the old one full width: its Save is the bar's.
 */
import { useId } from 'react'
import type { StrategyUpdate, StrategyUpdateField } from '@/api/hooks/strategy-updates'
import { AiMadeMark } from '@/components/ai-working'
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { centsOrNull } from '@/lib/money'
import { cn } from '@/lib/utils'
import { NO_VALUE } from '../kit/words'
import { WAITS } from '../kit/busy'
import { ProjectName } from '../projects/panel-host'
import { UPDATE_ICONS } from './icons'
import { SectionLine } from './section-line'
import {
  changesWords,
  DONT_FILL,
  DRAFT,
  draftSource,
  EDIT,
  FILL_IT,
  fillWords,
  KEEP_THE_OLD_ONE,
  keyDate,
  NEXT_ACTION,
  NEXT_DRAFT,
  nextActionWords,
  NO_STATUS,
  nowHead,
  PREVIOUS_DRAFT,
  stateWords,
  staysEmpty,
  TRY_AGAIN,
  USE_THE_DRAFT,
} from './words'

type Fillable = 'close_date' | 'strategy_on' | 'amount'
const FILLABLE = new Set<StrategyUpdateField['field']>(['close_date', 'strategy_on', 'amount'])

/** A quick change's button while a change waits: dimmed, as `disabled` would be. */

export interface DraftStep {
  /** "Draft 1 of 2": its place among the drafts this visit started with. */
  at: number
  of: number
  previous?: () => void
  next?: () => void
}

export interface DraftCardProps {
  card: StrategyUpdate
  today: string
  /** Why the check or the save left it out, or why HubSpot didn't take it. */
  problem: string | null
  /** A save is under way, or a change to it: its buttons wait. */
  busy: boolean
  /** On a phone: its place among the drafts, and the way to the others. */
  step?: DraftStep
  /** Edit: the button pressed, for the focus to come back to. */
  onEdit: (button: HTMLButtonElement) => void
  onChoice: (choice: 'draft' | 'keep_old') => void
  onFill: (field: Fillable, fill: boolean) => void
  onTryAgain: () => void
}

function StateBadge({ card }: { card: StrategyUpdate }) {
  const [Icon, variant] =
    card.state === 'saved'
      ? ([UPDATE_ICONS.saved, 'pass'] as const)
      : card.state === 'not_saved'
        ? ([UPDATE_ICONS.notSaved, 'destructive'] as const)
        : card.state === 'saving'
          ? ([UPDATE_ICONS.saving, 'default'] as const)
          : card.choice === 'keep_old'
            ? ([UPDATE_ICONS.keepingOld, 'outline'] as const)
            : card.choice === 'own'
              ? ([UPDATE_ICONS.edited, 'default'] as const)
              : ([UPDATE_ICONS.willBeSaved, 'default'] as const)
  return (
    <Badge variant={variant} data-slot="update-state" className="shrink-0">
      <Icon aria-hidden="true" />
      {stateWords(card)}
    </Badge>
  )
}

/** The words a save would keep: AI's draft, code's, or the person's own. */
function Draft({ card }: { card: StrategyUpdate }) {
  const own = card.choice === 'own' && Boolean(card.own_text)
  const kept = card.choice === 'keep_old'
  const ai = card.draft.by === 'ai'
  const text = own ? (card.own_text ?? '') : card.draft.text
  const source = !own && ai ? draftSource(card.draft.source) : null
  const note = !own && !ai ? card.draft.note : null
  return (
    <div data-slot="update-draft" data-kept={kept || undefined} className="flex flex-col gap-2">
      {own ? (
        <AiMadeMark edited />
      ) : ai ? (
        <AiMadeMark />
      ) : (
        <p className="text-caption font-semibold text-muted-foreground">{DRAFT}</p>
      )}
      {/* Kept: the draft stays readable, quieter, as it won't be saved. */}
      <p
        className={cn(
          'text-body text-pretty break-words whitespace-pre-line',
          kept && 'text-muted-foreground',
        )}
      >
        {text}
      </p>
      {source ? <p className="text-caption text-muted-foreground">{source}</p> : null}
      {note ? <p className="text-caption text-pretty text-muted-foreground">{note}</p> : null}
    </div>
  )
}

function Now({ card, today }: { card: StrategyUpdate; today: string }) {
  return (
    <div data-slot="update-now" className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3">
      <p className="text-caption text-muted-foreground">{nowHead(card, today)}</p>
      <p className="text-ui text-pretty break-words whitespace-pre-line">
        {card.now.text ?? NO_STATUS}
      </p>
    </div>
  )
}

function Fills({
  card,
  today,
  disabled,
  onFill,
}: {
  card: StrategyUpdate
  today: string
  disabled: boolean
  onFill: DraftCardProps['onFill']
}) {
  const fills = card.fields.filter((field) => field.source === 'ai' && FILLABLE.has(field.field))
  if (fills.length === 0) return null
  return (
    <ul className="flex flex-col gap-2">
      {fills.map((field) => (
        <li
          key={field.field}
          data-slot="update-fill"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui"
        >
          <span className="min-w-0 text-pretty break-words">
            {field.fill ? (
              <>
                {fillWords(field, today)}
                {field.why ? <span className="text-muted-foreground">, {field.why}</span> : null}
              </>
            ) : (
              <span className="text-muted-foreground">{staysEmpty(field)}</span>
            )}
          </span>
          {card.can_edit ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              // Marked as off, never `disabled`, so it keeps the focus (see the top of the file).
              aria-disabled={disabled || undefined}
              aria-label={`${field.fill ? DONT_FILL : FILL_IT}: ${field.label}`}
              className={cn('h-auto px-0 py-0.5 touch:min-h-11 touch:min-w-11', WAITS)}
              onClick={() => {
                if (disabled) return
                onFill(field.field as Fillable, !field.fill)
              }}
            >
              {field.fill ? DONT_FILL : FILL_IT}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

export function DraftCard({
  card,
  today,
  problem,
  busy,
  step,
  onEdit,
  onChoice,
  onFill,
  onTryAgain,
}: DraftCardProps) {
  const titleId = useId()
  const changes = changesWords(card.fields, today)
  const kept = card.choice === 'keep_old'
  const canKeep = Boolean(card.now.text)
  const shownProblem = problem ?? (card.state === 'not_saved' ? card.error : null)
  const waits = busy || card.state === 'saving'
  const amount = centsOrNull(card.amount_cents)
  const phone = step !== undefined

  return (
    <article
      aria-labelledby={titleId}
      data-slot="draft-card"
      data-project={card.project_id}
      className="flex min-w-0 flex-col rounded-lg border bg-card text-card-foreground"
    >
      {step ? (
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
          <p className="text-caption font-semibold tabular-nums" aria-live="polite">
            {`Draft ${String(step.at)} of ${String(step.of)}`}
          </p>
          {step.previous || step.next ? (
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={PREVIOUS_DRAFT}
                disabled={!step.previous || waits}
                onClick={step.previous}
              >
                <UPDATE_ICONS.previous aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={NEXT_DRAFT}
                disabled={!step.next || waits}
                onClick={step.next}
              >
                <UPDATE_ICONS.next aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4 sm:px-6">
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-0.5">
          <SectionLine section={card.section} />
          <h3 id={titleId} className="text-section font-semibold text-balance break-words">
            {/* Its name opens the project's panel in place (PLAN-V40 choice 43). */}
            <ProjectName
              id={card.project_id}
              name={card.company_name ?? card.deal_name}
              look="title"
            />
          </h3>
          <p className="text-ui text-pretty break-words text-muted-foreground">
            {card.company_name ? `${card.deal_name} · ` : null}
            {amount ? <Money value={amount} currency="AUD" compact decimals={0} /> : NO_VALUE}
            {` · ${keyDate(card, today)}`}
          </p>
        </div>
        <StateBadge card={card} />
      </header>

      <div className="flex flex-col gap-4 px-4 py-4 sm:px-6">
        <Draft card={card} />
        <Now card={card} today={today} />
        <Fills card={card} today={today} disabled={waits} onFill={onFill} />
        {changes ? <p className="text-ui text-pretty break-words">{changes}</p> : null}
        {shownProblem ? (
          <div
            data-slot="update-problem"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/40 p-3"
          >
            <UPDATE_ICONS.notSaved
              aria-hidden="true"
              className="size-4 shrink-0 text-destructive"
            />
            <p className="min-w-0 flex-[1_1_12rem] text-ui text-pretty">{shownProblem}</p>
            {card.can_edit && card.state === 'not_saved' && !phone ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-disabled={waits || undefined}
                aria-describedby={titleId}
                onClick={() => {
                  if (waits) return
                  onTryAgain()
                }}
                className={WAITS}
              >
                {TRY_AGAIN}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer
        className={cn(
          'mt-auto flex flex-wrap items-center gap-x-4 gap-y-3 border-t px-4 py-3 sm:px-6',
          phone && 'flex-col items-stretch',
        )}
      >
        {/* Beside the buttons while there is room; on a phone, over them (a column's basis is its height). */}
        <p
          className={cn(
            'min-w-0 text-caption text-pretty break-words',
            !phone && 'flex-[1_1_12rem]',
          )}
        >
          <span className="font-semibold">{NEXT_ACTION}: </span>
          {nextActionWords(card, today)}
        </p>
        {card.can_edit ? (
          <div className={cn('flex flex-wrap gap-2', phone && '[&>*]:flex-1')}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={waits}
              aria-describedby={titleId}
              onClick={(event) => {
                onEdit(event.currentTarget)
              }}
            >
              <UPDATE_ICONS.edited aria-hidden="true" />
              {EDIT}
            </Button>
            {kept || canKeep ? (
              // One button whose words swap, so the focus stays on it: "Keep the old one"
              // becomes "Use the draft". Marked as off, never `disabled` (see the top of the file).
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-disabled={waits || undefined}
                aria-describedby={titleId}
                className={WAITS}
                onClick={() => {
                  if (waits) return
                  onChoice(kept ? 'draft' : 'keep_old')
                }}
              >
                {kept ? USE_THE_DRAFT : KEEP_THE_OLD_ONE}
              </Button>
            ) : null}
          </div>
        ) : null}
      </footer>
    </article>
  )
}
