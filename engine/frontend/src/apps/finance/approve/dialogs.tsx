/**
 * The approver's two questions (PLAN-V35 T2-3, choices 15 and 16), each in a small dialog:
 *
 * - **Send back:** "What needs fixing?" The note is needed, and the claim's person sees it first.
 *   The server's refusal (already approved, your own claim) shows under the note in its own words.
 *   The note goes with the claim's change mark, as the panel showed it: a claim that changed
 *   since isn't sent back, and the dialog says to look again.
 * - **Mark paid:** the pay date, today in Melbourne unless changed. Never after today, and never
 *   before a picked claim's day of the spend or the Melbourne day it was sent (`payFloor`): the
 *   date field stops there, and says which day and why. Contour pays no one: this only records
 *   it. A claim the server still leaves as it was is listed on the page with why.
 *
 * Each has one Navy button that says what happens, and Enter in its field does the same. As one
 * closes, the page says where the focus goes (`onClosed`, `focus-back.ts`): the button that
 * opened it may be gone by then.
 */
import { useId, useState, type FormEvent } from 'react'
import type { ApiProblem } from '@/api/client'
import type { Claim } from '@/api/hooks/finance'
import { Money } from '@/components/money'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatDate, melbourneDate } from '@/lib/format'
import { changeDetail } from '@/lib/problems'
import {
  CANCEL,
  markPaidTitle,
  markPaidWords,
  PAY_DATE,
  PAY_DATE_EMPTY,
  PAY_DATE_HINT,
  PAY_DATE_LATE,
  payDateEarly,
  SAVING,
  SEND_BACK_EMPTY,
  SEND_BACK_FAILED,
  SEND_BACK_HINT,
  SEND_BACK_TITLE,
  SEND_BACK_YES,
  SENDING,
  SKIP_WORDS,
  WHAT_NEEDS_FIXING,
} from '../words'
import { payFloor } from './pay-floor'

/** The most letters a send-back note takes (the server's limit). */
const NOTE_MAX = 2000

export interface SendBackDialogProps {
  /** The claim to send back, or null while the dialog is shut. */
  claim: Claim | null
  busy: boolean
  /** The server's refusal of the last try. */
  problem: ApiProblem | null
  onSend: (claim: Claim, note: string) => void
  onClose: () => void
  /** It has closed: the page puts the focus back (the button that opened it may be gone). */
  onClosed?: () => void
}

/** A closed dialog leaves the focus to the page, when the page says where it goes. */
function leaveFocus(onClosed: (() => void) | undefined): ((event: Event) => void) | undefined {
  if (!onClosed) return undefined
  return (event) => {
    event.preventDefault()
    onClosed()
  }
}

export function SendBackDialog({
  claim,
  busy,
  problem,
  onSend,
  onClose,
  onClosed,
}: SendBackDialogProps) {
  return (
    <Dialog
      open={claim !== null}
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <DialogContent
        data-slot="send-back-dialog"
        className="sm:max-w-md"
        onCloseAutoFocus={leaveFocus(onClosed)}
      >
        {claim ? (
          // A new claim starts with an empty note.
          <SendBackForm
            key={claim.id}
            claim={claim}
            busy={busy}
            problem={problem}
            onSend={onSend}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function SendBackForm({
  claim,
  busy,
  problem,
  onSend,
  onClose,
}: SendBackDialogProps & { claim: Claim }) {
  const [note, setNote] = useState('')
  const [empty, setEmpty] = useState(false)
  const id = useId()
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (busy) return
    if (note.trim() === '') {
      setEmpty(true)
      return
    }
    onSend(claim, note.trim())
  }
  const wrong = empty && note.trim() === ''
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{SEND_BACK_TITLE}</DialogTitle>
        <DialogDescription>
          {claim.person.name}, {claim.what_for}, <Money value={claim.amount} currency="AUD" />
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-ui font-semibold text-foreground">
          {WHAT_NEEDS_FIXING}
        </label>
        <Textarea
          id={id}
          value={note}
          rows={3}
          maxLength={NOTE_MAX}
          required
          autoFocus
          disabled={busy}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? `${id}-error` : `${id}-hint`}
          onChange={(event) => {
            setNote(event.target.value)
          }}
        />
        {wrong ? (
          <p id={`${id}-error`} role="alert" className="text-ui text-destructive-ink">
            {SEND_BACK_EMPTY}
          </p>
        ) : (
          <p id={`${id}-hint`} className="text-caption text-muted-foreground">
            {SEND_BACK_HINT}
          </p>
        )}
      </div>
      {problem ? (
        <p role="alert" data-slot="send-back-problem" className="text-ui text-destructive-ink">
          {SEND_BACK_FAILED}.{' '}
          {problem.code === 'changed'
            ? SKIP_WORDS.changed
            : (changeDetail(problem) ?? problem.title)}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          {CANCEL}
        </Button>
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? SENDING : SEND_BACK_YES}
        </Button>
      </DialogFooter>
    </form>
  )
}

export interface PayDialogProps {
  /** The claims to mark paid, as the page shows them. Null while the dialog is shut. */
  claims: readonly Claim[] | null
  busy: boolean
  /** `paidOn` is a day, YYYY-MM-DD. */
  onPay: (paidOn: string) => void
  onClose: () => void
  /** It has closed: the page puts the focus back (the button that opened it may be gone). */
  onClosed?: () => void
}

export function PayDialog({ claims, busy, onPay, onClose, onClosed }: PayDialogProps) {
  const open = claims !== null && claims.length > 0
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <DialogContent
        data-slot="pay-dialog"
        className="sm:max-w-md"
        onCloseAutoFocus={leaveFocus(onClosed)}
      >
        {open ? <PayForm claims={claims} busy={busy} onPay={onPay} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function PayForm({ claims, busy, onPay, onClose }: PayDialogProps & { claims: readonly Claim[] }) {
  const count = claims.length
  // Today in Melbourne, read as the dialog opens.
  const [today] = useState(() => melbourneDate())
  const [day, setDay] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const floor = payFloor(claims)
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (busy) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setError(PAY_DATE_EMPTY)
      return
    }
    if (day > today) {
      setError(PAY_DATE_LATE)
      return
    }
    if (floor && day < floor.day) {
      setError(payDateEarly(formatDate(floor.day), floor.why, count))
      return
    }
    setError(null)
    onPay(day)
  }
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{markPaidTitle(count)}</DialogTitle>
        <DialogDescription>{PAY_DATE_HINT}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-ui font-semibold text-foreground">
          {PAY_DATE}
        </label>
        <Input
          id={id}
          type="date"
          value={day}
          min={floor && floor.day <= today ? floor.day : undefined}
          max={today}
          required
          disabled={busy}
          className="w-full sm:w-48"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            setDay(event.target.value)
            setError(null)
          }}
        />
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-ui text-destructive-ink">
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          {CANCEL}
        </Button>
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? SAVING : markPaidWords(count)}
        </Button>
      </DialogFooter>
    </form>
  )
}
