/**
 * Why a lead is rejected (PLAN-V9 D1): one reason from a fixed list, and a note that "Other" needs.
 * The counts by reason, on Admin's Runs tab, show which rule to tune. The lead card and the review
 * page both use the dialog here, so the choice reads the same in both places.
 *
 * It opens in code, with no trigger of its own, so it hands the focus back itself as it closes,
 * never to the page's body (WCAG 2.4.3; PLAN-V34 T6-4's check found it there): after Cancel or Esc
 * to the button that opened it, and after a reject to the page's `focusAfter`, since that button
 * is greyed out then. Each time it opens, it starts with no reason and no note.
 */
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Segmented } from '@/components/motion'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { REJECT_REASONS, type RejectReason } from './reject-reasons-data'
import { focusFirst, keepFocus, type FocusTargets } from './reset-delete/focus'

export function RejectDialog({
  open,
  onOpenChange,
  title,
  description = 'Pick why, so the rules can learn from it. You can undo this.',
  pending,
  onReject,
  focusAfter,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  pending: boolean
  onReject: (reason: RejectReason, note: string | null) => void
  /** Where the focus goes after the reject, best first. Else the button that opened the box. */
  focusAfter?: FocusTargets
}) {
  const id = useId()
  const [reason, setReason] = useState<RejectReason | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Each time it opens, it starts again.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setReason(null)
      setNote('')
      setError(null)
    }
  }
  // What had the focus as it opened: the button that opened it. Read before Radix moves the focus
  // inside, which it does in an effect, after this one.
  const opener = useRef<HTMLElement | null>(null)
  // Cancel, Esc or a click outside closed it, rather than the page after a reject that worked.
  const cancelled = useRef(false)
  useLayoutEffect(() => {
    if (!open) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelled.current = false
  }, [open])

  const change = (next: boolean): void => {
    if (!next) {
      cancelled.current = true
    }
    onOpenChange(next)
  }

  const giveFocusBack = (event: Event): void => {
    event.preventDefault()
    const after = focusAfter?.() ?? []
    if (cancelled.current) {
      focusFirst([opener.current, ...after])
      return
    }
    // The reject worked: its button is greyed out now, or once the lead is read again.
    focusFirst([...after, opener.current])
    if (focusAfter) keepFocus(focusAfter)
  }

  const submit = (): void => {
    if (reason === null) {
      setError('Pick a reason.')
      return
    }
    const text = note.trim()
    if (reason === 'other' && text === '') {
      setError('Say what the other reason is.')
      return
    }
    onReject(reason, text === '' ? null : text)
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent onCloseAutoFocus={giveFocusBack}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Segmented
          scroll={false}
          aria-label="Reason"
          value={reason ?? ''}
          options={REJECT_REASONS.map((item) => ({ value: item.id, label: item.label }))}
          onChange={(value) => {
            setReason(value)
            setError(null)
          }}
          className="grid w-full grid-cols-1 gap-1 p-1 sm:grid-cols-2 [&>button]:justify-start"
        />
        <Field>
          <FieldLabel htmlFor={`${id}-note`}>
            {reason === 'other' ? 'What is the reason?' : 'A note (optional)'}
          </FieldLabel>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={1000}
            onChange={(event) => {
              setNote(event.target.value)
            }}
            aria-invalid={error !== null && reason === 'other' ? true : undefined}
            placeholder="Like: they signed with another fitout company last month"
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              change(false)
            }}
          >
            Cancel
          </Button>
          <Button type="button" disabled={pending} onClick={submit}>
            Reject
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
