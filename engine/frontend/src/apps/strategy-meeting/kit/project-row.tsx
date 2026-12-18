/**
 * One key project on the list (PLAN-V38 choice 16 and "Screen sizes"). The list's box decides its
 * shape, not the screen (`projects-lines` and `projects-table`, container queries in
 * `styles/index.css`), so it follows the side menu, as the Deals list does:
 *
 * - **A card** (a box under 36rem, like a phone): the company with its marks, the project and its
 *   place, then the value and the contract date, then one line of the status update. BD's strategy
 *   date joins the contract date when its mark ("Date passed", "Moved 2×") is about it. The rest is
 *   a tap away in the project's panel.
 * - **Two lines** (from 36rem, like a tablet): the facts (the project, the value, the key dates
 *   and the rating), then the status update, the rep and the next action.
 * - **The prototype's seven columns** (from 60rem, a laptop): the project, the value, the key dates,
 *   the rating, the status update in two lines, the rep and the next action, under one row of
 *   heads (`ProjectList`).
 *
 * Every mark is an icon and words, never colour alone: "Talk first" and a moved date in Ochre, a
 * date that passed and a late action in Terracotta (a problem), and the rest in plain outline.
 * Money is A$, short ("A$4.2M"), in table digits and right-aligned. Nothing scrolls sideways: long
 * words wrap, and only the status update is cut to its lines, whole in the panel and on hover.
 *
 * A click on the company, or anywhere on the row, opens the project's panel; a link inside (the
 * person's own draft) does only its own thing. Presentational: the page gives every fact.
 */
import type { LucideIcon } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import type { BadgeVariant } from '@/components/badge-meta'
import { Money } from '@/components/money'
import { Badge } from '@/components/ui/badge'
import { formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ICONS, MARK_ICONS } from './icons'
import {
  COLUMN_HEADS,
  CONTRACT,
  DRAFT_READY,
  dueWords,
  firstName,
  initialsOf,
  NO_NEXT,
  NO_REP,
  NO_STATUS,
  NO_VALUE,
  NOT_SET,
  STRATEGY,
  updatedWords,
} from './words'

/** Business development or client relations: the list's two tabs. */
export type ProjectGroup = 'bd' | 'cr'

/** A project's small marks after its company: "New", "Talk first", "Value +A$400k", "In the news". */
export type ProjectMarkKind = 'new' | 'talk-first' | 'changed' | 'news'

export interface ProjectMark {
  kind: ProjectMarkKind
  /** Its words, as the page writes them: "Value +A$400k". */
  words: string
}

/** A key date's mark: "Date passed", or "Moved 2×". */
export interface DateMark {
  kind: 'passed' | 'moved'
  words: string
  /** The date it is about: BD's strategy date, or the contract date. */
  about: 'strategy' | 'contract'
}

export interface ProjectNext {
  /** "Call the CFO after the board meets". */
  text: string
  /** When it is due, YYYY-MM-DD. */
  due: string | null
  /** Who does it, in full: the row shows the first name. */
  owner: string | null
  late: boolean
}

export interface ProjectRowData {
  /** The deal's id. */
  id: string
  company: string
  /** "New head office, 2 floors". */
  project: string | null
  /** "Melbourne". */
  place: string | null
  marks: ProjectMark[]
  /** In Australian dollars, a Decimal string. */
  value: string | null
  /** The strategy date (BD only) and the contract date, YYYY-MM-DD. */
  strategyBy: string | null
  contractBy: string | null
  dateMark: DateMark | null
  rating: number | null
  /** The status update, and the day it was last updated. */
  status: string | null
  updated: string | null
  /** Where the person checks their own draft for this project, when AI has one ready. */
  draftHref: string | null
  /** The BD rep on BD's list, the CR rep on CR's, in full. */
  rep: string | null
  next: ProjectNext | null
}

const MARKS: Record<ProjectMarkKind, { icon: LucideIcon; variant: BadgeVariant }> = {
  new: { icon: MARK_ICONS.newOnList, variant: 'outline' },
  'talk-first': { icon: ICONS.talkFirst, variant: 'review' },
  changed: { icon: ICONS.changed, variant: 'outline' },
  news: { icon: ICONS.inTheNews, variant: 'outline' },
}

const DATE_MARKS: Record<DateMark['kind'], { icon: LucideIcon; variant: BadgeVariant }> = {
  passed: { icon: MARK_ICONS.datePassed, variant: 'destructive' },
  moved: { icon: ICONS.changed, variant: 'review' },
}

/** A badge whose words wrap in a narrow column, instead of being cut. */
const WRAP = 'h-auto min-h-6 max-w-full justify-start whitespace-normal py-0.5 text-left'

/**
 * The row's grid in each shape. The table's columns: the project, the status update and the next
 * action share what is left; the value, the dates, the rating and the rep have set widths, so
 * every row lines up under the heads. Its narrowest is 936px, inside the 960px box it starts at.
 */
const TABLE_COLUMNS =
  'projects-table:grid-cols-[minmax(9rem,2.3fr)_5.5rem_9rem_3.5rem_minmax(9rem,2.4fr)_7rem_minmax(9rem,1.6fr)] projects-table:gap-x-3'

const ROW = [
  // A card: the project across, then the value and the contract date, then one line of status.
  'grid grid-cols-2 items-start gap-x-4 gap-y-2 px-4 py-4',
  // Two lines: four columns, then the status, the rep and the next action under them.
  'projects-lines:grid-cols-[minmax(0,1fr)_7rem_9rem_4.5rem] projects-lines:gap-y-3 projects-lines:py-3',
  TABLE_COLUMNS,
  'projects-table:py-3',
].join(' ')

/** Each part's place in each shape. A span comes before a start, as the class merge wants. */
const PLACE = {
  project: [
    'col-span-2',
    'projects-lines:col-span-1 projects-lines:col-start-1 projects-lines:row-start-1',
    'projects-table:col-span-1 projects-table:col-start-1 projects-table:row-start-1',
  ].join(' '),
  value: [
    'col-start-1 row-start-2',
    'projects-lines:col-start-2 projects-lines:row-start-1',
    'projects-table:col-start-2 projects-table:row-start-1',
  ].join(' '),
  dates: [
    'col-start-2 row-start-2',
    'projects-lines:col-start-3 projects-lines:row-start-1',
    'projects-table:col-start-3 projects-table:row-start-1',
  ].join(' '),
  rating: [
    'hidden',
    'projects-lines:flex projects-lines:col-start-4 projects-lines:row-start-1',
    'projects-table:flex projects-table:col-start-4 projects-table:row-start-1',
  ].join(' '),
  status: [
    'col-span-2 row-start-3',
    'projects-lines:col-span-1 projects-lines:col-start-1 projects-lines:row-start-2',
    'projects-table:col-span-1 projects-table:col-start-5 projects-table:row-start-1',
  ].join(' '),
  rep: [
    'hidden',
    'projects-lines:flex projects-lines:col-start-2 projects-lines:row-start-2',
    'projects-table:flex projects-table:col-start-6 projects-table:row-start-1',
  ].join(' '),
  next: [
    'hidden',
    'projects-lines:flex projects-lines:col-span-2 projects-lines:col-start-3 projects-lines:row-start-2',
    'projects-table:flex projects-table:col-span-1 projects-table:col-start-7 projects-table:row-start-1',
  ].join(' '),
}

/** A mark: its icon and its words, in a badge that wraps. */
function Mark({
  icon: Icon,
  variant,
  words,
}: {
  icon: LucideIcon
  variant: BadgeVariant
  words: string
}) {
  return (
    <Badge variant={variant} className={WRAP}>
      <Icon aria-hidden="true" />
      {words}
    </Badge>
  )
}

/**
 * "Strategy 19 Dec", or "Contract 12 Mar 2027": a key date with its own quiet label. Under a head
 * that already names it (Client relations' "Contract by"), the label is for a screen reader only.
 */
function DateLine({
  label,
  date,
  today,
  named = false,
  className,
}: {
  label: string
  date: string | null
  today: string
  named?: boolean
  className?: string
}) {
  return (
    <p className={cn('whitespace-nowrap', className)}>
      <span className={cn('text-caption text-muted-foreground', named && 'projects-table:sr-only')}>
        {label}
      </span>{' '}
      {date ? (
        <time dateTime={date}>{formatShortDate(date, today)}</time>
      ) : (
        <span className="text-muted-foreground">{NOT_SET}</span>
      )}
    </p>
  )
}

/** One fact's name, for a screen reader: the heads say it to the eye in the table. */
function Label({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}: </span>
}

/**
 * The table's row of heads, on a 60rem box: "Project", "Value", "Key dates" (or "Contract by" on
 * Client relations), "Rating", "Status update", "BD rep" (or "CR rep") and "Next action". It is for
 * the eye: each fact already says what it is to a screen reader.
 */
export function ProjectHeads({ group }: { group: ProjectGroup }) {
  return (
    <div
      aria-hidden="true"
      data-slot="project-heads"
      className={cn(
        'hidden border-b bg-muted/40 px-4 py-2 text-caption font-semibold text-muted-foreground projects-table:grid',
        TABLE_COLUMNS,
      )}
    >
      <span>{COLUMN_HEADS.project}</span>
      <span className="text-right">{COLUMN_HEADS.value}</span>
      <span>{COLUMN_HEADS.dates[group]}</span>
      <span>{COLUMN_HEADS.rating}</span>
      <span>{COLUMN_HEADS.status}</span>
      <span>{COLUMN_HEADS.rep[group]}</span>
      <span>{COLUMN_HEADS.next}</span>
    </div>
  )
}

/**
 * A section's projects: one solid card, with the heads on a wide box and a line between rows. Its
 * box is the container the rows' shapes follow.
 */
export function ProjectList({
  group,
  label,
  children,
}: {
  group: ProjectGroup
  /** What a screen reader calls the list: the section's name. */
  label: string
  children: ReactNode
}) {
  return (
    <div
      data-slot="project-list"
      className="@container/projects overflow-hidden rounded-lg border bg-card"
    >
      <ProjectHeads group={group} />
      <ul aria-label={label} className="divide-y">
        {children}
      </ul>
    </div>
  )
}

export interface ProjectRowProps {
  row: ProjectRowData
  group: ProjectGroup
  /** The day the list counts from, YYYY-MM-DD: "Updated 10 Dec", and a year only when it isn't this one. */
  today: string
  /** Its panel is open: the selected rows' tint and Navy edge. */
  active?: boolean
  onOpen: (id: string) => void
}

export function ProjectRow({ row, group, today, active = false, onOpen }: ProjectRowProps) {
  const open = (event: MouseEvent<HTMLLIElement>): void => {
    // A link or a button inside the row does its own thing.
    if ((event.target as Element).closest('a, button')) return
    onOpen(row.id)
  }
  const where = [row.project, row.place].filter(Boolean).join(' · ')
  const repHead = COLUMN_HEADS.rep[group]
  return (
    // A click on the row is the mouse's and the finger's way in; the keyboard has the company.
    <li
      data-row-id={row.id}
      data-state={active ? 'selected' : undefined}
      aria-current={active || undefined}
      onClick={open}
      className={cn(
        ROW,
        'cursor-pointer text-ui transition-colors hover:bg-muted/60',
        'data-[state=selected]:bg-selected data-[state=selected]:text-selected-foreground data-[state=selected]:shadow-[inset_3px_0_0_var(--primary)]',
      )}
    >
      <div
        data-part="project"
        className={cn(PLACE.project, 'flex min-w-0 flex-col items-start gap-1')}
      >
        <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={() => {
              onOpen(row.id)
            }}
            className="max-w-full rounded-sm py-0.5 text-left font-semibold break-words text-foreground underline-offset-4 hover:underline"
          >
            {row.company}
          </button>
          {row.marks.map((mark) => (
            <Mark key={`${mark.kind}-${mark.words}`} {...MARKS[mark.kind]} words={mark.words} />
          ))}
        </div>
        {where ? (
          <p className="max-w-full text-caption break-words text-muted-foreground">{where}</p>
        ) : null}
      </div>

      <div
        data-part="value"
        className={cn(
          PLACE.value,
          'flex min-w-0 flex-col items-start gap-0.5 projects-lines:items-end projects-table:items-end',
        )}
      >
        {/* "A$4.2M" says what it is to the eye; the heads name it in the table. */}
        <Label>{COLUMN_HEADS.value}</Label>
        {row.value === null ? (
          <span className="text-muted-foreground">{NO_VALUE}</span>
        ) : (
          <Money value={row.value} currency="AUD" compact decimals={0} className="font-semibold" />
        )}
      </div>

      <div data-part="dates" className={cn(PLACE.dates, 'flex min-w-0 flex-col items-start gap-1')}>
        {/* In two lines and the table, BD's strategy date first. A card shows it only when its
            mark is about it, so "Date passed" never points at a date the card hides. */}
        {group === 'bd' ? (
          <DateLine
            label={STRATEGY}
            date={row.strategyBy}
            today={today}
            className={
              row.dateMark?.about === 'strategy'
                ? undefined
                : 'hidden projects-lines:block projects-table:block'
            }
          />
        ) : null}
        <DateLine label={CONTRACT} date={row.contractBy} today={today} named={group === 'cr'} />
        {row.dateMark ? (
          <Mark {...DATE_MARKS[row.dateMark.kind]} words={row.dateMark.words} />
        ) : null}
      </div>

      <div data-part="rating" className={cn(PLACE.rating, 'min-w-0 flex-col items-start gap-0.5')}>
        <span className="text-caption text-muted-foreground projects-table:sr-only">
          {COLUMN_HEADS.rating}
        </span>
        {row.rating === null ? (
          <span className="text-muted-foreground">{NOT_SET}</span>
        ) : (
          <span className="inline-flex h-6 min-w-7 items-center justify-center rounded-md bg-secondary px-1.5 text-caption font-semibold text-secondary-foreground tabular-nums">
            {row.rating}
          </span>
        )}
      </div>

      <div
        data-part="status"
        className={cn(PLACE.status, 'flex min-w-0 flex-col items-start gap-1')}
      >
        <p
          title={row.status ?? undefined}
          className={cn(
            'max-w-full break-words line-clamp-1 projects-lines:line-clamp-2 projects-table:line-clamp-2',
            !row.status && 'text-muted-foreground',
          )}
        >
          <Label>{COLUMN_HEADS.status}</Label>
          {row.status ?? NO_STATUS}
        </p>
        {row.draftHref ? (
          <Link
            to={row.draftHref}
            className="inline-flex max-w-full items-center gap-1.5 rounded-sm text-caption font-semibold text-link underline-offset-4 hover:underline"
          >
            <ICONS.statusUpdates aria-hidden="true" className="size-3.5 shrink-0" />
            {DRAFT_READY}
          </Link>
        ) : row.updated ? (
          <span className="hidden text-caption text-muted-foreground projects-lines:inline projects-table:inline">
            {updatedWords(row.updated, today)}
          </span>
        ) : null}
      </div>

      <div data-part="rep" className={cn(PLACE.rep, 'min-w-0 items-center gap-2')}>
        {row.rep ? (
          <>
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-caption font-semibold text-secondary-foreground"
            >
              {initialsOf(row.rep)}
            </span>
            <span aria-hidden="true" title={row.rep} className="min-w-0 break-words">
              {firstName(row.rep)}
            </span>
            <span className="sr-only">
              {repHead}: {row.rep}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            <Label>{repHead}</Label>
            {NO_REP}
          </span>
        )}
      </div>

      <div data-part="next" className={cn(PLACE.next, 'min-w-0 flex-col items-start gap-1')}>
        {row.next ? (
          <>
            <p title={row.next.text} className="max-w-full break-words projects-table:line-clamp-2">
              <Label>{COLUMN_HEADS.next}</Label>
              {row.next.text}
            </p>
            {row.next.late ? (
              // The mark stays short enough for one line; the owner follows it, or goes under it.
              <span className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
                <Mark
                  icon={MARK_ICONS.datePassed}
                  variant="destructive"
                  words={dueWords(row.next.due, null, true, today)}
                />
                {row.next.owner ? (
                  <span className="text-caption text-muted-foreground">
                    {firstName(row.next.owner)}
                  </span>
                ) : null}
              </span>
            ) : row.next.due || row.next.owner ? (
              <span className="text-caption text-muted-foreground">
                {dueWords(row.next.due, row.next.owner, false, today)}
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-muted-foreground">
            <Label>{COLUMN_HEADS.next}</Label>
            {NO_NEXT}
          </span>
        )}
      </div>
    </li>
  )
}
