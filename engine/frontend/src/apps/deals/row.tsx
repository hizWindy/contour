/**
 * One deal on the Deals list, in two lines (PLAN-V31 choices 33 and 34). It takes the place of the
 * 7 or 8 columns that read like a spreadsheet.
 *
 * - **Line 1:** the deal, its company and "Created 3 days ago"; then its rating mark, its top
 *   flag's words and "Last contact 3 months ago".
 * - **Line 2** (PLAN-V32 T1-4, choice 10, TBC at the look): the stage with its days ("Proposal
 *   for 52 days"), the amount, the close date in words, the next-step button (T5-4) and, in the
 *   Everyone view, the owner's name ("Priya N.").
 * - **Line 2's parts line up from row to row, like columns,** on a laptop (1280px and up), under
 *   one quiet header row that names them (`ColumnHeads`, drawn by the list). Each row's parts sit
 *   on the same grid, so they line up without a table.
 * - **Dates in words,** each with the exact date on hover: "Overdue 19 days" is a Terracotta
 *   badge and "Closes in 8 days" plain words. The stage and its days are an Ochre badge once the
 *   `stuck_in_stage` check flags the deal (45 days, TBC with Levi), with the day it entered its
 *   stage on hover. A badge is an icon and words that say what it means, never colour alone.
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
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { RatingMark } from './rating'
import {
  closeWords,
  createdWords,
  lastContactWords,
  LINE_TWO_HEADS,
  NO_OWNER,
  shortName,
  stageWords,
} from './words'

/**
 * Line 2's grid on a laptop (1280px and up): the stage takes what is left, and the amount, the
 * close date, the next step and the owner have set widths, so every row's parts line up under the
 * header row. Under 1280px the parts wrap as words do.
 */
const COLUMNS = {
  mine: 'xl:grid xl:grid-cols-[minmax(0,1fr)_7rem_10rem_11rem] xl:items-center xl:gap-x-4',
  everyone: 'xl:grid xl:grid-cols-[minmax(0,1fr)_7rem_10rem_11rem_8rem] xl:items-center xl:gap-x-4',
}

/** Each part's column on that grid, so a row with no next step keeps the owner in its place. */
const COLUMN = {
  stage: 'xl:col-start-1',
  amount: 'xl:col-start-2',
  close: 'xl:col-start-3',
  step: 'xl:col-start-4',
  owner: 'xl:col-start-5',
}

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

/**
 * The stage and its days, in one part: "Proposal for 52 days". An Ochre badge once the deal is
 * stuck (`stuck_in_stage`), else plain words. The day it entered the stage shows on hover.
 */
function StagePart({ row }: { row: DealRow }) {
  const words = stageWords(row.stage, row.days_in_stage)
  const stuck = (row.flag_ids ?? []).includes('stuck_in_stage')
  const since = row.stage_entered ?? null
  const hint = since ? `In this stage since ${formatDate(since)}` : words
  return (
    <DayWords date={since} hint={hint} className={cn('flex min-w-0 max-w-full', COLUMN.stage)}>
      {stuck ? (
        <Badge variant="review" data-stuck="true" className="max-w-full">
          <Hourglass aria-hidden="true" />
          <span className="truncate">{words}</span>
        </Badge>
      ) : (
        // Its own hint only without the date's: two hints on one hover would cover each other.
        <span
          title={since ? undefined : words}
          className={cn('truncate', !row.stage && 'text-muted-foreground')}
        >
          {words}
        </span>
      )}
    </DayWords>
  )
}

/** The close date in words: "Overdue 19 days" in a Terracotta badge, else plain words. */
function CloseDate({ row, today }: { row: DealRow; today: string }) {
  const close = closeWords(row.close_date, today)
  const hint = row.close_date ? `Close date ${formatDate(row.close_date)}` : close.words
  return (
    <DayWords date={row.close_date} hint={hint} className={cn('shrink-0', COLUMN.close)}>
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
 * The owner's name, short, for the Everyone view: "Priya N.", with the full name on hover and for
 * a screen reader ("Owner: Priya Nair").
 */
function OwnerName({ name }: { name: string | null }) {
  const full = name?.trim()
  if (!full) {
    return (
      <span className={cn('text-caption text-muted-foreground', COLUMN.owner)}>{NO_OWNER}</span>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span data-slot="owner-name" className={cn('min-w-0 truncate', COLUMN.owner)}>
          <span aria-hidden="true">{shortName(full)}</span>
          <span className="sr-only">Owner: {full}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The quiet header row over line 2's parts, on a laptop: "Stage", "Amount", "Close date", "Next
 * step" and, in the Everyone view, "Owner", each over its column. It is for the eye: each part
 * already says what it is to a screen reader.
 */
export function ColumnHeads({ everyone }: { everyone: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-slot="column-heads"
      className={cn(
        'hidden border-b px-4 py-2 text-caption text-muted-foreground',
        COLUMNS[everyone ? 'everyone' : 'mine'],
      )}
    >
      <span className={COLUMN.stage}>{LINE_TWO_HEADS.stage}</span>
      <span className={COLUMN.amount}>{LINE_TWO_HEADS.amount}</span>
      <span className={COLUMN.close}>{LINE_TWO_HEADS.close}</span>
      <span className={COLUMN.step}>{LINE_TWO_HEADS.step}</span>
      {everyone ? <span className={COLUMN.owner}>{LINE_TWO_HEADS.owner}</span> : null}
    </div>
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
      <div
        data-line="2"
        className={cn(
          'flex flex-col gap-2 md:flex-row md:items-center md:gap-6',
          COLUMNS[everyone ? 'everyone' : 'mine'],
        )}
      >
        {/* From 1280px each half gives its parts to line 2's grid (`contents`). */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 xl:contents">
          <StagePart row={row} />
          {row.amount_aud === null ? (
            <span className={cn('shrink-0 text-caption text-muted-foreground', COLUMN.amount)}>
              No amount
            </span>
          ) : (
            <Money
              value={row.amount_aud}
              currency="AUD"
              decimals={0}
              className={cn('shrink-0', COLUMN.amount)}
            />
          )}
          <CloseDate row={row} today={today} />
        </div>
        {action || everyone ? (
          <div className="flex min-w-0 shrink-0 items-center gap-3 md:justify-end xl:contents">
            {action ? <div className={cn('flex min-w-0', COLUMN.step)}>{action}</div> : null}
            {everyone ? <OwnerName name={row.owner} /> : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}
