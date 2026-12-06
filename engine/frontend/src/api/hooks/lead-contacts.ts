/**
 * Get email, Get phone and Save to HubSpot for one person on the lead card's Who to call (PLAN-V34
 * T5-3 to T5-5, choices 37 and 38). A file of its own, out of `./index`: only the lead card uses
 * it, and it loads with it.
 *
 * - **The offer** (`GET /lead-finder/contacts`, for one lead): whether the buttons show (Levi's
 *   switch), what a click costs, whether this month's credits are used up, whether Save to HubSpot
 *   can go now, and why Get email can't be asked for this lead (`held_back`: its company is in
 *   HubSpot, or may be). Free: it asks no outside service.
 * - **Get email:** one request, with the email in its answer.
 * - **Get phone:** the ask answers at once with a lookup's id, and the phone comes later. The
 *   lookup is read again every few seconds while it says `looking_up` ("Looking up…"). The server
 *   keeps it 10 minutes at most.
 * - **Save to HubSpot:** one request, once the card's 5 second hold is over. Never repeated by
 *   itself.
 *
 * **Never kept:** what a click found lives in this page's memory only, under the lead and the
 * person (`queryKeys.leadContacts.found`). It stays while the page is open, through a tab change,
 * and goes when the page closes or the person signs out (sign-out empties the cache). Never in the
 * browser's storage, the address or a log. The requests' own copies go as soon as they end.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, isApiProblem, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { ContactSaveOut, ContactsOffer, EmailOut, PhoneLookupOut, PhoneState } from '../types'

/** The offer counts this month's clicks: a minute is fresh enough between them. */
const OFFER_FRESH_MS = 60_000
/** How often a phone's lookup is read again while Signal Hire looks it up. */
export const PHONE_POLL_MS = 3_000

/** What the clicks found for one person, kept in this page's memory until it closes. */
export interface FoundContact {
  /** Get email's answer: the email, or null when Core Signal has none. */
  email?: { value: string | null; confidence: string | null }
  /**
   * Get phone's lookup: its id while it runs, then the phone (null when there is none). `ended`:
   * the server has no lookup by that id any more, and `words` say why.
   */
  phone?: {
    requestId: string
    state: PhoneState | 'ended'
    value: string | null
    words?: string
  }
  /** How Save to HubSpot went, the last time. Never the email or the phone. */
  saved?: ContactSaveOut
}

/**
 * Whether the buttons show on this lead, what they cost, and whether Save to HubSpot can go now.
 * Asked for the lead, since a company can reach HubSpot after its research.
 */
export function useContactsOffer(leadId: string) {
  return useQuery({
    queryKey: queryKeys.leadContacts.offer(leadId),
    queryFn: async ({ signal }): Promise<ContactsOffer> =>
      unwrap(
        await api.GET('/lead-finder/contacts', {
          params: { query: { lead_id: leadId } },
          signal,
        }),
      ),
    staleTime: OFFER_FRESH_MS,
  })
}

/** What the clicks found for this person, from this page's memory. Never asks the server. */
export function useFoundContact(leadId: string, person: string): FoundContact | undefined {
  const { data } = useQuery<FoundContact>({
    queryKey: queryKeys.leadContacts.found(leadId, person),
    // Filled by the clicks only (`putFound`): it is never fetched.
    queryFn: () => Promise.reject(new Error('Filled by a click only.')),
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  })
  return data
}

function putFound(client: QueryClient, leadId: string, person: string, found: FoundContact): void {
  client.setQueryData<FoundContact>(queryKeys.leadContacts.found(leadId, person), (known) => ({
    ...known,
    ...found,
  }))
}

/** Keeps how a save went, so the row says it through a tab change and isn't saved twice. */
export function putSaved(
  client: QueryClient,
  leadId: string,
  person: string,
  saved: ContactSaveOut,
): void {
  putFound(client, leadId, person, { saved })
}

export interface PersonVariables {
  leadId: string
  /** The person's row key on the card's Who to call (`people`), never a name. */
  person: string
}

/** Get email: the email comes in the answer, and is kept in this page's memory only. */
export function useGetEmail() {
  const client = useQueryClient()
  return useMutation<EmailOut, ApiProblem, PersonVariables>({
    mutationFn: async ({ leadId, person }) =>
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/contacts/email', {
          params: { path: { lead_id: leadId } },
          body: { person },
        }),
      ),
    // The answer holds an email: the mutation's own copy goes as soon as it ends.
    gcTime: 0,
    onSuccess: (found, { leadId, person }) => {
      putFound(client, leadId, person, {
        email: { value: found.email, confidence: found.confidence },
      })
    },
    onSettled: () => {
      // The month's credits may have changed, for every lead.
      void client.invalidateQueries({ queryKey: queryKeys.leadContacts.offers() })
    },
  })
}

/** Get phone's ask: the lookup's id comes back at once, and the phone later. */
export function useAskPhone() {
  const client = useQueryClient()
  return useMutation<PhoneLookupOut, ApiProblem, PersonVariables>({
    mutationFn: async ({ leadId, person }) =>
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/contacts/phone', {
          params: { path: { lead_id: leadId } },
          body: { person },
        }),
      ),
    gcTime: 0,
    onSuccess: (lookup, { leadId, person }) => {
      putFound(client, leadId, person, {
        phone: { requestId: lookup.request_id, state: lookup.status, value: lookup.phone },
      })
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.leadContacts.offers() })
    },
  })
}

/**
 * A phone's lookup, read every few seconds while it says `looking_up`, from the moment the row
 * shows: a tab change, or a card closed and opened again, picks it up again. Each answer goes in
 * the page's memory under the person. A lookup the server no longer has (after 10 minutes, or
 * the switch went off) ends with the server's words. A lost connection keeps asking.
 */
export function usePhoneLookup(leadId: string, person: string, phone: FoundContact['phone']) {
  const client = useQueryClient()
  const requestId = phone?.requestId ?? ''
  return useQuery({
    queryKey: queryKeys.leadContacts.phone(requestId),
    queryFn: async ({ signal }): Promise<PhoneLookupOut> => {
      try {
        const lookup = unwrap(
          await api.GET('/lead-finder/contacts/phone/{request_id}', {
            params: { path: { request_id: requestId } },
            signal,
          }),
        )
        putFound(client, leadId, person, {
          phone: { requestId, state: lookup.status, value: lookup.phone },
        })
        return lookup
      } catch (error) {
        if (isApiProblem(error) && error.status >= 400 && error.status < 500) {
          const words = [error.title, error.detail].filter(Boolean).join('. ')
          putFound(client, leadId, person, {
            phone: { requestId, state: 'ended', value: null, words },
          })
        }
        throw error
      }
    },
    enabled: phone?.state === 'looking_up',
    gcTime: 0,
    retry: false,
    refetchInterval: PHONE_POLL_MS,
  })
}

export interface SaveVariables extends PersonVariables {
  email: string | null
  phone: string | null
}

/** Save to HubSpot: sent once, after the card's 5 second hold. Never repeated by itself. */
export function useSaveToHubSpot() {
  return useMutation<ContactSaveOut, ApiProblem, SaveVariables>({
    mutationFn: async ({ leadId, person, email, phone }) =>
      unwrap(
        await api.POST('/lead-finder/leads/{lead_id}/contacts/hubspot', {
          params: { path: { lead_id: leadId } },
          body: { person, email, phone },
        }),
      ),
    // The request held the email and the phone: its own copy goes as soon as it ends.
    gcTime: 0,
  })
}
