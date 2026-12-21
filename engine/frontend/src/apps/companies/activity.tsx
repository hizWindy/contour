/**
 * A company's Activity on its record (PLAN-V40 T4-2, choice 21): its meetings and calls in one
 * place, in place of the Meetings and Call history parts. It answers "what happened last?".
 *
 * - **One list of what happened:** past meetings and calls together, newest first. The first 5
 *   show, then "Show all" (and "Show less" to fold it again, on the same button).
 * - **A row** has the date, the kind (with its icon), who, and how it went. A call's note is a
 *   quote, so it is in the serif, 2 lines with "More". A meeting has its title, its status
 *   (PLAN-V17 T3-11: whether its notes are logged, or where its pre-read stands) and its link: to
 *   its pre-read when it has one, else to Meetings, found by the company's name. Meetings lists
 *   the next 7 days and the last 30, so a meeting from outside those days has no link there: the
 *   list it opened wouldn't hold it (PLAN-V40 T4-5; the server says which, `in_meetings`).
 * - **"Coming up"** sits above the list, only while a meeting is booked: soonest first, each with
 *   its time, and "Booked here" when it was booked in Contour's Calendar (PLAN-V35 T6-9).
 * - **An honest end** (PLAN-V40 T4-5): the record carries the newest 20 calls and the last 20
 *   meetings. When the company has more, the list stops where it would start to skip rows
 *   (`activity-rows.ts`), "Show all" counts only the rows it will show, and one quiet line under
 *   the full list says the older ones are in HubSpot, with the company's link there for someone
 *   with a HubSpot user.
 *
 * The rows are flat, split by 1px lines inside one box (DESIGN.md "Group with space before
 * boxes"). Calls wait for HubSpot access to contacts and calls (PLAN-V10 C1): until then the part
 * says so under any meetings. The rules are in `activity-rows.ts`.
 */
import { CalendarCheck, Hourglass, PhoneCall, type LucideIcon } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { CompanyCall, MeetingItem } from '@/api/types'
import { BOOKED_HERE } from '@/apps/calendar/words'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { formatNumber, formatShortDate } from '@/lib/format'
import { activityOf, ROWS_SHOWN, shownRows, type ActivityEntry } from './activity-rows'
import { CallNote } from './call-note'
import { meetingsHref, preReadHref } from './meetings/params'
import { StatusLine } from './meetings/row-parts'
import { rowKey, rowStatus } from './meetings/rows'
import {
  CHECK_AND_SEND,
  COMING_UP,
  companyMeetingsQuery,
  meetingDay,
  OPEN_MEETINGS,
  OPEN_PRE_READ,
  PAST,
  whereWords,
} from './meetings/words'
import {
  CALL,
  MEETING,
  NO_ACTIVITY,
  OLDER_IN_HUBSPOT,
  OPEN_COMPANY_IN_HUBSPOT,
  SHOW_ALL,
  SHOW_LESS,
  WAITING_FOR_PEOPLE,
} from './words'

/** One box for a list's rows, split by 1px lines: the record's lists all use it. */
export const ROW_LIST = 'flex flex-col divide-y overflow-hidden rounded-lg border bg-card text-ui'

/** "Show all" under a list that holds more than it shows; "Show less" folds it again. */
export function ShowAll({
  open,
  onChange,
  controls,
  what,
}: {
  open: boolean
  onChange: (open: boolean) => void
  /** The list's id. */
  controls: string
  /** What all of them are, for a screen reader: "12 calls and meetings". */
  what: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="self-start"
      aria-expanded={open}
      aria-controls={controls}
      onClick={() => {
        onChange(!open)
      }}
    >
      {open ? SHOW_LESS : SHOW_ALL}
      {open ? null : <span className="sr-only"> {what}</span>}
    </Button>
  )
}

function Row({
  kind,
  icon: Icon,
  when,
  facts,
  aside,
  children,
}: {
  kind: ActivityEntry['kind']
  icon: LucideIcon
  when: string
  facts: readonly (string | null | undefined)[]
  /** The row's status and its link, on the right. */
  aside?: ReactNode
  children?: ReactNode
}) {
  return (
    <li data-slot="activity-row" data-kind={kind} className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="flex min-w-0 items-start gap-2">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="font-semibold tabular-nums">{when}</span>
            <span className="text-muted-foreground">
              {facts
                .filter(Boolean)
                .map((fact) => ` · ${fact ?? ''}`)
                .join('')}
            </span>
          </span>
        </p>
        {aside ? (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 pl-6">{aside}</div>
        ) : null}
      </div>
      {children ? <div className="min-w-0 pl-6">{children}</div> : null}
    </li>
  )
}

/** "Meeting, Teams", "Meeting, in person" or "Meeting" when the place isn't known. */
function meetingKind(item: MeetingItem): string {
  const where = whereWords(item.meeting)
  if (!where) return MEETING
  return `${MEETING}, ${where === 'In person' ? 'in person' : where}`
}

function MeetingRow({
  item,
  past,
  companyName,
  today,
}: {
  item: MeetingItem
  past: boolean
  companyName: string
  today: string
}) {
  const { meeting } = item
  const status = rowStatus(item, past)
  // What happened needs its day; what is booked needs its time too.
  const when = past
    ? formatShortDate(meeting.starts_at, today)
    : meetingDay(meeting.starts_at, today)
  const title = meeting.title.trim()
  // Its pre-read's own page, else Meetings' list, but only when that list holds this meeting.
  const href = item.form
    ? preReadHref(item.form.id)
    : item.in_meetings === false
      ? null
      : meetingsHref({ when: past ? 'past' : 'upcoming', q: companyMeetingsQuery(companyName) })
  // A past meeting's draft opens as any pre-read does: Check and send is for one still to come.
  const label = item.form
    ? status === 'draft' && !past
      ? CHECK_AND_SEND
      : OPEN_PRE_READ
    : OPEN_MEETINGS
  return (
    <Row
      kind="meeting"
      icon={CalendarCheck}
      when={when}
      facts={[
        meetingKind(item),
        item.owner_name?.trim() || null,
        item.booked_here ? BOOKED_HERE : null,
      ]}
      aside={
        <>
          <StatusLine status={status} />
          {href ? (
            <Button asChild variant="outline" size="sm">
              <Link to={href}>
                {label}
                <span className="sr-only">{`: ${title || companyName}, ${when}`}</span>
              </Link>
            </Button>
          ) : null}
        </>
      }
    >
      {title ? <p className="[overflow-wrap:anywhere]">{title}</p> : null}
    </Row>
  )
}

function CallRow({ call, today }: { call: CompanyCall; today: string }) {
  const when = call.called_at ? formatShortDate(call.called_at, today) : 'Date not known'
  return (
    <Row
      kind="call"
      icon={PhoneCall}
      when={when}
      facts={[
        CALL,
        call.person,
        call.owner ? `by ${call.owner}` : null,
        call.outcome,
        call.minutes === null ? null : `${formatNumber(call.minutes)} min`,
      ]}
    >
      {call.note ? (
        <CallNote text={call.note} lines={2} about={`of the call note from ${when}`} />
      ) : null}
    </Row>
  )
}

export interface CompanyActivityProps {
  meetings: readonly MeetingItem[]
  calls: readonly CompanyCall[]
  companyName: string
  today: string
  /** Calls aren't read from HubSpot yet (PLAN-V10 C1). */
  waiting: boolean
  /** The part's own heading ("Activity"): the list's name when "Coming up" isn't above it. */
  labelledBy: string
  /** The company has more calls than the newest ones here (the record's `calls_more`). */
  callsMore?: boolean
  /** It has older meetings than the last ones here (the record's `meetings_more`). */
  meetingsMore?: boolean
  /** The company in HubSpot, where the older ones are. */
  hubspotUrl?: string | null
}

export function CompanyActivity({
  meetings,
  calls,
  companyName,
  today,
  waiting,
  labelledBy,
  callsMore = false,
  meetingsMore = false,
  hubspotUrl = null,
}: CompanyActivityProps) {
  const [all, setAll] = useState(false)
  const comingId = useId()
  const pastId = useId()
  const listId = useId()
  // No HubSpot user, no HubSpot login: no link to open (PLAN-V23 T3-4).
  const opens = useOpensHubSpot()
  const { upcoming, past, older } = activityOf(meetings, waiting ? [] : calls, {
    callsMore: callsMore && !waiting,
    meetingsMore,
  })
  const rows = shownRows(past, all)
  if (upcoming.length === 0 && past.length === 0) {
    return (
      <p className="flex items-start gap-2 text-ui text-muted-foreground">
        {waiting ? <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : null}
        <span>{waiting ? WAITING_FOR_PEOPLE : NO_ACTIVITY}</span>
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {upcoming.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h4 id={comingId} className="text-caption text-muted-foreground">
            {COMING_UP}
          </h4>
          <ul aria-labelledby={comingId} className={ROW_LIST}>
            {upcoming.map((item) => (
              <MeetingRow
                key={rowKey(item)}
                item={item}
                past={false}
                companyName={companyName}
                today={today}
              />
            ))}
          </ul>
        </div>
      ) : null}
      {past.length > 0 ? (
        <div className="flex flex-col gap-2">
          {/* Only to tell it from "Coming up": alone, the part's own heading names the list. */}
          {upcoming.length > 0 ? (
            <h4 id={pastId} className="text-caption text-muted-foreground">
              {PAST}
            </h4>
          ) : null}
          <ul
            id={listId}
            data-slot="activity-list"
            aria-labelledby={upcoming.length > 0 ? pastId : labelledBy}
            className={ROW_LIST}
          >
            {rows.map((entry) =>
              entry.kind === 'meeting' ? (
                <MeetingRow
                  key={entry.key}
                  item={entry.item}
                  past
                  companyName={companyName}
                  today={today}
                />
              ) : (
                <CallRow key={entry.key} call={entry.call} today={today} />
              ),
            )}
          </ul>
          {/* Under the whole list only: folded, its end isn't on screen yet. */}
          {older && rows.length === past.length ? (
            <p
              data-slot="activity-older"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui text-muted-foreground"
            >
              <span>{OLDER_IN_HUBSPOT}</span>
              {hubspotUrl && opens ? (
                <SourceLink href={hubspotUrl} label={OPEN_COMPANY_IN_HUBSPOT} wrap />
              ) : null}
            </p>
          ) : null}
          {past.length > ROWS_SHOWN ? (
            <ShowAll
              open={all}
              onChange={setAll}
              controls={listId}
              what={`${formatNumber(past.length)} calls and meetings`}
            />
          ) : null}
        </div>
      ) : null}
      {waiting ? (
        <p className="flex items-start gap-2 text-ui text-muted-foreground">
          <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{WAITING_FOR_PEOPLE}</span>
        </p>
      ) : null}
    </div>
  )
}
