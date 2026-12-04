/**
 * The next step on a row (PLAN-V31 choice 35, T4-2): one module for Reporting's "Do next" and the
 * Deals list, so a step has one name and one flow wherever it shows. It took over `placeOf` from
 * `apps/dashboards/actions.ts`.
 *
 * | Step             | Its button          | Where it goes                                            |
 * | ---------------- | ------------------- | -------------------------------------------------------- |
 * | `call_now`       | Call now            | the company's page with call prep open                   |
 * | `set_next_step`  | Set a next step     | the deal's page, whose fills set an empty next step      |
 * | `fix_close_date` | Fix the close date  | the deal's page (a review card that moves it waits, A7)  |
 * | `add_contact`    | Add a contact       | the deal in HubSpot, in a new tab (no flow here yet, A8) |
 * | `open`           | Open                | the deal's page; with no deal, the company in HubSpot    |
 *
 * **For the Deals list** (PLAN-V31 Part 5): one call a row, then one button.
 *
 *     const access = useNextStepAccess()
 *     const step = dealNextStep(row, access, dealHref(row.deal_id, state, owner))
 *     // { key: 'call_now', label: 'Call now', kind: 'call', href: '/companies/301?prep=1',
 *     //   external: false }, or null when this person may open none of it
 *     {step ? <NextStepButton action={step} context={row.name} /> : null}
 *
 * - `row` is a `DealRow`. Its `next_step` names the step (the server picks it from the top flag);
 *   left out, it is `open`.
 * - The third argument is the deal's own page, so it keeps the list it was opened from. Left out,
 *   it is `/deals/<id>`.
 * - **A step this person can't take opens the deal instead** ("Open"): Call now needs the
 *   Companies tick and call prep (not a Viewer, as the server checks Reporting's Call now); Add a
 *   contact needs a HubSpot user (PLAN-V23 T3-4).
 * - **Every button is a link**, so it opens in a new tab too, and nothing is sent from a click.
 *
 * **Reporting** maps each of its row buttons that only opens a page to a step here
 * (`apps/dashboards/actions.ts`): Call now, Open a deal (`open`) and Move the date
 * (`fix_close_date`), with the server's own words on the button.
 *
 * Pure code, tested without a page (`next-step.test.tsx`). The button is `button.tsx`, and what this
 * person may open is `access.ts`.
 */
import type { DealRow } from '@/api/types'
import { safeHref } from '@/lib/safe-href'

/** A next step, by its id: the Deals list's `next_step`. */
export type NextStepId = NonNullable<DealRow['next_step']>

/** What a step's button does, for its icon. */
export type NextStepKind = 'draft' | 'call' | 'open' | 'deal' | 'remind'

/** One next-step button: "Call now". The row draws it (`NextStepButton`). */
export interface NextStepAction {
  key: string
  label: string
  kind?: NextStepKind | null
  /** Set by the page while the click is under way. */
  busy?: boolean
  disabled?: boolean
  /**
   * Where it goes, when it only opens a page: the button is then a link, so it opens in a new tab
   * too ("Call now" opens call prep). A click goes there, and the page's click isn't called.
   */
  href?: string | null
  /** The link leaves Contour (HubSpot): it opens in a new tab, and says so. */
  external?: boolean
  /**
   * What it does beyond its name, as Meetings' "Draft it" says it: "AI drafts it. You check it
   * before it's sent." A tooltip for the pointer, and words a screen reader hears after its name.
   */
  note?: string | null
}

/** What this person may open, beyond the buttons the server already chose for them. */
export interface NextStepAccess {
  /** A company's page (the Companies tick). */
  companies: boolean
  /** Call prep: the Call prep tick, and not a Viewer, as the server checks Call now. */
  callPrep: boolean
  /** A deal on the Deals tab (the Deals tick). */
  deals: boolean
  /** HubSpot itself: not for someone marked "No HubSpot user" (PLAN-V23 T3-4). */
  hubspot: boolean
}

/** What a step works on, and where each part of it opens. */
export interface NextStepTarget {
  /** The company's HubSpot id. Empty: a lead not in HubSpot yet, so it has no call prep. */
  companyKey: string | null
  /** The deal's page on the Deals tab. Null: there is no deal, or the tab doesn't open it. */
  dealPage: string | null
  /** The deal's page in HubSpot, or the company's when there is no deal. */
  hubspotUrl: string | null
}

/** Where a step goes. */
export interface NextStepPlace {
  href: string
  /** It leaves Contour (HubSpot): a new tab. */
  external: boolean
}

/** Each step's button, in the plan's words (PLAN-V31 "Words on screen"). */
export const NEXT_STEP_LABELS: Readonly<Record<NextStepId, string>> = {
  call_now: 'Call now',
  set_next_step: 'Set a next step',
  fix_close_date: 'Fix the close date',
  add_contact: 'Add a contact',
  open: 'Open',
}

/** Each step's icon. Add a contact has none: its HubSpot mark says where it goes. */
const NEXT_STEP_KINDS: Readonly<Record<NextStepId, NextStepKind | null>> = {
  call_now: 'call',
  set_next_step: 'draft',
  fix_close_date: 'open',
  add_contact: null,
  open: 'open',
}

/** A company's own page. */
export function companyHref(companyKey: string): string {
  return `/companies/${encodeURIComponent(companyKey)}`
}

/** A company's page with its call prep open (`company-page.tsx` reads `prep`). */
export function prepHref(companyKey: string): string {
  return `${companyHref(companyKey)}?prep=1`
}

/** A deal's page on the Deals tab, with no list behind it. */
export function dealPageHref(dealId: string): string {
  return `/deals/${encodeURIComponent(dealId)}`
}

/** Where a step goes for this person, or null when it opens nothing they may open. */
export function placeOf(
  id: NextStepId,
  target: NextStepTarget,
  access: NextStepAccess,
): NextStepPlace | null {
  const dealPage = access.deals ? target.dealPage : null
  const hubspot = access.hubspot ? safeHref(target.hubspotUrl) : null
  switch (id) {
    case 'call_now':
      // Call prep is a HubSpot company's: a company not in HubSpot yet has none.
      return access.companies && access.callPrep && target.companyKey
        ? { href: prepHref(target.companyKey), external: false }
        : null
    case 'set_next_step':
    case 'fix_close_date':
      // Both on the deal's page: its fills set an empty next step; a set close date waits (A7).
      return dealPage ? { href: dealPage, external: false } : null
    case 'add_contact':
      // No flow here yet (A8): contacts are added in HubSpot.
      return hubspot ? { href: hubspot, external: true } : null
    case 'open':
      if (dealPage) return { href: dealPage, external: false }
      // No deal yet: one is opened in HubSpot, on the company's page there.
      return hubspot ? { href: hubspot, external: true } : null
  }
}

/** A step's button: its words, its icon and where it goes. */
function actionOf(id: NextStepId, place: NextStepPlace): NextStepAction {
  return {
    key: id,
    label: NEXT_STEP_LABELS[id],
    kind: NEXT_STEP_KINDS[id],
    href: place.href,
    external: place.external,
  }
}

/**
 * A Deals list row's next-step button (see the top of this file), or null when this person may
 * open none of it. A step they can't take opens the deal instead.
 */
export function dealNextStep(
  row: Pick<DealRow, 'deal_id' | 'company_key' | 'hubspot_url' | 'next_step'>,
  access: NextStepAccess,
  dealPage: string = dealPageHref(row.deal_id),
): NextStepAction | null {
  const target: NextStepTarget = {
    companyKey: row.company_key || null,
    dealPage,
    hubspotUrl: row.hubspot_url,
  }
  const wanted = row.next_step ?? 'open'
  const place = placeOf(wanted, target, access)
  if (place) return actionOf(wanted, place)
  const open = wanted === 'open' ? null : placeOf('open', target, access)
  return open ? actionOf('open', open) : null
}
