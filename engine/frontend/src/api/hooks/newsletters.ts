/**
 * Admin's Newsletters tab (PLAN-V34 T3-4, choice 21): each outlet in the outlets file, its kind,
 * on or off, when it was last read, and the items read and companies found in the last 30 days.
 * Read only, free, and for the Platform admin only, like the other Sources routes.
 *
 * It has a file of its own, out of `./index`, because that file is in the first visit and only
 * this Admin tab reads the newsletters.
 */
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type NewsletterList = Schemas['NewsletterList']
export type NewsletterOut = Schemas['NewsletterOut']
export type NewsletterKind = NewsletterOut['kind']

/** Under the sources' own key, so reading the sources again reads the newsletters too. */
export const NEWSLETTERS_KEY = [...queryKeys.sources.all, 'newsletters'] as const

export function newslettersQueryOptions() {
  return queryOptions({
    queryKey: NEWSLETTERS_KEY,
    queryFn: async ({ signal }) => unwrap(await api.GET('/sources/newsletters', { signal })),
  })
}

export function useNewsletters() {
  return useQuery(newslettersQueryOptions())
}
