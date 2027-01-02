/**
 * Waiting on you (PLAN-V33 T4-3, choice 21): the calls to confirm, my deals' next steps and the
 * pre-reads sent to me, as numbers. Each is a link to where the work is (`waitingRows`), and a row
 * for J, K and Enter.
 *
 * - **Another project's item** (PLAN-V35 T1-4, choice 7), like Finance's claims to approve, is a
 *   row after them: its number (when it stands for more than one) and its title, its line under
 *   them, and one quiet button with its own word, else Open, to its own page. A link that isn't
 *   a page of this app draws no button.
 * - **An item for Next up that its tile has no room for** (PLAN-V35 T1-5) is a row here too, before
 *   the ones that wait, in the server's order: the tile shows 3 things, and such an item has no
 *   other tile. So every item the server sends is on Today. An item with a due time says it under
 *   its line ("Due today, 2:00 pm"); once it is late, in Ochre with its clock, as a task does.
 * - **No colour:** a call that needs a look keeps its triangle and its words (choice 28 keeps
 *   colour for what is overdue or Off track).
 * - **A long list** (PLAN-V41 T1-6) shows its first 5 rows, then "Show all 8" (`waitingShown`), so
 *   the tile beside it has no tall gap under it. J and K move through the rows that show.
 * - **Nothing waiting:** one quiet line, "Nothing waiting on you." (choice 27).
 */
import {
  ClipboardCheck,
  Clock,
  FileText,
  Route,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { ShowAll } from '@/apps/companies/show-all'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ITEM_ICON, ITEM_ICONS } from '../needs-you-lines'
import { itemDue } from './context'
import { ActButton, RowShell, type RowBase } from './row-shell'
import { itemLate, waitingShown, WAITING_SHOWN, type TodayRow } from './rows'
import { Tile, TileLine } from './tile'
import {
  callsNeedLookTail,
  callsToConfirmTail,
  dealStepsTail,
  itemCountFirst,
  NOTHING_WAITING,
  preReadsForYouTail,
  THINGS_WAITING,
  WAITING_ON_YOU,
} from './words'

/** What a waiting row says, where it goes, and its icon. */
function waitingOf(
  row: TodayRow,
): { count: number; tail: string; to: string; icon: LucideIcon } | null {
  switch (row.kind) {
    case 'calls':
      return row.tab === 'to_confirm'
        ? {
            count: row.count,
            tail: callsToConfirmTail(row.count),
            to: callLogsHref('to_confirm'),
            icon: ClipboardCheck,
          }
        : {
            count: row.count,
            tail: callsNeedLookTail(row.count),
            to: callLogsHref('needs_look'),
            icon: TriangleAlert,
          }
    case 'count':
      return row.what === 'deal_steps'
        ? { count: row.count, tail: dealStepsTail(row.count), to: row.to, icon: Route }
        : { count: row.count, tail: preReadsForYouTail(row.count), to: row.to, icon: FileText }
    default:
      return null
  }
}

/** One number: its count big, its words after it, the whole a link. */
function WaitingLine({ row, ...base }: RowBase & { row: TodayRow }) {
  const labelId = useId()
  const says = waitingOf(row)
  if (!says) return null
  const Icon = says.icon
  return (
    <RowShell
      {...base}
      labelledBy={labelId}
      buttons={null}
      words={
        <Link
          id={labelId}
          to={says.to}
          className="flex items-center gap-3 rounded-sm text-ui text-foreground underline-offset-4 hover:underline touch:min-h-11"
        >
          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words">
            <span className="text-section font-semibold tabular-nums">{String(says.count)}</span>{' '}
            {says.tail}
          </span>
        </Link>
      }
    />
  )
}

/**
 * Another project's item: its number and title as the other rows say theirs, its line and when it
 * is due under them, and its one button. The words aren't a link: the button is the one thing to
 * press.
 */
function ItemLine({
  row,
  day,
  now,
  ...base
}: RowBase & { row: Extract<TodayRow, { kind: 'item' }>; day: string; now: Date }) {
  const titleId = useId()
  const { item } = row
  const Icon = ITEM_ICONS[item.kind] ?? ITEM_ICON
  const said = item.line?.trim()
  const due = itemDue(item, day, now)
  const late = itemLate(item, now)
  const count = itemCountFirst(item.title, item.count)
  return (
    <RowShell
      {...base}
      labelledBy={titleId}
      oneButton
      buttons={base.main ? <ActButton act={base.main} context={`: ${item.title}`} /> : null}
      words={
        <div data-item-kind={item.kind} className="flex flex-col gap-0.5 text-ui text-foreground">
          <span className="flex items-center gap-3">
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span id={titleId} className="min-w-0 break-words">
              {count !== null ? (
                <>
                  <span className="text-section font-semibold tabular-nums">
                    {formatNumber(count)}
                  </span>{' '}
                </>
              ) : null}
              {item.title}
            </span>
          </span>
          {/* Under the title, past the icon (16px) and its gap (12px). */}
          {said ? (
            <span className="pl-7 text-caption break-words text-muted-foreground">{said}</span>
          ) : null}
          {due ? (
            <span
              data-slot="item-due"
              className={cn(
                'inline-flex items-center gap-1 pl-7 text-caption text-muted-foreground',
                late && 'text-review-ink',
              )}
            >
              {late ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
              {due}
            </span>
          ) : null}
        </div>
      }
    />
  )
}

export interface WaitingTileProps {
  rows: readonly TodayRow[]
  /** All of them show, and what "Show all" and "Show less" do. */
  open: boolean
  onOpen: (open: boolean) => void
  rowProps: (row: TodayRow) => RowBase
  /** Today in Melbourne ("2026-11-19") and the time now, for when an item is due. */
  day: string
  now: Date
  className?: string
}

export function WaitingTile({
  rows,
  open,
  onOpen,
  rowProps,
  day,
  now,
  className,
}: WaitingTileProps) {
  const listId = useId()
  // The same with the list shut and open, so the button stays while it is open.
  const folds = waitingShown(rows, false).length < rows.length
  return (
    <Tile name="waiting" title={WAITING_ON_YOU} className={className}>
      {rows.length === 0 ? (
        <TileLine serif>{NOTHING_WAITING}</TileLine>
      ) : (
        <>
          <ul id={listId} className="flex flex-col divide-y border-t">
            {waitingShown(rows, open).map((row) => (
              <li key={row.id}>
                {row.kind === 'item' ? (
                  <ItemLine {...rowProps(row)} row={row} day={day} now={now} />
                ) : (
                  <WaitingLine {...rowProps(row)} row={row} />
                )}
              </li>
            ))}
          </ul>
          {folds ? (
            // The button's words line up with the title above them.
            <div className="flex border-t px-1 py-2 sm:px-3">
              <ShowAll
                open={open}
                onChange={onOpen}
                controls={listId}
                count={rows.length}
                what={THINGS_WAITING}
                shown={WAITING_SHOWN}
                // The first new row, where J, K and Enter go on from.
                focusIn="[data-row]"
              />
            </div>
          ) : null}
        </>
      )}
    </Tile>
  )
}
