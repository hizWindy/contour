/**
 * Today's shape while it loads (PLAN-V33 Part 4; PLAN-V41 T1-4): its tiles, still, after 200ms, in
 * the order they come, so nothing jumps when Today answers (DESIGN.md "Check before showing any
 * screen" 10). It has the layout of this person's last visit here (`last-shape.ts`): the same
 * tiles, each in its place and at its height. On a first visit, and for another person on the same
 * computer, it is the usual five.
 */
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { LastShape } from './last-shape'
import { COLUMNS, placesOf } from './layout'
import type { TileName } from './tile'
import { LOADING_TODAY } from './words'

/** A tile this tall or less is one line: My week's strip, and Your day with no meetings. */
const ONE_LINE_PX = 80
/** A tile's own room around its lines, and a line with the gap under it (px). */
const AROUND_PX = 42
const LINE_PX = 24
/** More lines than these say nothing more: a taller tile has them further apart. */
const MOST_LINES = 7

/** One tile, as tall as it was: grey lines from its top to its foot, or one in a strip. */
function PendingTile({
  name,
  height,
  className,
}: {
  name: TileName
  height: number
  className?: string
}) {
  const strip = height <= ONE_LINE_PX
  const lines = Math.floor((height - AROUND_PX) / LINE_PX)
  return (
    <div
      data-slot="today-pending"
      data-tile={name}
      style={{ height }}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card px-4 sm:px-6',
        strip ? 'justify-center' : 'py-6',
        className,
      )}
    >
      {strip ? (
        <SkeletonLines count={1} />
      ) : (
        <SkeletonLines
          count={Math.min(Math.max(lines, 2), MOST_LINES)}
          className="flex-1 justify-between"
        />
      )}
    </div>
  )
}

/** The room of a phone's header buttons and of its Checked line with Sync, under Next up. */
function PendingTools({ canSend, sync }: { canSend: boolean; sync: boolean }) {
  if (!canSend && !sync) return null
  return (
    <div data-slot="today-pending" data-tile="tools" className="flex flex-col gap-3">
      {canSend ? (
        <div className="flex gap-2">
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 w-36" />
        </div>
      ) : null}
      {sync ? (
        <div className="flex items-center gap-3">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-11 w-20 shrink-0" />
        </div>
      ) : null}
    </div>
  )
}

export function TodayPending({ shape, canSend }: { shape: LastShape; canSend: boolean }) {
  const tile = (name: TileName, className?: string) => {
    const height = shape.tiles[name]
    return height === undefined ? null : (
      <PendingTile name={name} height={height} className={className} />
    )
  }
  const smallTiles = (shape.tiles.tasks ? 1 : 0) + (shape.tiles.waiting ? 1 : 0)
  if (shape.phone) {
    const small = smallTiles === 1 || shape.wide ? 'col-span-2' : undefined
    return (
      <Pending label={LOADING_TODAY}>
        <div className="flex flex-col gap-4">
          {tile('next-up')}
          <PendingTools canSend={canSend} sync={shape.sync} />
          <div className="grid grid-cols-2 items-start gap-3">
            {tile('my-week', 'col-span-2')}
            {tile('tasks', small)}
            {tile('waiting', small)}
          </div>
          {tile('your-day')}
          {tile('first-calls')}
          {tile('worth')}
        </div>
      </Pending>
    )
  }
  const places = placesOf(shape.day, smallTiles)
  return (
    <Pending label={LOADING_TODAY}>
      <div className="@container/today">
        <div className="flex flex-col gap-6">
          {tile('my-week')}
          <div className={COLUMNS}>
            {tile('next-up', places.next)}
            {tile('your-day', places.day)}
            {tile('tasks', places.tasks)}
            {tile('waiting', places.waiting)}
          </div>
          {tile('first-calls')}
          {tile('worth')}
        </div>
      </div>
    </Pending>
  )
}
