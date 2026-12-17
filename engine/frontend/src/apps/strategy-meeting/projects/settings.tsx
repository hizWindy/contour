/**
 * Meeting settings (PLAN-V38 T2-3, choice 6), the Run tick's, from the icon button in Key
 * projects' header: the meeting's day and time (Melbourne's), how often, "Remind everyone the day
 * before", and who also gets the minutes, picked by name. One route saves them all, and nothing
 * else (`PUT /strategy-meeting/settings`).
 *
 * - **The field map stays with the Platform admin** (Admin → Settings → Strategy meeting): the
 *   pop-up only says where the status update is saved, read-only. A wrong field would write to the
 *   wrong HubSpot field.
 * - **Every two weeks** asks which of the next two days on the meeting's day is the next meeting,
 *   and the weeks count from it. Saved again on the same day, it keeps the weeks as they are.
 * - **Who also gets the minutes** is picked from the team: every active account with a Contour
 *   address (`GET /strategy-meeting/settings/people`, read as the pop-up opens). Until that list
 *   is in, or when it can't be read, the people on the key projects (each rep and each action's
 *   owner with an account) are offered instead, as before.
 * - A refusal (422 `meeting_settings_invalid`) says what to fix in the server's plain words, and
 *   nothing is saved.
 */
import { X } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  useMeetingSettings,
  useMinutesPeople,
  useSaveMeetingSettings,
  type StrategyMeetingSettings,
  type StrategyProjects,
} from '@/api/hooks/strategy-projects'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion/segmented'
import { PendingForm } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { changeDetail } from '@/lib/problems'
import { dayWords } from '../kit/words'
import { PopUp } from './pop-up'
import {
  ADD_PERSON,
  CANCEL,
  clockChoices,
  clockWords,
  DAY,
  DAYS,
  EVERY_TWO_WEEKS,
  FIRST_MEETING,
  FIRST_MEETING_HELP,
  HOW_OFTEN,
  LOADING_SETTINGS,
  MINUTES_TO,
  MINUTES_TO_HELP,
  NO_ONE_TO_ADD,
  NOBODY_ELSE,
  nextMeetingWords,
  PICK_PERSON,
  READ_ONLY_SETTINGS,
  REMIND,
  REMIND_HELP,
  removePerson,
  SAVE_SETTINGS,
  SAVING_SETTINGS,
  SETTINGS_FAILED,
  SETTINGS_LINE,
  SETTINGS_SAVED,
  TIME,
  TIME_HELP,
  WEEKLY,
} from './pop-up-words'
import {
  firstMeetingChoices,
  peopleOnList,
  settingsBody,
  type Day,
  type Every,
  type Person,
} from './settings-body'
import { MEETING_SETTINGS } from './words'

interface FormProps {
  saved: StrategyMeetingSettings
  list: StrategyProjects | undefined
  /** Who can get the minutes, or null until that list is in (or when it can't be read). */
  team: readonly Person[] | null
  today: string
  onDone: () => void
}

function SettingsForm({ saved, list, team, today, onDone }: FormProps) {
  const save = useSaveMeetingSettings()
  const [day, setDay] = useState<Day>(saved.day)
  const [time, setTime] = useState(saved.time)
  const [every, setEvery] = useState<Every>(saved.every)
  const [remind, setRemind] = useState(saved.remind)
  const [people, setPeople] = useState<Person[]>(saved.minutes_to)
  const choices = firstMeetingChoices(saved, day, today)
  const [firstPick, setFirstPick] = useState<string | null>(null)
  const firstOnPicked = firstPick !== null && choices.includes(firstPick) ? firstPick : choices[0]
  const [problem, setProblem] = useState<string | null>(null)
  const dayId = useId()
  const timeId = useId()
  const everyLabel = useId()
  const firstLabel = useId()
  const remindId = useId()
  const minutesLabel = useId()
  const canChange = saved.can_change
  const others = (team ?? peopleOnList(list)).filter(
    (person) => !people.some((picked) => picked.id === person.id),
  )

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (save.isPending || !canChange) return
    setProblem(null)
    save.mutate(
      settingsBody(saved, {
        day,
        time,
        every,
        firstOn: firstOnPicked ?? choices[0] ?? today,
        remind,
        people,
      }),
      {
        onSuccess: (next) => {
          toast(SETTINGS_SAVED, {
            description: nextMeetingWords(next.next_meeting_on, next.next_meeting_at, today),
          })
          onDone()
        },
        onError: (error) => {
          const failed = toApiProblem(error)
          setProblem([failed.title, changeDetail(failed)].filter(Boolean).join('. '))
        },
      },
    )
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-5"
      aria-label={MEETING_SETTINGS}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="gap-1.5">
          <FieldLabel htmlFor={dayId}>{DAY}</FieldLabel>
          <Select
            value={day}
            disabled={!canChange}
            onValueChange={(value) => {
              const picked = DAYS.find((one) => one.value === value)
              if (picked) {
                setDay(picked.value)
                setFirstPick(null)
              }
            }}
          >
            <SelectTrigger id={dayId} className="w-full touch:h-11 touch:text-body">
              <SelectValue>{DAYS.find((one) => one.value === day)?.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DAYS.map((one) => (
                <SelectItem key={one.value} value={one.value}>
                  {one.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor={timeId}>{TIME}</FieldLabel>
          <Select value={time} disabled={!canChange} onValueChange={setTime}>
            <SelectTrigger
              id={timeId}
              aria-describedby={`${timeId}-help`}
              className="w-full tabular-nums touch:h-11 touch:text-body"
            >
              <SelectValue>{clockWords(time)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {clockChoices(saved.time).map((clock) => (
                <SelectItem key={clock} value={clock} className="tabular-nums">
                  {clockWords(clock)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription id={`${timeId}-help`}>{TIME_HELP}</FieldDescription>
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id={everyLabel} className="text-ui font-semibold">
          {HOW_OFTEN}
        </span>
        <Segmented
          aria-labelledby={everyLabel}
          options={[
            { value: 'weekly', label: WEEKLY, disabled: !canChange },
            { value: 'every_two_weeks', label: EVERY_TWO_WEEKS, disabled: !canChange },
          ]}
          value={every}
          onChange={setEvery}
          className="self-start"
        />
      </div>

      {every === 'every_two_weeks' ? (
        <div className="flex flex-col gap-1.5">
          <span id={firstLabel} className="text-ui font-semibold">
            {FIRST_MEETING}
          </span>
          <Segmented
            aria-labelledby={firstLabel}
            aria-describedby={`${firstLabel}-help`}
            options={choices.map((choice) => ({
              value: choice,
              label: dayWords(choice, today),
              disabled: !canChange,
            }))}
            value={firstOnPicked ?? ''}
            onChange={setFirstPick}
            className="self-start"
          />
          <p id={`${firstLabel}-help`} className="text-caption text-muted-foreground">
            {FIRST_MEETING_HELP}
          </p>
        </div>
      ) : null}

      <div className="flex items-start gap-3">
        <Switch
          id={remindId}
          checked={remind}
          disabled={!canChange}
          onCheckedChange={setRemind}
          aria-describedby={`${remindId}-help`}
          className="mt-0.5 touch:mt-2.5"
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor={remindId} className="text-ui font-semibold">
            {REMIND}
          </label>
          <p id={`${remindId}-help`} className="text-caption text-pretty text-muted-foreground">
            {REMIND_HELP}
          </p>
        </div>
      </div>

      <fieldset className="flex flex-col gap-2" aria-describedby={`${minutesLabel}-help`}>
        <legend id={minutesLabel} className="text-ui font-semibold">
          {MINUTES_TO}
        </legend>
        <p id={`${minutesLabel}-help`} className="text-caption text-pretty text-muted-foreground">
          {MINUTES_TO_HELP}
        </p>
        {people.length === 0 ? (
          <p className="text-ui text-muted-foreground">{NOBODY_ELSE}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {people.map((person) => (
              <li
                key={person.id}
                className="inline-flex items-center gap-1 rounded-md border bg-card py-0.5 pr-0.5 pl-2.5 text-ui"
              >
                {person.name}
                {canChange ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="touch:size-11"
                    aria-label={removePerson(person.name)}
                    onClick={() => {
                      setPeople((all) => all.filter((one) => one.id !== person.id))
                    }}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canChange ? (
          others.length > 0 ? (
            <Select
              // Each pick adds a person: the box goes back to its placeholder.
              key={people.map((person) => person.id).join()}
              onValueChange={(value) => {
                const person = others.find((one) => one.id === value)
                if (person) setPeople((all) => [...all, person])
              }}
            >
              <SelectTrigger
                aria-label={ADD_PERSON}
                className="w-full touch:h-11 touch:text-body sm:w-64"
              >
                <SelectValue placeholder={PICK_PERSON} />
              </SelectTrigger>
              <SelectContent>
                {others.map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-caption text-muted-foreground">{NO_ONE_TO_ADD}</p>
          )
        ) : null}
      </fieldset>

      <p className="rounded-lg border bg-muted/40 px-3 py-2 text-caption text-pretty text-muted-foreground">
        {saved.saved_to}
      </p>

      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {!canChange ? (
          <p className="text-caption text-muted-foreground sm:mr-auto">{READ_ONLY_SETTINGS}</p>
        ) : null}
        <Button type="button" variant="ghost" className="touch:h-11" onClick={onDone}>
          {CANCEL}
        </Button>
        {canChange ? (
          <Button type="submit" className="touch:h-11" aria-disabled={save.isPending || undefined}>
            {save.isPending ? SAVING_SETTINGS : SAVE_SETTINGS}
          </Button>
        ) : null}
      </div>
    </form>
  )
}

export interface MeetingSettingsProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  list: StrategyProjects | undefined
  today: string
}

export function MeetingSettings({ open, onOpenChange, list, today }: MeetingSettingsProps) {
  const settings = useMeetingSettings(open)
  const team = useMinutesPeople(open)
  const body = settings.error ? (
    <ErrorState
      error={settings.error}
      context={SETTINGS_FAILED}
      onRetry={() => void settings.refetch()}
    />
  ) : !settings.data ? (
    <PendingForm label={LOADING_SETTINGS} fields={4} />
  ) : (
    // Closed, the pop-up lets its form go: opened again, it starts from what is saved.
    <SettingsForm
      saved={settings.data}
      list={list}
      team={team.data?.people.map(({ id, name }) => ({ id, name })) ?? null}
      today={today}
      onDone={() => {
        onOpenChange(false)
      }}
    />
  )
  return (
    <PopUp
      open={open}
      onOpenChange={onOpenChange}
      title={MEETING_SETTINGS}
      description={SETTINGS_LINE}
      slot="meeting-settings"
    >
      {body}
    </PopUp>
  )
}
