/**
 * Admin, Settings, "AI tasks" (PLAN-V31 T1-5, choice 11): one row for each kind of request to
 * Claude, each project's rows under its name, in the server's order. Only the Platform admin sees
 * it, like the rest of the Settings page.
 *
 * A row says what the task does, how long one request usually takes ("About 20 seconds", or "Not
 * enough requests yet" under 5 timed ones) and how many failed in the last 30 days ("2 of 140"),
 * both from the request log. Its fields:
 * - **the model and the effort,** each a select that marks its default: what Reset gives back;
 * - **"Think first",** the site's sliding switch, for Claude Sonnet 5.5 only. Off, the effort
 *   offers only what the server lists for it: high or below;
 * - **the output limit,** which follows the effort ("Follows the effort: 32,000") until a number is
 *   set. "Set a limit" opens the field, and "Follow the effort" goes back. The field forgives:
 *   "40,000", "40000" and "40k" are the same.
 *
 * Each change saves at once through `PATCH /settings` with that row's own key only, and the row
 * then shows the server's answer. The toast has Undo, which sends the old value back. Picking the
 * default again leaves the key blank where it may be, so the row follows the shared setting again,
 * as Reset would. Reset, shown while the row is changed, puts its own four settings back. A change
 * the server refuses stays off the row and says why on it, in the server's words: Think first off
 * at extra high or max effort is the usual one. Nothing here asks Claude anything.
 *
 * From a laptop (1280px) the rows line up under the column names. Below that each field has its
 * name above it, and on a phone the fields wrap: the model and the output limit take the width.
 */
import { RotateCcw } from 'lucide-react'
import { useId, useRef, useState, type FocusEvent, type ReactNode, type Ref } from 'react'
import { toast } from 'sonner'
import { fieldErrorMap, type ApiProblem } from '@/api/client'
import { useAITasks, useResetAITask, useSaveAITask } from '@/api/hooks/ai-tasks'
import type { AITask, SettingField, SettingValue } from '@/api/types'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { formatNumber } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import {
  CHANGED,
  DEFAULT,
  EFFORT,
  FAILED,
  FOLLOW_THE_EFFORT,
  LOADING,
  MODEL,
  NONE,
  NONE_NEXT,
  OUTPUT_LIMIT,
  RESET,
  SET_A_LIMIT,
  THINK_FIRST,
  UNDO,
  USUAL_TIME,
  effortWords,
  failuresLabel,
  failuresWords,
  followsWords,
  limitProblem,
  modelWords,
  notSavedWords,
  partName,
  readLimit,
  resetName,
  resetWords,
  savedWords,
  undoneWords,
  usualTimeWords,
  type Part,
} from './ai-task-words'

type ChoicePart = AITask['model']
type LimitPart = AITask['output_limit']

/**
 * Where the Settings card has room (848px, a container query: since PLAN-V37 T3-2 the groups' side
 * list sits beside it, so a 1440px screen has the room and 1366px doesn't), a row's columns: the
 * task, the model, the effort, Think first, the limit.
 */
const COLUMNS = '@min-[53rem]:grid-cols-[minmax(0,1fr)_10.5rem_7.5rem_5.5rem_13rem]'

/** Each field's width with less room, where the fields wrap (a phone, a tablet, a smaller laptop). */
const WIDTHS = {
  model: 'w-full sm:w-42 @min-[53rem]:w-auto',
  effort: 'w-[calc(50%-0.5rem)] sm:w-30 @min-[53rem]:w-auto',
  think: 'w-[calc(50%-0.5rem)] sm:w-22 @min-[53rem]:w-auto',
  limit: 'w-full sm:w-52 @min-[53rem]:w-auto',
} as const

/** A setting as it is saved now (blank is null), from the Settings page's own answer. */
function savedValue(fields: readonly SettingField[], key: string): SettingValue {
  return fields.find((field) => field.key === key)?.value ?? null
}

/** The row's own four settings: what its fields change and its Reset puts back. */
function ownKeys(row: AITask): string[] {
  return [row.model.setting, row.effort.setting, row.think_first.setting, row.output_limit.setting]
}

/** The rows by project, in the server's order. */
function byGroup(tasks: readonly AITask[]): [string, AITask[]][] {
  const groups = new Map<string, AITask[]>()
  for (const task of tasks) {
    groups.set(task.group, [...(groups.get(task.group) ?? []), task])
  }
  return [...groups]
}

/** A field with its name above it, until the column names take over where there is room. */
function Cell({
  label,
  className,
  children,
}: {
  label?: string
  className: string
  children?: ReactNode
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      {label ? (
        <span aria-hidden="true" className="text-caption text-muted-foreground @min-[53rem]:hidden">
          {label}
        </span>
      ) : null}
      {children}
    </div>
  )
}

/** A select for the model or the effort, with its default marked in the list. */
function ChoiceSelect({
  name,
  part,
  value,
  choices,
  words,
  invalid,
  describedBy,
  triggerRef,
  onPick,
}: {
  name: string
  part: ChoicePart
  value: string
  choices: readonly string[]
  words: (choice: string) => string
  invalid: boolean
  describedBy: string | undefined
  triggerRef?: Ref<HTMLButtonElement>
  onPick: (choice: string) => void
}) {
  return (
    <Select value={value} onValueChange={onPick}>
      <SelectTrigger
        ref={triggerRef}
        aria-label={name}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        className="w-full"
      >
        <SelectValue>{words(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice} value={choice}>
            <span>{words(choice)}</span>
            {choice === part.default ? (
              <span className="text-caption text-muted-foreground"> {DEFAULT}</span>
            ) : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * The output limit: the effort's own in words, or the number set. One button beside it says what
 * it does next, and stays put, so the focus never drops when the field opens or closes.
 */
function OutputLimit({
  task,
  part,
  pending,
  invalid,
  describedBy,
  onSave,
  onUnreadable,
}: {
  task: string
  part: LimitPart
  /** A number on its way to the server: shown until the server answers. */
  pending: SettingValue | undefined
  invalid: boolean
  describedBy: string | undefined
  /** Null follows the effort again. */
  onSave: (limit: number | null) => void
  /** A typed limit that can't be saved (null: fixed). */
  onUnreadable: (problem: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const sending = typeof pending === 'number' ? pending : null
  const field = editing || text !== null || sending !== null || !part.follows_effort
  // The number set, or the one on its way. Empty while a new limit is typed over the effort's.
  const limit = sending ?? (part.follows_effort ? null : part.value)
  const value = text ?? (limit === null ? '' : formatNumber(limit))

  const close = (): void => {
    setText(null)
    setEditing(false)
    onUnreadable(null)
  }

  const commit = (): void => {
    if (text === null) {
      if (part.follows_effort && sending === null) close()
      return
    }
    const typed = text.trim()
    if (typed === '') {
      // Cleared: the limit follows the effort again.
      close()
      if (!part.follows_effort) onSave(null)
      return
    }
    const typedLimit = readLimit(typed)
    if (typedLimit === null || typedLimit < part.min || typedLimit > part.max) {
      onUnreadable(limitProblem(part.min, part.max))
      return
    }
    close()
    if (part.follows_effort || typedLimit !== part.value) onSave(typedLimit)
  }

  const onBlur = (event: FocusEvent<HTMLInputElement>): void => {
    // The button beside it decides for itself: it opens, closes or goes back to the effort.
    if (event.relatedTarget === button.current) return
    commit()
  }

  const following = part.follows_effort && !editing && sending === null && text === null
  return (
    <>
      {field ? (
        <Input
          autoFocus={editing}
          inputMode="numeric"
          autoComplete="off"
          aria-label={partName(task, 'output_limit')}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          placeholder={part.follows_effort ? formatNumber(part.value) : undefined}
          className="tabular-nums"
          value={value}
          onChange={(event) => {
            setText(event.target.value)
          }}
          onBlur={onBlur}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              close()
              if (part.follows_effort) button.current?.focus()
            }
          }}
        />
      ) : (
        <p className="flex min-h-9 items-center text-ui tabular-nums">{followsWords(part.value)}</p>
      )}
      <Button
        ref={button}
        type="button"
        variant="ghost"
        size="xs"
        className="-ml-2 self-start"
        onClick={() => {
          if (following) {
            setEditing(true)
          } else if (part.follows_effort) {
            close()
          } else {
            close()
            onSave(null)
          }
        }}
      >
        {following ? SET_A_LIMIT : FOLLOW_THE_EFFORT}
      </Button>
    </>
  )
}

/**
 * What a change carries back to its row: its number, so only the newest change to a setting is
 * shown while it is on its way, and for a person's change, which part it was and what Undo sends
 * back. An Undo carries no Undo of its own.
 */
interface Note {
  seq: number
  undo: { part: Part; values: Record<string, SettingValue> } | null
}

/** A refused change, on its row: the settings it names and the words. */
interface RowProblem {
  keys: readonly string[]
  words: string
}

function TaskRow({
  row,
  days,
  fields,
}: {
  row: AITask
  days: number
  fields: readonly SettingField[]
}) {
  const problemId = useId()
  const seq = useRef(0)
  const firstField = useRef<HTMLButtonElement>(null)
  // What each field shows while its change is on its way: the newest change to each setting.
  const [pending, setPending] = useState<Record<string, { value: SettingValue; seq: number }>>({})
  const [problem, setProblem] = useState<RowProblem | null>(null)

  const save = useSaveAITask<Note>({
    saved: ({ note }) => {
      const { undo } = note
      if (undo === null) {
        toast(undoneWords(row.name))
        return
      }
      toast(savedWords(row.name, undo.part), {
        action: {
          label: UNDO,
          onClick: () => {
            send(undo.values, null)
          },
        },
      })
    },
    failed: (failure: ApiProblem) => {
      const refused = fieldErrorMap(failure, ['body.values.', 'values.'])
      const words = [...new Set(Object.values(refused))]
      if (words.length === 0) {
        toastProblem(failure)
        return
      }
      setProblem({ keys: Object.keys(refused), words: notSavedWords(words.join(' ')) })
    },
    settled: ({ values, note }) => {
      setPending((current) => {
        const next = { ...current }
        for (const key of Object.keys(values)) {
          if (next[key]?.seq === note.seq) delete next[key]
        }
        return next
      })
    },
  })
  const reset = useResetAITask()

  /** Sends some of the row's own settings at once. `undo` is null for an Undo itself. */
  function send(values: Record<string, SettingValue>, undo: Note['undo']): void {
    seq.current += 1
    const note: Note = { seq: seq.current, undo }
    setProblem(null)
    setPending((current) => ({
      ...current,
      ...Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, { value, seq: note.seq }]),
      ),
    }))
    save.mutate({ values, note })
  }

  /** A person's change to one of the row's own settings, with Undo back to what was saved. */
  const change = (part: Part, key: string, value: SettingValue): void => {
    send({ [key]: value }, { part, values: { [key]: savedValue(fields, key) } })
  }

  /** The model or the effort as it shows now: the one on its way, else the server's. */
  const shownChoice = (part: ChoicePart): string => {
    const sending = pending[part.setting]
    if (sending === undefined) return part.value
    return typeof sending.value === 'string' ? sending.value : part.default
  }

  const pick = (which: 'model' | 'effort', part: ChoicePart, choice: string): void => {
    if (choice === shownChoice(part)) return
    // The default again: blank where the setting may be, so the row follows the shared setting
    // again, as Reset would.
    const field = fields.find((item) => item.key === part.setting)
    change(which, part.setting, choice === part.default && field?.nullable === true ? null : choice)
  }

  const onReset = (): void => {
    if (reset.isPending) return
    const before = Object.fromEntries(ownKeys(row).map((key) => [key, savedValue(fields, key)]))
    setProblem(null)
    reset.mutate(row.key, {
      onSuccess: () => {
        // The button goes with the change it undid, so the focus moves to the row's first field.
        firstField.current?.focus()
        toast(resetWords(row.name), {
          action: {
            label: UNDO,
            onClick: () => {
              send(before, null)
            },
          },
        })
      },
      onError: toastProblem,
    })
  }

  const invalid = (key: string): boolean => problem?.keys.includes(key) ?? false
  const describedBy = (key: string): string | undefined => (invalid(key) ? problemId : undefined)
  const model = shownChoice(row.model)
  const effort = shownChoice(row.effort)
  // What the server offers now. With Think first off, the effort offers high or below.
  const models = row.model.choices.includes(model)
    ? row.model.choices
    : [...row.model.choices, model]
  const efforts = row.effort.choices.includes(effort)
    ? row.effort.choices
    : [...row.effort.choices, effort]
  const thinking = pending[row.think_first.setting]
  const thinkFirst = thinking === undefined ? row.think_first.value : thinking.value === true
  const limitKey = row.output_limit.setting

  return (
    <li
      data-slot="ai-task"
      className={cn(
        'flex flex-col gap-3 py-4 @min-[53rem]:grid @min-[53rem]:items-start @min-[53rem]:gap-x-4',
        COLUMNS,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1 @min-[53rem]:pt-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="text-ui font-semibold">{row.name}</h4>
          {row.overridden ? (
            <>
              <Badge variant="outline">{CHANGED}</Badge>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={resetName(row.name)}
                onClick={onReset}
              >
                <RotateCcw aria-hidden="true" />
                {RESET}
              </Button>
            </>
          ) : null}
        </div>
        <p className="text-caption text-muted-foreground">{row.about}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-caption tabular-nums">
          <span>
            <span className="text-muted-foreground">{USUAL_TIME}:</span>{' '}
            {usualTimeWords(row.usual_ms)}
          </span>
          <span>
            <span className="text-muted-foreground">{failuresLabel(days)}:</span>{' '}
            {failuresWords(row.failures, row.requests)}
          </span>
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3 @min-[53rem]:contents">
        <Cell label={MODEL} className={WIDTHS.model}>
          <ChoiceSelect
            name={partName(row.name, 'model')}
            part={row.model}
            value={model}
            choices={models}
            words={modelWords}
            invalid={invalid(row.model.setting)}
            describedBy={describedBy(row.model.setting)}
            triggerRef={firstField}
            onPick={(choice) => {
              pick('model', row.model, choice)
            }}
          />
        </Cell>
        <Cell label={EFFORT} className={WIDTHS.effort}>
          <ChoiceSelect
            name={partName(row.name, 'effort')}
            part={row.effort}
            value={effort}
            choices={efforts}
            words={effortWords}
            invalid={invalid(row.effort.setting)}
            describedBy={describedBy(row.effort.setting)}
            onPick={(choice) => {
              pick('effort', row.effort, choice)
            }}
          />
        </Cell>
        {/* Only Claude Sonnet 5.5 can be asked not to think first. The cell keeps its place. */}
        <Cell label={row.think_first.shown ? THINK_FIRST : undefined} className={WIDTHS.think}>
          {row.think_first.shown ? (
            <div className="flex min-h-9 items-center">
              <Switch
                aria-label={partName(row.name, 'think_first')}
                aria-invalid={invalid(row.think_first.setting) ? true : undefined}
                aria-describedby={describedBy(row.think_first.setting)}
                checked={thinkFirst}
                onCheckedChange={(on) => {
                  change('think_first', row.think_first.setting, on)
                }}
              />
            </div>
          ) : null}
        </Cell>
        <Cell label={OUTPUT_LIMIT} className={WIDTHS.limit}>
          <OutputLimit
            task={row.name}
            part={row.output_limit}
            pending={pending[limitKey]?.value}
            invalid={invalid(limitKey)}
            describedBy={describedBy(limitKey)}
            onSave={(limit) => {
              change('output_limit', limitKey, limit)
            }}
            onUnreadable={(words) => {
              setProblem(words === null ? null : { keys: [limitKey], words: notSavedWords(words) })
            }}
          />
        </Cell>
      </div>
      {problem ? (
        <p
          id={problemId}
          role="alert"
          className="text-caption text-destructive-ink @min-[53rem]:col-span-full"
        >
          {problem.words}
        </p>
      ) : null}
    </li>
  )
}

/** One project's rows, under its name and, from a laptop up, the column names. */
function TaskGroup({
  group,
  rows,
  days,
  fields,
}: {
  group: string
  rows: readonly AITask[]
  days: number
  fields: readonly SettingField[]
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <div className={cn('grid items-end gap-x-4 border-b pb-2', COLUMNS)}>
        <h3 id={id} className="text-ui font-semibold">
          {group}
        </h3>
        {[MODEL, EFFORT, THINK_FIRST, OUTPUT_LIMIT].map((name) => (
          <span
            key={name}
            aria-hidden="true"
            className="hidden text-caption text-muted-foreground @min-[53rem]:block"
          >
            {name}
          </span>
        ))}
      </div>
      <ul aria-labelledby={id} className="divide-y">
        {rows.map((row) => (
          <TaskRow key={row.key} row={row} days={days} fields={fields} />
        ))}
      </ul>
    </section>
  )
}

/** The rows' shape while they load: still, and only after 200 ms. */
function PendingTasks() {
  return (
    <Pending label={LOADING}>
      <Skeleton className="mb-2 h-5 w-28" />
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className={cn(
            'flex flex-col gap-3 border-t py-4 @min-[53rem]:grid @min-[53rem]:gap-x-4',
            COLUMNS,
          )}
        >
          <div className="flex flex-col gap-2 @min-[53rem]:pt-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-3/5" />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-3 @min-[53rem]:contents">
            <Skeleton className={cn('h-9', WIDTHS.model)} />
            <Skeleton className={cn('h-9', WIDTHS.effort)} />
            <Skeleton className={cn('h-9', WIDTHS.think)} />
            <Skeleton className={cn('h-9', WIDTHS.limit)} />
          </div>
        </div>
      ))}
    </Pending>
  )
}

export interface AITaskListProps {
  /** The Settings page's fields: each row's own settings as saved, for Undo and the defaults. */
  fields: readonly SettingField[]
}

/** The AI tasks, for the Platform admin's Settings page, which shows it only to them. */
export function AITaskList({ fields }: AITaskListProps) {
  const tasks = useAITasks(true)
  if (tasks.error && !tasks.data) {
    return <ErrorState error={tasks.error} context={FAILED} />
  }
  if (!tasks.data) {
    return <PendingTasks />
  }
  if (tasks.data.tasks.length === 0) {
    return (
      <EmptyState title={NONE} description={NONE_NEXT} className="border-0 bg-transparent p-0" />
    )
  }
  const { days } = tasks.data
  return (
    <div data-slot="ai-tasks" className="flex flex-col gap-8">
      {byGroup(tasks.data.tasks).map(([group, rows]) => (
        <TaskGroup key={group} group={group} rows={rows} days={days} fields={fields} />
      ))}
    </div>
  )
}
