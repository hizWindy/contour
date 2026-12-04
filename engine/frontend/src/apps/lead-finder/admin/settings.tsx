/**
 * Admin, Settings (PLAN-V13 T1-9): the limits, models and switches a person may change, in six
 * groups (Money, Claude, Runs, Why now, Call prep, and Call notes since PLAN-V17 T3-7) with one
 * group shown at a time, so a group fits on one laptop screen. On a phone the group control scrolls
 * sideways inside its own box (`Segmented`), so the page never does. Each setting is one row: its name and one line, and the field. "Show the
 * details" adds the full words and the allowed range. The values only the server's own settings
 * (`engine/.env` on the laptop) can change are under "Set on the server" (PLAN-V15 T2-3: no file name
 * on screen).
 *
 * Changes are saved together, all or nothing: a value the server refuses comes back beside its field
 * and nothing is saved. A changed setting can go back to its default. A change applies from the next
 * run, said once at the top: a run in progress keeps the caps it started with.
 *
 * Under the settings, the names the mic learned (PLAN-V23 T1-2, T1-5), with Remove
 * (`learned-names.tsx`).
 *
 * Live voice (PLAN-V28 T1-1, T1-5): its monthly limit sits in Money, with the other US$ limits, and
 * this month's use shows right under it, where the limit is changed: "Live voice this month: 42
 * minutes, about US$0.51 of US$4.00." It is read only where the limit is on the page.
 *
 * Reporting targets (PLAN-V30 choice 5; Dashboards targets until PLAN-V31 T3-1): the BD and Sales
 * targets in a group of their own, with the switches for two of Reporting's numbers. A target may
 * be blank (the field's `nullable`): an empty box says "No target", and saving it blank takes the
 * target line and the status off that number. The BD team's name is the first text setting: a
 * normal text box, kept as typed and saved on one line. A change shows at once in Reporting, and
 * the page says so for that group.
 *
 * AI tasks (PLAN-V31 T1-5): one row for each kind of request to Claude, drawn by `ai-tasks.tsx`
 * for the Platform admin. Each change there saves at once, so this group has no Save button of its
 * own, and its settings never show as plain rows in another group.
 */
import { RotateCcw, Save } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { fieldErrorMap, toApiProblem } from '@/api/client'
import { useResetSetting, useSettings, useUpdateSettings } from '@/api/hooks'
import { useAITasks } from '@/api/hooks/ai-tasks'
import { useLiveVoiceMonth } from '@/api/hooks/live-voice'
import type { SettingField, SettingValue } from '@/api/types'
import { useIsPlatformAdmin } from '@/auth/can'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Segmented } from '@/components/motion'
import { PendingForm } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toastProblem } from '@/lib/problems'
import { aboutWords, otherChangesWords } from './ai-task-words'
import { AITaskList } from './ai-tasks'
import { LearnedNames } from './learned-names'
import {
  aiTaskKeys,
  choiceWords,
  firstSentence,
  groupOf,
  GROUPS,
  isShown,
  switchWords,
  type GroupId,
} from './settings-groups'

/** How far back the AI tasks' usual time and failures look, until the server says. */
const AI_TASK_DAYS = 30

const DEFAULT_CHOICE = '__default__'

/** Live voice's monthly limit (PLAN-V28): this month's use shows under it. */
const LIVE_VOICE_CAP = 'live_voice_month_cap_usd'

/** This month's live voice, under its limit. A line that holds its place while it loads. */
function LiveVoiceMonth() {
  const month = useLiveVoiceMonth()
  if (month.error) {
    return (
      <p data-slot="live-voice-month" className="text-caption text-muted-foreground">
        This month&apos;s live voice couldn&apos;t be read. Try again in a minute.
      </p>
    )
  }
  return (
    <p data-slot="live-voice-month" className="text-caption text-foreground tabular-nums">
      {month.data?.line ?? ' '}
    </p>
  )
}

/**
 * What a blank value means, in words: a model left blank is the main model; a Reporting target
 * left blank is no target (PLAN-V30 choice 5); a blank name, like the BD team's, is not set.
 */
function blankWords(field: SettingField): string {
  if (field.type === 'choice_or_null') return 'The main model'
  if (field.type !== 'text' && groupOf(field.key) === 'dashboards') return 'No target'
  return 'Not set'
}

function shown(field: SettingField, value: SettingValue): string {
  if (value === null) return blankWords(field)
  if (typeof value === 'boolean') return switchWords(field.key, value)
  if (field.type === 'choice' || field.type === 'choice_or_null') {
    return choiceWords(field.key, String(value))
  }
  return String(value)
}

/**
 * A typed value as the server wants it: decimals as text, ints as numbers. A setting that may be
 * blank is blank (null) when nothing is typed. Text is kept as typed, so its spaces stay while it
 * is typed: `settled` tidies it for the save.
 */
function parsed(field: SettingField, text: string): SettingValue {
  if (field.type === 'text') return text
  const trimmed = text.trim()
  if (trimmed === '' && field.nullable) return null
  if (field.type === 'int') {
    return /^-?\d+$/.test(trimmed) ? Number(trimmed) : trimmed
  }
  return trimmed
}

/** A draft as it will be saved: text on one line with its spaces squeezed, as the server keeps it. */
function settled(field: SettingField, value: SettingValue): SettingValue {
  if (field.type !== 'text' || typeof value !== 'string') return value
  const text = value.split(/\s+/).filter(Boolean).join(' ')
  return text === '' && field.nullable ? null : text
}

/** The same value: both blank, or the same words. */
function same(a: SettingValue, b: SettingValue): boolean {
  if (a === null || b === null) return a === b
  return String(a) === String(b)
}

/** The field on the right of a row. */
function Control({
  field,
  draft,
  error,
  onChange,
}: {
  field: SettingField
  draft: SettingValue
  error: string | undefined
  onChange: (value: SettingValue) => void
}) {
  const id = `setting-${field.key}`
  if (field.type === 'bool') {
    return (
      <Switch
        id={id}
        checked={draft === true}
        onCheckedChange={(checked) => {
          onChange(checked)
        }}
      />
    )
  }
  if (field.type === 'choice' || field.type === 'choice_or_null') {
    return (
      <Select
        value={draft === null ? DEFAULT_CHOICE : String(draft)}
        onValueChange={(value) => {
          onChange(value === DEFAULT_CHOICE ? null : value)
        }}
      >
        <SelectTrigger id={id} className="w-full" aria-invalid={error ? true : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {field.type === 'choice_or_null' ? (
            <SelectItem value={DEFAULT_CHOICE}>The main model</SelectItem>
          ) : null}
          {/* The server lists only what may be picked: the browser's speech service shows once
              `BROWSER_SPEECH_OK` is on, after Levi's OK (PLAN-V18 M1). */}
          {(field.choices ?? []).map((choice) => (
            <SelectItem key={choice} value={choice}>
              {choiceWords(field.key, choice)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
  if (field.type === 'text') {
    // A name, like the BD team's in HubSpot: a normal text box, as long as the server keeps.
    return (
      <Input
        id={id}
        autoComplete="off"
        maxLength={typeof field.max === 'number' ? field.max : undefined}
        placeholder={field.nullable ? blankWords(field) : undefined}
        value={draft === null ? '' : String(draft)}
        onChange={(event) => {
          onChange(parsed(field, event.target.value))
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-line`}
      />
    )
  }
  return (
    <Input
      id={id}
      inputMode={field.type === 'int' ? 'numeric' : 'decimal'}
      className="tabular-nums"
      // A blank target says what blank means (PLAN-V30 choice 5).
      placeholder={field.nullable ? blankWords(field) : undefined}
      value={draft === null ? '' : String(draft)}
      onChange={(event) => {
        onChange(parsed(field, event.target.value))
      }}
      aria-invalid={error ? true : undefined}
      aria-describedby={`${id}-line`}
    />
  )
}

function SettingRow({
  field,
  draft,
  error,
  details,
  resetting,
  onChange,
  onReset,
  under,
}: {
  field: SettingField
  draft: SettingValue
  error: string | undefined
  details: boolean
  resetting: boolean
  onChange: (value: SettingValue) => void
  onReset: () => void
  /** A line of its own under the description, like live voice's month. */
  under?: ReactNode
}) {
  const id = `setting-${field.key}`
  const range =
    field.type === 'text'
      ? typeof field.max === 'number'
        ? ` Up to ${String(field.max)} characters.`
        : ''
      : field.min !== null && field.max !== null
        ? ` From ${String(field.min)} to ${String(field.max)}.`
        : ''
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-2 border-b py-2.5 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-ui font-semibold">
          {field.label}
        </label>
        <p id={`${id}-line`} className="text-caption text-muted-foreground">
          {details ? `${field.description}${range}` : firstSentence(field.description)}
        </p>
        {under}
        {field.overridden ? (
          <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <Badge variant="outline">Changed</Badge>
            <span>Default {shown(field, field.default)}</span>
            <Button type="button" variant="ghost" size="xs" disabled={resetting} onClick={onReset}>
              <RotateCcw aria-hidden="true" />
              Use the default
            </Button>
          </div>
        ) : null}
        {error ? (
          <p className="text-caption text-destructive-ink" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className={field.type === 'bool' ? 'flex sm:justify-end' : undefined}>
        <Control field={field} draft={draft} error={error} onChange={onChange} />
      </div>
    </li>
  )
}

export default function AdminSettingsTab() {
  const settings = useSettings()
  const update = useUpdateSettings()
  const reset = useResetSetting()
  // The AI tasks are the Platform admin's alone: anyone else neither sees them nor asks for them.
  const platformAdmin = useIsPlatformAdmin()
  const aiTasks = useAITasks(platformAdmin)
  const [drafts, setDrafts] = useState<Record<string, SettingValue>>({})
  const [group, setGroup] = useState<GroupId>('money')
  const [details, setDetails] = useState(false)

  if (settings.error) {
    return <ErrorState error={settings.error} context="The settings couldn't be loaded." />
  }
  if (!settings.data) {
    return <PendingForm label="Loading the settings." fields={8} />
  }
  // A setting that does nothing yet stays off the page, in both lists (`HIDDEN_SETTINGS`).
  const fields = settings.data.fields.filter((field) => isShown(field.key))
  const editable = fields.filter((field) => field.editable)
  const fixed = fields.filter((field) => !field.editable)
  // An AI task's own settings belong to its row, even one this page doesn't know by name yet.
  const taskKeys = new Set(aiTaskKeys(aiTasks.data?.tasks ?? []))
  const groupFor = (key: string): GroupId => (taskKeys.has(key) ? 'ai_tasks' : groupOf(key))
  // Each draft as it will be saved, kept only where it differs from the value in use.
  const changed = Object.fromEntries(
    Object.entries(drafts).flatMap(([key, value]) => {
      const field = fields.find((item) => item.key === key)
      if (field === undefined) return []
      const saved = settled(field, value)
      return same(field.value, saved) ? [] : [[key, saved] as const]
    }),
  )
  const errors = update.error
    ? fieldErrorMap(toApiProblem(update.error), ['body.values.', 'values.'])
    : {}
  const groups = GROUPS.filter(
    (item) =>
      (item.value !== 'ai_tasks' || platformAdmin) &&
      editable.some((field) => groupFor(field.key) === item.value),
  )
  // A group with a refused value is shown, so an error is never hidden on another group. The AI
  // tasks save on their own, so a refused value of theirs says so on its row.
  const withError = Object.keys(errors)
    .map(groupFor)
    .find((id) => id !== 'ai_tasks')
  const open = withError ?? (groups.some((item) => item.value === group) ? group : groups[0]?.value)
  const tasksOpen = open === 'ai_tasks'
  const shownFields = tasksOpen ? [] : editable.filter((field) => groupFor(field.key) === open)
  const count = Object.keys(changed).length

  const save = (): void => {
    // Reporting's settings alone show there at once: the server counts again with the new ones.
    const targetsOnly = Object.keys(changed).every((key) => groupFor(key) === 'dashboards')
    update.mutate(changed, {
      onSuccess: () => {
        setDrafts({})
        toast(
          targetsOnly
            ? 'Settings saved. Reporting shows them at once.'
            : 'Settings saved. They apply from the next run.',
        )
      },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-section font-semibold">Settings</CardTitle>
          <CardDescription>
            {tasksOpen ? (
              aboutWords(aiTasks.data?.days ?? AI_TASK_DAYS)
            ) : (
              <>
                {open === 'dashboards'
                  ? 'Each change shows in Reporting at once.'
                  : 'Applies from the next run.'}{' '}
                Left today across every run: <Money value={settings.data.daily_left_usd} />.
              </>
            )}
          </CardDescription>
          {/* The AI tasks show every detail they have, so the button is only for the rows. */}
          {tasksOpen ? null : (
            <CardAction>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={details}
                onClick={() => {
                  setDetails((on) => !on)
                }}
              >
                {details ? 'Hide the details' : 'Show the details'}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {update.error && Object.keys(errors).length === 0 ? (
            <ErrorState error={update.error} />
          ) : null}
          {groups.length > 1 && open ? (
            <div className="flex">
              <Segmented
                aria-label="Settings group"
                options={groups}
                value={open}
                onChange={(value) => {
                  setGroup(value)
                }}
              />
            </div>
          ) : null}
          {tasksOpen ? (
            <AITaskList fields={fields} />
          ) : (
            // Two columns from a laptop up, so a group fits on one screen.
            <ul
              aria-label={GROUPS.find((item) => item.value === open)?.label ?? 'Settings'}
              className="grid lg:grid-cols-2 lg:gap-x-10"
            >
              {shownFields.map((field) => (
                <SettingRow
                  key={field.key}
                  field={field}
                  draft={field.key in drafts ? (drafts[field.key] ?? null) : field.value}
                  error={errors[field.key]}
                  details={details}
                  resetting={reset.isPending}
                  under={field.key === LIVE_VOICE_CAP ? <LiveVoiceMonth /> : undefined}
                  onChange={(value) => {
                    setDrafts((current) => ({ ...current, [field.key]: value }))
                  }}
                  onReset={() => {
                    reset.mutate(field.key, {
                      onSuccess: () => {
                        setDrafts((current) => {
                          const next = { ...current }
                          delete next[field.key]
                          return next
                        })
                      },
                      onError: toastProblem,
                    })
                  }}
                />
              ))}
            </ul>
          )}
          {/* The AI tasks save each change at once: Save is only for what other groups hold. */}
          {tasksOpen && count === 0 ? null : (
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <Button type="button" disabled={count === 0 || update.isPending} onClick={save}>
                <Save aria-hidden="true" />
                {update.isPending ? 'Saving.' : 'Save changes'}
              </Button>
              {count > 0 ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setDrafts({})
                      update.reset()
                    }}
                  >
                    Discard changes
                  </Button>
                  <span className="text-caption text-muted-foreground">
                    {tasksOpen
                      ? otherChangesWords(count)
                      : `${count === 1 ? '1 change' : `${String(count)} changes`}, saved together.`}
                  </span>
                </>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
      <LearnedNames />
      {fixed.length > 0 ? (
        <details className="rounded-lg border bg-card px-6 py-4 text-ui">
          <summary className="cursor-pointer font-semibold">
            Set on the server ({fixed.length})
          </summary>
          <p className="mt-1 text-caption text-muted-foreground">
            These change only in the server's own settings, then a restart.
          </p>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            {fixed.map((field) => (
              <div key={field.key} className="contents">
                <dt className="font-semibold">{field.label}</dt>
                <dd className="text-muted-foreground">
                  {shown(field, field.value)}. {firstSentence(field.description)}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  )
}
