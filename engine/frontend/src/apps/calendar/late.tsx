/**
 * The parts of Calendar that load only when they are first needed (PLAN-V41 Part 2), so opening the
 * page stays light: Table and Board, a client meeting's panel, the week's Summary, the deals with no
 * next meeting, and Log meeting. The booking card's own are in `booking/late.tsx`.
 */
import { lazy, useState } from 'react'
import type { ClientListProps } from './client-list'
import { loadDealsToMeet } from './warm-deals'
import { loadBoard, loadTable, lookHere, type LateLook, type LateLookPart } from './warm-looks'

const LATE: Readonly<Record<LateLook, LateLookPart>> = {
  table: lazy(loadTable),
  board: lazy(loadBoard),
}

/**
 * Table or Board. One whose code is here already is drawn with the press (T2-11): `lazy` shows a
 * loading shape the first time even then, and React keeps a shape on the screen for 0.3 seconds.
 * Give each look one of its own, by its `key`.
 */
export function ClientLook({ look, ...list }: ClientListProps & { look: LateLook }) {
  // Chosen once, so a look that is open is never made again.
  const [Part] = useState<LateLookPart>(() => lookHere(look) ?? LATE[look])
  return <Part {...list} />
}

export const MeetingPanel = lazy(() => import('./meeting-panel'))
export const WeekSummaryPanel = lazy(() => import('./week-summary'))
export const NoNextMeetingPanel = lazy(loadDealsToMeet)
export const LogMeetingSheet = lazy(async () => ({
  default: (await import('@/apps/companies/meetings/log-meeting')).LogMeetingSheet,
}))
