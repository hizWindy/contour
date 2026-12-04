/**
 * One deal on the Deals list, in two lines (PLAN-V31 choices 33 and 34). It takes the place of the
 * 7 or 8 columns that read like a spreadsheet.
 *
 * - **Line 1:** the deal, its company and "Created 3 days ago"; then its rating mark, its top
 *   flag's words and "Last contact 3 months ago".
 * - **Line 2:** its stage and days in stage, its amount and its close date in words; then the
 *   next-step button (T5-4) and, in the Everyone view, the owner's initials.
 * - **Dates in words,** each with the exact date on hover: "Overdue 19 days" is a Terracotta
 *   badge and "Closes in 8 days" plain words. Days in stage are an Ochre badge once the
 *   `stuck_in_stage` check flags the deal (45 days, TBC with Levi), with the day it entered its
 *   stage on hover. A badge is an icon and words, never colour alone.
 * - **Each half of a line sits beside the other from 768px, and stacks under it on a phone**
 *   (T5-5), so the words wrap rather than squeeze. On a wide laptop (1280px and up) the rating
 *   marks line up, one under the other.
 * - **Flat:** rows are split by 1px lines, and the active row (J and K, or a click) has the
 *   selected rows' tint and Navy edge, as the tables' rows do.
 *
 * The deal's name is a link to its page, carrying the list it sits in. A click anywhere else on
 * the row opens it too, but a click on a link or a button inside does only its own thing.
 */
import { CalendarX2, Hourglass } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import type { DealRow } from '@/api/types'
import { initialsOf } from '@/apps/companies/source-words'
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { RatingMark } from './rating'
import { closeWords, createdWords, daysInStage, lastContactWords } from './words'

/**
 * Words for a date, with the exact date in a tooltip on hover. Nothing to point at without a
 * date: the words say so.
 */
function DayWords({
  date,
  hint,
  className,
  children,
}: {
  date: string | null | undefined
  /** The tooltip: "Created 27 Nov 2026". */
  hint: string
  className?: string
  children: ReactNode
}) {
  if (!date) return <span className={className}>{children}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={date} className={className}>
          {children}
        </time>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

/** Days in its stage: plain words, or an Ochre badge once the deal is stuck (`stuck_in_stage`). */
function StageDays({ row }: { row: DealRow }) {
  const words = daysInStage(row.days_in_stage)
  const stuck = (row.flag_ids ?? []).includes('stuck_in_stage')
  const since = row.stage_entered ?? null
  const hint = since ? `In this stage since ${formatDate(since)}` : words
  return (
    <DayWords date={since} hint={hint} className="shrink-0">
      {stuck ? (
        <Badge variant="review" data-stuck="true">
          <Hourglass aria-hidden="true" />
          {words}
        </Badge>
      ) : (
        <span className="text-caption text-muted-foreground">{words}</span>
      )}
    </DayWords>
  )
}

/** The close date in words: "Overdue 19 days" in a Terracotta badge, else plain words. */
function CloseDate({ row, today }: { row: DealRow; today: string }) {
  const close = closeWords(row.close_date, today)
  const hint = row.close_date ? `Close date ${formatDate(row.close_date)}` : close.words
  return (
    <DayWords date={row.close_date} hint={hint} className="shrink-0">
      {close.overdue ? (
        <Badge variant="destructive" data-overdue="true">
          <CalendarX2 aria-hidden="true" />
          {close.words}
        </Badge>
      ) : (
        <span className={cn('text-caption', !row.close_date && 'text-muted-foreground')}>
          {close.words}
        </span>
      )}
    </DayWords>
  )
}

/**
 * The owner's initials in a small square (no pill), for the Everyone view: the name on hover,
 * and in words for a screen reader.
 */
function OwnerInitials({ name }: { name: string | null }) {
  if (!name) return <span className="text-caption text-muted-foreground">No owner</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-slot="owner-initials"
          className="flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-caption font-semibold text-foreground"
        >
          <span aria-hidden="true">{initialsOf(name)}</span>
          <span className="sr-only">Owner: {name}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}

export interface DealRowViewProps {
  row: DealRow
  /** The day the server checked the deals (`checked_on`): the dates count from it. */
  today: string
  /** The deal's own page, carrying the list. */
  href: string
  active: boolean
  /** The list is everyone's: each row says whose it is. */
  everyone: boolean
  /** The next-step button (T5-4), on line 2. */
  action?: ReactNode
  onOpen: (dealId: string) => void
}

export function DealRowView({
  row,
  today,
  href,
  active,
  everyone,
  action,
  onOpen,
}: DealRowViewProps) {
  const open = (event: MouseEvent<HTMLLIElement>): void => {
    // A link or a button inside the row does its own thing.
    if ((event.target as Element).closest('a, button')) return
    onOpen(row.deal_id)
  }
  return (
    // A click on the row is the mouse's way in; the keyboard has the deal's link, and J, K and
    // Enter (`list.tsx`).
    <li
      data-row-id={row.deal_id}
      data-state={active ? 'selected' : undefined}
      aria-current={active || undefined}
      onClick={open}
      className={cn(
        'flex cursor-pointer flex-col gap-1.5 px-4 py-3 text-ui transition-colors hover:bg-muted/60',
        'data-[state=selected]:bg-selected data-[state=selected]:text-selected-foreground data-[state=selected]:shadow-[inset_3px_0_0_var(--primary)]',
      )}
    >
      <div data-line="1" className="flex flex-col gap-1 md:flex-row md:items-center md:gap-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 md:flex-nowrap">
          <Link
            to={href}
            title={row.name}
            className="min-w-0 truncate rounded-sm font-semibold underline-offset-4 hover:underline"
          >
            {row.name}
          </Link>
          <span title={row.company_name} className="min-w-0 truncate text-muted-foreground">
            {row.company_name}
          </span>
          <DayWords
            date={row.created_in_hubspot}
            hint={row.created_in_hubspot ? `Created ${formatDate(row.created_in_hubspot)}` : ''}
            className="shrink-0 text-caption text-muted-foreground"
          >
            {createdWords(row.created_in_hubspot, today)}
          </DayWords>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:flex-nowrap xl:w-md xl:shrink-0">
          <RatingMark rating={row.rating} />
          {row.top_flag ? (
            <span title={row.top_flag.words} className="min-w-0 truncate">
              {row.top_flag.words}
            </span>
          ) : null}
          <DayWords
            date={row.last_contact}
            hint={row.last_contact ? `Last contact ${formatDate(row.last_contact)}` : ''}
            className="shrink-0 text-caption text-muted-foreground md:ml-auto"
          >
            {lastContactWords(row.last_contact, today)}
          </DayWords>
        </div>
      </div>
      <div data-line="2" className="flex flex-col gap-2 md:flex-row md:items-center md:gap-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span title={row.stage ?? undefined} className="min-w-0 truncate">
            {row.stage ?? 'Stage not known'}
          </span>
          <StageDays row={row} />
          {row.amount_aud === null ? (
            <span className="shrink-0 text-caption text-muted-foreground">No amount</span>
          ) : (
            <Money value={row.amount_aud} currency="AUD" decimals={0} className="shrink-0" />
          )}
          <CloseDate row={row} today={today} />
        </div>
        {action || everyone ? (
          <div className="flex shrink-0 items-center gap-2 md:justify-end">
            {action}
            {everyone ? <OwnerInitials name={row.owner} /> : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}
