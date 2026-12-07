/**
 * The pages of a project this person may use (PLAN-V9 E1, PLAN-V19 T3-2 & T3-4), apart from the
 * list of projects (`visible-modules.ts`, which re-exports these). A project's own parts, like the
 * Assistant's tabs on a phone, filter its pages from here: importing the list of projects
 * (`@/modules`) from inside a project would make a loop.
 *
 * A Platform admin or Admin, or anyone where sign-in is off, sees every page; only the Platform
 * admin sees Platform-admin-only pages (`Test set`, `Admin`). Anyone else sees a page only when
 * their ticks allow it, or when the page is open to anyone signed in (`NavItem.open`, PLAN-V35
 * choice 4: Finance's "My claims" is the first). While nobody knows who this is, it offers none
 * (PLAN-V15 T2-5).
 */
import { useMe } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { canUse, isPlatformAdmin } from '@/auth/can'
import type { NavItem } from './nav'

export function canSeePage(signIn: SignIn | undefined, item: NavItem): boolean {
  if (signIn === undefined || signIn.state === 'signed_out') {
    return false
  }
  if (signIn.state === 'off') {
    return true
  }
  if (item.platformAdminOnly) {
    return isPlatformAdmin(signIn)
  }
  if (item.open) {
    return true // anyone signed in, with no tick
  }
  if (item.features && item.features.length > 0) {
    return canUse(signIn, ...item.features)
  }
  return true
}

/**
 * True when one of `pages` is open to anyone signed in (`NavItem.open`), so its project shows to
 * everyone signed in (`visibleModules`). A Platform admin's page is never open.
 */
export function hasOpenPage(pages: readonly NavItem[]): boolean {
  return pages.some((item) => item.open === true && item.platformAdminOnly !== true)
}

export function visiblePages(
  signIn: SignIn | undefined,
  pages: readonly NavItem[],
): readonly NavItem[] {
  return pages.filter((item) => canSeePage(signIn, item))
}

export function useVisiblePages(pages: readonly NavItem[]): readonly NavItem[] {
  return visiblePages(useMe().data, pages)
}
