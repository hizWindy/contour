/**
 * Whether this person may open a page of the site, by its address (PLAN-V35 T2-5): a number on a
 * report that links to another project's list shows its link only to someone who can open that
 * list, like Finance's Claims to approve and its tick. The rule is the menu's own (`canSeePage`),
 * so a link never leads to "Not open to you".
 *
 * An address no project lists (a lead's card, a company's page) is left to its own page's guard,
 * as before: this answers true for it. On the demo site, an address of a hidden project is never
 * open, listed or not (PLAN-V39 choice 10).
 */
import { useMe } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { isHiddenPath } from '@/auth/can'
import { MODULES } from '@/modules'
import type { AppModule, NavItem } from './nav'
import { canSeePage } from './visible-pages'

/** The path of an address inside the site, without its search or its hash. */
function pathOf(href: string): string {
  return href.split(/[?#]/, 1)[0] ?? ''
}

/** The project page an address belongs to: the one with the longest address that holds it. */
export function pageAt(
  href: string,
  modules: readonly AppModule[] = MODULES,
): { page: NavItem; app: string | undefined } | null {
  const path = pathOf(href)
  let best: { page: NavItem; app: string | undefined } | null = null
  for (const app of modules) {
    for (const page of app.pages) {
      const holds = path === page.to || path.startsWith(`${page.to}/`)
      if (holds && (best === null || page.to.length > best.page.to.length)) {
        best = { page, app: app.app }
      }
    }
  }
  return best
}

export function canOpen(
  signIn: SignIn | undefined,
  href: string,
  modules: readonly AppModule[] = MODULES,
): boolean {
  // A page of a project the demo site hides opens for no one, listed or not (PLAN-V39).
  if (isHiddenPath(signIn, href)) return false
  const found = pageAt(href, modules)
  return found === null ? true : canSeePage(signIn, found.page, found.app)
}

/** Gives an address back when this person may open it, else null: the link isn't drawn. */
export function useOpenable(): (href: string | null | undefined) => string | null {
  const signIn = useMe().data
  return (href) => (href && canOpen(signIn, href) ? href : null)
}
