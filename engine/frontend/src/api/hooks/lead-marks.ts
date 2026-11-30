/**
 * Would call and Wouldn't call (PLAN-V29 T1-4): the change of a lead's mark, from its card or its
 * row on Results. It has a file of its own, out of `./index`, because that file is in the first
 * visit and only the Lead Finder's pages mark a lead (like `./call-notes`). The counts' read,
 * `leadMarksQueryOptions`, stays in `./leads`, since the Results page's early requests use it.
 */
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { LeadDetail, LeadPage, UsefulReason } from '../types'

export interface MarkLeadVariables {
  leadId: string
  /** The mark: true is Would call, false is Wouldn't call, and null clears it. */
  useful: boolean | null
  /** Why not, with Wouldn't call only. The other marks have none, so it is sent as null. */
  reason: UsefulReason | null
}

/** A lead's mark as it was before a change, for the roll back. Null when no copy had the lead. */
interface MarkContext {
  before: { useful: boolean | null; reason: UsefulReason | null } | null
  /** A list was loading when the mark started: it was stopped, so it is asked for again. */
  listsWereLoading: boolean
}

const MARK_KEY = [...queryKeys.leads.all, 'mark'] as const

/** How many marks of this lead are on their way, this one included while it settles. */
function marksOnTheirWay(client: QueryClient, leadId: string): number {
  return client.isMutating({
    mutationKey: MARK_KEY,
    predicate: (mutation) =>
      (mutation.state.variables as MarkLeadVariables | undefined)?.leadId === leadId,
  })
}

/** The mark's two fields, as the server keeps them: only Wouldn't call has a reason. */
function withMark<Lead extends { useful: boolean | null; useful_reason?: UsefulReason | null }>(
  lead: Lead,
  useful: boolean | null,
  reason: UsefulReason | null,
): Lead {
  return { ...lead, useful, useful_reason: useful === false ? reason : null }
}

/** Puts a lead's mark on its card and on its row in every list in the cache. */
function putMark(
  client: QueryClient,
  leadId: string,
  useful: boolean | null,
  reason: UsefulReason | null,
  card = true,
): void {
  client.setQueriesData<LeadPage>({ queryKey: queryKeys.leads.lists() }, (page) =>
    page
      ? {
          ...page,
          items: page.items.map((row) => (row.id === leadId ? withMark(row, useful, reason) : row)),
        }
      : page,
  )
  if (!card) return
  const key = queryKeys.leads.detail(leadId)
  const lead = client.getQueryData<LeadDetail>(key)
  if (lead) client.setQueryData(key, withMark(lead, useful, reason))
}

/** The lead's mark in the cache now: from its card, else from the first list that has its row. */
function markInCache(client: QueryClient, leadId: string): MarkContext['before'] {
  const lead = client.getQueryData<LeadDetail>(queryKeys.leads.detail(leadId))
  if (lead) return { useful: lead.useful, reason: lead.useful_reason ?? null }
  for (const [, page] of client.getQueriesData<LeadPage>({ queryKey: queryKeys.leads.lists() })) {
    const row = page?.items.find((item) => item.id === leadId)
    if (row) return { useful: row.useful, reason: row.useful_reason ?? null }
  }
  return null
}

/**
 * Marks a lead Would call or Wouldn't call (with why not), or clears the mark (PLAN-V29 T1-4),
 * from its card or its row on Results.
 *
 * It acts at once (DESIGN.md "Actions and forms"): the card and the row show the new mark before
 * the server answers, and if the server says no, both go back as they were. The lists aren't read
 * again after a mark, because the table dims while it reloads: the server's answer is put on the
 * row instead, and the lists only count as old, for the next time they show. The marks' counts
 * are read again. Two marks of one lead on their way: only the last one to settle writes.
 */
export function useMarkLead() {
  const client = useQueryClient()
  return useMutation<LeadDetail, ApiProblem, MarkLeadVariables, MarkContext>({
    mutationKey: MARK_KEY,
    mutationFn: async ({ leadId, useful, reason }) =>
      unwrap(
        await api.PATCH('/lead-finder/leads/{lead_id}', {
          params: { path: { lead_id: leadId } },
          // Both fields every time, so an Undo puts back exactly what was there.
          body: { useful, useful_reason: useful === false ? reason : null },
        }),
      ),
    onMutate: async ({ leadId, useful, reason }) => {
      // An older answer on its way must not land on top of the mark.
      const listsWereLoading = client.isFetching({ queryKey: queryKeys.leads.lists() }) > 0
      await client.cancelQueries({ queryKey: queryKeys.leads.lists() })
      await client.cancelQueries({ queryKey: queryKeys.leads.detail(leadId) })
      const before = markInCache(client, leadId)
      putMark(client, leadId, useful, reason)
      return { before, listsWereLoading }
    },
    onError: (_problem, { leadId }, context) => {
      if (context?.before && marksOnTheirWay(client, leadId) <= 1) {
        putMark(client, leadId, context.before.useful, context.before.reason)
      }
      // What the server has now, whatever went wrong.
      void client.invalidateQueries({ queryKey: queryKeys.leads.lists() })
      void client.invalidateQueries({ queryKey: queryKeys.leads.detail(leadId) })
    },
    onSuccess: (lead) => {
      if (marksOnTheirWay(client, lead.id) <= 1) {
        client.setQueryData(queryKeys.leads.detail(lead.id), lead)
        putMark(client, lead.id, lead.useful, lead.useful_reason ?? null, false)
      }
    },
    onSettled: (_lead, problem, { leadId }, context) => {
      void client.invalidateQueries({ queryKey: queryKeys.leads.allMarks() })
      if (problem || marksOnTheirWay(client, leadId) > 1) return
      void client.invalidateQueries({
        queryKey: queryKeys.leads.lists(),
        // A list that was loading was stopped above, so it is asked for again now.
        refetchType: context?.listsWereLoading ? 'active' : 'none',
      })
    },
  })
}
