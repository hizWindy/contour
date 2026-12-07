/**
 * The review page (PLAN-V9 C3), the reject reasons (D1) and the People tab (E1).
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'
import { refreshLeads } from './leads'

export type Review = Schemas['ReviewOut']
export type ReviewResult = Schemas['ReviewResult']
export type ReviewStatusBody = Schemas['ReviewStatusBody']
export type RejectReasonCounts = Schemas['RejectReasonCounts']
export type Person = Schemas['PersonOut']
export type PersonCreated = Schemas['PersonCreatedOut']
export type PersonIn = Schemas['PersonIn']
export type PersonPatch = Schemas['PersonPatch']
export type ResetPassword = Schemas['ResetPasswordOut']
export type ShownPassword = Schemas['ShownPasswordOut']

const KEYS = {
  review: (runId: string) => ['review', runId] as const,
  rejectReasons: (days: number) => ['leads', 'reject-reasons', days] as const,
  people: queryKeys.people.all,
}

/** The review bar for one run: its numbers, and whether HubSpot writing is on. */
export function reviewQueryOptions(runId: string) {
  return queryOptions({
    queryKey: KEYS.review(runId),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/lead-finder/review/{run_id}', {
          params: { path: { run_id: runId } },
          signal,
        }),
      ),
  })
}

export function useReview(runId: string | null) {
  return useQuery({ ...reviewQueryOptions(runId ?? ''), enabled: runId !== null })
}

/** Watch or reject the ticked leads. Each lead gets its own line in the answer. */
export function useReviewStatus() {
  const queryClient = useQueryClient()
  return useMutation<ReviewResult, ApiProblem, ReviewStatusBody>({
    mutationFn: async (body) => unwrap(await api.POST('/lead-finder/review/status', { body })),
    onSuccess: () => {
      refreshLeads(queryClient)
      void queryClient.invalidateQueries({ queryKey: ['leads', 'detail'] })
      void queryClient.invalidateQueries({ queryKey: ['leads', 'reject-reasons'] })
    },
  })
}

/** Approve the ticked leads and send them to HubSpot. Each lead gets its own line. */
export function useReviewSend() {
  const queryClient = useQueryClient()
  return useMutation<ReviewResult, ApiProblem, string[]>({
    mutationFn: async (leadIds) =>
      unwrap(await api.POST('/lead-finder/review/send', { body: { lead_ids: leadIds } })),
    onSuccess: () => {
      refreshLeads(queryClient)
      void queryClient.invalidateQueries({ queryKey: ['leads', 'detail'] })
    },
  })
}

/** How many leads were rejected for each reason over the last `days` days. */
export function useRejectReasons(days = 90) {
  return useQuery({
    queryKey: KEYS.rejectReasons(days),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/lead-finder/leads/reject-reasons', { params: { query: { days } }, signal }),
      ),
  })
}

/** Everyone with an account (Admins only). */
export function usePeople() {
  return useQuery({
    queryKey: KEYS.people,
    queryFn: async ({ signal }) => unwrap(await api.GET('/people', { signal })),
  })
}

export function useAddPerson() {
  const queryClient = useQueryClient()
  return useMutation<PersonCreated, ApiProblem, PersonIn>({
    mutationFn: async (body) => unwrap(await api.POST('/people', { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEYS.people })
    },
  })
}

/**
 * A new password: the one typed in `password`, or a made one. `signOut` false keeps their open
 * browsers signed in (PLAN-V26 choice 6).
 */
export function useResetPersonPassword() {
  const queryClient = useQueryClient()
  return useMutation<
    ResetPassword,
    ApiProblem,
    { userId: string; signOut: boolean; password?: string }
  >({
    mutationFn: async ({ userId, signOut, password }) =>
      unwrap(
        await api.POST('/people/{user_id}/password', {
          params: { path: { user_id: userId } },
          body: password ? { sign_out: signOut, password } : { sign_out: signOut },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEYS.people })
    },
  })
}

/**
 * The password the Platform admin made or typed last, from its encrypted copy (7 Dec 2026). Each
 * look is in the sign-in log, so it is asked for on a click, never kept in the cache.
 */
export function useShowPersonPassword() {
  return useMutation<ShownPassword, ApiProblem, string>({
    mutationFn: async (userId) =>
      unwrap(
        await api.POST('/people/{user_id}/password/show', {
          params: { path: { user_id: userId } },
        }),
      ),
  })
}

/**
 * A HubSpot user's email, read from HubSpot when Add person picks them (7 Dec 2026), to fill in
 * the email. Never cached: only the account made with it keeps it.
 */
export function useHubSpotEmail() {
  return useMutation<string | null, ApiProblem, string>({
    mutationFn: async (ownerId) =>
      unwrap(await api.GET('/people/hubspot-email', { params: { query: { owner_id: ownerId } } }))
        .email,
  })
}

/** Lifts a person's lock and clears the wrong tries (PLAN-V26 choice 9). */
export function useUnlockPerson() {
  const queryClient = useQueryClient()
  return useMutation<Person, ApiProblem, string>({
    mutationFn: async (userId) =>
      unwrap(await api.POST('/people/{user_id}/unlock', { params: { path: { user_id: userId } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEYS.people })
    },
  })
}

export function useChangePerson() {
  const queryClient = useQueryClient()
  return useMutation<Person, ApiProblem, { userId: string; patch: PersonPatch }>({
    mutationFn: async ({ userId, patch }) =>
      unwrap(
        await api.PATCH('/people/{user_id}', {
          params: { path: { user_id: userId } },
          body: patch,
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEYS.people })
      void queryClient.invalidateQueries({ queryKey: ['auth'] })
    },
  })
}
