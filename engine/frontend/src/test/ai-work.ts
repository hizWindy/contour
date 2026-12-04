/**
 * What the top bar holds, for a page's test (PLAN-V31 T2-4): these tasks are the person's own,
 * running. A page says "You can leave this page. We'll tell you when it's done." only for them
 * (`useAiWorkFollows`), never for a schedule's, a teammate's or a morning job's.
 */
import type { QueryClient } from '@tanstack/react-query'
import { aiWorkKey, type AiWorkItem, type AiWorkOut } from '@/api/hooks/ai-work'

export function followAiWork(
  queryClient: QueryClient,
  ...tasks: readonly Pick<AiWorkItem, 'kind' | 'id'>[]
): void {
  const items = tasks.map(({ kind, id }): AiWorkItem => ({
    kind,
    id,
    subject: 'Northwind',
    stage: null,
    steps: null,
    status: 'running',
    started_at: new Date().toISOString(),
    finished_at: null,
    error: null,
    link: '/',
  }))
  queryClient.setQueryData<AiWorkOut>(aiWorkKey(), { items, running: items.length })
}
