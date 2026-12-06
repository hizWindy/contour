/**
 * Waiting on you (PLAN-V33 T4-3, choice 21): the calls to confirm, my deals' next steps and the
 * pre-reads sent to me, as numbers. Each is a link to where the work is (`waitingRows`), and a row
 * for J, K and Enter.
 *
 * - **No colour:** a call that needs a look keeps its triangle and its words (choice 28 keeps
 *   colour for what is overdue or Off track).
 * - **Nothing waiting:** one quiet line, "Nothing waiting on you." (choice 27).
 */
import { ClipboardCheck, FileText, Route, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { RowShell, type RowBase } from './row-shell'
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
              <WaitingLine {...rowProps(row)} row={row} />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  )
}
