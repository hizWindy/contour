import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { melbourneDate } from '@/lib/format'
import { api, isMissing, unwrap, type ApiProblem } from '../client'
import { CACHE_TIMES, queryKeys } from '../query'
import type { HubSpotPick, LeadDetail, LeadPatch, QueryOf, Run } from '../types'

/** A page of leads for the results table. */
export function leadsQueryOptions(query: QueryOf<'list_leads'> = {}) {
  return queryOptions({
    queryKey: queryKeys.leads.list(query),
    queryFn: async ({ signal }) =>
      // Until PLAN-V16 M1: the tier, confidence and exclusion of a row are in `v16.ts`.
      unwrap(await api.GET('/lead-finder/leads', { params: { query }, signal })),
  })
}

/** A page of leads for the results table. The previous page stays while the next one loads. */
export function useLeads(query: QueryOf<'list_leads'> = {}) {
  return useQuery({ ...leadsQueryOptions(query), placeholderData: keepPreviousData })
}

/** Filter options with counts. Pass the same filters as the table. */
export function leadFacetsQueryOptions(query: QueryOf<'lead_facets'> = {}) {
  return queryOptions({
    queryKey: queryKeys.leads.facets(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/lead-finder/leads/facets', { params: { query }, signal })),
    ...CACHE_TIMES.counts,
  })
}

export function useLeadFacets(query: QueryOf<'lead_facets'> = {}) {
  return useQuery({ ...leadFacetsQueryOptions(query), placeholderData: keepPreviousData })
}

/** The pins for the map (up to 2000, with approximate places). */
export function leadMapQueryOptions(query: QueryOf<'lead_map'> = {}) {
  return queryOptions({
    queryKey: queryKeys.leads.map(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/lead-finder/leads/map', { params: { query }, signal })),
  })
}

/** `enabled: false` asks for nothing, for a page that shows the map only in one of its views. */
export function useLeadMap(query: QueryOf<'lead_map'> = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    ...leadMapQueryOptions(query),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

/**
 * Would call, Wouldn't call (with each reason) and not marked (PLAN-V29 T1-4). Pass the filters
 * the page lists its leads with: Results' own, or a run's id and the run page's tiers. A Viewer
 * may read them.
 */
export function leadMarksQueryOptions(query: QueryOf<'lead_marks'> = {}) {
  return queryOptions({
    queryKey: queryKeys.leads.marks(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/lead-finder/leads/marks', { params: { query }, signal })),
    ...CACHE_TIMES.counts,
  })
}

/** The counts stay on screen while the next ones load (a filter changed), so nothing jumps. */
export function useLeadMarks(query: QueryOf<'lead_marks'> = {}) {
  return useQuery({ ...leadMarksQueryOptions(query), placeholderData: keepPreviousData })
}

/**
 * A lead changed, or a run found more: the lists, the filter counts, the map and the marks read
 * again the next time they are shown (or now, if they are on screen). The marks count the leads
 * a list's filters match, so a new status or a new lead changes them too.
 */
export function refreshLeads(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.lists() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.allFacets() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.allMaps() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.allMarks() })
}

export interface LeadsCsv {
  blob: Blob
  filename: string
}

/**
 * The leads that match, as a CSV file (`GET /leads/export`, at most 2000 rows). It goes through
 * fetch, not a link, so a problem (a 413 `too_many_rows`) is thrown as an `ApiProblem` and can be
 * shown as a toast. The file name comes from the backend, or `leads-YYYY-MM-DD.csv`.
 */
export async function fetchLeadsCsv(query: QueryOf<'export_leads'> = {}): Promise<LeadsCsv> {
  const result = await api.GET('/lead-finder/leads/export', { params: { query }, parseAs: 'blob' })
  const blob = unwrap(result)
  return { blob, filename: csvName(result.response.headers.get('content-disposition')) }
}

/** The file name in a `Content-Disposition` header, kept to safe characters. */
export function csvName(header: string | null): string {
  const named = /filename="?([^";]+)"?/i.exec(header ?? '')?.[1] ?? ''
  const safe = named.replace(/[^\w.-]/g, '').replace(/^\.+/, '')
  return safe.endsWith('.csv') && safe.length > 4 ? safe : `leads-${melbourneDate()}.csv`
}

/** One lead with its card. The key is `queryKeys.leads.detail(leadId)`. */
export function leadQueryOptions(leadId: string) {
  return queryOptions({
    queryKey: queryKeys.leads.detail(leadId),
    queryFn: async ({ signal }) =>
      // Until PLAN-V16 M1: the card's new fields are in `v16.ts`.
      unwrap(
        await api.GET('/lead-finder/leads/{lead_id}', {
          params: { path: { lead_id: leadId } },
          signal,
        }),
      ),
  })
}

export interface UseLeadOptions {
  /**
   * The lead's own page: a 403 or 404 shows the full No access or Not found page (the route's
   * error page, PLAN-V15 T2-4) instead of a box. The Results side panel leaves this off.
   */
  missingIsPage?: boolean
}

export function useLead(leadId: string | undefined, options: UseLeadOptions = {}) {
  return useQuery({
    ...leadQueryOptions(leadId ?? ''),
    enabled: leadId !== undefined && leadId !== '',
    throwOnError: options.missingIsPage ? isMissing : false,
  })
}

/** Look-alike deals and leads. `basis: "none"` means the lead has no profile yet. */
export function useLeadSimilar(leadId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.leads.similar(leadId ?? ''),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/lead-finder/leads/{lead_id}/similar', {
          params: { path: { lead_id: leadId ?? '' } },
          signal,
        }),
      ),
    enabled: leadId !== undefined && leadId !== '',
  })
}

export interface PatchLeadVariables {
  leadId: string
  /** A merge patch: a field left out is unchanged, and `null` clears it. */
  patch: LeadPatch
}

/**
 * Changes a lead (status, reject reason, note, useful). It returns the updated lead and puts it
 * in the cache. For an Undo, send the exact previous values.
 */
export function usePatchLead() {
  const queryClient = useQueryClient()
  return useMutation<LeadDetail, ApiProblem, PatchLeadVariables>({
    mutationFn: async ({ leadId, patch }) =>
      // Until PLAN-V16 M1, like `leadQueryOptions`.
      unwrap(
        await api.PATCH('/lead-finder/leads/{lead_id}', {
          params: { path: { lead_id: leadId } },
          body: patch,
        }),
      ),
    onSuccess: (lead) => {
      queryClient.setQueryData(queryKeys.leads.detail(lead.id), lead)
      refreshLeads(queryClient)
    },
  })
}

/**
 * Judges an excluded lead again without its exclusion (PLAN-V16 T3-4). It is free (no Claude) and
 * the backend records who did it. It returns the lead judged again and puts it in the cache.
 */
export function useOverrideExclusion() {
  const queryClient = useQueryClient()
  return useMutation<LeadDetail, ApiProblem, string>({
    mutationFn: async (leadId) =>
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/override-exclusion', {
          params: { path: { lead_id: leadId } },
        }),
      ),
    onSuccess: (lead) => {
      queryClient.setQueryData(queryKeys.leads.detail(lead.id), lead)
      refreshLeads(queryClient)
    },
  })
}

export interface PickHubSpotMatchVariables {
  leadId: string
  /** `{ pick: 'same', hubspot_id }` for one of the lead's candidates, or `{ pick: 'new' }`. */
  pick: HubSpotPick
}

/**
 * Settles a possible HubSpot match (PLAN-V27 T1-3): "Same company" links the lead to one of its
 * candidates, and "It's new" says HubSpot doesn't have it. Free: the backend judges the card again
 * with its saved facts and records who settled it. It returns the lead and puts it in the cache,
 * and the lists read again, since a linked lead may now hide behind Results' "In HubSpot" chip.
 *
 * A 409 `not_a_maybe` means someone settled it first: the card reads again to show what they chose.
 */
export function usePickHubSpotMatch() {
  const queryClient = useQueryClient()
  return useMutation<LeadDetail, ApiProblem, PickHubSpotMatchVariables>({
    mutationFn: async ({ leadId, pick }) =>
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/hubspot-match', {
          params: { path: { lead_id: leadId } },
          body: pick,
        }),
      ),
    onSuccess: (lead) => {
      queryClient.setQueryData(queryKeys.leads.detail(lead.id), lead)
      refreshLeads(queryClient)
    },
    onError: (problem, { leadId }) => {
      if (problem.code === 'not_a_maybe') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.leads.detail(leadId) })
        refreshLeads(queryClient)
      }
    },
  })
}

/** Researches the company again. It starts a one-company run and returns it. Costs money. */
export function useRecheckLead() {
  const queryClient = useQueryClient()
  return useMutation<Run, ApiProblem, string>({
    mutationFn: async (leadId) =>
      // Until PLAN-V16 M1: the run's new fields are in `v16.ts`.
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/recheck', {
          params: { path: { lead_id: leadId } },
        }),
      ),
    onSuccess: (run) => {
      queryClient.setQueryData(queryKeys.runs.detail(run.id), run)
      void queryClient.invalidateQueries({ queryKey: queryKeys.runs.lists() })
    },
  })
}
