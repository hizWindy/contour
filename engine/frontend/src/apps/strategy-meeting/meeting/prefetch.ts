/**
 * What the meeting screen asks for first, while its code downloads: where the meeting's week is,
 * for its day in the title. Part 4 starts the open meeting's first read here. The router loads
 * this file late (`latePrefetch` in `module.tsx`).
 */
import type { PrefetchArgs } from '@/shell/crumbs'
import { prefetchNow } from '../now-prefetch'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
}
