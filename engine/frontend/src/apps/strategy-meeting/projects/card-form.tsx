/**
 * A "Talk about these first" card's small form (PLAN-V40 choice 45), in the card itself:
 *
 * - **Set a new date:** one date, named "New Strategy by" or "New Contract by", as the row's is.
 * - **Add a next action:** what, by when and who. The project's rep is filled in to start.
 *
 * Save starts the card's save (`use-card-save.tsx`): the check, then 5 seconds with Undo, then the
 * save. The form stays while the check runs, and says why when the check refuses it. It closes as
 * the hold starts. Cancel, or Esc, closes it and nothing is sent.
 *
 * - **It fits its card:** every box is the card's width, and the buttons wrap.
 * - **A busy Save keeps the focus** (DESIGN.md): dimmed and marked off with `aria-disabled`, never
 *   `disabled`. A second press, or Enter twice, sends once.
 * - **The focus** goes to the first box as it opens, and to the box that needs something.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { StrategyCard, StrategyProject } from '@/api/hooks/strategy-projects'
import type { StrategyPerson } from '@/api/hooks/strategy-updates'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { cardName, repToStart, type CardChange, type CardFix } from './card-fix'
import {
  BY_WHEN,
  CANCEL,
  CHECKING,
  fixLabel,
  newDateLabel,
  NOBODY,
  PICK_A_DATE,
  sameDateWords,
  SAVE,
  SAY_WHAT,
  WHAT,
  WHAT_EXAMPLE,
  WHO,
  YOU,
} from './card-words'
import type { CardStart } from './use-card-save'

/** A phone's boxes are 16px, so the page never zooms in on one. */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'
const NOBODY_VALUE = 'nobody'
/** The most a next action holds, as the server has it. */
const WHAT_MAX = 500

export interface CardFormProps {
  card: StrategyCard
  /** The card's row on the list. */
  project: StrategyProject
  fix: Extract<CardFix, { kind: 'date' | 'next_action' }>
  /** What was typed before an Undo, or before a save that was refused. */
  initial: CardChange | null
  /** False: it opens without taking the focus (a refused save opened it again). */
  takeFocus: boolean
  /** Who a next action can go to. */
  people: readonly StrategyPerson[]
  /** The signed-in person's id, to mark them "(you)". */
  meId: string | null
  /** Starts the card's save. The form closes when it answers that the hold started. */
  onSave: (change: CardChange) => Promise<CardStart>
  /** Cancel, or Esc. */
  onClose: () => void
}

export function CardForm({
  card,
  project,
  fix,
  initial,
  takeFocus,
  people,
  meId,
  onSave,
  onClose,
}: CardFormProps) {
  const id = useId()
  const name = cardName(card)
  const form = useRef<HTMLFormElement>(null)
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [on, setOn] = useState(initial?.kind === 'date' ? initial.on : '')
  const [what, setWhat] = useState(initial?.kind === 'next_action' ? initial.what : '')
  const [dueOn, setDueOn] = useState(initial?.kind === 'next_action' ? (initial.dueOn ?? '') : '')
  const [ownerId, setOwnerId] = useState(() => {
    if (initial?.kind === 'next_action') return initial.ownerId ?? ''
    // The project's rep to start, when they have a Contour HQ account.
    const rep = repToStart(project)?.account_id
    return rep && people.some((person) => person.id === rep) ? rep : ''
  })

  const first = (): HTMLElement | null => form.current?.querySelector<HTMLElement>('input') ?? null

  // The form takes the focus as it opens: its first box.
  useEffect(() => {
    if (!takeFocus) return
    const box = first()
    box?.focus()
    // After a message's Undo, the messages give the focus back to where it was before them
    // (Sonner does, as its button loses it): asked once more, it stays in the form.
    if (box && document.activeElement !== box) box.focus()
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** The change as typed, or what it still needs. */
  const read = (): CardChange | string => {
    if (fix.kind === 'date') {
      if (!on) return PICK_A_DATE
      if (on === project[fix.field]) return sameDateWords(fix.label, on)
      return { kind: 'date', field: fix.field, label: fix.label, on }
    }
    if (!what.trim()) return SAY_WHAT
    return {
      kind: 'next_action',
      what: what.trim(),
      dueOn: dueOn || null,
      ownerId: ownerId || null,
    }
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (sending.current) return
    const change = read()
    if (typeof change === 'string') {
      setProblem(change)
      first()?.focus()
      return
    }
    sending.current = true
    setBusy(true)
    setProblem(null)
    void onSave(change).then((result) => {
      // The hold started: the form has closed, and the card shows the wait.
      if (result.held) return
      sending.current = false
      setBusy(false)
      setProblem(result.problem)
    })
  }

  const close = (): void => {
    // While the check runs the form waits: it closes itself, or says why not.
    if (sending.current) return
    onClose()
  }

  const problemId = `${id}-problem`
  const says = problem ? problemId : undefined

  return (
    <form
      ref={form}
      noValidate
      aria-label={fixLabel(fix.kind, name)}
      aria-busy={busy || undefined}
      onSubmit={submit}
      onKeyDown={(event) => {
        // Esc leaves the form. A list that is open (Who) takes its own Esc first.
        if (event.key !== 'Escape' || event.defaultPrevented) return
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
        event.stopPropagation()
        close()
      }}
      data-holds-escape=""
      data-slot="card-form"
      className="mt-1 flex w-full min-w-0 flex-col gap-3 border-t pt-3"
    >
      {fix.kind === 'date' ? (
        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${id}-on`}>{newDateLabel(fix.label)}</FieldLabel>
          <Input
            id={`${id}-on`}
            type="date"
            value={on}
            aria-invalid={problem ? true : undefined}
            aria-describedby={says}
            className={cn('w-full max-w-44 tabular-nums max-sm:max-w-none', TOUCH_TEXT)}
            onChange={(event) => {
              setOn(event.target.value)
              setProblem(null)
            }}
          />
        </Field>
      ) : (
        <>
          <Field className="gap-1.5">
            <FieldLabel htmlFor={`${id}-what`}>{WHAT}</FieldLabel>
            <Input
              id={`${id}-what`}
              value={what}
              maxLength={WHAT_MAX}
              autoComplete="off"
              placeholder={WHAT_EXAMPLE}
              aria-invalid={problem === SAY_WHAT ? true : undefined}
              aria-describedby={says}
              className={cn('w-full', TOUCH_TEXT)}
              onChange={(event) => {
                setWhat(event.target.value)
                setProblem(null)
              }}
            />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor={`${id}-due`}>{BY_WHEN}</FieldLabel>
            <Input
              id={`${id}-due`}
              type="date"
              value={dueOn}
              className={cn('w-full max-w-44 tabular-nums max-sm:max-w-none', TOUCH_TEXT)}
              onChange={(event) => {
                setDueOn(event.target.value)
              }}
            />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor={`${id}-who`}>{WHO}</FieldLabel>
            <Select
              value={ownerId || NOBODY_VALUE}
              onValueChange={(value) => {
                setOwnerId(value === NOBODY_VALUE ? '' : value)
              }}
            >
              <SelectTrigger id={`${id}-who`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NOBODY_VALUE}>{NOBODY}</SelectItem>
                {people.map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.id === meId ? `${person.name} ${YOU}` : person.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </>
      )}

      {problem ? (
        <p id={problemId} role="alert" className="text-caption text-pretty text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="outline" size="sm" aria-disabled={busy || undefined}>
          {busy ? CHECKING : SAVE}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-disabled={busy || undefined}
          onClick={close}
        >
          {CANCEL}
        </Button>
      </div>
    </form>
  )
}
