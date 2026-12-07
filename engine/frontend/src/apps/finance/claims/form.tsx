/**
 * The claim form (PLAN-V35 T2-3, choices 12 to 14): a new claim, and a change to one that is Sent
 * or Sent back. Made for a phone first: one column, 44px controls on touch, and the receipt first,
 * since the rest is read off it.
 *
 * - **The fields:** the receipt (a new claim only; a claim's own panel swaps it), the day of the
 *   spend (today or earlier), what it was for, the category, the amount with GST in it, "No GST on
 *   this receipt", the client job and a note.
 * - **Money is text.** The amount is typed as dollars and cents and tidied to one strict text
 *   (`amount.ts`); the server reads it. GST isn't worked out here: left alone, the server takes the
 *   amount divided by 11, and the claim then shows the server's number.
 * - **One send.** A second tap while the first is on its way does nothing: the button is off, and
 *   a guard that doesn't wait for the next draw stops a double tap.
 * - **Wrong fields say so under themselves,** the first one takes the focus, and the server's own
 *   refusal (a file too big, a category switched off) shows in its words.
 * - **A sent-back claim** shows the approver's note first, and says that saving sends it again.
 *   Saving with nothing changed still sends it again.
 *
 * The new claim's values live in the page (`FormValue`), so a sheet closed by mistake keeps what
 * was typed until the claim is sent or the form is cancelled.
 */
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { ApiProblem } from '@/api/client'
import {
  useChangeClaim,
  useSendClaim,
  type Claim,
  type ClaimCategory,
  type ClaimFormInfo,
} from '@/api/hooks/finance'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { melbourneDate } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import {
  AMOUNT_HINT,
  AMOUNT_LABEL,
  CANCEL,
  CATEGORY_LABEL,
  CATEGORY_PICK,
  CLAIM_SAVED,
  CLAIM_SENT,
  CLAIM_SENT_AGAIN,
  DAY_LABEL,
  GST_HINT,
  NO_GST,
  NO_RECEIPT_YET,
  NOTE_HINT,
  NOTE_LABEL,
  overLimitNote,
  SAVE_AND_SEND,
  SAVE_CHANGES,
  SAVE_FAILED,
  SAVING,
  SEND_CLAIM,
  SEND_FAILED,
  SENDING,
  SENDS_AGAIN,
  sentBackBy,
  WHAT_FOR_HINT,
  WHAT_FOR_LABEL,
} from '../words'
import { isOverLimit } from './amount'
import {
  checkForm,
  clearChanged,
  formOf,
  NOTE_MAX,
  ORDER,
  patchOf,
  serverErrors,
  WHAT_FOR_MAX,
  type Errors,
  type FormValue,
} from './form-value'
import { JobPicker } from './job-picker'
import { ReceiptField } from './receipt-field'
import type { ShrinkTools } from './receipt'

/** A field: its label, its control, a hint and what is wrong with it. */
function Row({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div data-slot="claim-field" className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-ui font-semibold text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-ui text-destructive-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-caption text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** What a control points at for its hint or its error. */
function describedBy(id: string, hint: boolean, error: string | undefined): string | undefined {
  if (error) return `${id}-error`
  return hint ? `${id}-hint` : undefined
}

interface FieldsProps {
  value: FormValue
  onChange: (value: FormValue) => void
  info: ClaimFormInfo
  errors: Errors
  disabled: boolean
  /** A new claim has the receipt here; a change leaves it to the claim's panel. */
  withReceipt: boolean
  /** The claim's own category, kept in the list even when it was switched off since. */
  kept?: ClaimCategory
  onReceiptBusy: (busy: boolean) => void
  tools?: ShrinkTools | null
}

function Fields({
  value,
  onChange,
  info,
  errors,
  disabled,
  withReceipt,
  kept,
  onReceiptBusy,
  tools,
}: FieldsProps) {
  const base = useId()
  const id = (name: string): string => `${base}-${name}`
  const set = (part: Partial<FormValue>): void => {
    onChange({ ...value, ...part })
  }
  const categories =
    kept && !info.categories.some((category) => category.key === kept.key)
      ? [...info.categories, kept]
      : info.categories
  const over = isOverLimit(value.amount, info.claim_limit)
  return (
    <>
      {withReceipt ? (
        <div data-field="receipt" className="flex flex-col gap-1.5">
          <ReceiptField
            value={value.receipt}
            onChange={(receipt) => {
              set({ receipt })
            }}
            maxBytes={info.file_max_bytes}
            disabled={disabled}
            onBusy={onReceiptBusy}
            {...(tools === undefined ? {} : { tools })}
          />
          {errors.receipt ? (
            <p role="alert" className="text-ui text-destructive-ink">
              {errors.receipt}
            </p>
          ) : null}
        </div>
      ) : null}
      <Row id={id('day')} label={DAY_LABEL} error={errors.day}>
        <Input
          id={id('day')}
          data-field="day"
          type="date"
          value={value.day}
          max={melbourneDate()}
          required
          disabled={disabled}
          aria-invalid={errors.day ? true : undefined}
          aria-describedby={describedBy(id('day'), false, errors.day)}
          onChange={(event) => {
            set({ day: event.target.value })
          }}
        />
      </Row>
      <Row id={id('what')} label={WHAT_FOR_LABEL} hint={WHAT_FOR_HINT} error={errors.whatFor}>
        <Input
          id={id('what')}
          data-field="whatFor"
          value={value.whatFor}
          maxLength={WHAT_FOR_MAX}
          autoComplete="off"
          required
          disabled={disabled}
          aria-invalid={errors.whatFor ? true : undefined}
          aria-describedby={describedBy(id('what'), true, errors.whatFor)}
          onChange={(event) => {
            set({ whatFor: event.target.value })
          }}
        />
      </Row>
      <Row id={id('category')} label={CATEGORY_LABEL} error={errors.category}>
        <Select
          value={value.category}
          disabled={disabled}
          onValueChange={(category) => {
            set({ category })
          }}
        >
          <SelectTrigger
            id={id('category')}
            data-field="category"
            className="w-full"
            aria-invalid={errors.category ? true : undefined}
            aria-describedby={describedBy(id('category'), false, errors.category)}
          >
            <SelectValue placeholder={CATEGORY_PICK} />
          </SelectTrigger>
          <SelectContent>
            {categories.map((category) => (
              <SelectItem key={category.key} value={category.key}>
                {category.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row id={id('amount')} label={AMOUNT_LABEL} hint={AMOUNT_HINT} error={errors.amount}>
        <div className="relative">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ui text-muted-foreground"
          >
            A$
          </span>
          <Input
            id={id('amount')}
            data-field="amount"
            value={value.amount}
            inputMode="decimal"
            autoComplete="off"
            maxLength={16}
            required
            disabled={disabled}
            className="pl-9 text-right tabular-nums"
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={describedBy(id('amount'), true, errors.amount)}
            onChange={(event) => {
              set({ amount: event.target.value })
            }}
          />
        </div>
      </Row>
      {over && !errors.amount ? (
        <p
          role="status"
          data-slot="over-limit"
          className="-mt-2 text-caption text-muted-foreground"
        >
          {overLimitNote(formatMoney(info.claim_limit, { currency: 'AUD' }))}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        <label
          htmlFor={id('nogst')}
          className="flex min-h-9 items-center gap-3 text-ui text-foreground touch:min-h-11"
        >
          <Checkbox
            id={id('nogst')}
            checked={value.noGst}
            disabled={disabled}
            aria-describedby={id('gst-hint')}
            onCheckedChange={(checked) => {
              set({ noGst: checked === true })
            }}
          />
          {NO_GST}
        </label>
        <p id={id('gst-hint')} className="text-caption text-muted-foreground">
          {GST_HINT}
        </p>
      </div>
      <div data-field="job" className="flex flex-col gap-1.5">
        <JobPicker
          value={value.job}
          disabled={disabled}
          onChange={(job) => {
            set({ job })
          }}
        />
        {errors.job ? (
          <p role="alert" className="text-ui text-destructive-ink">
            {errors.job}
          </p>
        ) : null}
      </div>
      <Row id={id('note')} label={NOTE_LABEL} hint={NOTE_HINT} error={errors.note}>
        <Textarea
          id={id('note')}
          data-field="note"
          value={value.note}
          maxLength={NOTE_MAX}
          rows={2}
          disabled={disabled}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={describedBy(id('note'), true, errors.note)}
          onChange={(event) => {
            set({ note: event.target.value })
          }}
        />
      </Row>
    </>
  )
}

/** Puts the focus on the first wrong field, in the form's own order. */
function focusFirst(form: HTMLFormElement | null, errors: Errors): void {
  const first = ORDER.find((name) => name in errors)
  if (!form || !first) return
  const box = form.querySelector<HTMLElement>(`[data-field="${first}"]`)
  const control = box?.matches('input, textarea, button')
    ? box
    : box?.querySelector<HTMLElement>('button, input')
  control?.focus()
}

/** The buttons under the fields: the one Navy button, and Cancel. */
function Buttons({
  main,
  busyWords,
  busy,
  waiting,
  onCancel,
}: {
  main: string
  busyWords: string
  busy: boolean
  waiting: boolean
  onCancel: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button type="submit" disabled={busy || waiting} aria-busy={busy}>
        {busy ? busyWords : main}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
        {CANCEL}
      </Button>
    </div>
  )
}

export interface NewClaimFormProps {
  value: FormValue
  onChange: (value: FormValue) => void
  info: ClaimFormInfo
  /** The claim was sent: the page clears the form, closes it and shows the claim in the list. */
  onSent: (claim: Claim) => void
  /** Cancel: the page clears the form and closes it. */
  onCancel: () => void
  tools?: ShrinkTools | null
}

/** A new claim: the fields, then "Send claim". */
export function NewClaimForm({
  value,
  onChange,
  info,
  onSent,
  onCancel,
  tools,
}: NewClaimFormProps) {
  const send = useSendClaim()
  const form = useRef<HTMLFormElement>(null)
  // A second tap lands before the button is drawn as off: this stops it at once.
  const sending = useRef(false)
  const [errors, setErrors] = useState<Errors>({})
  const [reading, setReading] = useState(false)
  // A changed field loses its error at once: what it said was about the old value.
  const change = (next: FormValue): void => {
    setErrors((shown) => clearChanged(shown, value, next))
    onChange(next)
  }

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (sending.current || reading) return
    const checked = checkForm(value, info)
    setErrors(checked.errors)
    if (checked.amount === null || Object.keys(checked.errors).length > 0) {
      focusFirst(form.current, checked.errors)
      return
    }
    sending.current = true
    // The answer is heard even if the panel was shut meanwhile: the page then clears what was
    // typed, so the same claim can't be sent twice from a form that still looks unsent.
    send
      .mutateAsync({
        spent_on: value.day,
        what_for: value.whatFor.trim(),
        category: value.category,
        amount: checked.amount,
        gst: value.noGst ? '0.00' : null,
        job_kind: value.job.kind,
        job_id: value.job.id,
        note: value.note,
        file: value.receipt?.file ?? null,
      })
      .then(
        (claim) => {
          toast(CLAIM_SENT)
          onSent(claim)
        },
        (problem: ApiProblem) => {
          const wrong = serverErrors(problem)
          setErrors(wrong)
          focusFirst(form.current, wrong)
        },
      )
      .finally(() => {
        sending.current = false
      })
  }

  const busy = send.isPending
  return (
    <form
      ref={form}
      noValidate
      data-slot="claim-form"
      className="flex flex-col gap-4"
      onSubmit={submit}
    >
      <Fields
        value={value}
        onChange={change}
        info={info}
        errors={errors}
        disabled={busy}
        withReceipt
        onReceiptBusy={setReading}
        {...(tools === undefined ? {} : { tools })}
      />
      {value.receipt === null && !reading ? (
        <p data-slot="no-receipt-note" className="text-caption text-muted-foreground">
          {NO_RECEIPT_YET}
        </p>
      ) : null}
      {send.error ? <ErrorState error={send.error} context={SEND_FAILED} /> : null}
      <Buttons
        main={SEND_CLAIM}
        busyWords={SENDING}
        busy={busy}
        waiting={reading}
        onCancel={onCancel}
      />
    </form>
  )
}

/**
 * The approver's note on a sent-back claim, first. Its own person also reads what saving does; an
 * approver who looks at it (`reader`) reads the note alone.
 */
export function SentBackNote({
  claim,
  reader = false,
  className,
}: {
  claim: Claim
  reader?: boolean
  className?: string
}) {
  if (claim.status !== 'sent_back') return null
  return (
    <div
      data-slot="sent-back-note"
      className={cn(
        'flex flex-col gap-1 rounded-lg border border-review bg-review-soft p-3',
        className,
      )}
    >
      <p className="text-caption font-semibold text-review-ink">
        {sentBackBy(claim.decided_by?.name ?? null)}
      </p>
      {claim.send_back_note ? (
        <p className="font-serif text-ui break-words text-foreground">{claim.send_back_note}</p>
      ) : null}
      {reader ? null : <p className="text-caption text-review-ink">{SENDS_AGAIN}</p>}
    </div>
  )
}

export interface EditClaimFormProps {
  claim: Claim
  info: ClaimFormInfo
  /** Saved, or nothing to save: the panel goes back to the claim. */
  onDone: () => void
  onCancel: () => void
}

/** A change to my own claim while it is Sent or Sent back. */
export function EditClaimForm({ claim, info, onDone, onCancel }: EditClaimFormProps) {
  const change = useChangeClaim()
  const form = useRef<HTMLFormElement>(null)
  const saving = useRef(false)
  const [value, setValue] = useState<FormValue>(() => formOf(claim))
  const [errors, setErrors] = useState<Errors>({})
  const sentBack = claim.status === 'sent_back'
  // A changed field loses its error at once: what it said was about the old value.
  const edit = (next: FormValue): void => {
    setErrors((shown) => clearChanged(shown, value, next))
    setValue(next)
  }

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (saving.current) return
    const checked = checkForm(value, info)
    setErrors(checked.errors)
    if (checked.amount === null || Object.keys(checked.errors).length > 0) {
      focusFirst(form.current, checked.errors)
      return
    }
    const patch = patchOf(claim, value, checked.amount)
    // Nothing changed on a claim that is only Sent: nothing to save. A sent-back claim is still
    // sent again, which is what its button says.
    if (Object.keys(patch).length === 0 && !sentBack) {
      onDone()
      return
    }
    saving.current = true
    change.mutate(
      { id: claim.id, patch },
      {
        onSuccess: () => {
          toast(sentBack ? CLAIM_SENT_AGAIN : CLAIM_SAVED)
          onDone()
        },
        onError: (problem) => {
          const wrong = serverErrors(problem)
          setErrors(wrong)
          focusFirst(form.current, wrong)
        },
        onSettled: () => {
          saving.current = false
        },
      },
    )
  }

  const busy = change.isPending
  return (
    <form
      ref={form}
      noValidate
      data-slot="claim-form"
      className="flex flex-col gap-4"
      onSubmit={submit}
    >
      <SentBackNote claim={claim} />
      <Fields
        value={value}
        onChange={edit}
        info={info}
        errors={errors}
        disabled={busy}
        withReceipt={false}
        kept={claim.category}
        onReceiptBusy={() => undefined}
      />
      {change.error ? <ErrorState error={change.error} context={SAVE_FAILED} /> : null}
      <Buttons
        main={sentBack ? SAVE_AND_SEND : SAVE_CHANGES}
        busyWords={SAVING}
        busy={busy}
        waiting={false}
        onCancel={onCancel}
      />
    </form>
  )
}
