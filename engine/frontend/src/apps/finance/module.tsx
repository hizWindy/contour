/**
 * Finance as a module of the website (PLAN-V35 Part 2, choices 4, 5 and 9). The router, the
 * sidebar, the command menu and Home read it from src/modules.ts, where it comes last, after the
 * Lead Finder and Ops (choice 5, TBC at Al-khair's look).
 *
 * - **My claims** (`/finance/claims`) is open to anyone signed in, a Viewer too (`open`): it needs
 *   no tick and wears no guard, and the menu shows it when sign-in's `open_apps` names Finance.
 * - **Claims to approve** (`/finance/approve`) needs the "Approve claims" tick, and keeps its
 *   guard.
 * - **Card coding** (`/finance/card`, Part 3) needs the "Code the card statement" tick, and keeps
 *   its guard. It comes after the two claims pages.
 * - **Its colour** is Stone, like Reporting: it sets no `tone`.
 * - **Around the app** (T2-4, T3-5): "New claim" among Home's quick actions, on the phone Home and
 *   in Ctrl+K, where "Load a card statement" is too for someone who codes the card; a Home card
 *   with my newest claims and, for an approver, how many wait, and for someone who codes the card,
 *   the month's lines left; and a status line on the phone Home.
 * - **The first visit stays small:** only this file, the names, the addresses, the quick action
 *   and the card's frame are in it. The pages, their hooks, the card's lines, the Ctrl+K entry and
 *   the prefetches load late.
 */
import { ClipboardCheck, CreditCard, Landmark, Plus, ReceiptText } from 'lucide-react'
import { Navigate } from 'react-router'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { NewClaimAction } from './home-action'
import { FinanceHomeCard } from './home-card'
import { FinanceCommands } from './parts'
import { APPROVE_PATH, CARD_PATH, FINANCE_PATH, MY_CLAIMS_PATH, NEW_CLAIM_HREF } from './paths'
import {
  APPROVE_KEYWORDS,
  APPROVE_PURPOSE,
  CARD_CODING,
  CARD_KEYWORDS,
  CARD_PURPOSE,
  CLAIMS_TO_APPROVE,
  FINANCE,
  FINANCE_DESCRIPTION,
  MY_CLAIMS,
  MY_CLAIMS_KEYWORDS,
  MY_CLAIMS_PURPOSE,
  NEW_CLAIM,
} from './names'

const loadPrefetch = () => import('./prefetch')

/** A page's first reads, from a file that loads late. A file that can't be loaded asks nothing. */
function latePrefetch(
  pick: (file: Awaited<ReturnType<typeof loadPrefetch>>) => (args: PrefetchArgs) => void,
): (args: PrefetchArgs) => void {
  return (args) => {
    void loadPrefetch()
      .then((file) => {
        pick(file)(args)
      })
      .catch(() => undefined)
  }
}

export const FINANCE_MODULE: AppModule = {
  id: 'finance',
  app: 'finance',
  name: FINANCE,
  icon: Landmark,
  description: FINANCE_DESCRIPTION,
  homeCards: [{ id: 'finance', component: FinanceHomeCard }],
  // Anyone signed in may send a claim, a Viewer too, so it has no tick and isn't a `write`.
  homeActions: [{ id: 'new-claim', component: NewClaimAction }],
  phoneActions: [{ id: 'new-claim', label: NEW_CLAIM, icon: Plus, to: NEW_CLAIM_HREF }],
  commands: FinanceCommands,
  prefetchSummary: (client) => {
    void loadPrefetch()
      .then(({ prefetchFinanceHome }) => {
        prefetchFinanceHome(client)
      })
      .catch(() => undefined)
  },
  summary: lateSummary(() => import('./summary')),
  pages: [
    {
      to: MY_CLAIMS_PATH,
      label: MY_CLAIMS,
      icon: ReceiptText,
      open: true,
      keywords: MY_CLAIMS_KEYWORDS,
      purpose: MY_CLAIMS_PURPOSE,
    },
    {
      to: APPROVE_PATH,
      label: CLAIMS_TO_APPROVE,
      icon: ClipboardCheck,
      features: ['finance.approve'],
      keywords: APPROVE_KEYWORDS,
      purpose: APPROVE_PURPOSE,
    },
    {
      to: CARD_PATH,
      label: CARD_CODING,
      icon: CreditCard,
      features: ['finance.card_coding'],
      keywords: CARD_KEYWORDS,
      purpose: CARD_PURPOSE,
    },
  ],
  routes: [
    {
      path: FINANCE_PATH.slice(1),
      handle: { crumb: FINANCE } satisfies RouteHandle,
      children: [
        // Finance has no page of its own: its address opens My claims.
        { index: true, element: <Navigate to={MY_CLAIMS_PATH} replace /> },
        {
          path: 'claims',
          handle: {
            crumb: MY_CLAIMS,
            prefetch: latePrefetch((file) => file.prefetchMyClaims),
          } satisfies RouteHandle,
          ...page(() => import('./claims/index')),
        },
        {
          path: 'approve',
          handle: {
            crumb: CLAIMS_TO_APPROVE,
            prefetch: latePrefetch((file) => file.prefetchApprove),
          } satisfies RouteHandle,
          ...page(() => import('./approve/index')),
        },
        {
          path: 'card',
          handle: {
            crumb: CARD_CODING,
            prefetch: latePrefetch((file) => file.prefetchCard),
          } satisfies RouteHandle,
          ...page(() => import('./card/index')),
        },
      ],
    },
  ],
}
