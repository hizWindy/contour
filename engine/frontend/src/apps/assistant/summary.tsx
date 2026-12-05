/**
 * The Assistant's status line (PLAN-V33 T5-1, choice 33), from Today's own answer, the same read as
 * Home's "Needs you today": its facts are in `status.ts`. Loaded late (`lateSummary`), with
 * Today's hooks, so the first visit stays as it was.
 */
import { useToday } from '@/api/hooks/assistant'
import { useCan } from '@/auth/can'
import { StatusLine, StatusRoom } from '@/shell/status-line'
import { assistantFacts } from './status'

function TodayLine() {
  const today = useToday()
  if (today.data === undefined) return today.isError ? null : <StatusRoom />
  return <StatusLine facts={assistantFacts(today.data)} />
}

/** Only with the Call logs or the Meetings tick, as the project itself. */
export default function AssistantSummary() {
  return useCan('companies.call_logs', 'companies.meetings') ? <TodayLine /> : null
}
