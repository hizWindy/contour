/**
 * Admin, People (PLAN-V9 E1, PLAN-V17 T3-7, PLAN-V19 T3-2..T3-4): who has an account, their
 * role, optional position, feature ticks in a group for each project, in the menu's order
 * (`FEATURE_GROUPS`; PLAN-V22 choice 4, and Calendar, Ops and Finance since PLAN-V35 T1-2),
 * HubSpot user (PLAN-V23 T3-4, `hubspot-user.tsx`: a HubSpot user, "No HubSpot user", or "Not set"
 * for an older account), and starting/reset passwords.
 *
 * PLAN-V35 T1-2: Edit person keeps two places for lines later steps bring, each in a file of its
 * own so two lanes never edit the same one: `WeeklyReportLine` (`people-weekly-report.tsx`, T5-2)
 * and `OutlookCalendarLine` (`people-outlook.tsx`, T6-2: who is connected, and the admin's
 * Disconnect). The first draws nothing until its step.
 *
 * PLAN-V26 Part 2: Reset password has "Sign them out everywhere", the username can be changed,
 * a locked person's row has Unlock, and one button copies the sign-in details.
 *
 * PLAN-V28 T1-1: Edit person has "Live voice (paid by the minute)", a switch only the Platform
 * admin sets (this tab is theirs alone, and the server refuses anyone else).
 *
 * 7 Dec 2026 (Al-khair's ask, `people-extras.tsx`): "Fill in from HubSpot" fills the name and
 * email from their HubSpot user, how long an account lasts, a typed or made password changed in
 * one click (signing them out is a choice, off to start), the name can be changed, and Password in
 * the list shows the last password the Platform admin set, with Copy sign-in details.
 *
 * PLAN-V37 Part 1 (`people-invite.tsx`): Add person's last part has two ways, "Send an invite"
 * (picked to start) and "Set a password now" (the way above, kept). A non-Contour address gets a
 * warning under the email box. A row says where the person's invite stands until they join, with
 * "Copy invite link" and "Send again", and anyone else who can sign in gets "Send an invite", even
 * once they have joined (14 Dec 2026).
 *
 * PLAN-V37 Part 2 (`people-delete.tsx`, `people-deletes.ts`): Delete on each row and at the
 * bottom of Edit person (not your own row, not the Platform admin's), a folded "Deleted (2)" list
 * under the table with Restore, and Add person's "Restore Jo instead" for a deleted person's
 * email.
 *
 * 20 Dec 2026 (Al-khair's ask, waiting for his look): the table fits its box with no scroll to the
 * side. A row's buttons are icons with their names in tooltips, in one order on every row
 * (`people-tools.tsx`), Role and Access share a column, and Access is a short count with "View
 * access", a pop-up of the ticks (`people-access-view.tsx`). "Last signed in" and the HubSpot user
 * show once the box has room (`PeopleTable`).
 *
 * 1 Jan 2027 (Al-khair's ask, waiting for his look): Department, a list under Role in Add person and
 * Edit person (`people-department.tsx`). Picking one sets the person's ticks, with Undo in Edit
 * person, and the People list shows it beside the role.
 */
import {
  Eye,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Shield,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isApiProblem } from '@/api/client'
import { useIsDemo } from '@/api/hooks/demo'
import {
  useAddPerson,
  useChangePerson,
  useEmailDomains,
  useHubSpotEmail,
  useMe,
  usePeople,
  useResetPersonPassword,
  useUnlockPerson,
  type InviteSent,
  type Person,
} from '@/api/hooks'
import {
  ALL_FEATURES,
  DEFAULT_FEATURES_BY_ROLE,
  FEATURE_GROUPS,
  contractFeatures,
  type Feature,
} from '@/auth/can'
import { departmentFeatures, departmentLabel, type Department } from '@/auth/departments'
import { ErrorState } from '@/components/error-state'
import { OptionCards } from '@/components/motion/option-cards'
import { PendingCards } from '@/components/skeletons'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatRelative, formatTime } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { firstName } from '@/shell/home-words'
import { ROLE_NAMES, roleName } from '@/shell/roles'
import { takenUsers, type HubSpotChoice } from './hubspot-choice'
import {
  HUBSPOT_USER,
  HubSpotUserCell,
  HubSpotUserField,
  NewHubSpotUserField,
  PICK_A_CHOICE,
} from './hubspot-user'
import {
  CopySignIn,
  DAYS_WRONG,
  DaysField,
  EMAIL_FAILED,
  EMAIL_FROM_HUBSPOT,
  EMAIL_NONE,
  EMAIL_READING,
  FILL_BOTH,
  FillSwitch,
  NameField,
  NewDaysField,
  PasswordInput,
  ShowPassword,
  SignInLines,
} from './people-extras'
import { AccessCell } from './people-access-view'
import { DepartmentField } from './people-department'
import { DeletePerson, DeletedPeople } from './people-delete'
import { RESTORING, canDelete, isDeleted, restoreInstead } from './people-delete-words'
import { editMark, useDeletes, type Deletes } from './people-deletes'
import {
  CopyRowLink,
  InviteNote,
  InviteSentBox,
  OutsideWarning,
  SendRowInvite,
} from './people-invite'
import {
  ADD_WAYS,
  HOW_THEY_GET_IN,
  canInvite,
  inviteStatus,
  DEMO_DOMAIN,
  isOutside,
  type AddWay,
} from './people-invite-words'
import { OutlookCalendarLine } from './people-outlook'
import {
  daysOf,
  endsWords,
  hasEnded,
  personFeatures,
  useFillFromHubSpot,
  type DaysChoice,
  type SignIn,
} from './people-rules'
import { canCopyInvite, toolSlots, type ToolSlots } from './people-tool-slots'
import { ActivityTool, EDIT_TIP, RowTip, TOOL_SIZE, ToolSlot } from './people-tools'
import { WeeklyReportLine } from './people-weekly-report'

/** Each person's live voice switch (PLAN-V28 T1-1, "Words on screen"; the hint is TBC). */
const LIVE_VOICE = 'Live voice (paid by the minute)'
const LIVE_VOICE_HINT = 'The Assistant talks back. It needs the Call logs or Meetings tick.'

function liveVoiceDone(name: string, on: boolean): string {
  return on ? `Live voice is on for ${name}.` : `Live voice is off for ${name}.`
}

const ROLES = [
  { id: 'admin', label: ROLE_NAMES.admin },
  { id: 'staff', label: ROLE_NAMES.staff },
  { id: 'viewer', label: ROLE_NAMES.viewer },
] as const
type AssignableRole = (typeof ROLES)[number]['id']

const ROLE_ICONS = {
  platform_admin: ShieldCheck,
  admin: Shield,
  staff: UserRound,
  viewer: Eye,
} as const

function RoleBadge({ role }: { role: string }) {
  const Icon = role in ROLE_ICONS ? ROLE_ICONS[role as keyof typeof ROLE_ICONS] : UserRound
  return (
    <Badge variant="outline">
      <Icon aria-hidden="true" />
      {roleName(role)}
    </Badge>
  )
}

function adminTicksNote(role: string, self: boolean): string | null {
  if (role === 'platform_admin') {
    return self ? '(you are the Platform admin)' : '(the Platform admin has everything)'
  }
  if (role === 'admin') {
    return '(an Admin has everything)'
  }
  return null
}

/**
 * A tick, switch, list or Save that can't act now (a change saves, or Save has nothing to save):
 * dimmed and marked as off, but still able to hold the keyboard's focus (a `disabled` one drops it
 * to the top of the page). A press meanwhile is ignored.
 */
const WAITS = 'aria-disabled:opacity-50'

function FeatureGroups({
  idPrefix,
  role,
  selected,
  busy = false,
  self = false,
  onToggle,
}: {
  idPrefix: string
  role: string
  selected: readonly Feature[]
  /** A change is saving: each box waits (`WAITS`), and a press is ignored until it's in. */
  busy?: boolean
  self?: boolean
  onToggle: (feature: Feature, checked: boolean) => void
}) {
  const allOn = role === 'platform_admin' || role === 'admin'
  const selectedSet = new Set<string>(selected)
  const note = adminTicksNote(role, self)
  return (
    <div className="flex flex-col gap-4">
      {FEATURE_GROUPS.map((group) => {
        // What the project gives with no tick, like Finance's own claims (PLAN-V35 T1-2). A
        // screen reader hears it with the group's name.
        const noteId = group.note ? `${idPrefix}-${group.id}-note` : undefined
        return (
          <fieldset key={group.id} aria-describedby={noteId} className="flex flex-col gap-2">
            <legend className="text-ui font-semibold text-foreground">{group.label}</legend>
            {group.note ? (
              <p id={noteId} className="text-caption text-muted-foreground">
                {group.note}
              </p>
            ) : null}
            {/* Two columns from a tablet up, but a lone tick keeps the whole row, so "Book
                meetings in Outlook" stays on one line. On touch a tick's row is 44px tall, as its
                box's hit area is (DESIGN.md "Touch"), and the rows touch, so one box's hit area
                never cuts into the next one's. */}
            <div
              className={cn(
                'grid grid-cols-1 gap-2 touch:gap-y-0',
                group.features.length > 1 && 'sm:grid-cols-2',
              )}
            >
              {group.features.map((item) => {
                const boxId = `${idPrefix}-${item.key}`
                const checked = allOn || selectedSet.has(item.key)
                return (
                  <label
                    key={item.key}
                    htmlFor={boxId}
                    className="flex items-start gap-2 text-ui touch:min-h-11 touch:items-center"
                  >
                    {/* The box sits on the first line of a name that wraps, like "Approve claims
                        and mark them paid" in two columns. */}
                    <Checkbox
                      id={boxId}
                      className={cn('mt-0.5 touch:mt-0', WAITS)}
                      checked={checked}
                      disabled={allOn}
                      aria-disabled={busy || undefined}
                      onCheckedChange={(next) => {
                        if (busy) return
                        onToggle(item.key, next === true)
                      }}
                    />
                    <span>{item.label}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        )
      })}
      {note ? <span className="text-caption text-muted-foreground">{note}</span> : null}
    </div>
  )
}

/** A new password, shown with Copy sign-in details. Password in the list shows it again. */
function MadePasswordBox({ made, onDone }: { made: SignIn; onDone?: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <p className="text-ui text-foreground">
        Send this to {firstName(made.name)} yourself. Password in the list shows it again.
      </p>
      <SignInLines made={made} />
      <CopySignIn made={made} />
      {onDone ? (
        <div>
          <Button type="button" onClick={onDone}>
            Done
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** What Change password did, for the toast (PLAN-V26 choice 6: signing out is a choice). */
function changedWords(name: string, self: boolean, signOut: boolean): string {
  if (self) {
    return signOut ? 'Your password is changed. Sign in again.' : 'Your password is changed.'
  }
  return signOut
    ? `${name}'s password is changed, and they're signed out everywhere.`
    : `${name}'s password is changed. Their open browsers stay signed in.`
}

/**
 * The ticks a person starts with, as the server has them: an Admin's every one, else their
 * department's. With no department, the role's, or Call logs only with no HubSpot user.
 */
function startingTicks(
  role: AssignableRole,
  noHubSpotUser: boolean,
  department: Department | null,
): readonly Feature[] {
  if (role === 'admin') return ALL_FEATURES
  const theirs = departmentFeatures(department)
  if (theirs) return theirs
  // PLAN-V23 choice 13: "No HubSpot user" starts on the Call logs tick only.
  return noHubSpotUser ? ['companies.call_logs'] : DEFAULT_FEATURES_BY_ROLE[role]
}

/** "Locked until 3:40 pm after 10 wrong tries." with Unlock (PLAN-V26 choice 9). */
function LockedNote({ person }: { person: Person }) {
  const unlock = useUnlockPerson()
  const { lock } = person
  if (!lock) return null
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-normal whitespace-normal">
      <span className="flex items-start gap-1 text-caption text-foreground">
        <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        {`Locked until ${formatTime(lock.until)} after ${String(lock.wrong_tries)} wrong tries.`}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`Unlock ${person.name}`}
        disabled={unlock.isPending}
        onClick={() => {
          unlock.mutate(person.id, {
            onSuccess: () => {
              toast(`${person.name} can try again now.`)
            },
            onError: toastProblem,
          })
        }}
      >
        <LockOpen aria-hidden="true" />
        Unlock
      </Button>
    </span>
  )
}

/**
 * The username, saved on its own (PLAN-V26 choice 8). The backend checks it: lower case, no @,
 * not taken.
 */
function UsernameField({ id, person }: { id: string; person: Person }) {
  const change = useChangePerson()
  const [draft, setDraft] = useState(person.username ?? '')
  const [error, setError] = useState<string | null>(null)
  const next = draft.trim()
  const changed = next !== (person.username ?? '')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!changed || change.isPending) return
        setError(null)
        change.mutate(
          { userId: person.id, patch: { username: next === '' ? null : next } },
          {
            onSuccess: (saved) => {
              setDraft(saved.username ?? '')
              toast(
                saved.username
                  ? `${person.name} signs in as ${saved.username} now. Tell them.`
                  : `${person.name} signs in with their email now. Tell them.`,
              )
            },
            onError: (problem) => {
              const wrong = isApiProblem(problem)
                ? problem.errors.find((item) => item.field.replace(/^body\./, '') === 'username')
                : undefined
              if (wrong) setError(wrong.message)
              else toastProblem(problem)
            },
          },
        )
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>Username</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            value={draft}
            maxLength={64}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="None: they use their email"
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              setDraft(event.target.value)
              setError(null)
            }}
          />
          {/* Not `disabled`: the focus stays on Save while it saves, and after. */}
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className={WAITS}
            aria-disabled={!changed || change.isPending || undefined}
          >
            Save
          </Button>
        </div>
        <FieldDescription id={`${id}-hint`}>
          Tell them if you change it: the old one stops at once. Their email always works.
        </FieldDescription>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </form>
  )
}

/**
 * Edits to one person, applied at once: role, department, username, position, ticks, HubSpot user,
 * sign-in and password reset. `taken`: the HubSpot users linked to someone, and to whom.
 */
function EditPerson({
  person,
  self,
  taken,
  deletes,
}: {
  person: Person
  self: boolean
  taken: ReadonlyMap<string, string>
  deletes: Deletes
}) {
  const change = useChangePerson()
  const resetPassword = useResetPersonPassword()
  const id = useId()
  const [fill, setFill] = useFillFromHubSpot()
  const [open, setOpen] = useState(false)
  const [typedPassword, setTypedPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  // 7 Dec 2026: a change keeps their browsers signed in unless this is turned on.
  const [signOut, setSignOut] = useState(false)
  const [resetResult, setResetResult] = useState<string | null>(null)
  const [positionDraft, setPositionDraft] = useState(person.position ?? '')
  const [positionError, setPositionError] = useState<string | null>(null)
  // The role list's own open state, so it stays shut while a change saves.
  const [roleOpen, setRoleOpen] = useState(false)

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (nextOpen) {
      setPositionDraft(person.position ?? '')
      setPositionError(null)
    } else {
      setRoleOpen(false)
      setTypedPassword('')
      setPasswordError(null)
      setSignOut(false)
      setResetResult(null)
      setPositionError(null)
      resetPassword.reset()
    }
  }

  const patch = (
    body: {
      role?: AssignableRole
      position?: string | null
      features?: Feature[]
      active?: boolean
      live_voice?: boolean
    },
    done: string,
    onInvalidPosition?: (message: string) => void,
  ) => {
    const { features, ...rest } = body
    change.mutate(
      {
        userId: person.id,
        patch: features ? { ...rest, features: contractFeatures(features) } : rest,
      },
      {
        onSuccess: () => {
          toast(done)
        },
        onError: (error) => {
          if (isApiProblem(error) && error.errors.length > 0 && onInvalidPosition) {
            const posErr = error.errors.find(
              (item) => item.field.replace(/^body\./, '') === 'position',
            )
            if (posErr) {
              onInvalidPosition(posErr.message)
              return
            }
          }
          toastProblem(error)
        },
      },
    )
  }

  const trimmedPosition = positionDraft.trim()
  const positionChanged = trimmedPosition !== (person.position ?? '')
  const currentFeatures = personFeatures(person)
  const isPlatformAdminPerson = person.role === 'platform_admin'

  const savePosition = (): void => {
    if (!positionChanged || change.isPending) return
    setPositionError(null)
    const nextValue = trimmedPosition === '' ? null : trimmedPosition
    patch(
      { position: nextValue },
      nextValue
        ? `${person.name}'s position is ${nextValue}.`
        : `${person.name}'s position cleared.`,
      setPositionError,
    )
  }

  /** One click: the typed password, or a made one. Signing them out is the switch's choice. */
  const changePassword = (): void => {
    if (resetPassword.isPending) return
    setPasswordError(null)
    resetPassword.mutate(
      { userId: person.id, signOut, password: typedPassword === '' ? undefined : typedPassword },
      {
        onSuccess: (answer) => {
          toast(changedWords(person.name, self, signOut))
          setTypedPassword('')
          setResetResult(answer.starting_password)
        },
        onError: (problem) => {
          const wrong = isApiProblem(problem)
            ? problem.errors.find((item) => item.field.replace(/^body\./, '') === 'password')
            : undefined
          if (wrong) setPasswordError(wrong.message)
          else toastProblem(problem)
        },
      },
    )
  }

  /**
   * A new department, saved at once. The server gives its ticks (an Admin keeps every one), and
   * clearing it changes none. Undo brings back the department and the ticks they had.
   */
  const pickDepartment = (next: Department | null): void => {
    const before = { department: person.department ?? null, features: currentFeatures }
    const label = departmentLabel(next)
    change.mutate(
      { userId: person.id, patch: { department: next } },
      {
        onSuccess: () => {
          toast(
            label
              ? `${person.name} is in ${label} now.`
              : `${person.name} has no department now. Their ticks stay.`,
            {
              action: {
                label: 'Undo',
                onClick: () => {
                  change.mutate(
                    {
                      userId: person.id,
                      patch: {
                        department: before.department,
                        features: contractFeatures(before.features),
                      },
                    },
                    { onError: toastProblem },
                  )
                },
              },
            },
          )
        },
        onError: toastProblem,
      },
    )
  }

  /** "Fill in from HubSpot": a newly linked HubSpot user's name becomes theirs, with Undo. */
  const nameFromHubSpot = (ownerName: string): void => {
    const next = ownerName.trim()
    if (!fill || next === '' || next === person.name) return
    const before = person.name
    change.mutate(
      { userId: person.id, patch: { name: next } },
      {
        onSuccess: () => {
          toast(`${before} is ${next} now, from HubSpot.`, {
            action: {
              label: 'Undo',
              onClick: () => {
                change.mutate(
                  { userId: person.id, patch: { name: before } },
                  { onError: toastProblem },
                )
              },
            },
          })
        },
        onError: toastProblem,
      },
    )
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      {/* One of the row's quick actions: an icon, with its name in a tooltip (20 Dec 2026). */}
      <RowTip tip={EDIT_TIP}>
        <SheetTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size={TOOL_SIZE}
            aria-label={`Edit ${person.name}`}
            {...editMark(person.id)}
          >
            <Pencil aria-hidden="true" />
          </Button>
        </SheetTrigger>
      </RowTip>
      <SheetContent
        className="flex flex-col gap-6 overflow-y-auto pb-6"
        onInteractOutside={(event) => {
          // A press on a toast, like Undo after a wrong department, leaves the panel open.
          const target = event.target instanceof Element ? event.target : null
          if (target?.closest('[data-sonner-toaster]')) event.preventDefault()
        }}
      >
        <SheetHeader>
          <SheetTitle>{person.name}</SheetTitle>
          <SheetDescription>{person.email}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-4">
          <FillSwitch id={`${id}-fill`} on={fill} onChange={setFill} />

          <NameField key={person.name} id={`${id}-name`} person={person} />

          <Field>
            <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
            {isPlatformAdminPerson ? (
              <>
                <Input id={`${id}-role`} value={roleName(person.role)} disabled />
                <FieldDescription>The Platform admin role can&apos;t be changed.</FieldDescription>
              </>
            ) : (
              <>
                {/* While a change saves, the list waits (`WAITS`) but is never disabled, so the
                    focus stays on it. It doesn't open meanwhile, and a pick (a typed first letter
                    picks too) sends nothing. */}
                <Select
                  value={person.role}
                  disabled={self}
                  open={roleOpen}
                  onOpenChange={(next) => {
                    if (next && change.isPending) return
                    setRoleOpen(next)
                  }}
                  onValueChange={(value) => {
                    if (change.isPending) return
                    const nextRole = value as AssignableRole
                    const features = [...startingTicks(nextRole, false, person.department ?? null)]
                    patch(
                      { role: nextRole, features },
                      `${person.name} is ${roleName(nextRole)} now.`,
                    )
                  }}
                >
                  <SelectTrigger
                    id={`${id}-role`}
                    className={cn('w-full', WAITS)}
                    aria-disabled={change.isPending || undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {self ? (
                  <FieldDescription>You can&apos;t change your own role.</FieldDescription>
                ) : null}
              </>
            )}
          </Field>

          <DepartmentField
            id={`${id}-department`}
            role={person.role}
            value={person.department ?? null}
            busy={change.isPending}
            onPick={pickDepartment}
          />

          <UsernameField id={`${id}-username`} person={person} />

          <form
            onSubmit={(event) => {
              event.preventDefault()
              savePosition()
            }}
          >
            <Field>
              <FieldLabel htmlFor={`${id}-position`}>Position</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id={`${id}-position`}
                  value={positionDraft}
                  maxLength={80}
                  placeholder="Optional, e.g. Sales Director"
                  aria-invalid={positionError ? true : undefined}
                  onChange={(event) => {
                    setPositionDraft(event.target.value)
                    setPositionError(null)
                  }}
                />
                {/* Not `disabled`: the focus stays on Save while it saves, and after. */}
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className={WAITS}
                  aria-disabled={!positionChanged || change.isPending || undefined}
                >
                  Save
                </Button>
              </div>
              {positionError ? <FieldError>{positionError}</FieldError> : null}
            </Field>
          </form>

          <div className="flex flex-col gap-2">
            <span className="text-ui font-semibold text-foreground">Access</span>
            <FeatureGroups
              idPrefix={id}
              role={person.role}
              selected={currentFeatures}
              busy={change.isPending}
              self={self}
              onToggle={(feature, checked) => {
                const next = checked
                  ? ALL_FEATURES.filter(
                      (item) => item === feature || currentFeatures.includes(item),
                    )
                  : currentFeatures.filter((item) => item !== feature)
                patch(
                  { features: next },
                  checked ? `${person.name} can use this now.` : `Turned off for ${person.name}.`,
                )
              }}
            />
          </div>

          {/* PLAN-V28 choice 16: live voice is paid by the minute, so the Platform admin turns it
              on for each person (this tab is theirs alone). Off for everyone to start. */}
          <label
            htmlFor={`${id}-live-voice`}
            className="flex items-center justify-between gap-3 text-ui"
          >
            <span className="flex flex-col">
              <span className="font-semibold">{LIVE_VOICE}</span>
              <span className="text-caption text-muted-foreground">{LIVE_VOICE_HINT}</span>
            </span>
            <Switch
              id={`${id}-live-voice`}
              className={WAITS}
              checked={person.live_voice === true}
              aria-disabled={change.isPending || undefined}
              onCheckedChange={(on) => {
                if (change.isPending) return
                patch({ live_voice: on }, liveVoiceDone(person.name, on))
              }}
            />
          </label>

          {/* PLAN-V35 T5-2 fills this in: whether the person gets a weekly report. */}
          <WeeklyReportLine person={person} />

          <HubSpotUserField
            id={`${id}-hubspot`}
            person={person}
            taken={taken}
            onLinked={(owner) => {
              nameFromHubSpot(owner.name)
            }}
          />

          {/* PLAN-V35 T6-2: who is connected to Outlook, with the admin's Disconnect. */}
          <OutlookCalendarLine person={person} />

          <DaysField
            key={person.expires_at ?? 'none'}
            id={`${id}-days`}
            person={person}
            locked={self || isPlatformAdminPerson}
          />

          <label
            htmlFor={`${id}-active`}
            className="flex items-center justify-between gap-3 text-ui"
          >
            <span className="flex flex-col">
              <span className="font-semibold">Can sign in</span>
              <span className="text-caption text-muted-foreground">
                Off ends their sessions and keeps the account.
              </span>
            </span>
            <Switch
              id={`${id}-active`}
              className={WAITS}
              checked={person.active}
              disabled={self || isPlatformAdminPerson}
              aria-disabled={change.isPending || undefined}
              onCheckedChange={(on) => {
                if (change.isPending) return
                patch(
                  { active: on },
                  on ? `${person.name} can sign in again.` : `${person.name} can't sign in now.`,
                )
              }}
            />
          </label>

          <form
            className="flex flex-col gap-3 border-t pt-4"
            onSubmit={(event) => {
              event.preventDefault()
              changePassword()
            }}
          >
            <Field>
              <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
              <PasswordInput
                id={`${id}-password`}
                value={typedPassword}
                invalid={Boolean(passwordError)}
                describedBy={`${id}-password-hint`}
                disabled={resetPassword.isPending}
                onChange={(value) => {
                  setTypedPassword(value)
                  setPasswordError(null)
                }}
              />
              <FieldDescription id={`${id}-password-hint`}>
                Type a new one, or leave it empty and we make one. It works at once.
              </FieldDescription>
              {passwordError ? <FieldError>{passwordError}</FieldError> : null}
            </Field>
            <label
              htmlFor={`${id}-sign-out`}
              className="flex min-h-11 items-center justify-between gap-3 text-ui"
            >
              <span className="flex flex-col">
                <span className="font-semibold">
                  {self ? 'Sign me out everywhere' : 'Sign them out everywhere'}
                </span>
                <span className="text-caption text-muted-foreground">
                  {self ? 'Off keeps you signed in.' : 'Off keeps their open browsers signed in.'}
                </span>
              </span>
              <Switch
                id={`${id}-sign-out`}
                checked={signOut}
                disabled={resetPassword.isPending}
                onCheckedChange={setSignOut}
              />
            </label>
            <div>
              <Button type="submit" variant="outline" size="sm" disabled={resetPassword.isPending}>
                <KeyRound aria-hidden="true" />
                {resetPassword.isPending ? 'Changing.' : 'Change password'}
              </Button>
            </div>
            {resetResult !== null ? (
              <MadePasswordBox
                made={{
                  name: person.name,
                  login: person.username ?? person.email,
                  password: resetResult,
                }}
              />
            ) : null}
          </form>

          {/* PLAN-V37 choice 11: Delete at the bottom, never for yourself or the Platform admin. */}
          {canDelete(person, self) ? (
            <div className="border-t pt-4">
              <DeletePerson person={person} deletes={deletes} inSheet />
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** A person's role and department, and whether they can sign in and until when. */
function RoleBadges({ person }: { person: Person }) {
  const department = departmentLabel(person.department)
  return (
    <span className="flex max-w-52 flex-wrap items-center gap-1">
      <RoleBadge role={person.role} />
      {department ? <Badge variant="outline">{department}</Badge> : null}
      {!person.active ? <Badge variant="outline">Can&apos;t sign in</Badge> : null}
      {person.expires_at ? (
        <Badge variant={hasEnded(person) ? 'drop' : 'outline'}>
          {endsWords(person.expires_at)}
        </Badge>
      ) : null}
    </span>
  )
}

/**
 * The name, "You", the position and the email, then a lock or an invite that waits. At most 13rem
 * wide in its column, and the row's whole width on a phone (`wide`).
 */
function NameBlock({
  person,
  self,
  wide = false,
}: {
  person: Person
  self: boolean
  wide?: boolean
}) {
  return (
    <span className={cn('flex min-w-0 flex-col', !wide && 'max-w-52')}>
      <span className="flex flex-wrap items-center gap-x-2 font-semibold">
        {person.name}
        {self ? <span className="text-caption font-normal text-muted-foreground">You</span> : null}
      </span>
      {person.position ? (
        <span className="truncate text-caption text-muted-foreground">{person.position}</span>
      ) : null}
      <span className="truncate text-caption text-muted-foreground">{person.email}</span>
      <LockedNote person={person} />
      <InviteNote person={person} />
    </span>
  )
}

/**
 * A row's quick actions, in the same order on every row (`people-tools.tsx`). They wrap into rows
 * of three on touch, where each is 44px, and in a narrow table.
 */
function RowTools({
  person,
  self,
  slots,
  taken,
  deletes,
  phone,
}: {
  person: Person
  self: boolean
  slots: ToolSlots
  taken: ReadonlyMap<string, string>
  deletes: Deletes
  phone: boolean
}) {
  return (
    <span
      data-slot="row-tools"
      className={cn(
        'flex gap-1',
        phone
          ? 'flex-wrap justify-start'
          : // One line with a mouse; rows of three (32px or 44px each) in a narrow table or on touch.
            'ml-auto justify-end @max-[40rem]/people:w-[6.5rem] @max-[40rem]/people:flex-wrap touch:w-[8.75rem] touch:flex-wrap',
      )}
    >
      <ActivityTool person={person} />
      <ShowPassword person={person} />
      {slots.copy ? canCopyInvite(person) ? <CopyRowLink person={person} /> : <ToolSlot /> : null}
      {slots.send ? canInvite(person) ? <SendRowInvite person={person} /> : <ToolSlot /> : null}
      <EditPerson person={person} self={self} taken={taken} deletes={deletes} />
      {slots.remove ? (
        canDelete(person, self) ? (
          <DeletePerson person={person} deletes={deletes} />
        ) : (
          <ToolSlot />
        )
      ) : null}
    </span>
  )
}

/**
 * Everyone with an account (20 Dec 2026, Al-khair's ask, waiting for his look): the whole row fits
 * the table's box, with no scroll to the side. Name, Role and access, and the quick actions always
 * show; "Last signed in" and the HubSpot user join as the box grows (`people-seen` and
 * `people-hubspot` in `index.css`). Access is a short count with "View access" (`people-access-view.tsx`).
 * On a phone a row is one cell: who they are, the role and access, then the quick actions.
 */
function PeopleTable({
  people,
  myId,
  taken,
  deletes,
}: {
  people: Person[]
  myId: string | null
  taken: ReadonlyMap<string, string>
  deletes: Deletes
}) {
  const phone = useMediaQuery(PHONE)
  const slots = toolSlots(people, myId)
  const seen = 'hidden people-seen:table-cell'
  const hubspot = 'hidden people-hubspot:table-cell'
  return (
    <div className="@container/people">
      <Table compact aria-label="People">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            {phone ? null : (
              <>
                <TableHead>Role and access</TableHead>
                <TableHead className={seen}>Last signed in</TableHead>
                <TableHead className={hubspot}>{HUBSPOT_USER}</TableHead>
                <TableHead className="w-px">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((person) => {
            const self = person.id === myId
            const tools = (
              <RowTools
                person={person}
                self={self}
                slots={slots}
                taken={taken}
                deletes={deletes}
                phone={phone}
              />
            )
            if (phone) {
              return (
                <TableRow key={person.id}>
                  <TableCell className="whitespace-normal">
                    <span className="flex flex-col gap-2">
                      <NameBlock person={person} self={self} wide />
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <RoleBadges person={person} />
                        <AccessCell person={person} self={self} />
                      </span>
                      {tools}
                    </span>
                  </TableCell>
                </TableRow>
              )
            }
            return (
              <TableRow key={person.id}>
                <TableCell>
                  <NameBlock person={person} self={self} />
                </TableCell>
                <TableCell>
                  <span className="flex flex-col items-start gap-1">
                    <RoleBadges person={person} />
                    <AccessCell person={person} self={self} />
                  </span>
                </TableCell>
                <TableCell className={cn(seen, 'whitespace-normal text-muted-foreground')}>
                  <span className="block max-w-32">
                    {person.last_signed_in_at
                      ? formatRelative(person.last_signed_in_at)
                      : (inviteStatus(person) ?? 'Not yet')}
                  </span>
                </TableCell>
                <TableCell className={hubspot}>
                  <HubSpotUserCell person={person} />
                </TableCell>
                <TableCell className="text-right">{tools}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

/** The server's field names for the HubSpot choice, and its code for neither (PLAN-V23 T3-1). */
const HUBSPOT_FIELDS = new Set(['hubspot_owner_id', 'no_hubspot_user'])

/** Where the email came from, said under it while "Fill in from HubSpot" is at work. */
type EmailNote = 'reading' | 'filled' | 'none' | 'failed' | null

const EMAIL_NOTES: Record<Exclude<EmailNote, null>, string> = {
  reading: EMAIL_READING,
  filled: EMAIL_FROM_HUBSPOT,
  none: EMAIL_NONE,
  failed: EMAIL_FAILED,
}

/** What Add person made: a starting password to send by hand, or an invite that went. */
type Created = { kind: 'password'; made: SignIn } | { kind: 'invite'; sent: InviteSent }

function AddPerson({
  taken,
  deleted,
  deletes,
  onStale,
}: {
  taken: ReadonlyMap<string, string>
  /** The deleted people, for "Restore Jo instead" (PLAN-V37 choice 14). */
  deleted: readonly Person[]
  deletes: Deletes
  /** The list may not know a person deleted elsewhere yet: it loads again. */
  onStale: () => void
}) {
  const add = useAddPerson()
  const readEmail = useHubSpotEmail()
  const id = useId()
  const [fill, setFill] = useFillFromHubSpot()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  // What "Fill in from HubSpot" put in last: a field that still holds it can be filled again.
  const [autoName, setAutoName] = useState<string | null>(null)
  const [autoEmail, setAutoEmail] = useState<string | null>(null)
  const [emailNote, setEmailNote] = useState<EmailNote>(null)
  const emailAsk = useRef(0)
  const [position, setPosition] = useState('')
  const [role, setRole] = useState<AssignableRole>('staff')
  const [department, setDepartment] = useState<Department | null>(null)
  // PLAN-V23 choice 12: a new person needs their HubSpot user, or "No HubSpot user".
  const [hubspot, setHubspot] = useState<HubSpotChoice | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<Feature>>(
    () => new Set(DEFAULT_FEATURES_BY_ROLE.staff),
  )
  const [daysChoice, setDaysChoice] = useState<DaysChoice>('none')
  const [otherDays, setOtherDays] = useState('')
  // PLAN-V37 choice 1: an invite is the usual way in, so it is picked to start.
  const [way, setWay] = useState<AddWay>('invite')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [created, setCreated] = useState<Created | null>(null)
  // PLAN-V37 choice 14: the server's 409 names the deleted person who had this email or username,
  // for "Restore Jo instead". Restoring closes the sheet and the page gives Jo's row the focus.
  const [hadIt, setHadIt] = useState<{ personId: string | null; words: string } | null>(null)
  const restoredInstead = useRef(false)
  const [restoring, setRestoring] = useState(false)
  const offer = hadIt ? deleted.find((person) => person.id === hadIt.personId) : undefined
  // PLAN-V37 choice 4: a non-Contour address is said under the email box, before an invite goes.
  const domains = useEmailDomains()
  // On the demo site the samples' own addresses (example.com) count as the team's: no warning
  // for the address the demo itself uses (PLAN-V39 T4-3). Live's list is the server's alone.
  const demo = useIsDemo()
  const inside = demo && domains.data ? [...domains.data, DEMO_DOMAIN] : domains.data
  const outside = way === 'invite' && isOutside(email, inside)

  const clearError = (field: string): void => {
    if (field === 'email') setHadIt(null)
    setErrors((now) => {
      if (!(field in now)) return now
      const next = { ...now }
      delete next[field]
      return next
    })
  }

  const resetForm = (): void => {
    emailAsk.current += 1 // an answer still on its way is for the old form
    setName('')
    setEmail('')
    setAutoName(null)
    setAutoEmail(null)
    setEmailNote(null)
    setPosition('')
    setRole('staff')
    setDepartment(null)
    setHubspot(null)
    setPicked(new Set(DEFAULT_FEATURES_BY_ROLE.staff))
    setDaysChoice('none')
    setOtherDays('')
    setWay('invite')
    setPassword('')
    setErrors({})
    setHadIt(null)
  }

  /** Their email from HubSpot. `force`: fill it even over one typed by hand. */
  const fillEmail = (ownerId: string, force: boolean): void => {
    if (!force && email.trim() !== '' && email !== autoEmail) return
    const ask = (emailAsk.current += 1)
    setEmailNote('reading')
    readEmail.mutate(ownerId, {
      onSuccess: (found) => {
        if (ask !== emailAsk.current) return
        if (found) {
          setEmail(found)
          setAutoEmail(found)
          setEmailNote('filled')
          clearError('email')
        } else {
          setEmailNote('none')
        }
      },
      onError: () => {
        if (ask === emailAsk.current) setEmailNote('failed')
      },
    })
  }

  /** Their name from HubSpot. `force`: fill it even over one typed by hand. */
  const fillName = (ownerName: string, force: boolean): void => {
    const next = ownerName.trim()
    if (next === '') return
    if (!force && name.trim() !== '' && name !== autoName) return
    setName(next)
    setAutoName(next)
    clearError('name')
  }

  const pickHubspot = (choice: HubSpotChoice): void => {
    const wasNone = hubspot?.kind === 'none'
    const isNone = choice.kind === 'none'
    setHubspot(choice)
    clearError('hubspot')
    // Into or out of "No HubSpot user", the ticks start again, as a role change does. A
    // department's ticks are the same either way, so a tick changed by hand stays.
    if (wasNone !== isNone && department === null) {
      setPicked(new Set(startingTicks(role, isNone, null)))
    }
    if (choice.kind === 'user' && fill) {
      fillName(choice.owner.name, false)
      fillEmail(choice.owner.id, false)
    } else {
      emailAsk.current += 1
      setEmailNote(null)
    }
  }

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setCreated(null)
      resetForm()
      add.reset()
      readEmail.reset()
    }
  }

  const submit = (): void => {
    const missing: Record<string, string> = {}
    if (name.trim() === '') missing.name = 'Give a name.'
    if (email.trim() === '') missing.email = 'Give an email.'
    if (hubspot === null) missing.hubspot = PICK_A_CHOICE
    const days = daysOf(daysChoice, otherDays)
    if (days === undefined) missing.days = DAYS_WRONG
    setErrors(missing)
    if (Object.keys(missing).length > 0 || hubspot === null) return
    const features =
      role === 'admin' ? [...ALL_FEATURES] : ALL_FEATURES.filter((feature) => picked.has(feature))
    const trimmedPosition = position.trim()
    add.mutate(
      {
        name: name.trim(),
        email: email.trim(),
        role,
        ...(department ? { department } : {}),
        ...(trimmedPosition ? { position: trimmedPosition } : {}),
        ...(hubspot.kind === 'none'
          ? { no_hubspot_user: true }
          : { hubspot_owner_id: hubspot.owner.id, no_hubspot_user: false }),
        features: contractFeatures(features),
        ...(typeof days === 'number' ? { days } : {}),
        ...(way === 'invite' ? { invite: true } : password !== '' ? { password } : {}),
      },
      {
        onSuccess: (person) => {
          if (person.invite_sent) {
            setCreated({ kind: 'invite', sent: person.invite_sent })
          } else {
            toast(`${person.name} can sign in now.`)
            setCreated({
              kind: 'password',
              made: {
                name: person.name,
                login: person.username ?? person.email,
                password: person.starting_password ?? '',
              },
            })
          }
          resetForm()
        },
        onError: (error) => {
          if (isApiProblem(error) && error.code === 'restore_instead') {
            // Their email or their username: said under the email box either way (the form has
            // no username box), and the person is found by the id the server names.
            setErrors({})
            setHadIt({
              personId: error.person_id,
              words: error.errors[0]?.message ?? error.detail ?? error.title,
            })
            onStale()
            return
          }
          if (isApiProblem(error) && error.code === 'hubspot_choice_missing') {
            setErrors({ hubspot: PICK_A_CHOICE })
            return
          }
          if (isApiProblem(error) && error.errors.length > 0) {
            const found: Record<string, string> = {}
            for (const item of error.errors) {
              const field = item.field.replace(/^body\./, '')
              found[HUBSPOT_FIELDS.has(field) ? 'hubspot' : field] = item.message
            }
            setErrors(found)
            return
          }
          toastProblem(error)
        },
      },
    )
  }

  const selectedFeatures =
    role === 'admin' ? [...ALL_FEATURES] : ALL_FEATURES.filter((feature) => picked.has(feature))
  const owner = hubspot?.kind === 'user' ? hubspot.owner : null
  // "Use HubSpot's name and email": shown while either was typed by hand, or the switch is off.
  const canFillBoth =
    owner !== null &&
    emailNote !== 'reading' &&
    (name !== owner.name.trim() || (email !== autoEmail && emailNote !== 'none'))

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button type="button" size="sm">
          <UserPlus aria-hidden="true" />
          Add a person
        </Button>
      </SheetTrigger>
      <SheetContent
        className="flex flex-col gap-4 overflow-y-auto pb-6"
        onCloseAutoFocus={(event) => {
          // After "Restore Jo instead", the page gives Jo's row the focus.
          if (restoredInstead.current) event.preventDefault()
          restoredInstead.current = false
        }}
      >
        <SheetHeader>
          <SheetTitle>Add a person</SheetTitle>
          <SheetDescription>
            Send an invite, and they set their own password. Or set one now and send it yourself.
          </SheetDescription>
        </SheetHeader>
        {created ? (
          <div className="px-4">
            {created.kind === 'invite' ? (
              <InviteSentBox
                sent={created.sent}
                onDone={() => {
                  handleOpenChange(false)
                }}
              />
            ) : (
              <MadePasswordBox
                made={created.made}
                onDone={() => {
                  handleOpenChange(false)
                }}
              />
            )}
          </div>
        ) : (
          <form
            className="grid gap-4 px-4"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <FillSwitch id={`${id}-fill`} on={fill} onChange={setFill} />
            <NewHubSpotUserField
              id={`${id}-hubspot`}
              name={name}
              value={hubspot}
              error={errors.hubspot}
              taken={taken}
              onPick={pickHubspot}
            />
            {owner && canFillBoth ? (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    fillName(owner.name, true)
                    fillEmail(owner.id, true)
                  }}
                >
                  {FILL_BOTH}
                </Button>
              </div>
            ) : null}
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                value={name}
                autoComplete="off"
                aria-invalid={errors.name ? true : undefined}
                onChange={(event) => {
                  setName(event.target.value)
                  clearError('name')
                }}
              />
              {errors.name ? <FieldError>{errors.name}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
              <Input
                id={`${id}-email`}
                type="email"
                value={email}
                autoComplete="off"
                aria-invalid={errors.email || hadIt ? true : undefined}
                aria-describedby={
                  [emailNote ? `${id}-email-note` : '', outside ? `${id}-email-outside` : '']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onChange={(event) => {
                  emailAsk.current += 1 // typing wins over an answer still on its way
                  setEmail(event.target.value)
                  setEmailNote(null)
                  clearError('email')
                }}
              />
              {emailNote ? (
                <FieldDescription
                  id={`${id}-email-note`}
                  role={emailNote === 'reading' ? 'status' : undefined}
                >
                  {EMAIL_NOTES[emailNote]}
                </FieldDescription>
              ) : null}
              {outside ? <OutsideWarning id={`${id}-email-outside`} /> : null}
              {errors.email ? <FieldError>{errors.email}</FieldError> : null}
              {hadIt ? <FieldError>{hadIt.words}</FieldError> : null}
              {offer ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-disabled={restoring || undefined}
                    onClick={() => {
                      if (restoring) return
                      setRestoring(true)
                      restoredInstead.current = true
                      deletes.restore(offer).then(
                        () => {
                          setRestoring(false)
                          handleOpenChange(false)
                        },
                        () => {
                          restoredInstead.current = false
                          setRestoring(false)
                        },
                      )
                    }}
                  >
                    {restoring ? RESTORING : restoreInstead(offer.name)}
                  </Button>
                </div>
              ) : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-position`}>Position (optional)</FieldLabel>
              <Input
                id={`${id}-position`}
                value={position}
                maxLength={80}
                placeholder="e.g. Sales Director"
                autoComplete="off"
                aria-invalid={errors.position ? true : undefined}
                onChange={(event) => {
                  setPosition(event.target.value)
                }}
              />
              {errors.position ? <FieldError>{errors.position}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
              <Select
                value={role}
                onValueChange={(value) => {
                  const nextRole = value as AssignableRole
                  setRole(nextRole)
                  setPicked(new Set(startingTicks(nextRole, hubspot?.kind === 'none', department)))
                }}
              >
                <SelectTrigger id={`${id}-role`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <DepartmentField
              id={`${id}-department`}
              role={role}
              value={department}
              onPick={(next) => {
                setDepartment(next)
                setPicked(new Set(startingTicks(role, hubspot?.kind === 'none', next)))
              }}
            />
            <NewDaysField
              id={`${id}-days`}
              choice={daysChoice}
              other={otherDays}
              error={errors.days}
              onChoice={(choice) => {
                setDaysChoice(choice)
                clearError('days')
              }}
              onOther={(value) => {
                setOtherDays(value)
                clearError('days')
              }}
            />
            <FeatureGroups
              idPrefix={id}
              role={role}
              selected={selectedFeatures}
              onToggle={(feature, checked) => {
                const changed = new Set(picked)
                if (checked) changed.add(feature)
                else changed.delete(feature)
                setPicked(changed)
              }}
            />
            {errors.features ? (
              <span className="text-ui text-destructive">{errors.features}</span>
            ) : null}
            <div className="flex flex-col gap-2">
              <span id={`${id}-way`} className="text-ui font-semibold">
                {HOW_THEY_GET_IN}
              </span>
              <OptionCards
                options={ADD_WAYS}
                value={way}
                aria-labelledby={`${id}-way`}
                onChange={(next) => {
                  setWay(next)
                  clearError('password')
                }}
              />
            </div>
            {way === 'password' ? (
              <Field>
                <FieldLabel htmlFor={`${id}-password`}>Password (optional)</FieldLabel>
                <PasswordInput
                  id={`${id}-password`}
                  value={password}
                  invalid={Boolean(errors.password)}
                  onChange={(value) => {
                    setPassword(value)
                    clearError('password')
                  }}
                />
                {errors.password ? <FieldError>{errors.password}</FieldError> : null}
              </Field>
            ) : null}
            <div>
              <Button type="submit" disabled={add.isPending}>
                <UserPlus aria-hidden="true" />
                {add.isPending
                  ? 'Adding.'
                  : way === 'invite'
                    ? 'Add and send the invite'
                    : 'Add the person'}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  )
}

export default function AdminPeopleTab() {
  const people = usePeople()
  const me = useMe()
  const deletes = useDeletes(people.data)
  const myId = me.data?.state === 'signed_in' ? me.data.user.id : null
  if (people.error) {
    return (
      <ErrorState
        error={people.error}
        context="The people couldn't be loaded."
        onRetry={() => void people.refetch()}
      />
    )
  }
  if (!people.data) {
    return <PendingCards label="Loading the people." cards={2} />
  }
  // PLAN-V37 choice 13: a deleted person is in Deleted, under the table, and only there.
  const live = people.data.filter((person) => !isDeleted(person))
  const deleted = people.data.filter(isDeleted)
  const taken = takenUsers(people.data)
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-section font-semibold">Everyone with an account</CardTitle>
          <CardDescription>
            Turn ticks on or off for each person, change their password or see it.
          </CardDescription>
          <CardAction>
            <AddPerson
              taken={taken}
              deleted={deleted}
              deletes={deletes}
              onStale={() => void people.refetch()}
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          {live.length === 0 ? (
            <p className="text-ui text-muted-foreground">
              Nobody has an account yet. Sign-in is off on this backend.
            </p>
          ) : (
            <PeopleTable people={live} myId={myId} taken={taken} deletes={deletes} />
          )}
          <DeletedPeople people={deleted} deletes={deletes} />
        </CardContent>
      </Card>
    </div>
  )
}
