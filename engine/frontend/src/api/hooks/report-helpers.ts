/**
 * Reporting's AI helpers (PLAN-V35 T5-4 to T5-6): the types of a report's note, Ask your numbers,
 * and Leads that worked. A file of its own, out of `./index`, which is in the first visit: only
 * Reporting, the Assistant's numbers card and Admin's Search log load it.
 *
 * - **A report's note** (What changed) comes with the report itself (`DashboardOut.note`): there
 *   is nothing to ask for here, only its types.
 * - **Ask your numbers:** the questions it can answer for me (`GET /dashboards/ask`, free), and one
 *   question (`POST /dashboards/ask`). A question picked by its key is counted by code alone. One
 *   typed in my own words may ask AI to pick a question from the list, never to count. The server
 *   always answers 200 with a `status`, so a refusal is words to show, not an error.
 * - **Leads that worked** (`GET /dashboards/bd/leads-worked`, free): saved months, read as they are.
 */
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type ReportNote = Schemas['ReportNoteOut']
export type ReportNoteLine = Schemas['ReportNoteLine']
export type ReportNoteAction = Schemas['ReportNoteAction']

export type NumbersList = Schemas['NumbersListOut']
export type NumbersQuestion = Schemas['NumbersQuestion']
export type NumbersAsk = Schemas['NumbersAskIn']
export type NumbersAnswer = Schemas['NumbersAnswer']
export type NumbersStatus = NumbersAnswer['status']
export type NumbersScope = NonNullable<NumbersAnswer['scope']>
export type NumbersWhen = NonNullable<NumbersAnswer['when']>

export type LeadsWorked = Schemas['LeadsWorkedOut']
export type LeadsWorkedGroup = Schemas['LeadsWorkedGroup']
export type LeadsWorkedPick = Schemas['LeadsWorkedPick']

/** The list changes only with my ticks or the switch: five minutes is fresh enough. */
const LIST_FRESH_MS = 5 * 60_000

function askKey() {
  return [...queryKeys.dashboards.all, 'ask'] as const
}

function leadsWorkedKey() {
  return [...queryKeys.dashboards.all, 'leads-worked'] as const
}

/** What Ask your numbers can answer for me, and whether it is switched on. */
export function numbersListQueryOptions() {
  return queryOptions({
    queryKey: askKey(),
    queryFn: async ({ signal }): Promise<NumbersList> =>
      unwrap(await api.GET('/dashboards/ask', { signal })),
    staleTime: LIST_FRESH_MS,
  })
}

export function useNumbersList(enabled = true) {
  return useQuery({ ...numbersListQueryOptions(), enabled })
}

/**
 * One question for Ask your numbers. The answer always comes back with a `status`; only a lost
 * connection or a server fault is an error here.
 */
export function useAskNumbers() {
  return useMutation<NumbersAnswer, ApiProblem, NumbersAsk>({
    mutationFn: async (body) => unwrap(await api.POST('/dashboards/ask', { body })),
  })
}

/**
 * What goes to the server for one question: only what the person chose. Whose numbers and when
 * are left out at "Whole team" and "Now", so a typed question's own words can still ask for "my
 * calls" or "a week ago", and the server's defaults are the same two.
 */
export function askBody(
  what: { question: string } | { text: string },
  scope: NumbersScope,
  when: NumbersWhen,
): NumbersAsk {
  return {
    ...what,
    ...(scope === 'me' ? { scope } : {}),
    ...(when === 'week_ago' ? { when } : {}),
  }
}

/** Leads that worked, under BD pipeline: the saved months, as they are. */
export function leadsWorkedQueryOptions() {
  return queryOptions({
    queryKey: leadsWorkedKey(),
    queryFn: async ({ signal }): Promise<LeadsWorked> =>
      unwrap(await api.GET('/dashboards/bd/leads-worked', { signal })),
    staleTime: LIST_FRESH_MS,
  })
}

export function useLeadsWorked(enabled = true) {
  return useQuery({ ...leadsWorkedQueryOptions(), enabled })
}
