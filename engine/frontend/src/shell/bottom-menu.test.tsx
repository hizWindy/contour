/**
 * The Menu at the bottom of a phone page (PLAN-V33 T5-4, choices 36 to 38), in the whole app at a
 * phone's width (390px) against a fake server: it shows on every page in place of the top bar's
 * menu button, its sheet lists the side menu's pages in their order and marks the page you're on,
 * it steps aside while a page pins its own bar (the voice bar too), the toasts sit above it, and
 * Ctrl+K opens the same sheet. From 640px up nothing changes, and from 640 to 767px the side
 * menu's panel from the left stays. Made-up names only: Jo Sample, Northwind.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { closeVoiceBar, openVoiceBar } from '@/apps/assistant/voice/store'
import { ALL_FEATURES, type Feature } from '@/auth/can'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useBarRoom } from '@/lib/use-bar-room'
import { PLANNED } from '@/modules'
import { routes } from '@/router'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone, asWidth } from '@/test/screen'
import { BottomMenu } from './bottom-menu'
import { MAIN_ID } from './in-frame'
import { menuList } from './menu-list'
import { TopBar } from './top-bar'

const css = readFileSync(resolve(import.meta.dirname, '../styles/index.css'), 'utf8')

// Pages load lazily: a busy run can take more than a second for one.
const LAZY = 5000
const SLOW = LAZY * 4
const GREETING = /^Good (morning|afternoon|evening)/
const TOP_BUTTON = 'Show or hide the menu'

type Role = 'platform_admin' | 'admin' | 'staff' | 'viewer'

function signedInAs(role: Role, features: readonly Feature[]): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features: [...features],
    },
    platformAdminName: 'Al Sample',
  }
}

/** The fake server: who is signed in. Everything else answers 404. */
function stubBackend(role: Role, features: readonly Feature[]): void {
  const signIn = signedInAs(role, features)
  const me = {
    auth_required: true,
    user: signIn.state === 'signed_in' ? signIn.user : null,
    session: null,
    platform_admin_name: 'Al Sample',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) =>
      Promise.resolve(
        new URL(request.url).pathname === '/api/v1/auth/me'
          ? Response.json(me)
          : Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
      ),
    ),
  )
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return {
    ...renderWithProviders(<RouterProvider router={router} />, {
      withRouter: false,
      queryClient: createTestQueryClient(),
    }),
    router,
  }
}

/** The links' addresses, in order. */
function hrefs(box: HTMLElement): string[] {
  return within(box)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '')
}

/** The menu's list for this person, as both menus draw it ("To be developed" folded). */
function listOf(signIn: SignIn): string[] {
  const { rows, groups, admin } = menuList(signIn)
  return [
    ...rows.map(({ item }) => item.to),
    ...groups.flatMap(({ pages }) => pages.map((page) => page.to)),
    ...(admin ? [admin.to] : []),
  ]
}

async function openMenu(user: ReturnType<typeof renderAt>['user']): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'Menu' }))
  return screen.findByRole('dialog', { name: 'Menu' })
}

function bottomBarRoom(): string {
  return document.documentElement.style.getPropertyValue('--bottom-bar')
}

beforeEach(async () => {
  // A sheet that closed in the last test takes its history step away with a Back that lands a
  // moment later: let it land first.
  await new Promise((done) => setTimeout(done, 30))
})

afterEach(() => {
  act(() => {
    closeVoiceBar()
  })
})

describe('the Menu at the bottom of a phone page (390px)', () => {
  it.each(['/', '/runs', '/companies', PLANNED[0]?.to ?? '/company-hub'])(
    'shows on %s, in place of the top bar’s menu button, and the page leaves room for it',
    async (path) => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      renderAt(path)
      await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
      const menu = screen.getByRole('button', { name: 'Menu' })
      // Stone, a thin border, 10px corners (the button's own), 44px, with the safe area under it.
      expect(menu).toHaveClass('bg-secondary', 'border-border', 'rounded-lg', 'h-11')
      expect(menu).toHaveAttribute('aria-expanded', 'false')
      const strip = menu.closest('[data-slot=bottom-menu]')
      expect(strip).toHaveClass(
        'fixed',
        'bottom-0',
        'justify-center',
        'pb-[max(1rem,env(safe-area-inset-bottom))]',
      )
      // One menu button on the page, and no side menu drawn.
      expect(screen.queryByRole('button', { name: TOP_BUTTON })).toBeNull()
      expect(document.querySelector('[data-slot=sidebar]')).toBeNull()
      // The page ends above it, and the toasts and the research tray know its height.
      expect(document.querySelector('[data-slot=menu-room]')).toBeInTheDocument()
      expect(bottomBarRoom()).not.toBe('')
    },
    SLOW,
  )

  it(
    'opens a sheet with every page the person may see, in the side menu’s order, and marks the page you’re on',
    async () => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      const { user } = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      const sheet = await openMenu(user)
      expect(sheet).toHaveAttribute('data-slot', 'bottom-sheet')
      // Behind the sheet now, so out of a screen reader's way (`hidden`).
      expect(screen.getByRole('button', { name: 'Menu', hidden: true })).toHaveAttribute(
        'aria-expanded',
        'true',
      )

      // Home and the one-page projects, then each project's pages, then Admin last.
      const links = hrefs(sheet)
      expect(links).toEqual(listOf(signedInAs('platform_admin', ALL_FEATURES)))
      expect(links.slice(0, 5)).toEqual(['/', '/reporting', '/companies', '/research', '/deals'])
      expect(links.at(-1)).toBe('/admin')

      // In 2 columns, each at least 44px tall, a project's pages under its name.
      for (const list of sheet.querySelectorAll('ul')) expect(list).toHaveClass('grid-cols-2')
      for (const link of within(sheet).getAllByRole('link')) expect(link).toHaveClass('min-h-11')
      const leadFinder = within(within(sheet).getByRole('group', { name: 'Lead Finder' }))
      expect(leadFinder.getByRole('heading', { name: 'Lead Finder' })).toBeInTheDocument()
      expect(hrefs(within(sheet).getByRole('group', { name: 'Assistant' }))).toContain(
        '/assistant/call-logs',
      )

      // The page you're on: tinted Cobalt, in bold, and said to a screen reader. Only that one.
      const here = within(sheet)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('aria-current') === 'page')
      expect(here.map((link) => link.getAttribute('href'))).toEqual(['/runs'])
      expect(here[0]).toHaveClass('bg-accent-soft', 'text-accent-ink', 'font-semibold')
    },
    SLOW,
  )

  it(
    'folds "To be developed" at the end, and opens it by itself on one of their pages',
    async () => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      const { user, unmount } = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      let sheet = await openMenu(user)
      const planned = within(sheet).getByRole('button', { name: /^To be developed/ })
      expect(planned).toHaveAttribute('aria-expanded', 'false')
      expect(planned).toHaveClass('min-h-11')
      await user.click(planned)
      const links = hrefs(sheet)
      const ends = links.slice(-(PLANNED.length + 1))
      expect(ends).toEqual([...PLANNED.map((project) => project.to), '/admin'])
      unmount()

      const first = PLANNED[0]
      if (!first) return
      const again = renderAt(first.to)
      await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
      sheet = await openMenu(again.user)
      expect(within(sheet).getByRole('button', { name: /^To be developed/ })).toHaveAttribute(
        'aria-expanded',
        'true',
      )
      expect(within(sheet).getByRole('link', { name: first.name })).toHaveAttribute(
        'aria-current',
        'page',
      )
    },
    SLOW,
  )

  it(
    'shows only what the person may see: no Admin, and no project without its tick',
    async () => {
      asPhone()
      const ticks: Feature[] = ['companies.companies', 'companies.call_logs']
      stubBackend('staff', ticks)
      const { user } = renderAt('/')
      await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
      const links = hrefs(await openMenu(user))
      expect(links).toEqual(listOf(signedInAs('staff', ticks)))
      expect(links).toContain('/assistant/call-logs')
      expect(links).not.toContain('/admin')
      expect(links).not.toContain('/start')
      expect(links).not.toContain('/reporting')
    },
    SLOW,
  )

  it(
    'lists the same pages, in the same order, as the side menu on a laptop',
    async () => {
      asLaptop()
      stubBackend('platform_admin', ALL_FEATURES)
      const laptop = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      const side = hrefs(screen.getByRole('navigation', { name: 'Main menu' }))
      laptop.unmount()

      asPhone()
      const { user } = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      expect(hrefs(await openMenu(user))).toEqual(side)
    },
    SLOW,
  )

  it(
    'closes as a page is picked, then goes there, with the focus on the new page',
    async () => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      const { user, router } = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      const sheet = await openMenu(user)
      await user.click(within(sheet).getByRole('link', { name: 'Start a run' }))
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/start')
      })
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
      })
      // The page itself, where "Skip to the page" puts it: not the Menu at the page's foot.
      await waitFor(() => {
        expect(document.getElementById(MAIN_ID)).toHaveFocus()
      })
    },
    SLOW,
  )

  it(
    'only closes on the page you’re on, and gives the focus back to the Menu',
    async () => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      const { user, router } = renderAt('/runs')
      await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
      const sheet = await openMenu(user)
      await user.click(within(sheet).getByRole('link', { name: 'Runs' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
      })
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus()
      })
      expect(router.state.location.pathname).toBe('/runs')
    },
    SLOW,
  )

  it(
    'opens the same sheet from Ctrl+K’s "Show or hide the menu", and gives the focus to the Menu after',
    async () => {
      asPhone()
      stubBackend('platform_admin', ALL_FEATURES)
      const { user } = renderAt('/')
      await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
      await user.keyboard('{Control>}k{/Control}')
      await user.click(await screen.findByRole('option', { name: TOP_BUTTON }))
      const sheet = await screen.findByRole('dialog', { name: 'Menu' })
      expect(sheet).toHaveAttribute('data-slot', 'bottom-sheet')
      // The side menu's panel from the left isn't drawn under 640px.
      expect(document.querySelector('[data-mobile=true]')).toBeNull()

      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
      })
      // Ctrl+K is gone, so the focus comes back to the page's menu button.
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus()
      })
    },
    SLOW,
  )
})

/** A page that pins its own bar at the bottom, the way the app's bars do (`useBarRoom`). */
function PageWithBar() {
  const [pinned, setPinned] = useState(true)
  const room = useBarRoom(pinned)
  return (
    <>
      <h1>Northwind</h1>
      <button
        type="button"
        onClick={() => {
          setPinned((now) => !now)
        }}
      >
        {pinned ? 'Unpin the bar' : 'Pin the bar'}
      </button>
      {pinned ? (
        <div ref={room} data-slot="page-bar" className="fixed inset-x-0 bottom-0">
          <button type="button">Send</button>
        </div>
      ) : null}
    </>
  )
}

/** The frame's top bar and Menu around that page. */
function renderWithBar() {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <SidebarProvider>
          <TopBar />
          <Outlet />
          <BottomMenu />
        </SidebarProvider>
      ),
      children: [{ index: true, element: <PageWithBar /> }],
    },
  ])
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

describe('a page with its own bar at the bottom (choice 37, A2)', () => {
  it(
    'hides the Menu while the bar is pinned, and the top bar’s menu button opens the same sheet',
    async () => {
      asPhone()
      stubBackend('staff', ['companies.companies'])
      const { user } = renderWithBar()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })
      expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
      expect(document.querySelector('[data-slot=menu-room]')).toBeNull()
      const top = screen.getByRole('button', { name: TOP_BUTTON })

      await user.click(top)
      const sheet = await screen.findByRole('dialog', { name: 'Menu' })
      expect(sheet).toHaveAttribute('data-slot', 'bottom-sheet')
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
      })
      expect(top).toHaveFocus()

      // The bar goes: the Menu comes back, and the top bar's button steps aside again.
      await user.click(screen.getByRole('button', { name: 'Unpin the bar' }))
      expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: TOP_BUTTON })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Pin the bar' }))
      expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
      expect(screen.getByRole('button', { name: TOP_BUTTON })).toBeInTheDocument()
    },
    SLOW,
  )

  it(
    'hides the Menu while the voice bar is open',
    async () => {
      asPhone()
      stubBackend('staff', ['companies.companies', 'companies.call_logs'])
      renderAt('/companies')
      await screen.findByRole('heading', { level: 1, name: 'Companies' }, { timeout: LAZY })
      expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()

      act(() => {
        openVoiceBar()
      })
      await screen.findByRole('dialog', { name: 'Speak to the Assistant' }, { timeout: LAZY })
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
      })
      expect(screen.getByRole('button', { name: TOP_BUTTON })).toBeInTheDocument()

      act(() => {
        closeVoiceBar()
      })
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()
      })
      expect(screen.queryByRole('button', { name: TOP_BUTTON })).toBeNull()
    },
    SLOW,
  )
})

describe('toasts on a phone (choice 38)', () => {
  it(
    'sit above the Menu and any bar at the bottom',
    async () => {
      asPhone()
      stubBackend('staff', ['companies.companies'])
      const { user } = renderWithBar()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })
      act(() => {
        toast('Saved.')
      })
      const toaster = await waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-sonner-toaster]')
        expect(found).not.toBeNull()
        return found as HTMLElement
      })
      // Sonner's phone layout (up to 600px) and its own both read --toast-bottom. The number after
      // it is Sonner's own, for a page without our CSS.
      expect(toaster.style.getPropertyValue('--mobile-offset-bottom')).toBe(
        'var(--toast-bottom, 16px)',
      )
      expect(toaster.style.getPropertyValue('--offset-bottom')).toBe('var(--toast-bottom, 24px)')
      // At every width they start above an open box's own buttons, and otherwise at Sonner's 24px
      // (PLAN-V41 T1-6).
      expect(css).toMatch(
        /\n {2}:root \{\s*--toast-bottom: max\(24px, var\(--toast-room, 0px\)\);\s*\}/,
      )
      // Under 640px also above what is at the foot of the page, and the safe area.
      expect(css).toMatch(
        /@media \(max-width: 639px\) \{\s*:root \{\s*--toast-bottom: max\(\s*calc\(var\(--bottom-bar, 0px\) \+ max\(1rem, env\(safe-area-inset-bottom\)\)\),\s*var\(--toast-room, 0px\)\s*\);/,
      )
      // The room is the page's bar while it is pinned, and the Menu's once it goes.
      expect(bottomBarRoom()).not.toBe('')
      expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Unpin the bar' }))
      expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()
      expect(bottomBarRoom()).not.toBe('')
    },
    SLOW,
  )
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a tablet (1023px)', () => undefined],
  [
    '640 to 767px',
    () => {
      asWidth(700)
    },
  ],
])('from 640px up: %s', (_, width) => {
  it(
    'shows no Menu, keeps the top bar’s menu button, and leaves the bottom of the page as it was',
    async () => {
      width()
      stubBackend('platform_admin', ALL_FEATURES)
      renderAt('/')
      await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
      expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
      expect(screen.getByRole('button', { name: TOP_BUTTON })).toBeInTheDocument()
      expect(document.querySelector('[data-slot=menu-room]')).toBeNull()
      expect(bottomBarRoom()).toBe('')
    },
    SLOW,
  )
})

describe('from 640 to 767px', () => {
  it(
    'keeps the side menu’s panel from the left, from its button and from Ctrl+K',
    async () => {
      asWidth(700)
      stubBackend('platform_admin', ALL_FEATURES)
      const { user } = renderAt('/')
      await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
      const panel = () => document.querySelector('[data-mobile=true]')

      await user.click(screen.getByRole('button', { name: TOP_BUTTON }))
      await waitFor(() => {
        expect(panel()).toHaveAttribute('data-side', 'left')
      })
      expect(document.querySelector('[data-slot=bottom-sheet]')).toBeNull()
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(panel()).toBeNull()
      })

      await user.keyboard('{Control>}k{/Control}')
      await user.click(await screen.findByRole('option', { name: TOP_BUTTON }))
      await waitFor(() => {
        expect(panel()).toHaveAttribute('data-side', 'left')
      })
      expect(document.querySelector('[data-slot=bottom-sheet]')).toBeNull()
    },
    SLOW,
  )
})
