/**
 * Reporting's status line (PLAN-V33 T5-1, choice 33): the first line its Home card shows, as one
 * line: "First meetings booked: **12** · Behind". The card's order (Overview first), only the
 * reports this person may open, from the same read as the card (`GET /dashboards?scope=team`).
 * The first with a headline number gives the line (TBC at the look); with none (the server
 * couldn't count them just now), or a failed read, there is no line. Its status has its icon
 * before its word, as on the card, so colour is never the only sign. Loaded late
 * (`lateSummary`), so the first visit stays as it was.
 */
import { useMe } from '@/api/hooks/auth'
import { useDashboards } from '@/api/hooks/dashboards'
import { canOpenDashboard } from '@/auth/can'
import { StatusIcon } from '@/components/dashboards/status-pill'
import { isDashStatus } from '@/components/dashboards/status'
import { StatusRoom, StatusStrong, StatusText } from '@/shell/status-line'
import { isBuilt } from './params'

export default function ReportingSummary() {
  const list = useDashboards('team')
  const me = useMe().data
  if (list.data === undefined) return list.isError ? null : <StatusRoom />
  const first = list.data.modules.find(
    (module) =>
      isBuilt(module.key) &&
      canOpenDashboard(me, module.key) &&
      Boolean(module.headline_name && module.headline_value),
  )
  if (!first) return null
  return (
    <StatusText>
      {first.headline_name}: <StatusStrong>{first.headline_value}</StatusStrong>
      {first.status_word ? (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">, </span>
          <span className="whitespace-nowrap">
            {isDashStatus(first.status) ? (
              <StatusIcon status={first.status} className="mr-1 inline align-text-bottom" />
            ) : null}
            {first.status_word}
          </span>
        </>
      ) : null}
    </StatusText>
  )
}
