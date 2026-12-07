/**
 * Waiting on you (PLAN-V33 T4-3, choice 21): the calls to confirm, my deals' next steps and the
 * pre-reads sent to me, as numbers. Each is a link to where the work is (`waitingRows`), and a row
 * for J, K and Enter.
 *
 * - **Another project's item** (PLAN-V35 T1-4, choice 7), like Finance's claims to approve, is a
 *   row after them: its number (when it stands for more than one) and its title, its line under
 *   them, and one quiet button with its own word, else Open, to its own page. A link that isn't
 *   a page of this app draws no button.
 * - **No colour:** a call that needs a look keeps its triangle and its words (choice 28 keeps
 *   colour for what is overdue or Off track).
 * - **Nothing waiting:** one quiet line, "Nothing waiting on you." (choice 27).
 */
import { ClipboardCheck, FileText, Route, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { formatNumber } from '@/lib/format'
import { ITEM_ICON, ITEM_ICONS } from '../needs-you-lines'
import { ActButton, RowShell, type RowBase } from './row-shell'
import type { TodayRow } from './rows'
import { Tile, TileLine } from './tile'
import {
  callsNeedLookTail,
  callsToConfirmTail,
  dealStepsTail,
  NOTHING_WAITING,
  preReadsForYouTail,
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
 * Another project's item: its number and title as the other rows say theirs, its line under them,
 * and its one button. The words aren't a link: the button is the one thing to press.
 */
function ItemLine({ row, ...base }: RowBase & { row: Extract<TodayRow, { kind: 'item' }> }) {
  const titleId = useId()
  const { item } = row
  const Icon = ITEM_ICONS[item.kind] ?? ITEM_ICON
  const said = item.line?.trim()
  const count = item.count !== null && item.count > 1 ? item.count : null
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
        </div>
      }
    />
  )
}

export interface WaitingTileProps {
  rows: readonly TodayRow[]
  rowProps: (row: TodayRow) => RowBase
  className?: string
}

export function WaitingTile({ rows, rowProps, className }: WaitingTileProps) {
  return (
    <Tile name="waiting" title={WAITING_ON_YOU} className={className}>
      {rows.length === 0 ? (
        <TileLine serif>{NOTHING_WAITING}</TileLine>
      ) : (
        <ul className="flex flex-col divide-y border-t">
          {rows.map((row) => (
            <li key={row.id}>
              {row.kind === 'item' ? (
                <ItemLine {...rowProps(row)} row={row} />
              ) : (
                <WaitingLine {...rowProps(row)} row={row} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Tile>
  )
}
