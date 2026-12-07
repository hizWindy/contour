/**
 * One card line's row (PLAN-V35 T3-4, choices 23 and 24). One row for every width: on a laptop it
 * reads as a table's row (the line, its code, its amount), and where the list is narrow the code
 * drops under the line, as a card. The list follows the room it really has (`@container/lines`),
 * so nothing ever scrolls sideways.
 *
 * - **The line:** its description, which opens the line's panel (`?line=<id>`, the address is
 *   replaced so Back leaves the page), then its day and its card holder in one quiet line.
 * - **Its code, where the work is done:**
 *   - a sure suggestion says its account and where it came from ("Same merchant as before" or
 *     "Suggested by AI"), with Accept;
 *   - a question says the question, with its two answers as buttons: one press codes the line;
 *   - no suggestion has "Pick a code", which opens the panel on its account picker;
 *   - a coded line says its account, and an exported one is locked.
 *   The buttons show only for what the server allows (`actions`): a Viewer has none.
 * - **The amount** to the cent, a refund with its minus sign and the word, and the step as a badge
 *   with an icon. A spend with no receipt says "Missing receipt" in Ochre.
 * - **A tick box** sits over the row's link, only on a line a batch can change.
 */
import { Check, CircleDashed, Lock, ReceiptText, Undo2, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { CardAccount, CardLine, CardLineStatus } from '@/api/hooks/finance-card'
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  ACCEPT,
  acceptFor,
  accountWords,
  answerFor,
  BY_AI,
  BY_RULE,
  MISSING_RECEIPT,
  NO_SUGGESTION,
  PICK_CODE,
  pickCodeFor,
  QUESTION_BY_AI,
  REFUND,
  SUGGESTED,
} from './words'

type BadgeLook = 'outline' | 'pass'

const STATUS_LOOK: Readonly<Record<CardLineStatus, { icon: LucideIcon; variant: BadgeLook }>> = {
  to_code: { icon: CircleDashed, variant: 'outline' },
  coded: { icon: Check, variant: 'outline' },
  // Exported is done, and locked: the one step with a colour.
  exported: { icon: Lock, variant: 'pass' },
}

/** The line's step: its icon and the server's word. Never a colour alone. */
export function LineStatusBadge({ line }: { line: Pick<CardLine, 'status' | 'status_word'> }) {
  const look = STATUS_LOOK[line.status]
  const Icon = look.icon
  return (
    <Badge variant={look.variant} data-slot="line-status">
      <Icon aria-hidden="true" />
      {line.status_word}
    </Badge>
  )
}

/** "Missing receipt" and "Refund", each with its icon. Nothing with neither. */
export function LineMarks({ line }: { line: Pick<CardLine, 'missing_receipt' | 'refund'> }) {
  if (!line.missing_receipt && !line.refund) return null
  return (
    <>
      {line.refund ? (
        <Badge variant="outline" data-slot="line-refund">
          <Undo2 aria-hidden="true" />
          {REFUND}
        </Badge>
      ) : null}
      {line.missing_receipt ? (
        <Badge variant="review" data-slot="line-missing-receipt">
          <ReceiptText aria-hidden="true" />
          {MISSING_RECEIPT}
        </Badge>
      ) : null}
    </>
  )
}

/** An account as a person reads it: its code in even figures, then its name. */
export function AccountName({ account, className }: { account: CardAccount; className?: string }) {
  return (
    <span className={cn('break-words', className)}>
      <span className="tabular-nums">{account.code}</span>
      {account.name === account.code ? null : ` ${account.name}`}
    </span>
  )
}

export interface LineActions {
  busy: boolean
  accept: (line: CardLine) => void
  code: (line: CardLine, account: CardAccount) => void
  /** Opens the line's panel on its account picker. */
  pick: (line: CardLine) => void
}

/**
 * A line's suggestion and the buttons that take it (the row and the panel both draw it). `acts`
 * left out: the words only, as a Viewer reads them.
 */
export function LineSuggestion({ line, acts }: { line: CardLine; acts?: LineActions | undefined }) {
  const suggestion = line.suggestion
  const canConfirm = acts !== undefined && line.actions.includes('confirm')
  const canCode = acts !== undefined && line.actions.includes('code')
  if (suggestion?.kind === 'sure' && suggestion.account) {
    const account = suggestion.account
    return (
      <div data-slot="line-suggestion" data-kind="sure" className="flex flex-col gap-1.5">
        <p className="text-ui text-foreground">
          <span className="text-muted-foreground">{SUGGESTED}: </span>
          <AccountName account={account} className="font-semibold" />
        </p>
        <p className="text-caption text-muted-foreground">
          {suggestion.by === 'rule' ? BY_RULE : BY_AI}
        </p>
        {canConfirm ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="touch:h-11"
              disabled={acts.busy}
              aria-label={acceptFor(accountWords(account), line.description)}
              onClick={() => {
                acts.accept(line)
              }}
            >
              <Check aria-hidden="true" />
              {ACCEPT}
            </Button>
          </div>
        ) : null}
      </div>
    )
  }
  if (suggestion?.kind === 'question' && suggestion.question) {
    return (
      <div data-slot="line-suggestion" data-kind="question" className="flex flex-col gap-1.5">
        <p className="text-ui font-semibold break-words text-foreground">{suggestion.question}</p>
        <p className="text-caption text-muted-foreground">
          {suggestion.by === 'ai' ? QUESTION_BY_AI : BY_RULE}
        </p>
        {canCode ? (
          <div className="flex flex-wrap gap-2">
            {suggestion.answers.map((answer) => (
              <Button
                key={answer.code}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-8 max-w-full py-1 whitespace-normal touch:min-h-11"
                disabled={acts.busy}
                aria-label={answerFor(accountWords(answer), line.description)}
                onClick={() => {
                  acts.code(line, answer)
                }}
              >
                <AccountName account={answer} className="text-left" />
              </Button>
            ))}
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5 text-ui text-foreground">
            {suggestion.answers.map((answer) => (
              <li key={answer.code}>
                <AccountName account={answer} />
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }
  return (
    <div data-slot="line-suggestion" data-kind="none" className="flex flex-col gap-1.5">
      <p className="text-ui text-muted-foreground">{NO_SUGGESTION}</p>
      {canCode ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            disabled={acts.busy}
            aria-label={pickCodeFor(line.description)}
            onClick={() => {
              acts.pick(line)
            }}
          >
            {PICK_CODE}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export interface LineRowProps {
  line: CardLine
  /** The page's address with this line open: its query, like "?month=2026-11&line=…". */
  search: string
  /** The line's panel is open. */
  open: boolean
  /** The tick box, before the words. */
  tick?: ReactNode
  /** The list has tick boxes: the code lines up under the words where the row is narrow. */
  ticks: boolean
  /** What the row's buttons do. Left out: no buttons (a Viewer). */
  acts?: LineActions | undefined
}

/** The quiet line: when and whose card. */
function factsOf(line: CardLine): string {
  return [formatShortDate(line.spent_on), line.card_holder]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

export function LineRow({ line, search, open, tick, ticks, acts }: LineRowProps) {
  return (
    <li
      data-slot="card-line"
      data-line-row={line.id}
      data-status={line.status}
      data-open={open ? 'true' : undefined}
      className={cn(
        'relative flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 transition-colors duration-150 hover:bg-muted',
        open && 'bg-muted',
      )}
    >
      {tick ? <div className="relative z-10 flex shrink-0 items-center">{tick}</div> : null}
      <div className="flex min-w-0 flex-1 basis-0 flex-col gap-1">
        <Link
          to={{ search }}
          replace
          preventScrollReset
          aria-current={open ? 'true' : undefined}
          className="rounded-sm text-ui font-semibold break-words text-foreground outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          {line.description}
        </Link>
        <p className="text-caption break-words text-muted-foreground">{factsOf(line)}</p>
        {line.note ? (
          <p className="text-caption break-words text-muted-foreground">{line.note}</p>
        ) : null}
      </div>
      {/*
        On a narrow list (a phone) this side column is no box of its own: only the amount sits
        beside the description, which keeps the width for its first line, and the badges take a
        line of their own under it. On a wide list it is a column again, the badges under the
        amount.
      */}
      <div className="contents shrink-0 flex-col items-end gap-1.5 @3xl/lines:order-3 @3xl/lines:flex @3xl/lines:w-40">
        <Money
          value={line.amount}
          currency="AUD"
          data-slot="line-amount"
          className="shrink-0 text-ui font-semibold"
        />
        <div
          data-slot="line-badges"
          className={cn(
            'flex basis-full flex-wrap gap-1.5 @3xl/lines:basis-auto @3xl/lines:justify-end @3xl/lines:pl-0',
            ticks && 'pl-7',
          )}
        >
          <LineMarks line={line} />
          <LineStatusBadge line={line} />
        </div>
      </div>
      <div
        data-slot="line-code"
        className={cn(
          // Over the row's link, so its buttons take the press.
          'relative z-10 min-w-0 basis-full @3xl/lines:order-2 @3xl/lines:flex-1 @3xl/lines:basis-0 @3xl/lines:pl-0',
          ticks && 'pl-7',
        )}
      >
        {line.status === 'to_code' ? (
          <LineSuggestion line={line} acts={acts} />
        ) : line.account ? (
          <p className="text-ui text-foreground">
            <AccountName account={line.account} />
          </p>
        ) : null}
      </div>
    </li>
  )
}

/** A still row the size of a line's, while the list loads. */
export function LineRowSkeleton() {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-1 basis-0 flex-col gap-2">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-3 w-2/5" />
      </div>
      <div className="contents shrink-0 flex-col items-end gap-2 @3xl/lines:order-3 @3xl/lines:flex @3xl/lines:w-40">
        <Skeleton className="h-4 w-16 shrink-0" />
        <div className="flex basis-full @3xl/lines:basis-auto">
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
      <div className="flex basis-full flex-col gap-2 @3xl/lines:order-2 @3xl/lines:flex-1 @3xl/lines:basis-0">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-8 w-24" />
      </div>
    </li>
  )
}
