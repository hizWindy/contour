/**
 * What Actions asks for first, while its code downloads: where the meeting's week is, for its
 * tile of my actions this week. Part 5 starts the list's first read here too. The module loads
 * this file late (`latePrefetch` in `module.tsx`).
 */
import type { PrefetchArgs } from '@/shell/crumbs'
import { prefetchNow } from '../now-prefetch'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
}
