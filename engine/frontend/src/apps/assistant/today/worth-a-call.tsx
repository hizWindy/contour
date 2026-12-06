/**
 * Worth a call this month (PLAN-V33 T4-3, choice 21): wide and last. "Jump on this now" (the big
 * moves Core Signal saw at my companies, PLAN-V30 T2-3) joined with my top 5 from My accounts
 * (PLAN-V29 T4-2, which keep their own route), each company once (`worthRows`).
 *
 * - **Each company once, with its reason as a tag:** "Jump on this now" first when it is one, then
 *   the reason's own words with its icon, cut to the tile's width (the whole words on hover and
 *   for a screen reader), then where it came from and when, as My accounts says it. A company with
 *   two moves (a new leader and a jump) has a tag for each.
 * - **Its buttons are quiet:** Log a call (L), and Open: the company, or the lead's card for a
 *   lead that isn't in HubSpot. J, K, Enter, L and V work on each row.
 * - **"See all"** opens My accounts in Research (a screen reader hears "See all in My accounts"),
 *   for whoever has the Research tick.
 * - **With nothing worth a call,** the tile goes (choice 27).
 */
import { ArrowRight } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import type { AccountReason } from '@/api/types'
import { LOG_A_CALL } from '@/apps/companies/words'
import { MY_ACCOUNTS, WORTH_A_CALL_THIS_MONTH } from '@/apps/research/account-words'
import { JumpBadge, REASON_ICONS, ReasonWhere } from '@/apps/research/reason'
import { Badge } from '@/components/ui/badge'
import { ActButton, KeyButton, RowShell, type RowBase } from './row-shell'
import { moveReason, type TodayRow } from './rows'
import { Tile, TileFoot } from './tile'
import { SEE_ALL } from './words'

/** The id Since yesterday's "in the news" lands on. */
export const WORTH_ID = 'worth-a-call'

/** A reason as a tag: its icon and its words, never colour alone. */
function ReasonTag({ reason }: { reason: AccountReason }) {
  const Icon = REASON_ICONS[reason.kind]
  return (
    <Badge variant="outline" title={reason.text} className="max-w-full font-normal">
      <Icon aria-hidden="true" />
      <span className="min-w-0 truncate">{reason.text}</span>
    </Badge>
  )
}

/** One company: its name, its tags, where the reason came from, and its buttons. */
function WorthRow({
  row,
  onLog,
  ...base
}: RowBase & { row: Extract<TodayRow, { kind: 'move' | 'pick' }>; onLog: (() => void) | null }) {
  const labelId = useId()
  const name = row.kind === 'move' ? row.move.name : row.pick.company
  // A move's reasons (each of its company's moves), or a pick's strongest one.
  const reasons: AccountReason[] =
    row.kind === 'move'
      ? [row.move, ...(row.also ?? [])].map(moveReason)
      : row.pick.reasons.slice(0, 1)
  const [reason] = reasons
  const jump = row.kind === 'move' || row.pick.jump
  const context = `: ${name}`
  return (
    <RowShell
      {...base}
      labelledBy={labelId}
      words={
        <div className="flex min-w-0 flex-col gap-1.5">
          <p id={labelId} className="font-semibold break-words text-foreground">
            {name}
          </p>
          {jump || reason ? (
            <p className="flex min-w-0 flex-wrap items-center gap-1.5">
              {jump ? <JumpBadge /> : null}
              {reasons.map((one, index) => (
                <ReasonTag key={`${String(index)}:${one.text}`} reason={one} />
              ))}
            </p>
          ) : null}
          {reason ? <ReasonWhere reason={reason} /> : null}
        </div>
      }
      buttons={
        onLog || base.main ? (
          <>
            {onLog ? (
              <KeyButton label={LOG_A_CALL} shortcut="L" context={context} onPress={onLog} />
            ) : null}
            {base.main ? <ActButton act={base.main} context={context} /> : null}
          </>
        ) : null
      }
    />
  )
}

export interface WorthTileProps {
  rows: readonly TodayRow[]
  rowProps: (row: TodayRow) => RowBase
  /** Log a call with a row's company, or null: calls can't be logged, or no company in HubSpot. */
  logOf: (row: TodayRow) => (() => void) | null
  /** "See all": My accounts, for the Research tick. Null: no link. */
  seeAll: string | null
  className?: string
}

export function WorthTile({ rows, rowProps, logOf, seeAll, className }: WorthTileProps) {
  if (rows.length === 0) return null
  return (
    <Tile name="worth" title={WORTH_A_CALL_THIS_MONTH} id={WORTH_ID} className={className}>
      {/* Two columns in a wide tile: each row has its line on top, and a line between the two. */}
      <ul className="grid grid-cols-1 @3xl:grid-cols-2">
        {rows.map((row) =>
          row.kind === 'move' || row.kind === 'pick' ? (
            <li key={row.id} className="border-t @3xl:odd:border-r">
              <WorthRow {...rowProps(row)} row={row} onLog={logOf(row)} />
            </li>
          ) : null,
        )}
      </ul>
      {seeAll ? (
        <TileFoot>
          <Link
            to={seeAll}
            className="inline-flex items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline touch:min-h-11"
          >
            {SEE_ALL}{' '}
            <span className="sr-only">in {MY_ACCOUNTS}</span>
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </TileFoot>
      ) : null}
    </Tile>
  )
}
