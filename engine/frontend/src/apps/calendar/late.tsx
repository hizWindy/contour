/**
 * The parts of Calendar that load only when they are first needed (PLAN-V41 Part 2), so opening the
 * page stays light: Table and Board, a client meeting's panel, the week's Summary, the deals with no
 * next meeting, and Log meeting. The booking card's own are in `booking/late.tsx`.
 */
import { lazy } from 'react'
import { loadDealsToMeet } from './warm-deals'
import { loadBoard, loadTable } from './warm-looks'

export const TableLook = lazy(loadTable)
export const BoardLook = lazy(loadBoard)
export const MeetingPanel = lazy(() => import('./meeting-panel'))
export const WeekSummaryPanel = lazy(() => import('./week-summary'))
export const NoNextMeetingPanel = lazy(loadDealsToMeet)
export const LogMeetingSheet = lazy(async () => ({
  default: (await import('@/apps/companies/meetings/log-meeting')).LogMeetingSheet,
}))
