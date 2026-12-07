/**
 * A job's stage, and the buttons that move it (PLAN-V35 T4-3). The panel's one Navy button is
 * here: "Move to On site", the next stage in order.
 *
 * - **A move shows at once, with Undo** (DESIGN.md "Act at once"): no "Are you sure?". Undo puts
 *   the stage back, and the share of work done too when the move was to Done.
 * - **Any other stage** is in the pick beside it, for a job that goes back a step or skips one.
 * - **A move to Done asks one thing first:** the day it was handed over. It starts as today and
 *   can't be after today. Done sets the work to 100% done, and the form says so.
 * - **Every move sends the job's version.** If someone else changed the job first, nothing moves
 *   and the panel says so (`onProblem`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  isJobChanged,
  moveJobBack,
  readJobAgain,
  useMoveJobStage,
  type BeforeMove,
  type Job,
  type JobStage,
} from '@/api/hooks/ops'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toastProblem } from '@/lib/problems'
import { DayField, FormButtons, type Errors } from './fields'
import {
  CHANGED_TITLE,
  DAY_NEEDED,
  HANDED_OVER_HELP,
  HANDED_OVER_ON,
  MOVE_STAGE,
  MOVE_TO_DONE_TITLE,
  movedTo,
  moveTo,
  NOT_AFTER_TODAY,
  NOT_UNDONE,
  STAGE_ORDER,
  STAGE_PLACEHOLDER,
  UNDO,
  UNDONE,
} from './words'

export interface StageMovesProps {
  job: Job
  /** A stage's words: the server's, or the plan's until they arrive. */
  labelOf: (stage: JobStage) => string
  today: string
  /** A failed move: the fields' errors to show, or null when the job changed under it. */
  onProblem: (error: unknown) => Promise<Errors | null>
  /** A move went through: the panel lets go of an older "someone else changed this" note. */
  onSaved: () => void
}

export function StageMoves({ job, labelOf, today, onProblem, onSaved }: StageMovesProps) {
  const client = useQueryClient()
  const move = useMoveJobStage(job.id)
  const [toDone, setToDone] = useState(false)
  const [day, setDay] = useState(today)
  const [error, setError] = useState<string | undefined>()

  const index = STAGE_ORDER.indexOf(job.stage)
  const next = STAGE_ORDER[index + 1]
  // The next stage has its own button, so the pick holds the rest.
  const others = STAGE_ORDER.filter((stage) => stage !== job.stage && stage !== next)

  const undo = (moved: Job, before: BeforeMove): void => {
    moveJobBack(client, moved, before).then(
      () => {
        toast(UNDONE)
      },
      (failed: unknown) => {
        if (isJobChanged(failed)) {
          void readJobAgain(client, moved.id)
          toast.error(CHANGED_TITLE, { description: NOT_UNDONE })
        } else {
          toastProblem(failed)
        }
      },
    )
  }

  const send = (stage: JobStage, handedOverOn?: string): void => {
    if (move.isPending) return
    const before: BeforeMove = {
      stage: job.stage,
      percent_done: job.percent_done,
      handed_over_on: job.handed_over_on,
    }
    move.mutate(
      { version: job.version, stage, ...(handedOverOn ? { handed_over_on: handedOverOn } : {}) },
      {
        onSuccess: (moved) => {
          setToDone(false)
          setError(undefined)
          onSaved()
          toast(movedTo(labelOf(stage)), {
            action: {
              label: UNDO,
              onClick: () => {
                undo(moved, before)
              },
            },
          })
        },
        onError: (failed) => {
          void onProblem(failed).then((errors) => {
            if (errors === null) setToDone(false)
            else setError(errors.handed_over_on ?? errors.stage)
          })
        },
      },
    )
  }

  const pick = (stage: JobStage): void => {
    if (stage === 'done') {
      setDay(today)
      setError(undefined)
      setToDone(true)
    } else {
      send(stage)
    }
  }

  const submitDone = (event: FormEvent): void => {
    event.preventDefault()
    if (day === '') setError(DAY_NEEDED)
    else if (day > today) setError(NOT_AFTER_TODAY)
    else send('done', day)
  }

  if (toDone) {
    return (
      <form
        noValidate
        aria-label={MOVE_TO_DONE_TITLE}
        onSubmit={submitDone}
        className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3"
      >
        <DayField
          label={HANDED_OVER_ON}
          help={HANDED_OVER_HELP}
          value={day}
          max={today}
          error={error}
          autoFocus
          onChange={(value) => {
            setDay(value)
            setError(undefined)
          }}
        />
        <FormButtons
          navy
          saving={move.isPending}
          saveLabel={moveTo(labelOf('done'))}
          onCancel={() => {
            setToDone(false)
          }}
        />
      </form>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {next ? (
          <Button
            type="button"
            className="touch:h-11"
            aria-disabled={move.isPending || undefined}
            onClick={() => {
              pick(next)
            }}
          >
            {moveTo(labelOf(next))}
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
        <Select
          // Each pick is a move, not a choice that stays: the box goes back to its placeholder.
          key={`${job.stage}-${String(job.version)}`}
          onValueChange={(value) => {
            const stage = others.find((one) => one === value)
            if (stage) pick(stage)
          }}
        >
          <SelectTrigger aria-label={MOVE_STAGE} className="w-48 max-sm:w-full">
            <SelectValue placeholder={next ? MOVE_STAGE : STAGE_PLACEHOLDER} />
          </SelectTrigger>
          <SelectContent>
            {others.map((stage) => (
              <SelectItem key={stage} value={stage}>
                {labelOf(stage)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error ? (
        <p role="alert" className="text-ui text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
