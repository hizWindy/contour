/**
 * Finance's claims (PLAN-V35 Part 2): its reads and its changes. A file of its own, out of
 * `./index`, which is in the first visit: only Finance's pages, its Home lines and its late
 * prefetch load it.
 *
 * - **Anyone signed in** reads their own claims (`GET /finance/claims`), what the New claim form
 *   needs (`/finance/claims/form`) and the client jobs to pick (`/finance/jobs`), and sends,
 *   changes and withdraws their own claims. A claim goes as a form with its receipt beside it.
 * - **An approver** (the "Approve claims" tick) reads everyone's (`/finance/approver/claims`, with
 *   the list's own filters) and approves, undoes, pays and sends back. A batch answers `done` and
 *   `skipped`, each skipped claim with why.
 * - **An approver decides what they read.** Each decision names its claim with the change mark
 *   (`updated_at`) of the row or panel on screen (`seenOf`). A claim that changed since then is
 *   left as it was (`changed`), and is read again at once, so the screen shows it as it is now.
 * - **Money is text.** An amount is a Decimal string ("84.50") both ways: nothing here makes a
 *   number of it.
 * - **After a change** the lists and the claim are read again, and so are Today and Home's "Needs
 *   you today" (`todayItemsChanged`): approving, paying, sending back or sending again clears an
 *   item there. All of it is free: our own tables, no AI and no HubSpot.
 *
 * Every key starts with `finance`, and `claims` under it, so Card coding (Part 3) adds its own
 * beside them.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import type { QueryOf, Schemas } from '../types'
import { todayItemsChanged } from './assistant'

export type Claim = Schemas['ClaimOut']
export type ClaimStatus = Claim['status']
export type ClaimFlag = Claim['flags'][number]
export type ClaimAction = Claim['actions'][number]
export type ClaimCategory = Schemas['CategoryOut']
export type ClaimJob = Schemas['ClaimJobOut']
export type ClaimFormInfo = Schemas['ClaimFormOut']
export type ClaimsPage = Schemas['ClaimsOut']
export type ApproverClaims = Schemas['ApproverClaimsOut']
export type ClaimBatch = Schemas['BatchOut']
export type ClaimSkipped = Schemas['SkippedOut']
/** A claim an approver decides: its id, and the change mark they last read for it. */
export type ClaimSeen = Schemas['ClaimSeenIn']
export type ClaimPatch = Schemas['ClaimPatch']
export type JobPick = Schemas['JobPickOut']
export type JobKind = JobPick['kind']
export type PersonRef = Schemas['PersonRef']

export type MyClaimsQuery = NonNullable<QueryOf<'list_my_claims'>>
export type ApproverQuery = NonNullable<QueryOf<'list_claims'>>

/** How many claims a page of either list holds. */
export const CLAIMS_PAGE = 25

export const financeKeys = {
  all: ['finance'] as const,
  claims: () => ['finance', 'claims'] as const,
  form: () => ['finance', 'claims', 'form'] as const,
  jobs: (q: string) => ['finance', 'claims', 'jobs', q] as const,
  /** My own claims: every page and filter. */
  mine: () => ['finance', 'claims', 'mine'] as const,
  myList: (query: MyClaimsQuery) => ['finance', 'claims', 'mine', query] as const,
  /** Everyone's claims, for an approver: every page and filter. */
  approver: () => ['finance', 'claims', 'approver'] as const,
  approverList: (query: ApproverQuery) => ['finance', 'claims', 'approver', query] as const,
  claim: (id: string) => ['finance', 'claims', 'one', id] as const,
  /** Card coding (Part 3): its own keys are built on this one, in `./finance-card`. */
  card: () => ['finance', 'card'] as const,
}

/** The categories, the limits and whether a claim can be sent. It changes rarely. */
export function claimFormQueryOptions() {
  return queryOptions({
    queryKey: financeKeys.form(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/finance/claims/form', { signal })),
    staleTime: 5 * 60_000,
  })
}

export function useClaimForm(enabled = true) {
  return useQuery({ ...claimFormQueryOptions(), enabled })
}

/** A page of my own claims, the newest sent first. */
export function myClaimsQueryOptions(query: MyClaimsQuery = {}) {
  return queryOptions({
    queryKey: financeKeys.myList(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/finance/claims', { params: { query }, signal })),
  })
}

/** The page on screen stays while the next one loads (another step, another page). */
export function useMyClaims(query: MyClaimsQuery = {}, enabled = true) {
  return useQuery({ ...myClaimsQueryOptions(query), placeholderData: keepPreviousData, enabled })
}

/** A page of everyone's claims, with the list's own filters. */
export function approverClaimsQueryOptions(query: ApproverQuery = {}) {
  return queryOptions({
    queryKey: financeKeys.approverList(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/finance/approver/claims', { params: { query }, signal })),
  })
}

export function useApproverClaims(query: ApproverQuery = {}, enabled = true) {
  return useQuery({
    ...approverClaimsQueryOptions(query),
    placeholderData: keepPreviousData,
    enabled,
  })
}

/** One claim, for its own person or an approver. A claim a list already holds shows at once. */
export function useClaim(id: string | null, known?: Claim) {
  return useQuery({
    queryKey: financeKeys.claim(id ?? ''),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/finance/claims/{claim_id}', {
          params: { path: { claim_id: id ?? '' } },
          signal,
        }),
      ),
    enabled: id !== null,
    // A claim that isn't there, or isn't this person's, stays so: no second try.
    retry: false,
    placeholderData: known && known.id === id ? known : undefined,
  })
}

/** The fewest letters the job search asks the server with. Under it, only the fixed picks show. */
export const JOB_SEARCH_MIN = 2

/**
 * The client jobs to pick from, for what was typed: Ops jobs, then HubSpot companies, then "No
 * client (office cost)". Under two letters the word isn't sent, so the server gives the picks
 * that need none.
 */
export function useJobPicks(typed: string, enabled = true) {
  const q = typed.trim().length >= JOB_SEARCH_MIN ? typed.trim() : ''
  return useQuery({
    queryKey: financeKeys.jobs(q),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/finance/jobs', { params: { query: q ? { q } : {} }, signal })),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

/** What a new claim holds, as the form has it. Money is the text the person typed, tidied. */
export interface ClaimDraft {
  spent_on: string
  what_for: string
  category: string
  /** A$, like "84.50": text, never a number. */
  amount: string
  /** "0.00" for no GST. Null: the server works it out (the amount divided by 11). */
  gst: string | null
  job_kind: JobKind
  job_id: string | null
  note: string
  file: File | null
}

/** The form a new claim goes in. Exported so a test can read it back. */
export function claimForm(draft: ClaimDraft): FormData {
  const form = new FormData()
  form.append('spent_on', draft.spent_on)
  form.append('what_for', draft.what_for)
  form.append('category', draft.category)
  form.append('amount', draft.amount)
  if (draft.gst !== null) form.append('gst', draft.gst)
  form.append('job_kind', draft.job_kind)
  if (draft.job_kind !== 'none' && draft.job_id !== null) form.append('job_id', draft.job_id)
  if (draft.note.trim() !== '') form.append('note', draft.note.trim())
  if (draft.file) form.append('file', draft.file, draft.file.name)
  return form
}

/** The form a receipt goes in, alone. */
export function receiptForm(file: File): FormData {
  const form = new FormData()
  form.append('file', file, file.name)
  return form
}

/**
 * After any change to a claim: both lists, the claim itself and Today's items are read again. The
 * answer is kept at once, so the panel shows the new step without a wait.
 */
export function claimsChanged(client: QueryClient, changed: readonly Claim[] = []): void {
  for (const claim of changed) {
    client.setQueryData(financeKeys.claim(claim.id), claim)
  }
  void client.invalidateQueries({ queryKey: financeKeys.mine() })
  void client.invalidateQueries({ queryKey: financeKeys.approver() })
  todayItemsChanged(client)
}

/** Sends a new claim, with its receipt if there is one. */
export function useSendClaim() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, ClaimDraft>({
    mutationFn: async (draft) =>
      unwrap(
        await api.POST('/finance/claims', {
          // openapi-typescript types the file as a string: the real form is built below, and the
          // browser sets the content type and its boundary itself.
          body: {
            spent_on: draft.spent_on,
            what_for: draft.what_for,
            category: draft.category,
            amount: draft.amount,
            job_kind: draft.job_kind,
          },
          bodySerializer: () => claimForm(draft),
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
  })
}

/** Changes my own claim. A sent-back claim is sent again by any change, an empty one too. */
export function useChangeClaim() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, { id: string; patch: ClaimPatch }>({
    mutationFn: async ({ id, patch }) =>
      unwrap(
        await api.PATCH('/finance/claims/{claim_id}', {
          params: { path: { claim_id: id } },
          body: patch,
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
  })
}

export function useWithdrawClaim() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) =>
      unwrap(
        await api.POST('/finance/claims/{claim_id}/withdraw', {
          params: { path: { claim_id: id } },
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
  })
}

/** Adds my claim's receipt, or swaps the one it has. */
export function usePutReceipt() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, { id: string; file: File }>({
    mutationFn: async ({ id, file }) =>
      unwrap(
        await api.PUT('/finance/claims/{claim_id}/receipt', {
          params: { path: { claim_id: id } },
          body: { file: file.name },
          bodySerializer: () => receiptForm(file),
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
  })
}

export function useRemoveReceipt() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) =>
      unwrap(
        await api.DELETE('/finance/claims/{claim_id}/receipt', {
          params: { path: { claim_id: id } },
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
  })
}

/** The most claims one approve, undo or mark paid takes (the server's `BATCH_MAX`). */
export const BATCH_MAX = 100

/**
 * A claim as a decision names it: its id, and its change mark as the row or panel on screen has
 * it. The mark goes back as the text it came as: it is never read as a time here.
 */
export function seenOf(claim: Pick<Claim, 'id' | 'updated_at'>): ClaimSeen {
  return { id: claim.id, updated_at: claim.updated_at }
}

/**
 * After a batch: the changed claims are kept and the lists read again (`claimsChanged`), and
 * each claim the batch left as it was is read again too, so its panel shows it as it is now.
 */
export function batchDone(client: QueryClient, batch: ClaimBatch): void {
  claimsChanged(client, batch.done)
  for (const left of batch.skipped) {
    void client.invalidateQueries({ queryKey: financeKeys.claim(left.id) })
  }
}

export function useApproveClaims() {
  const client = useQueryClient()
  return useMutation<ClaimBatch, ApiProblem, { claims: ClaimSeen[] }>({
    mutationFn: async ({ claims }) =>
      unwrap(await api.POST('/finance/approver/claims/approve', { body: { claims } })),
    onSuccess: (batch) => {
      batchDone(client, batch)
    },
  })
}

export function useUndoApprove() {
  const client = useQueryClient()
  return useMutation<ClaimBatch, ApiProblem, { claims: ClaimSeen[] }>({
    mutationFn: async ({ claims }) =>
      unwrap(await api.POST('/finance/approver/claims/undo-approve', { body: { claims } })),
    onSuccess: (batch) => {
      batchDone(client, batch)
    },
  })
}

/** Marks claims paid. `paidOn` is a day (YYYY-MM-DD); left out, the server uses today. */
export function usePayClaims() {
  const client = useQueryClient()
  return useMutation<ClaimBatch, ApiProblem, { claims: ClaimSeen[]; paidOn: string | null }>({
    mutationFn: async ({ claims, paidOn }) =>
      unwrap(
        await api.POST('/finance/approver/claims/pay', {
          body: paidOn === null ? { claims } : { claims, paid_on: paidOn },
        }),
      ),
    onSuccess: (batch) => {
      batchDone(client, batch)
    },
  })
}

/**
 * Sends one claim back to its person, with what needs fixing. `claim` is the claim as the
 * approver reads it: its change mark goes with the note. A claim that isn't in that step any
 * more, or changed since (409), is read again, so the panel and the list show it as it is now.
 */
export function useSendBack() {
  const client = useQueryClient()
  return useMutation<Claim, ApiProblem, { claim: ClaimSeen; note: string }>({
    mutationFn: async ({ claim, note }) =>
      unwrap(
        await api.POST('/finance/approver/claims/{claim_id}/send-back', {
          params: { path: { claim_id: claim.id } },
          body: { note, updated_at: claim.updated_at },
        }),
      ),
    onSuccess: (claim) => {
      claimsChanged(client, [claim])
    },
    onError: (problem, { claim }) => {
      if (problem.status !== 409) return
      void client.invalidateQueries({ queryKey: financeKeys.claim(claim.id) })
      void client.invalidateQueries({ queryKey: financeKeys.approver() })
    },
  })
}

export interface PayRunFile {
  blob: Blob
  filename: string
}

/** The file's name from the server's header, or a plain one. Only safe letters are kept. */
function csvName(header: string | null): string {
  const named = /filename="?([^";]+)"?/i.exec(header ?? '')?.[1] ?? ''
  const safe = named.replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '')
  return safe.toLowerCase().endsWith('.csv') ? safe : 'pay-run.csv'
}

/** The pay run: every approved claim not paid yet, as a CSV file. Throws the `ApiProblem`. */
export async function fetchPayRun(): Promise<PayRunFile> {
  const result = await api.GET('/finance/approver/pay-run.csv', { parseAs: 'blob' })
  const blob = unwrap(result)
  return { blob, filename: csvName(result.response.headers.get('content-disposition')) }
}
