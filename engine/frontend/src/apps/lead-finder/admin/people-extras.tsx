/**
 * The People tab's additions of 7 Dec 2026 (Al-khair's ask). Most of it fills in by itself, and
 * every field can still be typed by hand:
 *
 * - **Fill in from HubSpot**: one switch, remembered on this browser and on by default. Picking a
 *   person's HubSpot user fills in their name, and in Add person their email too, read from
 *   HubSpot (`GET /people/hubspot-email`, never kept). A field typed by hand is left as it is;
 *   "Use HubSpot's name and email" fills both on purpose.
 * - **Account lasts**: no end, 7, 30 or 90 days, a year, or another number of days. From the end
 *   they can't sign in, as if switched off.
 * - **A typed password, or a made one**: the password field is optional, with Show and Hide.
 * - **Show password** in the list: the password the Platform admin made or typed last, from its
 *   encrypted copy, with Copy sign-in details. Each look is in the sign-in log.
 *
 * The rules with no screen (the switch, the days and what is copied) are in `people-rules.ts`.
 */
import { Check, Copy, Eye, EyeOff, KeyRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isApiProblem } from '@/api/client'
import { useChangePerson, useShowPersonPassword, type Person } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toastProblem } from '@/lib/problems'
import { firstName } from '@/shell/home-words'
import {
  DAY_CHOICES,
  daysOf,
  endsWords,
  signInDetails,
  type DaysChoice,
  type SignIn,
} from './people-rules'
import { PASSWORD_TIP, RowTip, TOOL_SIZE } from './people-tools'

// --- Words --------------------------------------------------------------------------------------

export const FILL_FROM_HUBSPOT = 'Fill in from HubSpot'
export const FILL_HINT =
  'Picking their HubSpot user fills in the name and email. You can still type your own.'
export const FILL_BOTH = "Use HubSpot's name and email"
export const EMAIL_READING = 'Reading their email from HubSpot.'
export const EMAIL_FROM_HUBSPOT = 'From HubSpot. You can change it.'
export const EMAIL_NONE = 'HubSpot has no email for them. Type it.'
export const EMAIL_FAILED = "Their email couldn't be read from HubSpot. Type it."
export const ACCOUNT_LASTS = 'Account lasts'
export const DAYS_HINT = "From the end they can't sign in. Their account and work stay."
export const DAYS_NOT_HERE = "Your own account and the Platform admin's have no end."
export const DAYS_WRONG = 'Give a number of days from 1 to 3650.'
export const PASSWORD_HINT = 'Leave it empty and we make one.'
export const NO_COPY =
  'There is no copy of this password. They chose their own, or it was made before copies were kept. Make a new one in Edit to see it.'

// --- Fill in from HubSpot -----------------------------------------------------------------------

export function FillSwitch({
  id,
  on,
  onChange,
}: {
  id: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-3 text-ui">
      <span className="flex flex-col">
        <span className="font-semibold">{FILL_FROM_HUBSPOT}</span>
        <span className="text-caption text-muted-foreground">{FILL_HINT}</span>
      </span>
      <Switch id={id} checked={on} onCheckedChange={onChange} />
    </label>
  )
}

// --- Account lasts ------------------------------------------------------------------------------

function OtherDays({
  id,
  value,
  invalid,
  onChange,
}: {
  id: string
  value: string
  invalid: boolean
  onChange: (value: string) => void
}) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      value={value}
      aria-label="Number of days"
      aria-invalid={invalid || undefined}
      placeholder="Days, like 14"
      onChange={(event) => {
        onChange(event.target.value)
      }}
    />
  )
}

/** Add person's field: nothing is saved until the person is added. */
export function NewDaysField({
  id,
  choice,
  other,
  error,
  onChoice,
  onOther,
}: {
  id: string
  choice: DaysChoice
  other: string
  error: string | undefined
  onChoice: (choice: DaysChoice) => void
  onOther: (value: string) => void
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{ACCOUNT_LASTS}</FieldLabel>
      <Select
        value={choice}
        onValueChange={(value) => {
          onChoice(value as DaysChoice)
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DAY_CHOICES.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {choice === 'other' ? (
        <OtherDays id={`${id}-other`} value={other} invalid={Boolean(error)} onChange={onOther} />
      ) : null}
      <FieldDescription>{DAYS_HINT}</FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  )
}

/** Edit person's field: a choice saves at once, from today. "Other" saves with its button. */
export function DaysField({
  id,
  person,
  locked,
}: {
  id: string
  person: Person
  /** Your own account, or the Platform admin's: no end. */
  locked: boolean
}) {
  const change = useChangePerson()
  const [other, setOther] = useState('')
  const [picked, setPicked] = useState<DaysChoice | 'current'>(
    person.expires_at ? 'current' : 'none',
  )
  const [error, setError] = useState<string | null>(null)
  const current = person.expires_at ? endsWords(person.expires_at) : null

  const save = (days: number | null): void => {
    setError(null)
    change.mutate(
      { userId: person.id, patch: { days } },
      {
        onSuccess: (saved) => {
          setPicked(saved.expires_at ? 'current' : 'none')
          setOther('')
          toast(
            saved.expires_at
              ? `${person.name}'s account ${endsWords(saved.expires_at).replace(/^E/, 'e')}.`
              : `${person.name}'s account has no end now.`,
          )
        },
        onError: (problem) => {
          const wrong = isApiProblem(problem)
            ? problem.errors.find((item) => item.field.replace(/^body\./, '') === 'days')
            : undefined
          if (wrong) setError(wrong.message)
          else toastProblem(problem)
        },
      },
    )
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{ACCOUNT_LASTS}</FieldLabel>
      <Select
        value={picked}
        disabled={locked || change.isPending}
        onValueChange={(value) => {
          const next = value as DaysChoice | 'current'
          setPicked(next)
          setError(null)
          if (next === 'current' || next === 'other') return
          save(daysOf(next, '') ?? null)
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {current ? <SelectItem value="current">{current}</SelectItem> : null}
          {DAY_CHOICES.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.value === 'none' || item.value === 'other'
                ? item.label
                : `${item.label} from today`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {picked === 'other' ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const days = daysOf('other', other)
            if (days === undefined || days === null) {
              setError(DAYS_WRONG)
              return
            }
            save(days)
          }}
        >
          <OtherDays
            id={`${id}-other`}
            value={other}
            invalid={Boolean(error)}
            onChange={(value) => {
              setOther(value)
              setError(null)
            }}
          />
          <Button type="submit" variant="outline" size="sm" disabled={change.isPending}>
            Save
          </Button>
        </form>
      ) : null}
      <FieldDescription>{locked ? DAYS_NOT_HERE : DAYS_HINT}</FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  )
}

// --- The name, in Edit person -------------------------------------------------------------------

/** The name, saved on its own. The parent keys it by the saved name, so a change from HubSpot shows. */
export function NameField({ id, person }: { id: string; person: Person }) {
  const change = useChangePerson()
  const [draft, setDraft] = useState(person.name)
  const [error, setError] = useState<string | null>(null)
  const next = draft.trim()
  const changed = next !== person.name
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!changed || change.isPending) return
        if (next === '') {
          setError('Give a name.')
          return
        }
        setError(null)
        change.mutate(
          { userId: person.id, patch: { name: next } },
          {
            onSuccess: (saved) => {
              toast(`${person.name} is ${saved.name} now.`)
            },
            onError: (problem) => {
              const wrong = isApiProblem(problem)
                ? problem.errors.find((item) => item.field.replace(/^body\./, '') === 'name')
                : undefined
              if (wrong) setError(wrong.message)
              else toastProblem(problem)
            },
          },
        )
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>Name</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            value={draft}
            maxLength={120}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setDraft(event.target.value)
              setError(null)
            }}
          />
          <Button type="submit" variant="outline" size="sm" disabled={!changed || change.isPending}>
            Save
          </Button>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </form>
  )
}

// --- A password field with Show and Hide ----------------------------------------------------------

export function PasswordInput({
  id,
  value,
  onChange,
  invalid = false,
  describedBy,
  disabled = false,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  describedBy?: string
  disabled?: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <Input
        id={id}
        type={shown ? 'text' : 'password'}
        value={value}
        maxLength={256}
        autoComplete="new-password"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={PASSWORD_HINT}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={shown}
        aria-label={shown ? 'Hide the password' : 'Show the password'}
        onClick={() => {
          setShown(!shown)
        }}
      >
        {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  )
}

// --- Copy sign-in details -------------------------------------------------------------------------

/** "Copy sign-in details", "Copied" for 2 seconds, and a plain line when copying fails. */
export function CopySignIn({ made }: { made: SignIn }) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(signInDetails(made))
    } catch {
      setCopyFailed(true) // the password is on screen, so it can still be selected
      return
    }
    setCopyFailed(false)
    setCopied(true)
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false)
      timerRef.current = null
    }, 2000)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy sign-in details'}
      </Button>
      {copyFailed ? (
        <p role="alert" className="text-caption text-foreground">
          Copying didn&apos;t work. Select the password and copy it.
        </p>
      ) : null}
    </div>
  )
}

/** The username and the password, ready to select. */
export function SignInLines({ made }: { made: SignIn }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-2">
      <dt className="text-caption text-muted-foreground">Username</dt>
      <dd className="text-ui break-all text-foreground select-all">{made.login}</dd>
      <dt className="text-caption text-muted-foreground">Password</dt>
      <dd className="min-w-0">
        <code className="font-mono text-body font-semibold break-all text-foreground select-all">
          {made.password}
        </code>
      </dd>
    </dl>
  )
}

// --- Show password in the list --------------------------------------------------------------------

/**
 * "Password" in a person's row: a click asks for the copy (each look is logged), and closing it
 * forgets it. A person with no copy says how to get one.
 */
export function ShowPassword({ person }: { person: Person }) {
  const show = useShowPersonPassword()
  const [open, setOpen] = useState(false)
  const kept = person.password_shown === true
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next && kept) show.mutate(person.id)
        if (!next) show.reset()
      }}
    >
      {/* One of the row's quick actions: an icon, with its name in a tooltip (20 Dec 2026). */}
      <RowTip tip={PASSWORD_TIP}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size={TOOL_SIZE}
            aria-label={`Show ${person.name}'s password`}
          >
            <KeyRound aria-hidden="true" />
          </Button>
        </PopoverTrigger>
      </RowTip>
      <PopoverContent align="end" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3">
        <p className="text-ui font-semibold">{`${firstName(person.name)}'s sign-in details`}</p>
        {!kept ? (
          <p className="text-ui text-muted-foreground">{NO_COPY}</p>
        ) : show.data ? (
          <>
            <SignInLines made={{ name: person.name, ...show.data }} />
            <CopySignIn made={{ name: person.name, ...show.data }} />
          </>
        ) : show.error ? (
          <p role="alert" className="text-ui text-foreground">
            {isApiProblem(show.error) ? show.error.detail : NO_COPY}
          </p>
        ) : (
          <p role="status" className="text-ui text-muted-foreground">
            Getting the password.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
