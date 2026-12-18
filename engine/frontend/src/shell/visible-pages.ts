/**
 * The pages of a project this person may use (PLAN-V9 E1, PLAN-V19 T3-2 & T3-4), apart from the
 * list of projects (`visible-modules.ts`, which re-exports these). A project's own parts, like the
 * Assistant's tabs on a phone, filter its pages from here: importing the list of projects
 * (`@/modules`) from inside a project would make a loop.
 *
 * A Platform admin or Admin, or anyone where sign-in is off, sees every ticked page; only the
 * Platform admin sees Platform-admin-only pages (`Test set`, `Admin`). Anyone else sees a page only
 * when their ticks allow it, or when the page is open to anyone signed in (`NavItem.open`, PLAN-V35
 * choice 4: Finance's "My claims" is the first). While nobody knows who this is, it offers none
 * (PLAN-V15 T2-5).
 *
 * **An open page needs the backend's word too.** It shows only when sign-in's `open_apps` names its
 * project (`isOpenApp`), for an Admin as well. That list is of the projects this backend runs, so a
 * project that isn't loaded there never offers an open page that would answer 404. This is why
 * each rule here takes the project's backend name (`AppModule.app`) with the pages. With sign-in
 * off there is no such list to read, and every page of every project shows, as it always has.
 *
 * **On the demo site a hidden project's pages show to no one** (PLAN-V39 choice 10), the Platform
 * admin too and with sign-in off: `isHiddenPath` reads each page's address.
 */
import { useMe } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { canUse, isHiddenPath, isOpenApp, isPlatformAdmin } from '@/auth/can'
import type { NavItem } from './nav'

/** `app` is the backend's name of the page's project (`AppModule.app`), for an open page. */
export function canSeePage(
  signIn: SignIn | undefined,
  item: NavItem,
  app: string | undefined,
): boolean {
  if (signIn === undefined || signIn.state === 'signed_out') {
    return false
  }
  if (isHiddenPath(signIn, item.to)) {
    return false // its project is hidden on the demo site, for every role (PLAN-V39 choice 10)
  }
  if (signIn.state === 'off') {
    return true
  }
  if (item.platformAdminOnly) {
    return isPlatformAdmin(signIn)
  }
  if (item.open && isOpenApp(signIn, app)) {
    return true // anyone signed in, with no tick
  }
  if (item.open && !item.features?.length) {
    return false // the backend doesn't name its project as open: the page would answer 404
  }
  if (item.features && item.features.length > 0) {
    return canUse(signIn, ...item.features)
  }
  return true
}

/**
 * True when one of `pages` is marked open to anyone signed in (`NavItem.open`), so its project
 * shows to everyone signed in once the backend names it as open too (`visibleModules`). A Platform
 * admin's page is never open.
 */
export function hasOpenPage(pages: readonly NavItem[]): boolean {
  return pages.some((item) => item.open === true && item.platformAdminOnly !== true)
}

export function visiblePages(
  signIn: SignIn | undefined,
  pages: readonly NavItem[],
  app: string | undefined,
): readonly NavItem[] {
  return pages.filter((item) => canSeePage(signIn, item, app))
}

export function useVisiblePages(
  pages: readonly NavItem[],
  app: string | undefined,
): readonly NavItem[] {
  return visiblePages(useMe().data, pages, app)
}
