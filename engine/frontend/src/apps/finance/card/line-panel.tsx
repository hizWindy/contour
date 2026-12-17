/**
 * One card line's panel (PLAN-V35 T3-4, choices 21 to 24): a side panel beside the list on a
 * laptop, and a sheet from the bottom on a phone (the shared `PanelFrame`). The page keeps the open
 * line in the address (`?line=<id>`), so a link opens it.
 *
 * Top to bottom, what needs the reader first:
 * - **Someone else changed it first** (409 `line_changed`), or an export took it: the line was
 *   read again, and a notice says so in plain words until "Got it".
 * - **The amount and the step,** with "Refund" and "Missing receipt" in words.
 * - **The account:** the suggestion with where it came from and its buttons, or the account the
 *   line is coded to. "Pick a code" opens the picker in place; a pick codes the line at once, with
 *   Undo in its notice. "Back to To code" takes a coded line back.
 * - **An exported line is locked:** it says so, and only its receipt can still change.
 * - **The facts, the note, then the receipt:** a photo shows as a picture and a PDF as a link, both
 *   through the receipt's own route. Add, swap and remove follow Claims' rules (a JPEG, a PNG or a
 *   PDF by its first bytes, 2 MB at most, a big photo made smaller); the server's own refusal
 *   shows under the buttons. Removing asks first.
 * - **Only the buttons the server allows** (`actions`): a Viewer has none.
 * - **Every state:** what the list already shows at once, a still skeleton, a failure in plain
 *   words with Try again, and "That line isn't there any more".
 */
import { FileText, Lock, TriangleAlert } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ApiProblem } from '@/api/client'
import { useMe } from '@/api/hooks/auth'
import {
  useCardLine,
  usePutLineReceipt,
  useRemoveLineReceipt,
  type CardForm,
  type CardLine,
} from '@/api/hooks/finance-card'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { PanelFrame } from '@/components/panel-frame'
import { Pending, SkeletonLines } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { focusFirst } from '@/apps/lead-finder/reset-delete/focus'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { formatDate, formatMonthYear } from '@/lib/format'
import { sizeWords } from '../claims/receipt'
import { ReceiptPick } from '../claims/receipt-field'
import { useReadyReceipt } from '../claims/use-ready-receipt'
import { AccountPicker } from './account-picker'
import { keepNoteDraft, noteDraft } from './note-drafts'
import { cardProblemWords } from './problems'
import { lineReceiptHref } from './receipt'
import { AccountName, LineMarks, LineStatusBadge, LineSuggestion } from './row'
import type { Code } from './use-code'
import {
  ACCOUNT_FACT,
  ADD_RECEIPT,
  byOn,
  CANCEL,
  CHANGE_CODE,
  CODED_BY,
  DAY_FACT,
  EXPORTED_LOCK,
  GOT_IT,
  HOLDER_FACT,
  KEEP,
  LINE_CHANGED,
  LINE_CHANGED_TITLE,
  LINE_EXPORTED,
  LINE_EXPORTED_TITLE,
  LINE_FAILED,
  LINE_GONE_NEXT,
  LINE_GONE_TITLE,
  LINE_TITLE,
  LOADING_LINE,
  NEW_TAB,
  NO_CARD_HOLDER,
  NO_RECEIPT,
  NO_RECEIPT_NEEDED,
  NO_SUGGESTION,
  NOT_CODED,
  NOTE_HINT,
  NOTE_LABEL,
  NOTE_NOT_SAVED,
  OPEN_RECEIPT,
  OPEN_RECEIPT_PDF,
  PICK_ANOTHER,
  PICK_CODE,
  RECEIPT,
  RECEIPT_ALT,
  RECEIPT_FAILED,
  RECEIPT_HINT,
  RECEIPT_READING,
  RECEIPT_REMOVED,
  RECEIPT_SAVED,
  REMOVE_RECEIPT,
  REMOVE_RECEIPT_BODY,
  REMOVE_RECEIPT_TITLE,
  SAVE_NOTE,
  SAVING,
  STATEMENT_FACT,
  SWAP_RECEIPT,
  UNCODE_ONE,
} from './words'

/** The most letters a note takes (the server's limit). */
const NOTE_MAX = 1000

export interface LinePanelProps {
  /** The line to show, or null while the panel is shut. Keep the panel drawn while it is shut. */
  lineId: string | null
  /** The line as the list shows it, drawn at once while it is read again. */
  known?: CardLine | undefined
  /** The file limits. */
  form: CardForm | undefined
  code: Code
  /** Open on the account picker (the row's "Pick a code"). */
  picking: boolean
  onPicking: (open: boolean) => void
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}

/** True for a line that is gone: the server says 404. */
function isGone(error: unknown): boolean {
  return error instanceof ApiProblem && error.status === 404
}

export function LinePanel({
  lineId,
  known,
  form,
  code,
  picking,
  onPicking,
  onClose,
  returnFocus,
}: LinePanelProps) {
  const line = useCardLine(lineId, known)
  const shown = line.data && line.data.id === lineId ? line.data : null
  return (
    <PanelFrame
      open={lineId !== null}
      onClose={onClose}
      title={shown ? shown.description : LINE_TITLE}
      {...(shown
        ? { description: [formatDate(shown.spent_on), shown.card_holder].filter(Boolean).join(' · ') }
        : {})}
      beside
      slot="line-panel"
      {...(returnFocus ? { returnFocus } : {})}
    >
      {lineId === null ? null : shown ? (
        <LineBody
          key={shown.id}
          line={shown}
          form={form}
          code={code}
          picking={picking}
          onPicking={onPicking}
        />
      ) : line.isError ? (
        isGone(line.error) ? (
          <EmptyState icon={Lock} title={LINE_GONE_TITLE} description={LINE_GONE_NEXT} />
        ) : (
          <ErrorState
            error={line.error}
            context={LINE_FAILED}
            onRetry={() => {
              void line.refetch()
            }}
          />
        )
      ) : (
        <Pending label={LOADING_LINE} className="flex flex-col gap-5">
          <div className="flex flex-col gap-5">
            <Skeleton className="h-9 w-40" />
            <SkeletonLines count={5} />
            <Skeleton className="h-24 w-full" />
          </div>
        </Pending>
      )}
    </PanelFrame>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
      <dt className="text-ui text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-ui break-words text-foreground">{children}</dd>
    </div>
  )
}

function LineBody({
  line,
  form,
  code,
  picking,
  onPicking,
}: {
  line: CardLine
  form: CardForm | undefined
  code: Code
  picking: boolean
  onPicking: (open: boolean) => void
}) {
  const canCode = line.actions.includes('code')
  const canUncode = line.actions.includes('uncode')
  const pickButton = useRef<HTMLButtonElement>(null)
  const stale = code.stale?.id === line.id ? code.stale : null
  const open = picking && canCode

  const closePicker = (): void => {
    onPicking(false)
    // Back to the button that opened it, so the keyboard carries on from where it was.
    requestAnimationFrame(() => pickButton.current?.focus())
  }

  return (
    <div className="flex flex-col gap-5" data-slot="line" data-status={line.status}>
      {stale ? (
        <div
          role="alert"
          data-slot="line-stale"
          className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-3"
        >
          <p className="flex items-start gap-2 text-ui font-semibold text-review-ink">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {stale.why === 'changed' ? LINE_CHANGED_TITLE : LINE_EXPORTED_TITLE}
          </p>
          <p className="text-ui text-foreground">
            {stale.why === 'changed' ? LINE_CHANGED : LINE_EXPORTED}
          </p>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={code.clearStale}>
              {GOT_IT}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Money
          value={line.amount}
          currency="AUD"
          className="text-display font-semibold text-foreground"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <LineMarks line={line} />
          <LineStatusBadge line={line} />
        </div>
      </div>

      {line.status === 'exported' ? (
        <p
          data-slot="line-locked"
          className="flex items-start gap-2 rounded-lg border bg-secondary p-3 text-ui"
        >
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {EXPORTED_LOCK}
        </p>
      ) : null}

      <section data-slot="line-account" className="flex flex-col gap-2">
        <h3 className="text-ui font-semibold text-foreground">{ACCOUNT_FACT}</h3>
        {line.account ? (
          <p className="text-body text-foreground">
            <AccountName account={line.account} />
          </p>
        ) : line.status === 'to_code' && line.suggestion ? (
          <LineSuggestion
            line={line}
            acts={
              canCode || line.actions.includes('confirm')
                ? {
                    busy: code.busy,
                    accept: (one) => {
                      code.accept(one, 'panel')
                    },
                    code: (one, account) => {
                      code.code(one, account, 'panel')
                    },
                    pick: () => {
                      onPicking(true)
                    },
                  }
                : undefined
            }
          />
        ) : (
          <p className="text-ui text-muted-foreground">
            {line.status === 'to_code' ? NO_SUGGESTION : NOT_CODED}
          </p>
        )}
        {open ? (
          <AccountPicker
            current={line.account?.code ?? null}
            disabled={code.busy}
            onPick={(account) => {
              code.code(line, account, 'panel', closePicker)
            }}
            onClose={closePicker}
          />
        ) : null}
        {canCode || canUncode ? (
          <div className="flex flex-wrap gap-2" data-slot="line-actions">
            {canCode ? (
              <Button
                ref={pickButton}
                type="button"
                variant="outline"
                disabled={code.busy}
                aria-expanded={open}
                onClick={() => {
                  if (open) closePicker()
                  else onPicking(true)
                }}
              >
                {open ? CANCEL : line.account ? CHANGE_CODE : line.suggestion ? PICK_ANOTHER : PICK_CODE}
              </Button>
            ) : null}
            {canUncode ? (
              <Button
                type="button"
                variant="ghost"
                disabled={code.busy}
                onClick={() => {
                  code.uncodeOne(line, 'panel')
                }}
              >
                {UNCODE_ONE}
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>

      <dl className="flex flex-col gap-2">
        <Fact label={DAY_FACT}>{formatDate(line.spent_on)}</Fact>
        <Fact label={HOLDER_FACT}>{line.card_holder ?? NO_CARD_HOLDER}</Fact>
        <Fact label={STATEMENT_FACT}>{formatMonthYear(line.month)}</Fact>
        {line.status !== 'to_code' && (line.coded_by || line.coded_at) ? (
          <Fact label={CODED_BY}>
            {byOn(line.coded_by?.name ?? null, line.coded_at ? formatDate(line.coded_at) : null)}
          </Fact>
        ) : null}
      </dl>

      <Note line={line} code={code} canChange={canCode} />
      <Receipt line={line} form={form} />
    </div>
  )
}

/**
 * The line's note: a box with Save for someone who may code, else the words.
 *
 * - **After a save the box shows the note as the server saved it** (it hides an email address, a
 *   phone number and a card number), with nothing left to save.
 * - **Words typed and not saved are kept for this visit** (`note-drafts.ts`): a panel closed with
 *   Esc opens on them again, and says they aren't saved yet. Cancel drops them.
 * - **The focus stays here after a save:** Save and Cancel go once nothing is left to save, so the
 *   note's box takes it (on a touch screen the note's own part, so no keyboard slides up).
 */
function Note({ line, code, canChange }: { line: CardLine; code: Code; canChange: boolean }) {
  const id = useId()
  const signIn = useMe().data
  const person = signIn?.state === 'signed_in' ? signIn.user.id : ''
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const saved = line.note ?? ''
  const [text, setText] = useState(() => noteDraft(person, line.id) ?? saved)
  // The box opened on words kept from before: it says so until they are saved or dropped.
  const [kept, setKept] = useState(() => noteDraft(person, line.id) !== null)
  // Someone else's note, read since: it shows unless this person is typing their own.
  const [from, setFrom] = useState(saved)
  if (saved !== from) {
    setFrom(saved)
    if (text === from) setText(saved)
  }
  if (!canChange) {
    return line.note ? (
      <section data-slot="line-note" className="flex flex-col gap-1.5">
        <h3 className="text-ui font-semibold text-foreground">{NOTE_LABEL}</h3>
        <p className="text-ui break-words whitespace-pre-wrap text-foreground">{line.note}</p>
      </section>
    ) : null
  }
  const changed = text.trim() !== saved.trim()
  const write = (next: string, now = saved): void => {
    setText(next)
    keepNoteDraft(person, line.id, next.trim() === now.trim() ? null : next)
  }
  return (
    <form
      ref={form}
      // It takes the focus after a save on a touch screen.
      tabIndex={-1}
      data-slot="line-note"
      className="flex flex-col gap-1.5 outline-none"
      onSubmit={(event) => {
        event.preventDefault()
        if (!changed || code.busy) return
        code.note(line, text, (now) => {
          // What the server kept, which can differ from what was typed.
          const note = now.note ?? ''
          setFrom(note)
          write(note, note)
          setKept(false)
          // Save and Cancel go now: the note keeps the focus on the page.
          const touch = window.matchMedia('(pointer: coarse)').matches
          focusFirst(touch ? [form.current] : [field.current, form.current])
        })
      }}
    >
      <label htmlFor={id} className="text-ui font-semibold text-foreground">
        {NOTE_LABEL}
      </label>
      <Textarea
        ref={field}
        id={id}
        value={text}
        rows={2}
        maxLength={NOTE_MAX}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          write(event.target.value)
        }}
      />
      <p id={`${id}-hint`} className="text-caption text-muted-foreground">
        {NOTE_HINT}
      </p>
      {changed ? (
        <>
          {kept ? (
            <p data-slot="note-kept" className="text-caption text-review-ink">
              {NOTE_NOT_SAVED}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" disabled={code.busy} aria-busy={code.busy}>
              {code.busy ? SAVING : SAVE_NOTE}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={code.busy}
              onClick={() => {
                write(saved)
                setKept(false)
              }}
            >
              {CANCEL}
            </Button>
          </div>
        </>
      ) : null}
    </form>
  )
}

/** The receipt: a picture or a link through its own route, and add, swap and remove. */
function Receipt({ line, form }: { line: CardLine; form: CardForm | undefined }) {
  const put = usePutLineReceipt()
  const remove = useRemoveLineReceipt()
  const [asking, setAsking] = useState(false)
  const canChange = line.actions.includes('receipt') && form !== undefined
  const ready = useReadyReceipt(form?.receipt_max_bytes ?? 0, (receipt) => {
    put.mutate(
      { id: line.id, file: receipt.file },
      {
        onSuccess: () => {
          toast(RECEIPT_SAVED)
        },
      },
    )
  })
  const receipt = line.receipt ?? null
  const href = receipt ? lineReceiptHref(receipt.url) : null
  const picture = receipt !== null && receipt.content_type !== 'application/pdf'
  const busy = ready.reading || put.isPending || remove.isPending
  // The newest word wins: a new pick's own refusal, else the server's for the last one sent.
  const refusal =
    ready.error ?? (put.error ? `${RECEIPT_FAILED}. ${cardProblemWords(put.error)}` : null)
  return (
    <section data-slot="line-receipt" className="flex flex-col gap-2">
      <h3 className="text-ui font-semibold text-foreground">{RECEIPT}</h3>
      {receipt && href ? (
        picture ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="block w-fit max-w-full rounded-lg border bg-secondary"
          >
            <img
              // A swapped receipt keeps its address: a new picture is drawn for a new file.
              key={receipt.added_at}
              src={href}
              alt={RECEIPT_ALT}
              width={320}
              height={240}
              loading="lazy"
              className="max-h-80 w-auto max-w-full rounded-lg object-contain"
            />
            <span className="sr-only">
              {OPEN_RECEIPT} {NEW_TAB}
            </span>
          </a>
        ) : (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg border bg-card px-3 text-ui underline underline-offset-4 touch:min-h-11"
          >
            <FileText aria-hidden="true" className="size-4 text-muted-foreground" />
            {OPEN_RECEIPT_PDF}
            <span className="sr-only">{NEW_TAB}</span>
          </a>
        )
      ) : (
        <p className="text-ui text-muted-foreground">
          {line.refund ? NO_RECEIPT_NEEDED : NO_RECEIPT}
        </p>
      )}
      {receipt ? (
        <p className="text-caption text-muted-foreground">
          {sizeWords(receipt.size_bytes)}, added {formatDate(receipt.added_at)}
        </p>
      ) : null}
      {canChange ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ReceiptPick
              onPick={(file) => {
                put.reset()
                ready.take(file)
              }}
              disabled={busy}
              chooseLabel={receipt ? SWAP_RECEIPT : ADD_RECEIPT}
            />
            {receipt ? (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setAsking(true)
                }}
              >
                {REMOVE_RECEIPT}
              </Button>
            ) : null}
          </div>
          {busy ? (
            <p role="status" className="text-caption text-muted-foreground">
              {RECEIPT_READING}
            </p>
          ) : refusal ? (
            <p role="alert" data-slot="receipt-problem" className="text-ui text-destructive-ink">
              {refusal}
            </p>
          ) : receipt ? null : (
            <p className="text-caption text-muted-foreground">{RECEIPT_HINT}</p>
          )}
        </>
      ) : null}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{REMOVE_RECEIPT_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{REMOVE_RECEIPT_BODY}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{KEEP}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (remove.isPending) return
                remove.mutate(
                  { id: line.id },
                  {
                    onSuccess: () => {
                      toast(RECEIPT_REMOVED)
                    },
                    onError: (error) => {
                      toast.error(RECEIPT_FAILED, { description: cardProblemWords(error) })
                    },
                  },
                )
              }}
            >
              {REMOVE_RECEIPT}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
