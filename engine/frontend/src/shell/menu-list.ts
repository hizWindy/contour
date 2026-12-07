/**
 * The menu's list: what the side menu shows, in its order, for this person (PLAN-V33 T5-4). The
 * side menu (`app-sidebar.tsx`) and the phone's Menu at the bottom (`bottom-menu.tsx`) both draw
 * from it, so a page added to a project, or a tick that hides one, shows the same in both.
 *
 * Its order: Home and the projects with one page as plain rows (a project may ask to go above
 * Home, `aboveHome`; none does since PLAN-V31), then each project with more pages, with its pages,
 * then the projects still to be developed, then Admin, for the Platform admin.
 *
 * It also says when the phone's Menu shows (`useBottomMenuShows`), for the Menu and the top bar.
 */
import { useMe } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { isPlatformAdmin } from '@/auth/can'
import { usePageBar } from '@/lib/use-bar-room'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { PLANNED } from '@/modules'
import { ADMIN, HOME, type AppModule, type NavItem } from './nav'
import { visibleModules, visiblePages } from './visible-modules'

/** A plain row: Home, or the one page of a project with one page (with its project's colour). */
export interface MenuRow {
  item: NavItem
  app: AppModule | null
}

/** A project with more pages, and the pages this person may see, in its order. */
export interface MenuGroup {
  app: AppModule
  pages: readonly NavItem[]
}

export interface MenuList {
  rows: readonly MenuRow[]
  groups: readonly MenuGroup[]
  /** The projects still to be developed, each as a page of its own. */
  planned: readonly NavItem[]
  /** Admin, for the Platform admin. Null for everyone else. */
  admin: NavItem | null
}

/** The menu's list for `signIn` (who is signed in, and their ticks). */
export function menuList(
  signIn: SignIn | undefined,
  modules: readonly AppModule[] = visibleModules(signIn),
): MenuList {
  const single = modules.filter((app) => app.pages.length === 1)
  const row = (app: AppModule): MenuRow[] => {
    const [only] = app.pages
    return only ? [{ item: only, app }] : []
  }
  const above = single.filter((app) => app.aboveHome === true).flatMap(row)
  const below = single.filter((app) => app.aboveHome !== true).flatMap(row)
  const groups = modules
    .filter((app) => app.pages.length !== 1)
    .map((app) => ({ app, pages: visiblePages(signIn, app.pages, app.app) }))
    .filter((group) => group.pages.length > 0)
  return {
    rows: [...above, { item: HOME, app: null }, ...below],
    groups,
    planned: PLANNED.map(({ to, name, icon }) => ({ to, label: name, icon })),
    admin: isPlatformAdmin(signIn) ? ADMIN : null,
  }
}

/** The menu's list for the person signed in now. */
export function useMenuList(): MenuList {
  return menuList(useMe().data)
}

/**
 * True while the Menu at the bottom shows (`bottom-menu.tsx`): on a phone, while the page pins no
 * bar of its own there (PLAN-V33 choice 37). The top bar's menu button hides while it does.
 */
export function useBottomMenuShows(): boolean {
  const phone = useMediaQuery(PHONE)
  const pageBar = usePageBar()
  return phone && !pageBar
}
