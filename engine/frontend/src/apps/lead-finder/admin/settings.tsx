/**
 * Admin, Settings (PLAN-V13 T1-9): the limits, models and switches a person may change, in groups
 * (15 since PLAN-V35, `settings-groups.ts`) with one group shown at a time. Each setting is one
 * row: its name and one line, and the field. "Show the details" adds the full words and the
 * allowed range. The values only the server's own settings (`engine/.env` on the laptop) can
 * change are under "Set on the server" (PLAN-V15 T2-3: no file name on screen).
 *
 * Every group in one place (PLAN-V37 T3-2, choices 18 and 19; Al-khair, 9 Dec 2026: no scrolling
 * sideways through the groups, and none down the page to find one):
 * - From 1024px the groups sit in a list on the left of the card, all in view, the open one marked
 *   with the accent's tint, which slides to the next (as `Segmented`'s did). "Names the mic
 *   learned" and "Set on the server (12)" are its last two entries, so nothing waits below the card.
 * - The list stays in view (sticky, under the top bar) while a long group scrolls.
 * - The open group is in the address (`?group=runs`), so a link opens it and Back works. A group
 *   with a change not saved yet shows a dot, and the Save row names each such group ("1 change in
 *   Runs, saved together."). A value the server refuses opens its group by itself, as a new step
 *   in the history, so Back returns to the group that was open.
 * - A pick in the side list puts the focus on the group's title (a heading), so the next Tab is
 *   the group's first field. Opening the page, Back and a refused value leave the focus alone.
 * - The entries are 24px tall, with no gap between them, so all 17 fit the first screen at 1280 by
 *   800 and 1366 by 768 (`scripts/admin-tabs.js` checks it). On touch they stay 44px.
 * - Under 1024px, one "Settings group" list at the top of the card holds every entry instead.
 * - A group's rows take two columns where the card has room for them (a container query), and the
 *   AI tasks' columns follow the same room (`ai-tasks.tsx`).
 *
 * Changes are saved together, all or nothing: a value the server refuses comes back beside its field
 * and nothing is saved. A changed setting can go back to its default. A change applies from the next
 * run, said once at the top: a run in progress keeps the caps it started with.
 *
 * The names the mic learned (PLAN-V23 T1-2, T1-5), with Remove (`learned-names.tsx`), are the side
 * list's second last entry.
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
 *
 * Who gets the run email (PLAN-V37 T4-2, choices 21 to 23): a list of emails (the `emails` kind),
 * drawn by `settings-emails.tsx` as chips with an add box and "Send a test". It comes first in Runs,
 * across both columns, and saves with the group's Save like any row.
 */
import { RotateCcw, Save } from 'lucide-react'
import { m } from 'motion/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { fieldErrorMap, toApiProblem } from '@/api/client'
import { useResetSetting, useSettings, useUpdateSettings } from '@/api/hooks'
import { useAITasks } from '@/api/hooks/ai-tasks'
import { useIsDemo } from '@/api/hooks/demo'
import { useLiveVoiceMonth } from '@/api/hooks/live-voice'
import type { SettingField, SettingValue } from '@/api/types'
import { useIsPlatformAdmin, useIsHidden } from '@/auth/can'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { springs, useStill } from '@/components/motion'
import { PendingForm } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/lib/use-media-query'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { aboutWords } from './ai-task-words'
import { AITaskList } from './ai-tasks'
import { LearnedNames } from './learned-names'
import { DemoSettings } from './settings-demo'
import { DEMO_PURPOSE } from './settings-demo-words'
import { EmailListRow } from './settings-emails'
import { addressWords } from './settings-emails-rules'
import {
  aiTaskKeys,
  blankWordsOf,
  changesWords,
  choiceWords,
  DEMO_ENTRY,
  firstSentence,
  GROUP_LIST,
  GROUP_PICK,
  groupOf,
  GROUPS,
  isShown,
  LEARNED_ENTRY,
  LEARNED_PURPOSE,
  LEARNED_TITLE,
  NOT_SAVED,
  SERVER_ENTRY,
  SERVER_PURPOSE,
  serverEntryWords,
  switchWords,
  type EntryId,
  type GroupId,
} from './settings-groups'

/** How far back the AI tasks' usual time and failures look, until the server says. */
const AI_TASK_DAYS = 30

const DEFAULT_CHOICE = '__default__'

/** Narrower than a laptop: one list to pick from, at the top of the card (PLAN-V37 choice 18). */
const NARROW = '(max-width: 1023px)'

/** Where a refused value's field comes back in the server's answer. */
const ERROR_PREFIXES = ['body.values.', 'values.']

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
 * left blank is no target (PLAN-V30 choice 5); a blank field of the Strategy meeting's field map
 * is kept in Contour HQ (PLAN-V38 choice 5); a blank name, like the BD team's, is not set.
 */
function blankWords(field: SettingField): string {
  const own = blankWordsOf(field.key)
  if (own !== null) return own
  if (field.type === 'choice_or_null') return 'The main model'
  if (field.type !== 'text' && groupOf(field.key) === 'dashboards') return 'No target'
  return 'Not set'
}

function shown(field: SettingField, value: SettingValue): string {
  if (value === null) return blankWords(field)
  if (Array.isArray(value)) return addressWords(value.length) // a list of emails: how many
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

/** One entry of the side list: a group, or one of the two after them. */
interface Entry {
  value: EntryId
  label: string
  /** A change not saved yet: the entry shows a dot. */
  dirty: boolean
}

/**
 * An entry's name, with ", changes not saved" for a screen reader where it has the dot (one
 * element, so the name reads as one phrase), and the dot itself for the eye.
 */
function EntryName({ entry }: { entry: Entry }) {
  return (
    <>
      {/* Over the tint, also while it slides past on its way to another entry. */}
      <span className="relative z-10 min-w-0 flex-1">
        {entry.label}
        {entry.dirty ? <span className="sr-only">, {NOT_SAVED}</span> : null}
      </span>
      {entry.dirty ? (
        <span
          aria-hidden="true"
          data-slot="unsaved-dot"
          className="relative z-10 size-2 shrink-0 rounded-xs bg-foreground"
        />
      ) : null}
    </>
  )
}

/**
 * The groups on the left of the card, from 1024px: links, so each has its address and Back works.
 * The open one has the accent's tint, which slides to the next (with reduced motion it moves at
 * once). Sticky under the top bar (56px), with 16px to spare; should it be taller than the
 * screen (big text, touch), it scrolls inside itself, so its focus ring is drawn just inside.
 */
function GroupList({
  entries,
  extras,
  open,
  onPick,
}: {
  entries: readonly Entry[]
  extras: readonly Entry[]
  open: EntryId
  /** A person picked this entry (not the page opening it, nor Back). */
  onPick: (value: EntryId) => void
}) {
  const still = useStill()
  const item = (entry: Entry) => {
    const here = entry.value === open
    return (
      <li key={entry.value}>
        <Link
          to={{ search: `?group=${entry.value}` }}
          preventScrollReset
          aria-current={here ? 'page' : undefined}
          onClick={() => {
            onPick(entry.value)
          }}
          className={cn(
            'relative flex items-center gap-2 rounded-md px-3 py-0.5 text-ui transition-colors duration-(--duration-fast) ease-(--ease) touch:min-h-11 focus-visible:outline-offset-[-2px]',
            here
              ? 'font-semibold text-accent-ink'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          {here ? (
            still ? (
              <span aria-hidden="true" className="absolute inset-0 rounded-md bg-accent-soft" />
            ) : (
              <m.span
                aria-hidden="true"
                layoutId="settings-group"
                transition={springs.snappy}
                className="absolute inset-0 rounded-md bg-accent-soft"
              />
            )
          ) : null}
          <EntryName entry={entry} />
        </Link>
      </li>
    )
  }
  return (
    <nav
      aria-label={GROUP_LIST}
      className="sticky top-18 max-h-[calc(100dvh-5.5rem)] self-start overflow-y-auto"
    >
      <ul className="flex flex-col">{entries.map(item)}</ul>
      <ul className="mt-1 flex flex-col border-t pt-1">{extras.map(item)}</ul>
    </nav>
  )
}

/** Under 1024px: one list at the top of the card holds every entry. */
function GroupPick({
  entries,
  extras,
  open,
  onPick,
}: {
  entries: readonly Entry[]
  extras: readonly Entry[]
  open: EntryId
  onPick: (value: EntryId) => void
}) {
  const id = useId()
  const option = (entry: Entry) => (
    <SelectItem key={entry.value} value={entry.value}>
      <EntryName entry={entry} />
    </SelectItem>
  )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <label id={`${id}-label`} htmlFor={id} className="shrink-0 text-ui text-muted-foreground">
        {GROUP_PICK}
      </label>
      <Select
        value={open}
        onValueChange={(value) => {
          const picked = [...entries, ...extras].find((entry) => entry.value === value)
          if (picked) onPick(picked.value)
        }}
      >
        <SelectTrigger id={id} aria-labelledby={`${id}-label`} className="min-w-48 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {entries.map(option)}
          <SelectSeparator />
          {extras.map(option)}
        </SelectContent>
      </Select>
    </div>
  )
}

export default function AdminSettingsTab() {
  const settings = useSettings()
  const update = useUpdateSettings()
  const reset = useResetSetting()
  // The AI tasks are the Platform admin's alone: anyone else neither sees them nor asks for them.
  const platformAdmin = useIsPlatformAdmin()
  const aiTasks = useAITasks(platformAdmin)
  // Settings → Demo shows only on the demo site (PLAN-V39 choice 10): the server says which it is.
  const demoSite = useIsDemo()
  const noAssistant = useIsHidden('assistant')
  const [drafts, setDrafts] = useState<Record<string, SettingValue>>({})
  const [details, setDetails] = useState(false)
  // The open entry is in the address, so a link opens it and Back works (PLAN-V37 choice 18).
  const [params, setParams] = useSearchParams()
  const asked = params.get('group')
  const narrow = useMediaQuery(NARROW)
  // A new entry opened further down the page brings the card's top into view, under the top bar.
  const card = useRef<HTMLDivElement>(null)
  const lastAsked = useRef(asked)
  // The open entry's title takes the focus after a pick in the side list (not on opening the page,
  // Back, or a refused value), so the next Tab is its first field.
  const heading = useRef<HTMLHeadingElement>(null)
  const picked = useRef(false)
  useEffect(() => {
    if (lastAsked.current === asked) return
    lastAsked.current = asked
    const box = card.current
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' })
    if (picked.current) {
      picked.current = false
      heading.current?.focus({ preventScroll: true })
    }
  }, [asked])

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
  const errors = update.error ? fieldErrorMap(toApiProblem(update.error), ERROR_PREFIXES) : {}
  // Demo comes first, only where the server says this is the demo site, and only for the
  // Platform admin (PLAN-V39 choice 10). On live the list is `GROUPS`, as it always was.
  const groups = [...(demoSite && platformAdmin ? [DEMO_ENTRY] : []), ...GROUPS].filter(
    (item) =>
      (item.value !== 'ai_tasks' || platformAdmin) &&
      editable.some((field) => groupFor(field.key) === item.value),
  )
  // Each group with a change not saved yet gets its dot.
  const dirty = new Set(Object.keys(changed).map(groupFor))
  const entries: Entry[] = groups.map((item) => ({ ...item, dirty: dirty.has(item.value) }))
  const learned: Entry = { value: LEARNED_ENTRY, label: LEARNED_TITLE, dirty: false }
  const server: Entry = { value: SERVER_ENTRY, label: serverEntryWords(fixed.length), dirty: false }
  // The names the mic learned are the Assistant's: with it hidden on the demo site their list
  // answers "not found", so the entry is left out (PLAN-V39 T4-3). On live it is always there.
  const extras = [...(noAssistant ? [] : [learned]), ...(fixed.length > 0 ? [server] : [])]
  const open: EntryId =
    [...entries, ...extras].find((entry) => entry.value === asked)?.value ??
    entries[0]?.value ??
    LEARNED_ENTRY
  // Each new entry is a step in the history, a refused value's too, so Back returns to the last.
  const go = (to: EntryId): void => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('group', to)
        return next
      },
      { preventScrollReset: true },
    )
  }
  const pick = (to: EntryId): void => {
    // The open entry again: nothing changes, so its title takes the focus at once.
    if (to === open) heading.current?.focus({ preventScroll: true })
    else picked.current = true
  }
  const tasksOpen = open === 'ai_tasks'
  const learnedOpen = open === LEARNED_ENTRY
  const serverOpen = open === SERVER_ENTRY
  // The demo site's switches save at once, like the AI tasks: no details, no Save row.
  const demoOpen = open === 'demo'
  // A group of plain rows, with "Show the details" and its own Save.
  const rowsOpen = !tasksOpen && !learnedOpen && !serverOpen && !demoOpen
  // A list of emails comes first, across both columns (PLAN-V37 T4-2): the run email in Runs.
  const shownFields = rowsOpen
    ? editable
        .filter((field) => groupFor(field.key) === open)
        .sort((a, b) => Number(b.type === 'emails') - Number(a.type === 'emails'))
    : []
  const count = Object.keys(changed).length
  // The groups with a change not saved, in the side list's order, named in the Save row.
  const changedIn = entries.filter((entry) => entry.dirty).map((entry) => entry.label)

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
      onError: (error) => {
        // A group with a refused value opens by itself, so the error is never hidden on another
        // group. The AI tasks save on their own, so a refused value of theirs says so on its row.
        const refused = Object.keys(fieldErrorMap(toApiProblem(error), ERROR_PREFIXES))
          .map(groupFor)
          .find((id) => id !== 'ai_tasks')
        if (refused !== undefined) go(refused)
      },
    })
  }

  let about: ReactNode
  if (tasksOpen) about = aboutWords(aiTasks.data?.days ?? AI_TASK_DAYS)
  else if (learnedOpen) about = LEARNED_PURPOSE
  else if (serverOpen) about = SERVER_PURPOSE
  else if (demoOpen) about = DEMO_PURPOSE
  else {
    about = (
      <>
        {open === 'dashboards'
          ? 'Each change shows in Reporting at once.'
          : 'Applies from the next run.'}{' '}
        Left today across every run: <Money value={settings.data.daily_left_usd} />.
      </>
    )
  }

  let pane: ReactNode
  if (tasksOpen) pane = <AITaskList fields={fields} />
  else if (learnedOpen) pane = <LearnedNames />
  else if (demoOpen) pane = <DemoSettings fields={editable} />
  else if (serverOpen) {
    pane = (
      <section aria-label={serverEntryWords(fixed.length)}>
        <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[auto_1fr]">
          {fixed.map((field) => (
            <div key={field.key} className="contents">
              <dt className="font-semibold">{field.label}</dt>
              <dd className="text-muted-foreground">
                {shown(field, field.value)}. {firstSentence(field.description)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    )
  } else {
    pane = (
      // Two columns where the card has room for them, so a group fits on one screen.
      <ul
        aria-label={GROUPS.find((item) => item.value === open)?.label ?? 'Settings'}
        className="grid @2xl:grid-cols-2 @2xl:gap-x-10"
      >
        {shownFields.map((field) => {
          const draft = field.key in drafts ? (drafts[field.key] ?? null) : field.value
          const onChange = (value: SettingValue): void => {
            setDrafts((current) => ({ ...current, [field.key]: value }))
          }
          const onReset = (): void => {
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
          }
          return field.type === 'emails' ? (
            <EmailListRow
              key={field.key}
              field={field}
              draft={draft}
              error={errors[field.key]}
              details={details}
              resetting={reset.isPending}
              unsaved={field.key in changed}
              onChange={onChange}
              onReset={onReset}
            />
          ) : (
            <SettingRow
              key={field.key}
              field={field}
              draft={draft}
              error={errors[field.key]}
              details={details}
              resetting={reset.isPending}
              under={
                // Live voice's month is the Assistant's too: no line that couldn't be read.
                field.key === LIVE_VOICE_CAP && !noAssistant ? <LiveVoiceMonth /> : undefined
              }
              onChange={onChange}
              onReset={onReset}
            />
          )
        })}
      </ul>
    )
  }

  // The open entry's name and what it is for, with "Show the details" for a group of rows. Under
  // 1024px the list above already names it, so its heading is for a screen reader only.
  const title = [...entries, ...extras].find((entry) => entry.value === open)?.label
  const head = (
    <div data-slot="settings-head" className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h2
          ref={heading}
          tabIndex={-1}
          data-slot="settings-title"
          className={narrow ? 'sr-only' : 'text-section font-semibold'}
        >
          {title}
        </h2>
        <p className="text-ui text-muted-foreground">{about}</p>
      </div>
      {/* Only a group of rows has details to show: the AI tasks show all theirs. */}
      {rowsOpen ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          aria-pressed={details}
          onClick={() => {
            setDetails((on) => !on)
          }}
        >
          {details ? 'Hide the details' : 'Show the details'}
        </Button>
      ) : null}
    </div>
  )

  return (
    <Card ref={card} className="scroll-mt-18 overflow-visible">
      <CardContent
        className={
          narrow
            ? 'flex flex-col gap-4'
            : 'grid grid-cols-[12rem_minmax(0,1fr)] items-start gap-x-8'
        }
      >
        {narrow ? (
          <GroupPick entries={entries} extras={extras} open={open} onPick={go} />
        ) : (
          <GroupList entries={entries} extras={extras} open={open} onPick={pick} />
        )}
        <div className="@container flex min-w-0 flex-col gap-4">
          {head}
          {update.error && Object.keys(errors).length === 0 ? (
            <ErrorState error={update.error} />
          ) : null}
          {pane}
          {/* Save is for the groups of rows: elsewhere, only while their changes wait. */}
          {!rowsOpen && count === 0 ? null : (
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
                    {changesWords(count, changedIn)}
                  </span>
                </>
              ) : null}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
