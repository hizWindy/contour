/**
 * What Status updates asks for first, while its code downloads: where the meeting's week is, for
 * its tile of who is ready. Part 3 starts my updates' first read here too. The module loads this
 * file late (`latePrefetch` in `module.tsx`).
 */
import type { PrefetchArgs } from '@/shell/crumbs'
import { prefetchNow } from '../now-prefetch'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
}
