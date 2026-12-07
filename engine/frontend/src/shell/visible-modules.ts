/**
 * The projects and pages this person may use (PLAN-V9 E1, PLAN-V19 T3-2 & T3-4). A Platform
 * admin or Admin, or anyone where sign-in is off, gets all project ticks; only the Platform
 * admin sees Platform-admin-only pages (`Test set`, `Admin`). Anyone else sees a project and its
 * pages only when their ticks allow them, or when the project has a page that is open to anyone
 * signed in (`NavItem.open`, PLAN-V35 choice 4) and sign-in's `open_apps` names the project: then
 * the project shows with that page, and with the others only for their ticks. A project the
 * backend doesn't run is never named there, so its open page never shows. The backend refuses the
 * routes either way: this keeps the menu, Home and Ctrl+K from offering what would answer 403 or
 * 404. With sign-in off there is no such list, and every project and page shows.
 *
 * While nobody knows who this is (still asking, or the question failed), it offers none
 * (PLAN-V15 T2-5).
 */
import { useMe } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { canSeeModule } from '@/auth/can'
import { MODULES } from '@/modules'
import type { AppModule } from './nav'
import { hasOpenPage, visiblePages } from './visible-pages'

// The pages' own rules live apart, so a project's parts can use them without a loop.
export { canSeePage, hasOpenPage, useVisiblePages, visiblePages } from './visible-pages'

export function visibleModules(
  signIn: SignIn | undefined,
  modules: readonly AppModule[] = MODULES,
): readonly AppModule[] {
  if (signIn === undefined || signIn.state === 'signed_out') {
    return [] // access not known (yet)
  }
  if (signIn.state === 'off') {
    return modules
  }
  return modules.filter(
    (module) =>
      canSeeModule(signIn, module.app, hasOpenPage(module.pages)) &&
      (module.pages.length === 0 || visiblePages(signIn, module.pages, module.app).length > 0),
  )
}

export function useVisibleModules(): readonly AppModule[] {
  return visibleModules(useMe().data)
}
