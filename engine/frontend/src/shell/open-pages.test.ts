/**
 * A project with a page that needs no tick (PLAN-V35 T1-3, choice 4): `NavItem.open` says "open to
 * anyone signed in", like Finance's "My claims". Its project then shows to everyone signed
 * in, with that page, and with its other pages only for their ticks. Here two made-up projects
 * prove the rule in the lists the menu, Ctrl+K and Home read, and the real projects are checked:
 * Finance shows to everyone signed in, and the others behave as before. The screens are in `open-pages-app.test.tsx`. Made-up names only.
 *
 * The backend has a say too (PLAN-V35 T1-5): an open page shows only when sign-in's `open_apps`
 * names its project, so a project this backend doesn't run never offers one. Here the backend
 * names "finance", the desk's project, unless a test says otherwise.
 */
import { ClipboardList, Inbox, Lock, Vault } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { ALL_FEATURES, canSeeModule, isOpenApp, type Feature, type Role } from '@/auth/can'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { byBestMatch } from './command-order'
import { canSeeAction, phoneActionsFor } from './home-data'
import { menuList } from './menu-list'
import type { AppModule, NavItem } from './nav'
import { canSeePage, hasOpenPage, visibleModules, visiblePages } from './visible-modules'

const MY_NOTES: NavItem = {
  to: '/northwind-desk',
  label: 'My Northwind notes',
  icon: Inbox,
  open: true,
  keywords: ['notes'],
}
const APPROVALS: NavItem = {
  to: '/northwind-desk/approvals',
  label: 'Northwind approvals',
  icon: ClipboardList,
  features: ['finance.approve'],
  keywords: ['signoff'],
}

/** A project with one page open to anyone signed in, and one behind a tick. */
const DESK: AppModule = {
  id: 'northwind-desk',
  app: 'finance',
  name: 'Northwind desk',
  icon: Inbox,
  description: 'A made-up project with a page that needs no tick.',
  pages: [MY_NOTES, APPROVALS],
  phoneActions: [
    { id: 'new-note', label: 'New note', icon: Inbox, to: '/northwind-desk' },
    {
      id: 'approve',
      label: 'Approve',
      icon: ClipboardList,
      features: ['finance.approve'],
      to: '/northwind-desk/approvals',
    },
  ],
  routes: [],
}

/** A project with no open page: only its tick shows it. */
const VAULT: AppModule = {
  id: 'northwind-vault',
  app: 'ops',
  name: 'Northwind vault',
  icon: Vault,
  description: 'A made-up project behind a tick.',
  pages: [
    { to: '/northwind-vault', label: 'Northwind vault', icon: Vault, features: ['ops.jobs'] },
  ],
  routes: [],
}

const BOTH = [DESK, VAULT]

/** What sign-in's `open_apps` says here: the desk's project has an open page. */
const OPEN_APPS = ['finance']

function signedIn(
  role: Role,
  features: readonly Feature[] = [],
  openApps: readonly string[] = OPEN_APPS,
): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [],
      features: [...features],
    },
    platformAdminName: 'Al Sample',
    ...(openApps.length > 0 ? { openApps } : {}),
  }
}

const NO_TICKS = signedIn('staff')
const SIGNED_OUT: SignIn = { state: 'signed_out', reason: null, detail: null }

const names = (modules: readonly AppModule[]): string[] => modules.map((module) => module.name)
const labels = (pages: readonly NavItem[]): string[] => pages.map((page) => page.label)

describe('a project with a page open to anyone signed in', () => {
  it('shows to a Staff person with no ticks, and a project without one does not', () => {
    expect(names(visibleModules(NO_TICKS, BOTH))).toEqual(['Northwind desk'])
    // Its open page shows, and its ticked page doesn't.
    expect(labels(visiblePages(NO_TICKS, DESK.pages, DESK.app))).toEqual(['My Northwind notes'])
    expect(canSeePage(NO_TICKS, MY_NOTES, DESK.app)).toBe(true)
    expect(canSeePage(NO_TICKS, APPROVALS, DESK.app)).toBe(false)
  })

  it('shows to a Viewer with no ticks too', () => {
    const viewer = signedIn('viewer')
    expect(names(visibleModules(viewer, BOTH))).toEqual(['Northwind desk'])
    expect(labels(visiblePages(viewer, DESK.pages, DESK.app))).toEqual(['My Northwind notes'])
  })

  it('adds a ticked page only for its own tick', () => {
    const approver = signedIn('staff', ['finance.approve'])
    expect(labels(visiblePages(approver, DESK.pages, DESK.app))).toEqual([
      'My Northwind notes',
      'Northwind approvals',
    ])
    expect(names(visibleModules(approver, BOTH))).toEqual(['Northwind desk'])
    // Another tick of the same project opens nothing more.
    const coder = signedIn('staff', ['finance.card_coding'])
    expect(labels(visiblePages(coder, DESK.pages, DESK.app))).toEqual(['My Northwind notes'])
    // The other project's tick shows that project, and changes nothing here.
    const ops = signedIn('viewer', ['ops.jobs'])
    expect(names(visibleModules(ops, BOTH))).toEqual(['Northwind desk', 'Northwind vault'])
    expect(labels(visiblePages(ops, DESK.pages, DESK.app))).toEqual(['My Northwind notes'])
  })

  it('shows to no one who is signed out, or while nobody knows who this is', () => {
    expect(visibleModules(SIGNED_OUT, BOTH)).toEqual([])
    expect(visibleModules(undefined, BOTH)).toEqual([])
    expect(canSeePage(SIGNED_OUT, MY_NOTES, DESK.app)).toBe(false)
    expect(canSeePage(undefined, MY_NOTES, DESK.app)).toBe(false)
    expect(canSeeModule(SIGNED_OUT, 'finance', true)).toBe(false)
    expect(canSeeModule(undefined, 'finance', true)).toBe(false)
  })

  it('shows whole to an Admin, and with sign-in off', () => {
    expect(names(visibleModules(signedIn('admin'), BOTH))).toEqual(names(BOTH))
    expect(labels(visiblePages(signedIn('admin'), DESK.pages, DESK.app))).toEqual(
      labels(DESK.pages),
    )
    expect(names(visibleModules({ state: 'off' }, BOTH))).toEqual(names(BOTH))
    expect(labels(visiblePages({ state: 'off' }, DESK.pages, DESK.app))).toEqual(labels(DESK.pages))
  })

  it('is told by its pages: `canSeeModule` takes whether one is open', () => {
    expect(hasOpenPage(DESK.pages)).toBe(true)
    expect(hasOpenPage(VAULT.pages)).toBe(false)
    expect(hasOpenPage([])).toBe(false)
    expect(canSeeModule(NO_TICKS, 'finance')).toBe(false)
    expect(canSeeModule(NO_TICKS, 'finance', false)).toBe(false)
    expect(canSeeModule(NO_TICKS, 'finance', true)).toBe(true)
    // The backend's word is needed too: it names "finance" here, and not "ops".
    expect(canSeeModule(NO_TICKS, 'ops', true)).toBe(false)
    expect(isOpenApp(NO_TICKS, 'finance')).toBe(true)
    expect(isOpenApp(NO_TICKS, 'ops')).toBe(false)
    expect(isOpenApp(NO_TICKS, undefined)).toBe(false)
  })

  it("never opens a Platform admin's page, even one marked open by mistake", () => {
    const secret: NavItem = {
      to: '/northwind-keys',
      label: 'Northwind keys',
      icon: Lock,
      platformAdminOnly: true,
      open: true,
    }
    const keys: AppModule = {
      ...VAULT,
      id: 'northwind-keys',
      name: 'Northwind keys',
      pages: [secret],
    }
    expect(hasOpenPage(keys.pages)).toBe(false)
    expect(canSeePage(NO_TICKS, secret, keys.app)).toBe(false)
    expect(canSeePage(signedIn('admin'), secret, keys.app)).toBe(false)
    expect(canSeePage(signedIn('platform_admin'), secret, keys.app)).toBe(true)
    expect(visibleModules(NO_TICKS, [keys])).toEqual([])
    expect(visibleModules(signedIn('admin'), [keys])).toEqual([])
  })

  it('is open first: a page marked open with ticks as well still needs none', () => {
    const page: NavItem = { ...MY_NOTES, features: ['finance.approve'] }
    expect(canSeePage(NO_TICKS, page, DESK.app)).toBe(true)
  })
})

describe('a project with an open page that the backend does not name', () => {
  // The project isn't loaded on this backend (missing from its `APPS`), or it has no open page
  // there: sign-in's `open_apps` leaves it out, and its open page would answer 404.
  const notNamed = (role: Role, features: readonly Feature[] = []): SignIn =>
    signedIn(role, features, [])

  it('shows to no one without a tick: not in the list, and not its open page', () => {
    for (const who of [notNamed('staff'), notNamed('viewer'), signedIn('staff', [], ['ops'])]) {
      expect(visibleModules(who, BOTH)).toEqual([])
      expect(visiblePages(who, DESK.pages, DESK.app)).toEqual([])
      expect(canSeePage(who, MY_NOTES, DESK.app)).toBe(false)
      expect(canSeeModule(who, 'finance', true)).toBe(false)
    }
  })

  it('shows for a tick as any project does, with the ticked page only', () => {
    const approver = notNamed('staff', ['finance.approve'])
    expect(names(visibleModules(approver, BOTH))).toEqual(['Northwind desk'])
    expect(labels(visiblePages(approver, DESK.pages, DESK.app))).toEqual(['Northwind approvals'])
  })

  it('hides the open page from an Admin too, who keeps the ticked pages', () => {
    for (const role of ['admin', 'platform_admin'] as const) {
      expect(labels(visiblePages(notNamed(role), DESK.pages, DESK.app))).toEqual([
        'Northwind approvals',
      ])
      expect(canSeePage(notNamed(role), MY_NOTES, DESK.app)).toBe(false)
    }
    // A project whose only page is the open one doesn't show at all.
    const solo: AppModule = { ...DESK, id: 'northwind-solo', pages: [MY_NOTES] }
    expect(visibleModules(notNamed('admin'), [solo])).toEqual([])
    expect(names(visibleModules(signedIn('admin'), [solo]))).toEqual(['Northwind desk'])
  })

  it('is not named by another project, or by a page with no project', () => {
    // The vault's project is named, and the desk's isn't: nothing opens on the desk.
    const other = signedIn('staff', [], ['ops'])
    expect(canSeePage(other, MY_NOTES, DESK.app)).toBe(false)
    // The vault has no page marked open, so being named changes nothing there.
    expect(visibleModules(other, BOTH)).toEqual([])
    // A page whose project has no backend name can't be named at all.
    expect(canSeePage(NO_TICKS, MY_NOTES, undefined)).toBe(false)
  })

  it('leaves a page marked open with ticks as well to its ticks', () => {
    const page: NavItem = { ...MY_NOTES, features: ['finance.approve'] }
    expect(canSeePage(notNamed('staff'), page, DESK.app)).toBe(false)
    expect(canSeePage(notNamed('staff', ['finance.approve']), page, DESK.app)).toBe(true)
    expect(canSeePage(notNamed('admin'), page, DESK.app)).toBe(true)
  })

  it('keeps it out of the menu, Ctrl+K and the quick actions', () => {
    const who = notNamed('staff')
    const list = menuList(who, visibleModules(who, BOTH))
    expect(list.groups).toEqual([])
    expect(list.rows.map((row) => row.item.label)).toEqual(['Home'])
    // "notes" is the open page's word: it scores nothing now, so the order is as given.
    expect(names(byBestMatch([VAULT, DESK], who, 'notes'))).toEqual([
      'Northwind vault',
      'Northwind desk',
    ])
    expect(phoneActionsFor(who, BOTH)).toEqual([])
  })

  it('still shows whole with sign-in off: there is no list to read, as before', () => {
    // Sign-in off is the laptop's default: every project and every page of the website's own list
    // shows, whatever the backend runs.
    expect(names(visibleModules({ state: 'off' }, BOTH))).toEqual(names(BOTH))
    expect(labels(visiblePages({ state: 'off' }, DESK.pages, DESK.app))).toEqual(labels(DESK.pages))
    expect(canSeePage({ state: 'off' }, MY_NOTES, undefined)).toBe(true)
  })
})

describe('the menu and Ctrl+K, for a project with an open page', () => {
  it('list the project with only the pages this person may open', () => {
    const list = menuList(NO_TICKS, visibleModules(NO_TICKS, BOTH))
    expect(list.groups.map((group) => [group.app.name, labels(group.pages)])).toEqual([
      ['Northwind desk', ['My Northwind notes']],
    ])
    // Home is the only plain row: the vault's one page is behind its tick.
    expect(list.rows.map((row) => row.item.label)).toEqual(['Home'])
    expect(list.admin).toBeNull()

    const approver = signedIn('staff', ['finance.approve'])
    expect(
      menuList(approver, visibleModules(approver, BOTH)).groups.map((group) => labels(group.pages)),
    ).toEqual([['My Northwind notes', 'Northwind approvals']])
  })

  it('draw a one-page project with an open page as a plain row, for everyone signed in', () => {
    const solo: AppModule = {
      ...DESK,
      id: 'northwind-solo',
      name: 'Northwind solo',
      pages: [MY_NOTES],
    }
    for (const who of [NO_TICKS, signedIn('viewer'), signedIn('staff', ['ops.jobs'])]) {
      const list = menuList(who, visibleModules(who, [solo]))
      expect(list.rows.map((row) => row.item.label)).toEqual(['Home', 'My Northwind notes'])
      expect(list.groups).toEqual([])
    }
  })

  it('score only the pages this person may open, so a hidden page never lifts its project', () => {
    // "signoff" is the ticked page's word. Without its tick, the desk scores nothing for it.
    expect(names(byBestMatch([VAULT, DESK], NO_TICKS, 'signoff'))).toEqual([
      'Northwind vault',
      'Northwind desk',
    ])
    const approver = signedIn('staff', ['finance.approve'])
    expect(names(byBestMatch([VAULT, DESK], approver, 'signoff'))[0]).toBe('Northwind desk')
    // The open page's word finds the desk for anyone.
    expect(names(byBestMatch([VAULT, DESK], NO_TICKS, 'notes'))[0]).toBe('Northwind desk')
  })

  it('give its quick actions to everyone it shows to, and a ticked one only for its tick', () => {
    expect(phoneActionsFor(NO_TICKS, BOTH).map((action) => action.id)).toEqual(['new-note'])
    expect(
      phoneActionsFor(signedIn('staff', ['finance.approve']), BOTH).map((action) => action.id),
    ).toEqual(['new-note', 'approve'])
    expect(phoneActionsFor(SIGNED_OUT, BOTH)).toEqual([])
    // An action with no tick is for anyone who sees the project; one that changes something is
    // never a Viewer's.
    expect(canSeeAction(signedIn('viewer'), {})).toBe(true)
    expect(canSeeAction(signedIn('viewer'), { write: true })).toBe(false)
    expect(canSeeAction(NO_TICKS, { write: true })).toBe(true)
  })
})

describe('the real projects', () => {
  const everyone: [string, SignIn | undefined][] = [
    ['Staff with no ticks', NO_TICKS],
    ['a Viewer with no ticks', signedIn('viewer')],
    ['Staff with Call logs only', signedIn('staff', ['companies.call_logs'])],
    ['a Viewer with Results only', signedIn('viewer', ['lead_finder.results'])],
    ['Staff with one report', signedIn('staff', ['dashboards.sales'])],
    ["Staff with PLAN-V35's seven only", signedIn('staff', ALL_FEATURES.slice(13, 20))],
    // PLAN-V38 T1-1: the Strategy meeting's Run tick alone opens its pages.
    ['Staff with the Run tick only', signedIn('staff', ['strategy_meeting.run'])],
    ["Staff with PLAN-V38's three only", signedIn('staff', ALL_FEATURES.slice(20))],
    ['Staff with every tick', signedIn('staff', ALL_FEATURES)],
    ['an Admin', signedIn('admin')],
    ['the Platform admin', signedIn('platform_admin')],
    ['sign-in off', { state: 'off' }],
    ['signed out', SIGNED_OUT],
    ['not known yet', undefined],
  ]

  it('say who may open each page: its ticks, the Platform admin only, or anyone signed in', () => {
    for (const app of MODULES) {
      for (const page of app.pages) {
        const ways = [
          (page.features?.length ?? 0) > 0,
          page.platformAdminOnly === true,
          page.open === true,
        ].filter(Boolean)
        expect(ways, `${app.name}: ${page.label}`).toHaveLength(1)
      }
    }
  })

  it("have one page open to anyone signed in: Finance's My claims", () => {
    // A page here shows its whole project to everyone signed in, so it joins this list on purpose.
    // Finance's "My claims" is the first (PLAN-V35 T2-3).
    const open = MODULES.flatMap((app) =>
      app.pages.filter((page) => page.open === true).map((page) => page.to),
    )
    expect(open).toEqual(['/finance/claims'])
  })

  it.each(everyone)('show to %s as before open pages, and Finance when signed in', (_, signIn) => {
    // The rule before PLAN-V35 T1-3: one of the project's ticks, and a page to open. Finance is
    // the one project with an open page, so it shows to everyone signed in (the backend names it
    // here), in its place in each list.
    const expected = (list: readonly AppModule[]): string[] => {
      if (signIn === undefined || signIn.state === 'signed_out') return []
      if (signIn.state === 'off') return names(list)
      return names(
        list.filter(
          (app) =>
            app.id === 'finance' ||
            (canSeeModule(signIn, app.app) &&
              (app.pages.length === 0 || visiblePages(signIn, app.pages, app.app).length > 0)),
        ),
      )
    }
    for (const list of [MODULES, HOME_ORDER, PHONE_ORDER]) {
      expect(names(visibleModules(signIn, list))).toEqual(expected(list))
    }
  })

  it('show only Finance, with My claims, to a Staff person or a Viewer with no ticks', () => {
    for (const who of [NO_TICKS, signedIn('viewer')]) {
      const shown = visibleModules(who)
      expect(names(shown)).toEqual(['Finance'])
      expect(labels(visiblePages(who, shown[0]?.pages ?? [], shown[0]?.app))).toEqual(['My claims'])
    }
    // The approver's page comes with its tick only.
    const approver = signedIn('staff', ['finance.approve'])
    const finance = visibleModules(approver)
    expect(names(finance)).toEqual(['Finance'])
    expect(labels(visiblePages(approver, finance[0]?.pages ?? [], finance[0]?.app))).toEqual([
      'My claims',
      'Claims to approve',
    ])
  })

  it('show none to a Staff person with no ticks on a backend that does not run Finance', () => {
    expect(visibleModules(signedIn('staff', [], []))).toEqual([])
    // With the tick alone, the approver's page shows and My claims doesn't.
    const approver = signedIn('staff', ['finance.approve'], [])
    const finance = visibleModules(approver)
    expect(names(finance)).toEqual(['Finance'])
    expect(labels(visiblePages(approver, finance[0]?.pages ?? [], finance[0]?.app))).toEqual([
      'Claims to approve',
    ])
  })

  it('show Calendar, and only Calendar, to a Staff person with only its tick', () => {
    // PLAN-V35 T6-9: the tab is built, so "Book meetings in Outlook" opens it. The backend here
    // doesn't run Finance, whose My claims is open to everyone.
    const who = signedIn('staff', ['calendar.book'], [])
    for (const list of [MODULES, HOME_ORDER]) {
      expect(names(visibleModules(who, list))).toEqual(['Calendar'])
    }
    // It brings no quick action to the phone Home.
    expect(visibleModules(who, PHONE_ORDER)).toEqual([])
    // With Finance running, Finance comes after it.
    expect(names(visibleModules(signedIn('staff', ['calendar.book'])))).toEqual([
      'Calendar',
      'Finance',
    ])
  })

  it('show Ops to a Staff person with its tick, and to nobody without it (PLAN-V35 T4-3)', () => {
    const withOps = visibleModules(signedIn('staff', ['ops.jobs'], []))
    expect(withOps.map((module) => module.name)).toEqual(['Ops'])
    expect(withOps[0]?.pages.map((page) => page.to)).toEqual(['/ops/jobs'])
    expect(
      visibleModules(signedIn('staff', ['companies.companies'])).map((module) => module.id),
    ).not.toContain('ops')
  })
})
