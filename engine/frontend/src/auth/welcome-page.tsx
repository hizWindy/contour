/**
 * The Welcome page, `/welcome#<code>` (PLAN-V37 T1-3, choice 5), outside the app frame like the
 * sign-in page. A new person opens it from their invite email and sets their own password.
 *
 * - **The code** is read from the address after the #, which a browser never sends to a server.
 *   It goes to the backend only in the body of a request (`POST /auth/welcome/check`, then
 *   `POST /auth/welcome`), never in an address, so it never reaches a log.
 * - **Opening the page doesn't use the code.** It only asks who it is for. Only "Set password and
 *   sign in" uses it, so an email scanner that opens links can't use it up.
 * - **A used, ended or unknown link** says so in the backend's own words, which name who to ask.
 * - **Someone else signed in on this browser** is told so, with "Sign out and carry on".
 * - **A weak password** gets today's rules' own words under the box. The link still works then.
 * - Done, the person is signed in, and Home opens. The address with the code is replaced, so Back
 *   doesn't bring it back.
 */
import { CircleAlert, Eye, EyeOff, Hourglass, Link2Off, LockKeyhole, LogOut } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { isApiProblem } from '@/api/client'
import { useLogout, useMe, useWelcome, useWelcomeCheck } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { DEMO_BAND_OVER_PAGE, DemoBand } from '@/shell/demo-band'
import { BrandPanel } from './brand-panel'
import { LAPTOP } from './login-form'
import {
  codeOf,
  ENDED_FALLBACK,
  FAILED,
  NO_CODE,
  PASSWORD_RULE,
  SET_AND_SIGN_IN,
  SIGN_OUT_AND_CARRY_ON,
  signedInAs,
  signInWith,
  welcomeTitle,
} from './welcome-words'

// --- The parts -----------------------------------------------------------------------------------

function Note({
  icon: Icon,
  tone = 'neutral',
  role,
  children,
}: {
  icon: typeof CircleAlert
  tone?: 'neutral' | 'error'
  role?: 'status' | 'alert'
  children: ReactNode
}) {
  return (
    <p
      role={role}
      className={cn(
        'flex items-start gap-2 rounded-md border px-3 py-2 text-ui',
        tone === 'error'
          ? 'border-destructive bg-destructive-soft text-destructive-ink'
          : 'bg-muted text-foreground',
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

/** The page around the card: the brand panel and one card in the middle, as the sign-in page. */
function Frame({ title, children }: { title: string; children: ReactNode }) {
  const laptop = useMediaQuery(LAPTOP)
  const ids = useId()
  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-2">
      <title>Welcome to Contour HQ</title>
      {/* Only on the demo site (PLAN-V39): said before a new person sets a password here. */}
      <DemoBand className={DEMO_BAND_OVER_PAGE} />
      <BrandPanel layout={laptop ? 'side' : 'band'} />
      <main className="flex flex-col items-center justify-center px-4 pt-12 pb-12 sm:px-6 lg:px-16">
        <section
          aria-labelledby={`${ids}-title`}
          className="flex w-full max-w-md flex-col gap-6 rounded-lg border bg-card p-6 sm:p-8"
        >
          <h1 id={`${ids}-title`} className="font-serif text-title">
            {title}
          </h1>
          {children}
        </section>
      </main>
    </div>
  )
}

function ToSignIn() {
  return (
    <Button asChild variant="outline" className="self-start">
      <Link to="/login" replace>
        Go to sign in
      </Link>
    </Button>
  )
}

/** A link that can't be used: its words come from the backend, which names who to ask. */
function LinkEnded({ detail }: { detail: string }) {
  return (
    <Frame title="This link doesn't work">
      <Note icon={Link2Off} role="alert">
        {detail}
      </Note>
      <ToSignIn />
    </Frame>
  )
}

/** Someone else is signed in on this browser. They sign out first, then the page carries on. */
function SomeoneSignedIn({ name }: { name: string }) {
  const logout = useLogout()
  return (
    <Frame title="Welcome to Contour">
      <Note icon={LogOut} role="status">
        {signedInAs(name)}
      </Note>
      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={logout.isPending}
        onClick={() => {
          logout.mutate(undefined)
        }}
      >
        {logout.isPending ? 'Signing out.' : SIGN_OUT_AND_CARRY_ON}
      </Button>
    </Frame>
  )
}

/** The card's shape while the page asks who the link is for: still, at its real size. */
function Checking() {
  return (
    <div className="min-h-dvh bg-background" aria-busy="true">
      <p role="status" className="sr-only">
        Checking the link.
      </p>
      <div className="mx-auto flex max-w-md flex-col gap-4 px-4 pt-24">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  )
}

type WelcomeMutation = ReturnType<typeof useWelcome>

function SetPassword({
  code,
  firstName,
  login,
  welcome,
}: {
  code: string
  firstName: string
  login: string
  welcome: WelcomeMutation
}) {
  const ids = useId()
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [keep, setKeep] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const [ended, setEnded] = useState<string | null>(null)
  const passwordId = `${ids}-password`
  const busy = welcome.isPending

  if (ended !== null) return <LinkEnded detail={ended} />

  const submit = (): void => {
    if (busy) return
    if (password === '') {
      setProblems(['Give a password.'])
      return
    }
    setProblems([])
    setFailure(null)
    welcome.mutate(
      { code, password, keep_signed_in: keep },
      {
        onError: (error) => {
          if (isApiProblem(error) && error.status === 410) {
            setEnded(error.detail ?? ENDED_FALLBACK)
            return
          }
          if (isApiProblem(error) && error.errors.length > 0) {
            setProblems(error.errors.map((item) => item.message))
            return
          }
          setFailure(isApiProblem(error) && error.detail ? error.detail : FAILED)
        },
      },
    )
  }

  return (
    <Frame title={welcomeTitle(firstName)}>
      <p className="-mt-3 text-ui text-muted-foreground">{signInWith(login)}</p>
      <form
        noValidate
        className="flex flex-col gap-5"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {/* For password managers: the login this password belongs to. */}
        <input type="text" name="username" autoComplete="username" value={login} readOnly hidden />
        <Field data-invalid={problems.length > 0 ? true : undefined}>
          <FieldLabel htmlFor={passwordId}>Your password</FieldLabel>
          <InputGroup className="h-10 touch:h-11">
            <InputGroupAddon>
              <LockKeyhole aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              id={passwordId}
              type={shown ? 'text' : 'password'}
              autoFocus
              autoComplete="new-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={password}
              aria-invalid={problems.length > 0 ? true : undefined}
              aria-describedby={`${passwordId}-rule${problems.length > 0 ? ` ${passwordId}-error` : ''}`}
              onChange={(event) => {
                setPassword(event.target.value)
                setProblems([])
              }}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label={shown ? 'Hide password' : 'Show password'}
                aria-pressed={shown}
                aria-controls={passwordId}
                className="touch:size-9"
                onClick={() => {
                  setShown((now) => !now)
                }}
              >
                {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <FieldDescription id={`${passwordId}-rule`}>{PASSWORD_RULE}</FieldDescription>
          {problems.length > 0 ? (
            <FieldError id={`${passwordId}-error`}>
              {problems.length === 1 ? (
                problems[0]
              ) : (
                <ul className="list-disc pl-4">
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              )}
            </FieldError>
          ) : null}
        </Field>
        <Field orientation="horizontal" className="w-auto items-start">
          <Checkbox
            id={`${ids}-keep`}
            checked={keep}
            className="mt-0.5"
            onCheckedChange={(checked) => {
              setKeep(checked === true)
            }}
          />
          <div className="flex flex-col gap-0.5">
            <FieldLabel htmlFor={`${ids}-keep`} className="font-normal">
              Keep me signed in
            </FieldLabel>
            <FieldDescription>For 14 days on this device.</FieldDescription>
          </div>
        </Field>
        {failure ? (
          <Note icon={CircleAlert} tone="error" role="alert">
            {failure}
          </Note>
        ) : null}
        {busy ? (
          <p role="status" className="sr-only">
            Setting your password.
          </p>
        ) : null}
        <Button type="submit" size="lg" className="w-full" aria-disabled={busy}>
          {busy ? (
            <>
              <Hourglass aria-hidden="true" />
              Setting your password.
            </>
          ) : (
            SET_AND_SIGN_IN
          )}
        </Button>
      </form>
    </Frame>
  )
}

/** Asks who the link is for, then shows the password box, or why the link doesn't work. */
function CheckedWelcome({ code, welcome }: { code: string; welcome: WelcomeMutation }) {
  const check = useWelcomeCheck(code)
  if (check.data) {
    return (
      <SetPassword
        code={code}
        firstName={check.data.first_name}
        login={check.data.login}
        welcome={welcome}
      />
    )
  }
  if (!check.error) return <Checking />
  const error = check.error
  if (isApiProblem(error) && error.status === 410) {
    return <LinkEnded detail={error.detail ?? ENDED_FALLBACK} />
  }
  return (
    <Frame title="Welcome to Contour">
      <Note icon={CircleAlert} tone="error" role="alert">
        {isApiProblem(error) && error.detail ? error.detail : FAILED}
      </Note>
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => void check.refetch()}
      >
        Try again
      </Button>
    </Frame>
  )
}

export default function WelcomePage() {
  const { hash } = useLocation()
  const me = useMe()
  const welcome = useWelcome()
  const [code] = useState(() => codeOf(hash))
  // Done: who is signed in is now the new person, so Home opens. The address with the code goes.
  if (welcome.isSuccess) return <Navigate to="/" replace />
  if (me.isPending) return <div className="min-h-dvh bg-background" aria-busy="true" />
  // While the password is being set, "who is signed in" already turns to the new person.
  if (me.data?.state === 'signed_in' && welcome.isIdle) {
    return <SomeoneSignedIn name={me.data.user.name} />
  }
  if (code === '') return <LinkEnded detail={NO_CODE} />
  return <CheckedWelcome code={code} welcome={welcome} />
}
