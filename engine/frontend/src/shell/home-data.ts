/**
 * Home's choices in plain code, with no screen, so each rule can be tested on its own: which quick
 * actions show (a laptop's, PLAN-V31 T3-2, and a phone's, PLAN-V33 T5-2), where each row of the
 * phone Home's "Your work" goes, and who gets "Needs you today" without the Assistant (PLAN-V35
 * T1-4).
 */
import type { SignIn } from '@/api/hooks/auth'
import { canUse, canWrite, type Feature } from '@/auth/can'
import type { MenuList } from './menu-list'
import type { AppModule, PhoneAction } from './nav'
import { visibleModules } from './visible-modules'

/** True when this person may use the action: one of its ticks, and never a Viewer's change. */
export function canSeeAction(
  signIn: SignIn | undefined,
  action: { features?: readonly Feature[]; write?: boolean },
): boolean {
  const features = action.features ?? []
  return action.write ? canWrite(signIn, ...features) : canUse(signIn, ...features)
}

/**
 * The phone Home's quick actions for this person (PLAN-V33 choice 34): each project's in `order`
 * (`PHONE_ORDER`), only those open to them, from a project they may see. An action that stands in
 * for another (`inPlaceOf`) has no place of its own: it shows in that one's place, only while that
 * one is hidden, like Log a call for Start a run (A3).
 */
export function phoneActionsFor(
  signIn: SignIn | undefined,
  order: readonly AppModule[],
): PhoneAction[] {
  const shown = new Set(visibleModules(signIn, order))
  const all = order.flatMap((app) =>
    (app.phoneActions ?? []).map((action) => ({
      action,
      open: shown.has(app) && canSeeAction(signIn, action),
    })),
  )
  return all.flatMap(({ action, open }) => {
    if (action.inPlaceOf !== undefined) return []
    if (open) return [action]
    const standIn = all.find((one) => one.open && one.action.inPlaceOf === action.id)
    return standIn ? [standIn.action] : []
  })
}

/**
 * The projects that bring "Needs you today" for someone who can't see them (PLAN-V35 T1-4:
 * `AppModule.homeTodayOpen`, the Assistant's card of the other projects' Today items). Only for
 * someone signed in who sees a project but not this one. Whoever sees it has its own
 * `homeToday`, with the same items inside Today's answer; with sign-in off everyone does.
 */
export function openTodayFor(
  signIn: SignIn | undefined,
  order: readonly AppModule[],
): readonly AppModule[] {
  if (signIn?.state !== 'signed_in') return []
  const shown = new Set(visibleModules(signIn, order))
  if (shown.size === 0) return []
  return order.filter(
    (app) =>
      !shown.has(app) && (app.homeTodayOpen !== undefined || app.phoneTodayOpen !== undefined),
  )
}

/** A row of the phone Home's "Your work": a project, and the page its row opens. */
export interface WorkRow {
  app: AppModule
  to: string
}

/**
 * The rows of "Your work" (PLAN-V33 choice 31): one for each project in the menu's list, in the
 * side menu's order (`menu-list.ts`), Home left out. A project with more pages opens on its
 * `mainPage` when the person may see it, else on the first of its pages they can.
 */
export function workRows(list: MenuList): WorkRow[] {
  const single = list.rows.flatMap(({ item, app }) => (app ? [{ app, to: item.to }] : []))
  const grouped = list.groups.flatMap(({ app, pages }) => {
    const page = pages.find((one) => one.to === app.mainPage) ?? pages[0]
    return page ? [{ app, to: page.to }] : []
  })
  return [...single, ...grouped]
}
