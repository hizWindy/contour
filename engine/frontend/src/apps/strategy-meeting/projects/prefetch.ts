/**
 * What Key projects asks for first, while its code downloads: where the meeting's week is, for
 * its Now tile. Part 2 starts the list's first read here too. The module loads this file late
 * (`latePrefetch` in `module.tsx`), so a page's reads stay out of the first visit.
 */
import type { PrefetchArgs } from '@/shell/crumbs'
import { prefetchNow } from '../now-prefetch'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
}
