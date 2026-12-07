/**
 * A job's facts in its panel (PLAN-V35 T4-3): its dates, its money and its details, each a short
 * list with an Edit button for whoever may change jobs.
 *
 * - **Edit opens a small form in place,** with what the job has now. Save sends one change with
 *   only the fields that differ, and the job's version. Nothing differs: nothing is sent.
 * - **Money is whole cents.** A typed amount is read kindly ("1.25m" is "1,250,000"), and only one
 *   that can't be read gets an error (`money.ts`).
 * - **Days are days:** picked with the browser's own date box, sent as `YYYY-MM-DD`. A Done job's
 *   handed-over day is set right here too; it goes through the stage route, which owns that day.
 * - **The server's rules show in its own words** under the field they are about, like "The agreed
 *   handover can't be before the start date."
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  useEditJob,
  useMoveJobStage,
  type Job,
  type JobEdit,
  type JobPerson,
} from '@/api/hooks/ops'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/lib/format'
import { DayField, FormButtons, NoteField, PickField, TextField, type Errors } from './fields'
import { OverBudgetMark } from './marks'
import { audField, audText, parseAud, parsePercent, spentShare } from './money'
import {
  AGREED_HANDOVER,
  APPROVED_VARIATIONS,
  BUDGET,
  BUDGET_HELP,
  BUDGET_WITH_VARIATIONS,
  CLIENT,
  CLIENT_NAME,
  DATES,
  DEAL,
  DETAILS,
  doneWords,
  EDIT,
  editWords,
  EXPECTED_HANDOVER,
  fullDay,
  HANDED_OVER,
  historyBy,
  HISTORY,
  MONEY,
  NAME_NEEDED,
  NO_BUDGET,
  NO_HISTORY,
  NO_NOTE,
  NO_SITE,
  NOBODY_YET,
  NOT_AFTER_TODAY,
  NOTE,
  PERCENT_NEEDED,
  PROJECT_MANAGER,
  shareWords,
  SITE,
  SOURCE_WORDS,
  SPENT,
  SPENT_HELP,
  SPENT_NEEDED,
  START,
  WORK_DONE,
  WORK_DONE_HELP,
} from './words'

/** The server's limits (`apps/ops/schemas.py`). */
const NAME_MAX = 300
const SITE_MAX = 500
const NOTE_MAX = 4000

const NOBODY = 'nobody'

export interface SectionProps {
  job: Job
  /** This person may change the job: it isn't deleted, and they aren't a Viewer. */
  canChange: boolean
  today: string
  onProblem: (error: unknown) => Promise<Errors | null>
  onSaved: () => void
}

function Section({
  title,
  editing,
  onEdit,
  children,
}: {
  title: string
  /** Undefined: no Edit button at all. */
  editing?: boolean
  onEdit?: () => void
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-ui font-semibold">{title}</h3>
        {onEdit && !editing ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-11"
            aria-label={editWords(title)}
            onClick={onEdit}
          >
            {EDIT}
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-2 text-ui">{children}</dl>
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[11rem_minmax(0,1fr)] gap-x-4 max-sm:grid-cols-1">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  )
}

function Day({ day }: { day: string | null }) {
  return day ? (
    <time dateTime={day} className="tabular-nums">
      {fullDay(day)}
    </time>
  ) : (
    <span className="text-muted-foreground">{fullDay(null)}</span>
  )
}

/** What a form runs on Save: it sends, then closes, or shows the fields' errors. */
function useForm(onProblem: SectionProps['onProblem'], onSaved: () => void) {
  const [editing, setEditing] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const open = (): void => {
    setErrors({})
    setEditing(true)
  }
  const close = (): void => {
    setEditing(false)
  }
  const run = async (send: () => Promise<unknown>): Promise<void> => {
    try {
      await send()
      onSaved()
      setEditing(false)
    } catch (error) {
      const shown = await onProblem(error)
      if (shown === null) setEditing(false)
      else setErrors(shown)
    }
  }
  return { editing, errors, setErrors, open, close, run }
}

// --- Dates ----------------------------------------------------------------------------------------

export function DatesSection({ job, canChange, today, onProblem, onSaved }: SectionProps) {
  const edit = useEditJob(job.id)
  const move = useMoveJobStage(job.id)
  const form = useForm(onProblem, onSaved)
  const [start, setStart] = useState('')
  const [agreed, setAgreed] = useState('')
  const [expected, setExpected] = useState('')
  const [handedOver, setHandedOver] = useState('')
  const done = job.stage === 'done'

  const open = (): void => {
    setStart(job.start_on ?? '')
    setAgreed(job.agreed_handover ?? '')
    setExpected(job.expected_handover ?? '')
    setHandedOver(job.handed_over_on ?? '')
    form.open()
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (edit.isPending || move.isPending) return
    if (done && handedOver === '') {
      form.setErrors({ handed_over_on: 'Pick a day.' })
      return
    }
    if (done && handedOver > today) {
      form.setErrors({ handed_over_on: NOT_AFTER_TODAY })
      return
    }
    const changes: Omit<JobEdit, 'version'> = {}
    if (start !== (job.start_on ?? '')) changes.start_on = start || null
    if (agreed !== (job.agreed_handover ?? '')) changes.agreed_handover = agreed || null
    if (expected !== (job.expected_handover ?? '')) changes.expected_handover = expected || null
    const newDay = done && handedOver !== (job.handed_over_on ?? '') ? handedOver : null
    void form.run(async () => {
      let version = job.version
      if (Object.keys(changes).length > 0) {
        version = (await edit.mutateAsync({ ...changes, version })).version
      }
      // The handed-over day is the stage route's: Done again, with the day set right.
      if (newDay) await move.mutateAsync({ version, stage: 'done', handed_over_on: newDay })
    })
  }

  return (
    <Section title={DATES} editing={form.editing} onEdit={canChange ? open : undefined}>
      {form.editing ? (
        <form
          noValidate
          aria-label={editWords(DATES)}
          onSubmit={submit}
          className="flex flex-col gap-4"
        >
          <DayField
            label={START}
            value={start}
            onChange={setStart}
            error={form.errors.start_on}
            autoFocus
          />
          <DayField
            label={AGREED_HANDOVER}
            value={agreed}
            onChange={setAgreed}
            error={form.errors.agreed_handover}
          />
          <DayField
            label={EXPECTED_HANDOVER}
            value={expected}
            onChange={setExpected}
            error={form.errors.expected_handover}
          />
          {done ? (
            <DayField
              label={HANDED_OVER}
              value={handedOver}
              max={today}
              onChange={setHandedOver}
              error={form.errors.handed_over_on}
            />
          ) : null}
          <FormButtons saving={edit.isPending || move.isPending} onCancel={form.close} />
        </form>
      ) : (
        <Facts>
          <Fact term={START}>
            <Day day={job.start_on} />
          </Fact>
          <Fact term={AGREED_HANDOVER}>
            <Day day={job.agreed_handover} />
          </Fact>
          <Fact term={EXPECTED_HANDOVER}>
            <Day day={job.expected_handover} />
          </Fact>
          {job.handed_over_on ? (
            <Fact term={HANDED_OVER}>
              <Day day={job.handed_over_on} />
            </Fact>
          ) : null}
        </Facts>
      )}
    </Section>
  )
}

// --- Money ----------------------------------------------------------------------------------------

export function MoneySection({ job, canChange, onProblem, onSaved }: SectionProps) {
  const edit = useEditJob(job.id)
  const form = useForm(onProblem, onSaved)
  const [budget, setBudget] = useState('')
  const [spent, setSpent] = useState('')
  const [percent, setPercent] = useState('')
  const share = spentShare(job.spent_cents, job.budget_with_variations_cents)

  const open = (): void => {
    setBudget(audField(job.budget_cents))
    setSpent(audField(job.spent_cents))
    setPercent(String(job.percent_done))
    form.open()
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (edit.isPending) return
    const readBudget = parseAud(budget)
    const readSpent = parseAud(spent)
    const readPercent = parsePercent(percent)
    const wrong: Record<string, string> = {}
    if (!readBudget.ok) wrong.budget_cents = readBudget.error
    if (!readSpent.ok) wrong.spent_cents = readSpent.error
    else if (readSpent.value === null) wrong.spent_cents = SPENT_NEEDED
    if (!readPercent.ok) wrong.percent_done = readPercent.error
    else if (readPercent.value === null) wrong.percent_done = PERCENT_NEEDED
    if (!readBudget.ok || !readSpent.ok || !readPercent.ok || Object.keys(wrong).length > 0) {
      form.setErrors(wrong)
      return
    }
    const changes: Omit<JobEdit, 'version'> = {}
    if (readBudget.value !== job.budget_cents) changes.budget_cents = readBudget.value
    if (readSpent.value !== null && readSpent.value !== job.spent_cents) {
      changes.spent_cents = readSpent.value
    }
    if (readPercent.value !== null && readPercent.value !== job.percent_done) {
      changes.percent_done = readPercent.value
    }
    void form.run(async () => {
      if (Object.keys(changes).length > 0) {
        await edit.mutateAsync({ ...changes, version: job.version })
      }
    })
  }

  return (
    <Section title={MONEY} editing={form.editing} onEdit={canChange ? open : undefined}>
      {form.editing ? (
        <form
          noValidate
          aria-label={editWords(MONEY)}
          onSubmit={submit}
          className="flex flex-col gap-4"
        >
          <TextField
            label={BUDGET}
            help={BUDGET_HELP}
            inputMode="decimal"
            value={budget}
            onChange={setBudget}
            error={form.errors.budget_cents}
            autoFocus
          />
          <TextField
            label={SPENT}
            help={SPENT_HELP}
            inputMode="decimal"
            value={spent}
            onChange={setSpent}
            error={form.errors.spent_cents}
          />
          <TextField
            label={WORK_DONE}
            help={WORK_DONE_HELP}
            inputMode="numeric"
            value={percent}
            onChange={setPercent}
            error={form.errors.percent_done}
          />
          <FormButtons saving={edit.isPending} onCancel={form.close} />
        </form>
      ) : (
        <Facts>
          <Fact term={BUDGET}>
            {job.budget_cents === null ? (
              <span className="text-muted-foreground">{NO_BUDGET}</span>
            ) : (
              <span className="tabular-nums">{audText(job.budget_cents)}</span>
            )}
          </Fact>
          {job.approved_variations_cents !== 0 ? (
            <>
              <Fact term={APPROVED_VARIATIONS}>
                <span className="tabular-nums">{audText(job.approved_variations_cents)}</span>
              </Fact>
              {job.budget_with_variations_cents !== null ? (
                <Fact term={BUDGET_WITH_VARIATIONS}>
                  <span className="tabular-nums">{audText(job.budget_with_variations_cents)}</span>
                </Fact>
              ) : null}
            </>
          ) : null}
          <Fact term={SPENT}>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="tabular-nums">{audText(job.spent_cents)}</span>
              {share !== null ? (
                <span className="text-muted-foreground tabular-nums">{shareWords(share)}</span>
              ) : null}
              {job.over_budget ? <OverBudgetMark /> : null}
            </span>
          </Fact>
          <Fact term={WORK_DONE}>
            <span className="tabular-nums">{doneWords(job.percent_done)}</span>
          </Fact>
        </Facts>
      )}
    </Section>
  )
}

// --- Details --------------------------------------------------------------------------------------

export function DetailsSection({
  job,
  canChange,
  managers,
  onProblem,
  onSaved,
}: SectionProps & { managers: readonly JobPerson[] | undefined }) {
  const edit = useEditJob(job.id)
  const form = useForm(onProblem, onSaved)
  const [name, setName] = useState('')
  const [manager, setManager] = useState(NOBODY)
  const [site, setSite] = useState('')
  const [note, setNote] = useState('')
  // A client typed by hand can be renamed. One picked from HubSpot keeps HubSpot's name.
  const typedClient = job.hubspot_company_id === null

  const open = (): void => {
    setName(job.client_name)
    setManager(job.manager?.id ?? NOBODY)
    setSite(job.site_address)
    setNote(job.note)
    form.open()
  }

  const people = managers ?? []
  // The job's own project manager stays a choice, even once they are off the list.
  const choices = [
    { value: NOBODY, label: NOBODY_YET },
    ...people.map((person) => ({ value: person.id, label: person.name })),
    ...(job.manager && !people.some((person) => person.id === job.manager?.id)
      ? [{ value: job.manager.id, label: job.manager.name }]
      : []),
  ]

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (edit.isPending) return
    if (typedClient && name.trim() === '') {
      form.setErrors({ client_name: NAME_NEEDED })
      return
    }
    const changes: Omit<JobEdit, 'version'> = {}
    if (typedClient && name.trim() !== job.client_name) changes.client_name = name.trim()
    if (manager !== (job.manager?.id ?? NOBODY)) {
      changes.manager_id = manager === NOBODY ? null : manager
    }
    if (site.trim() !== job.site_address) changes.site_address = site.trim()
    if (note.trim() !== job.note) changes.note = note.trim()
    void form.run(async () => {
      if (Object.keys(changes).length > 0) {
        await edit.mutateAsync({ ...changes, version: job.version })
      }
    })
  }

  return (
    <Section title={DETAILS} editing={form.editing} onEdit={canChange ? open : undefined}>
      {form.editing ? (
        <form
          noValidate
          aria-label={editWords(DETAILS)}
          onSubmit={submit}
          className="flex flex-col gap-4"
        >
          {typedClient ? (
            <TextField
              label={CLIENT_NAME}
              value={name}
              maxLength={NAME_MAX}
              onChange={setName}
              error={form.errors.client_name}
            />
          ) : null}
          <PickField
            label={PROJECT_MANAGER}
            value={manager}
            onChange={setManager}
            choices={choices}
            error={form.errors.manager_id}
          />
          <TextField
            label={SITE}
            value={site}
            maxLength={SITE_MAX}
            onChange={setSite}
            error={form.errors.site_address}
          />
          <NoteField
            label={NOTE}
            value={note}
            maxLength={NOTE_MAX}
            onChange={setNote}
            error={form.errors.note}
          />
          <FormButtons saving={edit.isPending} onCancel={form.close} />
        </form>
      ) : (
        <Facts>
          <Fact term={PROJECT_MANAGER}>
            {job.manager?.name ?? <span className="text-muted-foreground">{NOBODY_YET}</span>}
          </Fact>
          <Fact term={CLIENT}>{job.client_name}</Fact>
          {job.deal_name ? <Fact term={DEAL}>{job.deal_name}</Fact> : null}
          <Fact term={SITE}>
            {job.site_address.trim() || <span className="text-muted-foreground">{NO_SITE}</span>}
          </Fact>
          <Fact term={NOTE}>
            {job.note.trim() ? (
              <span className="whitespace-pre-line">{job.note}</span>
            ) : (
              <span className="text-muted-foreground">{NO_NOTE}</span>
            )}
          </Fact>
        </Facts>
      )}
    </Section>
  )
}

// --- History --------------------------------------------------------------------------------------

/** Every change to the job, newest first, as the server words it: who, when and what. */
export function HistorySection({ job }: { job: Job }) {
  return (
    <Section title={HISTORY}>
      <p className="text-caption text-muted-foreground">{SOURCE_WORDS[job.source]}</p>
      {job.history.length === 0 ? (
        <p className="text-ui text-muted-foreground">{NO_HISTORY}</p>
      ) : (
        <ol className="flex flex-col gap-2 text-ui">
          {job.history.map((change) => (
            <li key={change.id} className="flex flex-col">
              <span className="break-words">{change.line}</span>
              <span className="text-caption text-muted-foreground">
                {historyBy(change)}, <time dateTime={change.at}>{formatDateTime(change.at)}</time>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  )
}
