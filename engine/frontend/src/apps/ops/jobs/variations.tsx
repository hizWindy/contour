/**
 * A job's variations (PLAN-V35 T4-3): each change to the job that the client must agree to, with
 * its amount, the day it was sent and what the client said.
 *
 * - **Add** and **Edit** open a small form in place: what changes, the amount (a minus is a
 *   credit) and the day it was sent, which starts as today and can't be after today.
 * - **Decide** is one click: Approved or Declined on a waiting one, and "Back to waiting" on a
 *   decided one, which is the way to take a wrong click back. An approved amount joins the
 *   budget at once, so "Over budget" follows it.
 * - **A waiting variation says how long:** "Waiting 14 days", with a clock, in Ochre.
 * - **Every change sends the job's version,** as an edit and a stage move do: a variation is part
 *   of its job. If someone else changed the job first, nothing is saved, the form closes, and the
 *   panel reads the job again and says so (409 `job_changed`). A change that is saved answers the
 *   whole job as it stands, with its next version, which the panel then shows.
 */
import { Check, Clock, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  useAddVariation,
  useDecideVariation,
  useEditVariation,
  type Job,
  type JobVariation,
  type VariationEdit,
} from '@/api/hooks/ops'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DayField, FormButtons, TextField, type Errors } from './fields'
import { audField, audText, parseAud } from './money'
import {
  ADD_VARIATION,
  AMOUNT,
  AMOUNT_HELP,
  AMOUNT_NEEDED,
  APPROVE,
  BACK_TO_WAITING,
  CREDIT,
  decidedWords,
  DECLINE,
  DESCRIPTION,
  DESCRIPTION_NEEDED,
  EDIT,
  EDIT_VARIATION,
  NO_VARIATIONS_YET,
  NOT_AFTER_TODAY,
  SAVE_VARIATION,
  SENT_NEEDED,
  SENT_ON,
  sentWords,
  VARIATIONS,
  waitingDays,
} from './words'

/** The server's limit on the words (`Description`). */
const DESCRIPTION_MAX = 1000

interface FormProps {
  job: Job
  /** The variation being edited, or none for a new one. */
  variation: JobVariation | null
  today: string
  onProblem: (error: unknown) => Promise<Errors | null>
  onSaved: () => void
  onClose: () => void
}

function VariationForm({ job, variation, today, onProblem, onSaved, onClose }: FormProps) {
  const add = useAddVariation(job.id)
  const edit = useEditVariation(job.id)
  const [description, setDescription] = useState(variation?.description ?? '')
  const [amount, setAmount] = useState(variation ? audField(variation.amount_cents) : '')
  const [sentOn, setSentOn] = useState(variation?.sent_on ?? today)
  const [errors, setErrors] = useState<Errors>({})
  const saving = add.isPending || edit.isPending

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (saving) return
    const read = parseAud(amount, true)
    const wrong: Record<string, string> = {}
    if (description.trim() === '') wrong.description = DESCRIPTION_NEEDED
    if (!read.ok) wrong.amount_cents = read.error
    else if (read.value === null) wrong.amount_cents = AMOUNT_NEEDED
    if (sentOn === '') wrong.sent_on = SENT_NEEDED
    else if (sentOn > today) wrong.sent_on = NOT_AFTER_TODAY
    if (!read.ok || read.value === null || Object.keys(wrong).length > 0) {
      setErrors(wrong)
      return
    }
    const cents = read.value
    const send = async (): Promise<void> => {
      if (!variation) {
        await add.mutateAsync({
          version: job.version,
          description: description.trim(),
          amount_cents: cents,
          sent_on: sentOn,
        })
        return
      }
      const changes: Omit<VariationEdit, 'version'> = {}
      if (description.trim() !== variation.description) changes.description = description.trim()
      if (cents !== variation.amount_cents) changes.amount_cents = cents
      if (sentOn !== variation.sent_on) changes.sent_on = sentOn
      if (Object.keys(changes).length > 0) {
        await edit.mutateAsync({
          variationId: variation.id,
          body: { ...changes, version: job.version },
        })
      }
    }
    send().then(
      () => {
        onSaved()
        onClose()
      },
      (error: unknown) => {
        void onProblem(error).then((shown) => {
          if (shown === null) onClose()
          else setErrors(shown)
        })
      },
    )
  }

  return (
    <form
      noValidate
      aria-label={variation ? EDIT_VARIATION : ADD_VARIATION}
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-3"
    >
      <TextField
        label={DESCRIPTION}
        value={description}
        maxLength={DESCRIPTION_MAX}
        onChange={setDescription}
        error={errors.description}
        autoFocus
      />
      <TextField
        label={AMOUNT}
        help={AMOUNT_HELP}
        inputMode="text"
        value={amount}
        onChange={setAmount}
        error={errors.amount_cents}
      />
      <DayField
        label={SENT_ON}
        value={sentOn}
        max={today}
        onChange={setSentOn}
        error={errors.sent_on}
      />
      <FormButtons
        saving={saving}
        saveLabel={variation ? undefined : SAVE_VARIATION}
        onCancel={onClose}
      />
    </form>
  )
}

function Status({ variation }: { variation: JobVariation }) {
  if (variation.status === 'waiting') {
    return (
      <Badge variant="review" data-status="waiting">
        <Clock aria-hidden="true" />
        {waitingDays(variation.days_waiting)}
      </Badge>
    )
  }
  if (variation.status === 'approved') {
    return (
      <Badge variant="pass" data-status="approved">
        <Check aria-hidden="true" />
        {variation.status_label}
      </Badge>
    )
  }
  return (
    <Badge variant="outline" data-status="declined">
      <X aria-hidden="true" />
      {variation.status_label}
    </Badge>
  )
}

export interface VariationsSectionProps {
  job: Job
  canChange: boolean
  today: string
  onProblem: (error: unknown) => Promise<Errors | null>
  onSaved: () => void
}

export function VariationsSection({
  job,
  canChange,
  today,
  onProblem,
  onSaved,
}: VariationsSectionProps) {
  const decide = useDecideVariation(job.id)
  /** The variation whose form is open, `new` for a new one, or none. */
  const [open, setOpen] = useState<string | null>(null)

  const say = (variation: JobVariation, status: JobVariation['status']): void => {
    if (decide.isPending) return
    decide.mutate(
      { variationId: variation.id, body: { version: job.version, status } },
      {
        onSuccess: () => {
          onSaved()
          toast(decidedWords(status))
        },
        onError: (error) => {
          void onProblem(error)
        },
      },
    )
  }

  const close = (): void => {
    setOpen(null)
  }

  return (
    <section aria-label={VARIATIONS} className="flex flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-ui font-semibold">{VARIATIONS}</h3>
        {canChange && open !== 'new' ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-11"
            onClick={() => {
              setOpen('new')
            }}
          >
            <Plus aria-hidden="true" />
            {ADD_VARIATION}
          </Button>
        ) : null}
      </div>
      {open === 'new' ? (
        <VariationForm
          job={job}
          variation={null}
          today={today}
          onProblem={onProblem}
          onSaved={onSaved}
          onClose={close}
        />
      ) : null}
      {job.variations.length === 0 ? (
        open === 'new' ? null : (
          <p className="text-ui text-muted-foreground">{NO_VARIATIONS_YET}</p>
        )
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {job.variations.map((variation) =>
            open === variation.id ? (
              <li key={variation.id} className="p-2">
                <VariationForm
                  job={job}
                  variation={variation}
                  today={today}
                  onProblem={onProblem}
                  onSaved={onSaved}
                  onClose={close}
                />
              </li>
            ) : (
              <li
                key={variation.id}
                data-variation={variation.id}
                className="flex flex-col gap-2 p-3 text-ui"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words">{variation.description}</span>
                  <span className="shrink-0 text-right tabular-nums">
                    {audText(variation.amount_cents)}
                    {variation.amount_cents < 0 ? (
                      <span className="block text-caption text-muted-foreground">{CREDIT}</span>
                    ) : null}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Status variation={variation} />
                  <span className="text-caption text-muted-foreground">
                    {sentWords(variation.sent_on, variation.decided_on)}
                  </span>
                </div>
                {canChange ? (
                  <div className="flex flex-wrap gap-2">
                    {variation.status === 'waiting' ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="touch:h-11"
                          aria-disabled={decide.isPending || undefined}
                          onClick={() => {
                            say(variation, 'approved')
                          }}
                        >
                          {APPROVE}
                          <span className="sr-only">: {variation.description}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="touch:h-11"
                          aria-disabled={decide.isPending || undefined}
                          onClick={() => {
                            say(variation, 'declined')
                          }}
                        >
                          {DECLINE}
                          <span className="sr-only">: {variation.description}</span>
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="touch:h-11"
                        aria-disabled={decide.isPending || undefined}
                        onClick={() => {
                          say(variation, 'waiting')
                        }}
                      >
                        {BACK_TO_WAITING}
                        <span className="sr-only">: {variation.description}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="touch:h-11"
                      onClick={() => {
                        setOpen(variation.id)
                      }}
                    >
                      {EDIT}
                      <span className="sr-only">: {variation.description}</span>
                    </Button>
                  </div>
                ) : null}
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  )
}
