/**
 * The parts of Calendar that load only when they are first needed (PLAN-V41 Part 2), so opening the
 * page stays light: a client meeting's panel, and Log meeting. The booking card's own are in
 * `booking/late.tsx`.
 */
import { lazy } from 'react'

export const MeetingPanel = lazy(() => import('./meeting-panel'))
export const LogMeetingSheet = lazy(async () => ({
  default: (await import('@/apps/companies/meetings/log-meeting')).LogMeetingSheet,
}))
