/**
 * "Add a job" by hand (PLAN-V35 T4-3), for a fit-out with no won deal in HubSpot. A won deal makes
 * its own job, and the form says so.
 *
 * - **The client is a HubSpot company, or a typed name.** Typing searches HubSpot's companies
 *   (after 250ms, at most 20). Picking one ties the job to it, so the company's page shows the
 *   job. With none picked, the job keeps the name as typed, and the form says so.
 * - **Only the client is needed.** Everything else can be filled in later, from the job's panel.
 * - **Money and the share of work done are read kindly** (`money.ts`); only a value that can't be
 *   read gets an error, under its field. The server's own rules show in its words the same way.
 * - **A second press of "Add the job" while the first is on its way adds nothing.**
 * - Once added, the job's panel opens on it.
 */
import { useState, type FormEvent } from 'react'
import { fieldErrorMap, toApiProblem } from '@/api/client'
import {
  useAddJob,
  useJobClients,
  type Job,
  type JobClient,
  type JobIn,
  type JobPerson,
  type JobStage,
  type JobStageOut,
} from '@/api/hooks/ops'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useDebounced } from '@/hooks/useDebounced'
import { toastProblem } from '@/lib/problems'
import { DayField, FormButtons, NoteField, PickField, TextField, type Errors } from './fields'
import { parseAud, parsePercent } from './money'
import {
  ADD_JOB_LEAD,
  ADD_JOB_SAVE,
  ADD_JOB_TITLE,
  AGREED_HANDOVER,
  BUDGET,
  BUDGET_HELP,
  CHANGE_CLIENT,
  CLIENT_HELP,
  CLIENT_LABEL,
  CLIENT_NEEDED,
  CLIENT_PLACEHOLDER,
  CLIENTS_FAILED,
  EXPECTED_HANDOVER,
  FROM_HUBSPOT,
  MATCHES,
  NO_CLIENTS,
  NOBODY_YET,
  NOTE,
  pickOrKeep,
  PROJECT_MANAGER,
  SEARCHING_CLIENTS,
  SITE,
  SPENT,
  SPENT_HELP,
  STAGE_LABEL,
  STAGE_ORDER,
  STAGE_WORDS,
  START,
  TYPED_NOTE,
  WORK_DONE,
  WORK_DONE_HELP,
} from './words'

const NAME_MAX = 300
const SITE_MAX = 500
const NOTE_MAX = 4000
const NOBODY = 'nobody'

/** The client: a text box that searches HubSpot as you type, and the matches under it. */
function ClientField({
  name,
  onName,
  picked,
  onPick,
  error,
}: {
  name: string
  onName: (name: string) => void
  picked: JobClient | null
  onPick: (client: JobClient | null) => void
  error?: string
}) {
  const word = useDebounced(name.trim(), 250)
  // Two letters before HubSpot is asked: one letter matches nearly everything.
  const asked = picked === null && word.length >= 2 ? word : ''
  const clients = useJobClients(asked)
  const matches = asked !== '' ? (clients.data ?? []) : []

  if (picked) {
    return (
      <div role="group" aria-label={CLIENT_LABEL} className="flex flex-col gap-1.5">
        <span className="text-ui font-semibold">{CLIENT_LABEL}</span>
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-ui">
          <span className="flex min-w-0 flex-col">
            <span className="break-words font-semibold">{picked.name}</span>
            <span className="text-caption text-muted-foreground">
              {picked.city ? `${picked.city}. ${FROM_HUBSPOT}` : FROM_HUBSPOT}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-11"
            onClick={() => {
              onPick(null)
            }}
          >
            {CHANGE_CLIENT}
            <span className="sr-only"> the client</span>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <TextField
        label={CLIENT_LABEL}
        help={CLIENT_HELP}
        placeholder={CLIENT_PLACEHOLDER}
        value={name}
        maxLength={NAME_MAX}
        onChange={onName}
        error={error}
        autoFocus
      />
      {asked === '' ? null : clients.isPending ? (
        <p role="status" className="text-caption text-muted-foreground">
          {SEARCHING_CLIENTS}
        </p>
      ) : clients.error ? (
        <p role="status" className="text-caption text-muted-foreground">
          {CLIENTS_FAILED}
        </p>
      ) : matches.length === 0 ? (
        <p role="status" className="text-caption text-muted-foreground">
          {NO_CLIENTS} {TYPED_NOTE}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-muted-foreground">{pickOrKeep(name.trim())}</p>
          <ul
            aria-label={MATCHES}
            className="flex max-h-48 flex-col overflow-y-auto rounded-lg border"
          >
            {matches.map((client) => (
              <li key={client.hubspot_company_id} className="border-b last:border-b-0">
                <button
                  type="button"
                  className="flex w-full flex-col items-start px-3 py-2 text-left text-ui transition-colors hover:bg-muted/60 touch:min-h-11"
                  onClick={() => {
                    onPick(client)
                  }}
                >
                  <span className="break-words">{client.name}</span>
                  {client.city ? (
                    <span className="text-caption text-muted-foreground">{client.city}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function AddJobForm({
  stages,
  managers,
  onAdded,
  onCancel,
}: {
  stages: readonly JobStageOut[] | undefined
  managers: readonly JobPerson[] | undefined
  onAdded: (job: Job) => void
  onCancel: () => void
}) {
  const add = useAddJob()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<JobClient | null>(null)
  const [site, setSite] = useState('')
  const [stage, setStage] = useState<JobStage>('design_approvals')
  const [manager, setManager] = useState(NOBODY)
  const [start, setStart] = useState('')
  const [agreed, setAgreed] = useState('')
  const [expected, setExpected] = useState('')
  const [budget, setBudget] = useState('')
  const [spent, setSpent] = useState('')
  const [percent, setPercent] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const stageChoices = STAGE_ORDER.map((key) => ({
    value: key,
    label: stages?.find((one) => one.key === key)?.label ?? STAGE_WORDS[key],
  }))
  const managerChoices = [
    { value: NOBODY, label: NOBODY_YET },
    ...(managers ?? []).map((person) => ({ value: person.id, label: person.name })),
  ]

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (add.isPending) return
    const readBudget = parseAud(budget)
    const readSpent = parseAud(spent)
    const readPercent = parsePercent(percent)
    const wrong: Record<string, string> = {}
    if (!picked && name.trim() === '') wrong.client_name = CLIENT_NEEDED
    if (!readBudget.ok) wrong.budget_cents = readBudget.error
    if (!readSpent.ok) wrong.spent_cents = readSpent.error
    if (!readPercent.ok) wrong.percent_done = readPercent.error
    if (!readBudget.ok || !readSpent.ok || !readPercent.ok || Object.keys(wrong).length > 0) {
      setErrors(wrong)
      return
    }
    const body: JobIn = {
      ...(picked
        ? { hubspot_company_id: picked.hubspot_company_id }
        : { client_name: name.trim() }),
      site_address: site.trim(),
      stage,
      manager_id: manager === NOBODY ? null : manager,
      start_on: start || null,
      agreed_handover: agreed || null,
      expected_handover: expected || null,
      budget_cents: readBudget.value,
      spent_cents: readSpent.value ?? 0,
      percent_done: readPercent.value ?? 0,
      note: note.trim(),
    }
    add.mutate(body, {
      onSuccess: onAdded,
      onError: (error) => {
        const problem = toApiProblem(error)
        if (problem.status === 422 && problem.errors.length > 0) {
          const shown = fieldErrorMap(problem)
          // A company that can't be found is said under the client.
          setErrors({ ...shown, client_name: shown.client_name ?? shown.hubspot_company_id })
        } else {
          toastProblem(error)
        }
      },
    })
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <ClientField
        name={name}
        onName={setName}
        picked={picked}
        onPick={setPicked}
        error={errors.client_name}
      />
      <TextField
        label={SITE}
        value={site}
        maxLength={SITE_MAX}
        onChange={setSite}
        error={errors.site_address}
      />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <PickField
          label={STAGE_LABEL}
          value={stage}
          onChange={(value) => {
            const next = STAGE_ORDER.find((one) => one === value)
            if (next) setStage(next)
          }}
          choices={stageChoices}
          error={errors.stage}
        />
        <PickField
          label={PROJECT_MANAGER}
          value={manager}
          onChange={setManager}
          choices={managerChoices}
          error={errors.manager_id}
        />
        <DayField label={START} value={start} onChange={setStart} error={errors.start_on} />
        <DayField
          label={AGREED_HANDOVER}
          value={agreed}
          onChange={setAgreed}
          error={errors.agreed_handover}
        />
        <DayField
          label={EXPECTED_HANDOVER}
          value={expected}
          onChange={setExpected}
          error={errors.expected_handover}
        />
        <TextField
          label={BUDGET}
          help={BUDGET_HELP}
          inputMode="decimal"
          value={budget}
          onChange={setBudget}
          error={errors.budget_cents}
        />
        <TextField
          label={SPENT}
          help={SPENT_HELP}
          inputMode="decimal"
          value={spent}
          onChange={setSpent}
          error={errors.spent_cents}
        />
        <TextField
          label={WORK_DONE}
          help={WORK_DONE_HELP}
          inputMode="numeric"
          value={percent}
          onChange={setPercent}
          error={errors.percent_done}
        />
      </div>
      <NoteField
        label={NOTE}
        value={note}
        maxLength={NOTE_MAX}
        onChange={setNote}
        error={errors.note}
      />
      <FormButtons navy saving={add.isPending} saveLabel={ADD_JOB_SAVE} onCancel={onCancel} />
    </form>
  )
}

export interface AddJobDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  stages: readonly JobStageOut[] | undefined
  managers: readonly JobPerson[] | undefined
  /** The job was added: the page opens its panel. */
  onAdded: (job: Job) => void
}

export default function AddJobDialog({
  open,
  onOpenChange,
  stages,
  managers,
  onAdded,
}: AddJobDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{ADD_JOB_TITLE}</DialogTitle>
          <DialogDescription>{ADD_JOB_LEAD}</DialogDescription>
        </DialogHeader>
        {/* Drawn only while open, so each opening starts with an empty form. */}
        {open ? (
          <AddJobForm
            stages={stages}
            managers={managers}
            onAdded={onAdded}
            onCancel={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
