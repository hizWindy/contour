/**
 * The header's Summary (PLAN-V41 T2-7), got ready before the press, so its panel opens with no wait:
 * its words are read from our own tables, which costs nothing and asks AI nothing, and its code is
 * downloaded.
 *
 * Both start once the page has nothing better to do, and at once on the way to the button (its
 * hover or focus). Other days ask again only when they stay on the screen for a moment.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'
import { warmWeekSummary } from '@/api/hooks/week-summary'
import { whenIdle } from '@/lib/idle'

/** `week`: the Monday of the week to get ready, or null for nothing. Returns what starts it now. */
export function useSummaryAhead(week: string | null): () => void {
  const client = useQueryClient()
  const warm = useCallback((): void => {
    if (week === null) return
    warmWeekSummary(client, week)
    void import('./week-summary').catch(() => undefined)
  }, [client, week])
  useEffect(() => (week === null ? undefined : whenIdle(warm)), [week, warm])
  return warm
}
