/**
 * One deal on the Deals list. It is a table row on a wide box and a card on a narrow one (7 Dec
 * 2026, Al-khair: the two-line rows didn't line up with their header row and were hard to read).
 * The list's box decides which, not the screen (`deals-table`, a container query in
 * `styles/index.css`), so it follows the side menu too.
 *
 * - **A table row** (the box is 960px or wider, 1088px in the Everyone view): every column has a
 *   head that says what is in it, and holds one fact on top and its detail under it. Deal: the
 *   name, then the company and "Created 3 days ago". Status: the rating mark, both scores under it
 *   ("Admin 70 · Engagement 35", PLAN-V40 choice 19), then its top flag.
 *   Stage: its name, then "52 days in stage". Amount, right-aligned. Timing: the close date, then
 *   "Last contact 3 months ago". Next step: one button (PLAN-V31 T5-4). Owner, in the Everyone view.
 * - **A card** (a phone, a tablet, a narrow window): the name and the rating mark on top, with both
 *   scores under the mark (they break onto two lines when the card is narrow), the
 *   company and the top flag under them, then the other facts in a grid, each with its column's
 *   name as a label (2 across, 4 from a 512px box), then the next step. Nothing is hidden and
 *   nothing scrolls sideways: long words wrap.
 * - **Dates in words,** each with the exact date on hover: "Overdue 19 days" is a Terracotta badge
 *   and "Closes in 8 days" plain words. The days in a stage are an Ochre badge once the
 *   `stuck_in_stage` check flags the deal (45 days, TBC with Levi), with the day it entered the
 *   stage on hover. A badge is an icon and words that say what it means, never colour alone.
 * - **Flat:** rows are split by 1px lines, and the active row (J and K, or a click) has the selected
 *   rows' tint and Navy edge, as the tables' rows do.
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
  COLUMN_HEADS,
  createdWords,
  inStageWords,
  lastContactWords,
  NO_OWNER,
  rowScoreWords,
  shortName,
} from './words'

/**
 * The table's columns: the deal, its status and its stage share what is left, and the amount, the
 * timing, the next step and the owner have set widths, so every row lines up under the heads.
 */
const COLUMNS = {
  mine: 'deals-table:grid-cols-[minmax(0,1.5fr)_minmax(7.5rem,1fr)_minmax(9rem,1fr)_6.5rem_9.5rem_10.5rem]',
  everyone:
    'deals-table:grid-cols-[minmax(0,1.5fr)_minmax(7.5rem,1fr)_minmax(9rem,1fr)_6.5rem_9.5rem_10.5rem_6.5rem]',
}

/** The heads and each row are one grid on a wide box. */
const TABLE = 'deals-table:grid deals-table:items-center deals-table:gap-x-4 deals-table:gap-y-0'

/** Each column's place, in one row, so a row with no next step keeps the owner in its place. */
const COLUMN = {
  deal: 'deals-table:col-start-1 deals-table:row-start-1',
  status: 'deals-table:col-start-2 deals-table:row-start-1',
  stage: 'deals-table:col-start-3 deals-table:row-start-1',
  amount: 'deals-table:col-start-4 deals-table:row-start-1',
  timing: 'deals-table:col-start-5 deals-table:row-start-1',
  step: 'deals-table:col-start-6 deals-table:row-start-1',
  owner: 'deals-table:col-start-7 deals-table:row-start-1',
}

/** Words that wrap on a card, and take at most two lines in the table, cut with "...". */
const FIT = 'min-w-0 break-words deals-table:line-clamp-2'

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
 * One fact of the deal: on a card, its column's name over it as a label; in the table, the head
 * names it, and the label stays for a screen reader.
 */
function Fact({
  label,
  className,
  children,
}: {
  label: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-0.5', className)}>
      <span className="text-caption text-muted-foreground deals-table:sr-only">{label}</span>
      {children}
    </div>
  )
}

/**
 * The stage, then how long the deal has sat in it: "52 days in stage". An Ochre badge once the
 * deal is stuck (`stuck_in_stage`), else quiet words. The day it entered the stage shows on hover.
 */
function StageFact({ row }: { row: DealRow }) {
  const name = row.stage?.trim()
  const days = inStageWords(row.days_in_stage)
  const stuck = (row.flag_ids ?? []).includes('stuck_in_stage')
  const since = row.stage_entered ?? null
  return (
    <Fact label={COLUMN_HEADS.stage} className={COLUMN.stage}>
      <span title={name} className={cn(FIT, 'max-w-full', !name && 'text-muted-foreground')}>
        {name ?? 'Stage not known'}
      </span>
      {days ? (
        <DayWords
          date={since}
          hint={since ? `In this stage since ${formatDate(since)}` : days}
          className="flex min-w-0 max-w-full"
        >
          {stuck ? (
            <Badge variant="review" data-stuck="true" className="max-w-full">
              <Hourglass aria-hidden="true" />
              <span className="truncate">{days}</span>
            </Badge>
          ) : (
            <span className="truncate text-caption text-muted-foreground">{days}</span>
          )}
        </DayWords>
      ) : null}
    </Fact>
  )
}

/**
 * When: the close date in words ("Overdue 19 days" in a Terracotta badge, else plain words), then
 * the last contact.
 */
function TimingFact({ row, today }: { row: DealRow; today: string }) {
  const close = closeWords(row.close_date, today)
  const hint = row.close_date ? `Close date ${formatDate(row.close_date)}` : close.words
  return (
    <Fact label={COLUMN_HEADS.timing} className={COLUMN.timing}>
      <DayWords date={row.close_date} hint={hint} className="flex max-w-full">
        {close.overdue ? (
          <Badge variant="destructive" data-overdue="true">
            <CalendarX2 aria-hidden="true" />
            {close.words}
          </Badge>
        ) : (
          <span className={cn(!row.close_date && 'text-muted-foreground')}>{close.words}</span>
        )}
      </DayWords>
      <DayWords
        date={row.last_contact}
        hint={row.last_contact ? `Last contact ${formatDate(row.last_contact)}` : ''}
        className={cn(FIT, 'max-w-full text-caption text-muted-foreground')}
      >
        {lastContactWords(row.last_contact, today)}
      </DayWords>
    </Fact>
  )
}

/**
 * The owner's name, short, for the Everyone view: "Priya N.", with the full name on hover and for
 * a screen reader ("Owner: Priya Nair").
 */
function OwnerName({ name }: { name: string | null }) {
  const full = name?.trim()
  if (!full) return <span className="text-muted-foreground">{NO_OWNER}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span data-slot="owner-name" className="max-w-full min-w-0 truncate">
          <span aria-hidden="true">{shortName(full)}</span>
          <span className="sr-only">Owner: {full}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The table's head row, on a wide box: "Deal", "Status", "Stage", "Amount", "Timing", "Next step"
 * and, in the Everyone view, "Owner", each over its column. It is for the eye: each part already
 * says what it is to a screen reader. On a narrow box each card labels its own facts instead.
 */
export function ColumnHeads({ everyone }: { everyone: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-slot="column-heads"
      className={cn(
        'hidden border-b bg-muted/40 px-4 py-2 text-caption font-semibold text-muted-foreground',
        TABLE,
        COLUMNS[everyone ? 'everyone' : 'mine'],
      )}
    >
      <span className={COLUMN.deal}>{COLUMN_HEADS.deal}</span>
      <span className={COLUMN.status}>{COLUMN_HEADS.status}</span>
      <span className={COLUMN.stage}>{COLUMN_HEADS.stage}</span>
      <span className={cn('text-right', COLUMN.amount)}>{COLUMN_HEADS.amount}</span>
      <span className={COLUMN.timing}>{COLUMN_HEADS.timing}</span>
      <span className={COLUMN.step}>{COLUMN_HEADS.step}</span>
      {everyone ? <span className={COLUMN.owner}>{COLUMN_HEADS.owner}</span> : null}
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
  /** The next-step button (T5-4). */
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
        // A card: the name and the rating mark side by side, then each part under them.
        'grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-4 text-ui transition-colors deals-table:py-3 hover:bg-muted/60',
        TABLE,
        COLUMNS[everyone ? 'everyone' : 'mine'],
        'data-[state=selected]:bg-selected data-[state=selected]:text-selected-foreground data-[state=selected]:shadow-[inset_3px_0_0_var(--primary)]',
      )}
    >
      <div
        data-part="deal"
        className={cn('col-start-1 row-start-1 flex min-w-0 flex-col gap-0.5', COLUMN.deal)}
      >
        <Link
          to={href}
          title={row.name}
          className={cn(FIT, 'rounded-sm font-semibold underline-offset-4 hover:underline')}
        >
          {row.name}
        </Link>
        {/* On a card it wraps as a sentence does, "· Created 3 days ago" kept together; in the
            table it is one line, the whole of it on hover. */}
        <p
          title={[row.company_name, createdWords(row.created_in_hubspot, today)]
            .filter(Boolean)
            .join(' · ')}
          className="min-w-0 break-words text-caption text-muted-foreground deals-table:truncate"
        >
          {row.company_name ? (
            <>
              <span>{row.company_name}</span>{' '}
            </>
          ) : null}
          <span className="whitespace-nowrap">
            {row.company_name ? <span aria-hidden="true">· </span> : null}
            <DayWords
              date={row.created_in_hubspot}
              hint={row.created_in_hubspot ? `Created ${formatDate(row.created_in_hubspot)}` : ''}
            >
              {createdWords(row.created_in_hubspot, today)}
            </DayWords>
          </span>
        </p>
      </div>

      {/* On a card the mark sits beside the name and the flag under both; in the table, one cell. */}
      <div
        data-part="status"
        className={cn(
          'contents deals-table:flex deals-table:min-w-0 deals-table:flex-col deals-table:items-start deals-table:gap-1',
          COLUMN.status,
        )}
      >
        <div
          data-slot="row-rating"
          className="col-start-2 row-start-1 flex max-w-40 flex-col items-end gap-1 justify-self-end text-right deals-table:max-w-full deals-table:items-start deals-table:text-left"
        >
          <RatingMark rating={row.rating} />
          {row.scores ? (
            // Breaks between the two scores, never inside one.
            <p data-slot="row-scores" className="text-caption text-muted-foreground">
              <span className="whitespace-nowrap">
                {rowScoreWords('admin', row.scores.admin)}
                <span aria-hidden="true"> ·</span>
              </span>{' '}
              <span className="whitespace-nowrap">
                {rowScoreWords('engagement', row.scores.engagement)}
              </span>
            </p>
          ) : null}
        </div>
        {row.top_flag ? (
          <span
            title={row.top_flag.words}
            className={cn(
              FIT,
              'col-span-2 max-w-full deals-table:text-caption deals-table:text-muted-foreground',
            )}
          >
            {row.top_flag.words}
          </span>
        ) : null}
      </div>

      {/* On a card the facts are a labelled grid; in the table, each is its own cell. */}
      <div
        data-part="facts"
        className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3 @lg:grid-cols-4 deals-table:contents"
      >
        <StageFact row={row} />
        <Fact label={COLUMN_HEADS.amount} className={cn('deals-table:items-end', COLUMN.amount)}>
          {row.amount_aud === null ? (
            <span className="text-muted-foreground">No amount</span>
          ) : (
            <Money value={row.amount_aud} currency="AUD" decimals={0} />
          )}
        </Fact>
        <TimingFact row={row} today={today} />
        {everyone ? (
          <Fact
            label={<span aria-hidden="true">{COLUMN_HEADS.owner}</span>}
            className={COLUMN.owner}
          >
            <OwnerName name={row.owner} />
          </Fact>
        ) : null}
      </div>

      {action ? (
        <div
          data-part="step"
          className={cn(
            'col-span-2 flex min-w-0 justify-end deals-table:justify-start',
            COLUMN.step,
          )}
        >
          {action}
        </div>
      ) : null}
    </li>
  )
}
