/**
 * The booking card's body (PLAN-V35 T6-4, choices 42 and 44): who, when, where, the title and the
 * invite's text, as the server's draft checked them, with what is still missing in plain words.
 * It shows and changes; it books nothing. What books is around it (`booking-flow.tsx`).
 *
 * - **It is there at once** (PLAN-V41 T1-3): before the first check it shows what opened it, and
 *   each part keeps its place while the rest comes.
 * - **Who:** the guest from our copy of HubSpot, with their email (only the draft carries it, and
 *   it is never sent back). With nobody picked, the company's people to pick from. With no company
 *   yet, a search for one.
 * - **When:** a day, a time and a length. The server reads them in the person's own Outlook time
 *   zone, so this file does no time zone sums. Under them, in room of its own that is kept: what
 *   the server read, and whether my calendar is free then. Outlook is asked on its own, so that
 *   line comes when it comes (`clash.ts`), and a clash never stops the booking. The best three free
 *   times sit under it, one press each, and their room is kept too.
 * - **Where:** their office (the company's address, which can be changed), our office, online or
 *   somewhere else.
 * - **The invite's text** is the server's, read only: the title, where, and one fixed line.
 *   Private notes have no field.
 * - **A problem sits by its part:** "Jo Sample has no email in HubSpot" under Who, "That time has
 *   passed" under When. Each is the server's own sentence, and one the card says at its top (why
 *   it came back) isn't said twice.
 * - **While the next check is on its way** nothing locks. The last one stays on screen for what
 *   hasn't changed.
 */
import { CalendarClock, Check, ChevronsUpDown, TriangleAlert } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type {
  BookingDraft,
  BookingDraftIn,
  BookingDraftProblem,
  BookingGuest,
  FreeTimes,
  PlaceKind,
} from '@/api/hooks/bookings'
import { useOutlookConnection } from '@/api/hooks/calendar'
import { CompanySearch } from '@/apps/companies/company-search'
import { Segmented } from '@/components/motion/segmented'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { ConnectButton } from '../connect'
import { browserZone, safeZone, sameClock, wallTime, zoneWords } from '../time'
import { zoneNote } from '../words'
import { asksToConnect, partOf, sameWhen, sameWho } from './can-book'
import { clashNames, clashWords, type CalendarLook } from './clash'
import { clockOf, hubspotIdOf, isClock, isDay, type BookingFields } from './start'
import {
  ADDRESS,
  ADDRESS_HELP,
  ALSO_LOG,
  ALSO_LOG_HELP,
  CHANGE,
  CHANGE_COMPANY,
  CHANGE_PERSON,
  CHECKING,
  CHECKING_GUEST,
  CHECKING_INVITE,
  CLASH_NOTE,
  COMPANY,
  DAY,
  FREE_THEN,
  FREE_TIMES_FAILED,
  INVITE,
  INVITE_NOTE,
  LENGTH,
  LENGTHS,
  lengthWords,
  LOADING_FREE_TIMES,
  NO_COMPANY_YET,
  NO_EMAIL,
  NO_FREE_TIMES,
  NO_GUEST,
  NO_PEOPLE,
  NO_TITLE_ON_RECORD,
  NOT_CHECKED,
  NOT_LINKED,
  OTHER_PLACE,
  OUTSIDE_HOURS_NOTE,
  PICK_A_FREE_TIME,
  PICK_COMPANY,
  PICK_PERSON,
  PLACE_WORDS,
  THE_GUEST,
  TIME,
  TITLE,
  TITLE_HELP,
  WHEN,
  WHERE,
  WHICH_COMPANY,
  WHO,
} from './words'

/** 16px text on a touch screen, so an iPhone doesn't zoom in on focus. */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'

const PLACES: readonly PlaceKind[] = ['their_office', 'our_office', 'online', 'other']

function Problems({ problems }: { problems: readonly BookingDraftProblem[] }) {
  if (problems.length === 0) return null
  return (
    <ul data-slot="booking-problems" className="flex flex-col gap-1">
      {problems.map((problem) => (
        <li key={problem.code} className="flex items-start gap-2 text-ui text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{problem.words}</span>
        </li>
      ))}
    </ul>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-ui font-semibold text-foreground">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** One person the invite can go to: a name, a job title and their email, or that none is known. */
function GuestLines({ guest }: { guest: BookingGuest }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-semibold break-words text-foreground">{guest.name}</span>
      <span className="text-caption break-words text-muted-foreground">
        {guest.job_title?.trim() || NO_TITLE_ON_RECORD}
        {' · '}
        {guest.has_email && guest.email ? guest.email : NO_EMAIL}
      </span>
    </span>
  )
}

const LOOK_WORDS = { checking: CHECKING, free: FREE_THEN, unknown: NOT_CHECKED } as const

/** Whether my calendar is free then. Its line is there before its answer, so nothing moves. */
function CalendarLine({ look, zone }: { look: CalendarLook; zone: string }) {
  return (
    <p
      data-slot="booking-calendar"
      data-look={look.kind}
      className="grid min-h-5 grid-cols-[1rem_1fr] gap-x-2"
    >
      {look.kind === 'none' ? null : look.kind === 'clash' ? (
        <>
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 text-review-ink" />
          <span className="min-w-0 break-words text-review-ink">
            <span className="font-semibold">{clashWords(look.clashes, zone)}</span>{' '}
            {clashNames(look.clashes, zone)}. {CLASH_NOTE}
          </span>
        </>
      ) : (
        <>
          <span aria-hidden="true">
            {look.kind === 'free' ? (
              <Check className="mt-0.5 size-4 text-muted-foreground" />
            ) : null}
          </span>
          <span className="text-muted-foreground">{LOOK_WORDS[look.kind]}</span>
        </>
      )}
    </p>
  )
}

/** The guest's row. On a phone their title and email take two lines, so it keeps room for both. */
const GUEST_ROW =
  'flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 max-sm:min-h-18.5'

export interface BookingCardProps {
  /** The server's last draft, or undefined while the first one is on its way. */
  draft: BookingDraft | undefined
  /** What that draft was asked, and what the card would ask now. */
  asked: BookingDraftIn | null
  body: BookingDraftIn
  /** Whether my calendar is free at the time on the card. */
  calendar: CalendarLook
  /** Outlook must be connected again, as its own check said. */
  connect?: BookingDraftProblem | null
  /** What the card says at its top: its words aren't said again by their part. */
  said?: string | null
  fields: BookingFields
  onChange: (changes: Partial<BookingFields>) => void
  /** My free times, to pick from. Left out: none are offered. */
  freeTimes?: { data: FreeTimes | undefined; loading: boolean; failed: boolean }
  /** A move: the people stay as they are, and HubSpot's switch isn't offered. */
  moving?: boolean
}

export function BookingCard({
  draft,
  asked,
  body,
  calendar,
  connect = null,
  said = null,
  fields,
  onChange,
  freeTimes,
  moving = false,
}: BookingCardProps) {
  const dayId = useId()
  const timeId = useId()
  const lengthId = useId()
  const placeId = useId()
  const placeHelpId = useId()
  const titleId = useId()
  const titleHelpId = useId()
  const whereId = useId()
  const logId = useId()
  const logHelpId = useId()
  const logTitleId = useId()
  const [picking, setPicking] = useState(false)
  // A company that isn't in HubSpot was picked: said once, under the search.
  const [notLinked, setNotLinked] = useState<string | null>(null)

  // My Outlook's time zone: the draft's, or before it the frame's own read (no request from here).
  const known = useOutlookConnection(false).data?.time_zone
  const zoneName = draft?.time_zone ?? known
  const zone = safeZone(zoneName)
  // The last check still says when, who and what is wrong, for the parts that haven't changed.
  const whenHolds = asked !== null && sameWhen(asked, body)
  const whoHolds = asked !== null && sameWho(asked, body)
  // A free time that was pressed shows at once, before its check.
  const startsAt = fields.startsAt ?? draft?.starts_at ?? null
  const wall = startsAt !== null && zoneName ? wallTime(startsAt, zone) : null
  const day = isDay(fields.day) ? fields.day : (wall?.day ?? '')
  const time = isClock(fields.time) ? fields.time : wall ? clockOf(wall.minutes) : ''
  const minutes = fields.minutes ?? draft?.minutes ?? 60
  const lengths = LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b)
  const placeKind = fields.placeKind ?? draft?.place_kind ?? 'their_office'
  const place = fields.place ?? draft?.place ?? ''
  const title = fields.title ?? draft?.title ?? ''
  const log = fields.logToHubspot ?? draft?.log_to_hubspot ?? true

  const problems = (draft?.problems ?? []).filter((problem) => {
    const part = partOf(problem)
    return part === 'top' || (part === 'who' ? whoHolds : whenHolds)
  })
  // The draft says it too, once our own record of the connection has changed.
  if (connect !== null && !problems.some(asksToConnect)) problems.push(connect)
  const mustConnect = problems.some(asksToConnect)
  const toSay = problems.filter((problem) => !said?.includes(problem.words.trim()))
  const whoProblems = toSay.filter((problem) => partOf(problem) === 'who')
  const whenProblems = toSay.filter((problem) => partOf(problem) === 'when')
  const topProblems = toSay.filter((problem) => partOf(problem) === 'top')
  const guestMissing = problems.some((problem) => partOf(problem) === 'who')

  // What was just picked shows at once: the last check is about the one before it.
  const companyName = fields.companyName ?? draft?.company?.name ?? null
  const hasCompany = Boolean(fields.companyId ?? draft?.company)
  const guest = whoHolds ? (draft?.contact ?? null) : null
  const choices = whoHolds ? (draft?.contact_choices ?? []) : []
  /** Somebody is meant, and the check of who it is isn't here yet. */
  const guestNamed = !whoHolds && Boolean(fields.contactId ?? fields.who)
  const ownClock = startsAt === null || !zoneName || sameClock(zone, browserZone(), [startsAt])
  const slots = freeTimes?.data?.state === 'connected' ? freeTimes.data.slots : []
  const whenRead = draft?.when_label && whenHolds ? draft.when_label : null

  const setDay = (value: string): void => {
    onChange({ startsAt: null, day: value || null, time: time || fields.time })
  }
  const setTime = (value: string): void => {
    // The box's value goes up as it is, a zero-padded 24-hour `06:30`: the server reads that
    // form as the exact time on the clock, never as words ("6:30" said aloud is the evening).
    // A browser that adds seconds has them cut.
    onChange({ startsAt: null, day: day || fields.day, time: value.slice(0, 5) || null })
  }

  return (
    <div data-slot="booking-card" className="flex flex-col gap-5 text-ui">
      {topProblems.length > 0 || mustConnect ? (
        <div className="flex flex-col gap-3 rounded-lg border border-review bg-review-soft p-3">
          <Problems problems={topProblems} />
          {mustConnect ? (
            <div>
              <ConnectButton variant="outline" size="sm" />
            </div>
          ) : null}
        </div>
      ) : null}

      <Part title={WHO}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-muted-foreground">{COMPANY}</span>
          <span className="min-w-0 font-semibold break-words text-foreground">
            {companyName ?? NO_COMPANY_YET}
          </span>
          {moving ? null : (
            <Popover open={picking} onOpenChange={setPicking}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={hasCompany ? CHANGE_COMPANY : undefined}
                >
                  {hasCompany ? CHANGE : PICK_COMPANY}
                  <ChevronsUpDown aria-hidden="true" className="text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] gap-0 p-0">
                <CompanySearch
                  label={WHICH_COMPANY}
                  onPick={(match) => {
                    setPicking(false)
                    const id = hubspotIdOf(match.key)
                    if (id === null) {
                      setNotLinked(match.name)
                      return
                    }
                    setNotLinked(null)
                    onChange({ companyId: id, companyName: match.name, contactId: null, who: null })
                  }}
                />
              </PopoverContent>
            </Popover>
          )}
        </div>
        {notLinked ? (
          <p role="status" className="text-review-ink">
            {NOT_LINKED(notLinked)}
          </p>
        ) : null}
        {guest ? (
          <div className={GUEST_ROW}>
            <GuestLines guest={guest} />
            {moving ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={CHANGE_PERSON}
                onClick={() => {
                  onChange({ contactId: null, who: null })
                }}
              >
                {CHANGE}
              </Button>
            )}
          </div>
        ) : guestNamed ? (
          // The guest's own place, with what is known: their title and email come with the check.
          <div data-slot="guest-named" className={GUEST_ROW}>
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold break-words text-foreground">
                {fields.who ?? THE_GUEST}
              </span>
              <span className="text-caption text-muted-foreground">{CHECKING_GUEST}</span>
            </span>
            {/* Room for "Change", which comes with them. */}
            <span aria-hidden="true" className="h-8 touch:h-11" />
          </div>
        ) : choices.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-caption text-muted-foreground">{PICK_PERSON}</p>
            <ul aria-label={PICK_PERSON} className="flex flex-col rounded-lg border bg-card">
              {choices.map((choice) => (
                <li key={choice.id} className="border-b last:border-b-0">
                  <button
                    type="button"
                    className="flex w-full items-center px-3 py-2 text-left transition-colors hover:bg-muted touch:min-h-11"
                    onClick={() => {
                      onChange({ contactId: choice.id, who: null })
                    }}
                  >
                    <GuestLines guest={choice} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : draft && whoHolds && hasCompany && !moving ? (
          <p className="text-muted-foreground">{NO_PEOPLE}</p>
        ) : null}
        <Problems problems={whoProblems} />
        {!guest && !guestNamed && !guestMissing ? (
          <p data-slot="no-guest" className="text-muted-foreground">
            {NO_GUEST}
          </p>
        ) : null}
      </Part>

      <Part title={WHEN}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={dayId}>{DAY}</Label>
            <Input
              id={dayId}
              type="date"
              value={day}
              className={cn(TOUCH_TEXT, 'tabular-nums')}
              onChange={(event) => {
                setDay(event.target.value)
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={timeId}>{TIME}</Label>
            <Input
              id={timeId}
              type="time"
              step={300}
              value={time}
              className={cn(TOUCH_TEXT, 'tabular-nums')}
              onChange={(event) => {
                setTime(event.target.value)
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={lengthId}>{LENGTH}</Label>
            <Select
              value={String(minutes)}
              onValueChange={(value) => {
                onChange({ minutes: Number(value) })
              }}
            >
              <SelectTrigger id={lengthId} className="w-full">
                <SelectValue>{lengthWords(minutes)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {lengths.map((length) => (
                  <SelectItem key={length} value={String(length)}>
                    {lengthWords(length)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {/* Room for two lines, kept: what the server read, and my calendar. Or what is missing. */}
        <div
          role="status"
          aria-atomic="false"
          data-slot="booking-when"
          className="flex min-h-11 flex-col gap-1 max-sm:min-h-16"
        >
          {whenRead !== null ? (
            <p className="flex min-h-5 flex-wrap items-center gap-x-2 text-foreground tabular-nums">
              <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-semibold">{whenRead}</span>
              <span className="text-muted-foreground">{lengthWords(minutes)}</span>
              {draft?.outside_hours ? (
                <span className="text-muted-foreground">{OUTSIDE_HOURS_NOTE}</span>
              ) : null}
            </p>
          ) : whenProblems.length > 0 ? null : (
            <p className="min-h-5" />
          )}
          {whenProblems.length > 0 ? (
            <Problems problems={whenProblems} />
          ) : (
            <CalendarLine look={calendar} zone={zone} />
          )}
        </div>
        {ownClock || startsAt === null ? null : (
          <p className="text-caption text-muted-foreground">
            {zoneNote(zoneWords(zone, startsAt))}
          </p>
        )}
        {freeTimes && !mustConnect ? (
          <div data-slot="booking-free-times" className="flex flex-col gap-1.5">
            <p className="text-caption text-muted-foreground">{PICK_A_FREE_TIME}</p>
            {freeTimes.loading ? (
              <Pending label={LOADING_FREE_TIMES}>
                <div className="flex flex-wrap gap-2">
                  {['first', 'second', 'third'].map((slot) => (
                    <Skeleton key={slot} className="h-8 w-40 touch:h-11" />
                  ))}
                </div>
              </Pending>
            ) : freeTimes.failed ? (
              <p role="status" className="text-muted-foreground">
                {FREE_TIMES_FAILED}
              </p>
            ) : slots.length === 0 ? (
              <p className="text-muted-foreground">{freeTimes.data?.error ?? NO_FREE_TIMES}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {slots.map((slot) => (
                  <li key={slot.starts_at}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={
                        startsAt !== null &&
                        (fields.startsAt !== null || whenHolds) &&
                        Date.parse(startsAt) === Date.parse(slot.starts_at)
                      }
                      className="tabular-nums aria-pressed:border-primary aria-pressed:bg-selected touch:h-11"
                      onClick={() => {
                        onChange({ startsAt: slot.starts_at, day: null, time: null })
                      }}
                    >
                      {slot.label}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </Part>

      <section aria-labelledby={whereId} className="flex flex-col gap-2">
        <h3 id={whereId} className="text-ui font-semibold text-foreground">
          {WHERE}
        </h3>
        <Segmented
          aria-labelledby={whereId}
          // Four places in a row are wider than a phone's card, and the last was off its edge.
          // Under 640px they sit two by two, each a full 44px, with nothing to swipe to.
          scroll={false}
          className="max-sm:grid max-sm:w-full max-sm:grid-cols-2"
          options={PLACES.map((kind) => ({
            value: kind,
            label: PLACE_WORDS[kind],
          }))}
          value={placeKind}
          onChange={(kind) => {
            // Another kind of place starts from its own words: an office's address isn't a link.
            onChange({ placeKind: kind, place: null })
          }}
        />
        {placeKind === 'their_office' || placeKind === 'other' ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={placeId}>{placeKind === 'other' ? OTHER_PLACE : ADDRESS}</Label>
            <Input
              id={placeId}
              value={place}
              maxLength={500}
              autoComplete="off"
              aria-describedby={placeKind === 'their_office' ? placeHelpId : undefined}
              className={TOUCH_TEXT}
              onChange={(event) => {
                onChange({ place: event.target.value })
              }}
            />
            {placeKind === 'their_office' ? (
              <p id={placeHelpId} className="text-caption text-muted-foreground">
                {ADDRESS_HELP}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={titleId}>{TITLE}</Label>
        <Input
          id={titleId}
          value={title}
          maxLength={300}
          autoComplete="off"
          aria-describedby={titleHelpId}
          className={TOUCH_TEXT}
          onChange={(event) => {
            onChange({ title: event.target.value })
          }}
        />
        <p id={titleHelpId} className="text-caption text-muted-foreground">
          {TITLE_HELP}
        </p>
      </div>

      {draft === undefined || draft.invite_text ? (
        <Part title={INVITE}>
          <p
            data-slot="booking-invite"
            // On a phone it takes two lines, kept from the first: nothing under it moves.
            className="rounded-lg border bg-muted/40 px-3 py-2 break-words whitespace-pre-line text-foreground max-sm:min-h-14.5"
          >
            {draft?.invite_text ?? <span className="text-muted-foreground">{CHECKING_INVITE}</span>}
          </p>
          <p className="text-caption text-muted-foreground">{INVITE_NOTE}</p>
        </Part>
      ) : null}

      {moving ? null : (
        // The whole row is the switch's label, so a fingertip has the row to land on (as Edit
        // person's "Fill from HubSpot" row does).
        <label htmlFor={logId} className="flex items-center justify-between gap-4 touch:min-h-11">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span id={logTitleId} className="text-caption leading-snug text-foreground">
              {ALSO_LOG}
            </span>
            <span id={logHelpId} className="text-caption text-muted-foreground">
              {ALSO_LOG_HELP}
            </span>
          </span>
          <Switch
            id={logId}
            checked={log}
            aria-labelledby={logTitleId}
            aria-describedby={logHelpId}
            onCheckedChange={(checked) => {
              onChange({ logToHubspot: checked })
            }}
          />
        </label>
      )}
    </div>
  )
}
