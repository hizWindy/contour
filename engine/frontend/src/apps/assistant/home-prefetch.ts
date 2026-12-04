/**
 * What Home's "Needs you today" asks for, started while Home's code downloads (PLAN-V31 T3-2, as
 * the other projects' Home cards do: `AppModule.prefetchSummary`). It asks with Today's own query
 * options, so Today, the Assistant's card and Home share one read. A file of its own, loaded late,
 * so Today's hooks stay out of the first visit. Home starts it only for someone who sees the
 * Assistant, whose ticks Today's answer needs.
 */
import type { QueryClient } from '@tanstack/react-query'
import { todayQueryOptions } from '@/api/hooks/assistant'

export function prefetchToday(client: QueryClient): void {
  void client.prefetchQuery(todayQueryOptions())
}
