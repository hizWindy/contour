/**
 * The Strategy meeting as a module (PLAN-V38 T1-1, choices 1, 2 and 15): its place in the menu, on
 * Home and on the phone, who sees it, its four pages and the meeting screen outside the app frame,
 * each page's title and question, the Now tile and the menu's count. Home's card is
 * `home-card.test.tsx`'s. Made-up names only (Jo Sample).
 */
import { screen, waitFor, within } from '@testing-library/react'
import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { routes } from '@/router'
import { menuList } from '@/shell/menu-list'
import { visibleModules } from '@/shell/visible-modules'
import { renderWithProviders } from '@/test/render'
import ActionsPage from './actions/index'
import { noMeeting } from './meeting/fixtures'
import MeetingPage from './meeting/index'
import { serveMeeting } from './meeting/serve'
import { UpdatesToCheck } from './menu-count'
import MinutesPage from './minutes/index'
import { STRATEGY_MEETING_MODULE } from './module'
import {
  askedPaths as asked,
  NOW_PATH,
  serveNow as serve,
  strategyNow,
  strategyPerson as person,
} from './now-fixtures'
import KeyProjectsPage from './projects/index'
import UpdatesPage from './updates/index'

const JOIN: Feature = 'strategy_meeting.join'
const RUN: Feature = 'strategy_meeting.run'
const names = (signIn: SignIn): string[] => visibleModules(signIn).map((module) => module.name)

describe('the Strategy meeting in the menu', () => {
  it('comes right after the Assistant in the menu, on Home and on the phone (choice 1)', () => {
    for (const list of [MODULES, HOME_ORDER, PHONE_ORDER]) {
      const order = list.map((module) => module.name)
      expect(order.indexOf('Strategy meeting')).toBe(order.indexOf('Assistant') + 1)
    }
  })

  it('has four pages, Key projects first, each with its question, open to either tick', () => {
    expect(
      STRATEGY_MEETING_MODULE.pages.map((page) => [page.to, page.label, page.purpose]),
    ).toEqual([
      ['/strategy-meeting', 'Key projects', "What's on the list, and what needs talking about?"],
      [
        '/strategy-meeting/updates',
        'Status updates',
        'What must I do before the meeting, and is the team ready?',
      ],
      ['/strategy-meeting/actions', 'Actions', 'Who does what, and by when?'],
      ['/strategy-meeting/minutes', 'Minutes', 'What happened, and is it sent?'],
    ])
    for (const page of STRATEGY_MEETING_MODULE.pages) {
      expect(page.features, page.label).toEqual([JOIN, RUN])
    }
  })

  it('shows only with either tick, the Run tick alone too, and to a Viewer with one', () => {
    expect(names(person('staff', []))).not.toContain('Strategy meeting')
    expect(names(person('staff', ['companies.companies']))).not.toContain('Strategy meeting')
    // Reporting's Strategy meeting report (Part 7) is not the tab.
    expect(names(person('staff', ['dashboards.strategy']))).not.toContain('Strategy meeting')
    expect(names(person('staff', [JOIN]))).toContain('Strategy meeting')
    expect(names(person('staff', [RUN]))).toContain('Strategy meeting')
    expect(names(person('viewer', [JOIN]))).toContain('Strategy meeting')
    expect(names(person('admin', []))).toContain('Strategy meeting')
    expect(names({ state: 'off' })).toContain('Strategy meeting')
  })

  it("is a group of its four pages in the side menu and the phone's Menu, for the Run tick alone", () => {
    for (const ticks of [[RUN], [JOIN]]) {
      const group = menuList(person('staff', ticks)).groups.find(
        ({ app }) => app.id === 'strategy-meeting',
      )
      expect(
        group?.pages.map((page) => page.label),
        ticks.join(),
      ).toEqual(['Key projects', 'Status updates', 'Actions', 'Minutes'])
    }
    expect(
      menuList(person('staff', ['companies.companies'])).groups.map(({ app }) => app.id),
    ).not.toContain('strategy-meeting')
  })

  it('opens its four pages in the app frame, and the meeting screen outside it', () => {
    const chain = (path: string): (string | undefined)[] =>
      (matchRoutes(routes, path) ?? []).map((match) => match.route.path)
    expect(chain('/strategy-meeting')).toEqual(['/', 'strategy-meeting', undefined])
    expect(chain('/strategy-meeting/updates')).toEqual(['/', 'strategy-meeting', 'updates'])
    expect(chain('/strategy-meeting/actions')).toEqual(['/', 'strategy-meeting', 'actions'])
    expect(chain('/strategy-meeting/minutes')).toEqual(['/', 'strategy-meeting', 'minutes'])
    // No menu and no top bar: its own route, beside the sign-in page's.
    expect(chain('/strategy-meeting/meeting')).toEqual(['/strategy-meeting/meeting', undefined])
  })
})

describe('the pages', () => {
  it.each([
    { Page: KeyProjectsPage, title: 'Key projects', question: "What's on the list" },
    { Page: UpdatesPage, title: 'Status updates', question: 'What must I do before' },
    { Page: ActionsPage, title: 'Actions', question: 'Who does what, and by when?' },
    { Page: MinutesPage, title: 'Minutes', question: 'What happened, and is it sent?' },
  ])('shows $title with its question to the Run tick alone', async ({ Page, title, question }) => {
    const { queryClient } = serve(person('staff', [RUN]))
    renderWithProviders(<Page />, { queryClient })
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByText(question, { exact: false })).toBeInTheDocument()
  })

  it.each([
    { Page: KeyProjectsPage, title: 'Key projects' },
    { Page: UpdatesPage, title: 'Status updates' },
    { Page: ActionsPage, title: 'Actions' },
    { Page: MinutesPage, title: 'Minutes' },
  ])('refuses $title without a tick, and asks nothing', async ({ Page, title }) => {
    const { calls, queryClient } = serve(person('staff', ['companies.companies']))
    renderWithProviders(<Page />, { queryClient })
    expect(
      await screen.findByText("You don't have access to Strategy meeting.", { exact: false }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: title })).toBeNull()
    expect(asked(calls)).toEqual([])
  })

  it('shows the Now tile on Key projects: my updates for tomorrow, with Update now', async () => {
    const { queryClient } = serve(person('staff', [JOIN]))
    renderWithProviders(<KeyProjectsPage />, { queryClient })
    const tile = await screen.findByRole('region', { name: 'Your updates for tomorrow' })
    expect(within(tile).getByText('2 to check')).toBeInTheDocument()
    expect(within(tile).getByText('Team: 4 of 6 ready.')).toBeInTheDocument()
    expect(within(tile).getByRole('link', { name: 'Update now' })).toHaveAttribute(
      'href',
      '/strategy-meeting/updates',
    )
  })

  it('gives a Viewer the way to Status updates, never Update now', async () => {
    const { queryClient } = serve(person('viewer', [JOIN]))
    renderWithProviders(<KeyProjectsPage />, { queryClient })
    const tile = await screen.findByRole('region', { name: 'Your updates for tomorrow' })
    expect(within(tile).getByRole('link', { name: 'Open Status updates' })).toBeInTheDocument()
    expect(within(tile).queryByRole('link', { name: 'Update now' })).toBeNull()
  })
})

describe('the meeting screen', () => {
  it('is the Run tick’s: a Join tick alone is refused', async () => {
    const { calls, queryClient } = serve(person('staff', [JOIN]))
    renderWithProviders(<MeetingPage />, { queryClient })
    expect(
      await screen.findByText("You don't have access to Strategy meeting.", { exact: false }),
    ).toBeInTheDocument()
    expect(asked(calls)).toEqual([])
  })

  it('says no meeting is running, with the way back to Key projects', async () => {
    const { queryClient } = serveMeeting(person('staff', [RUN]), noMeeting())
    renderWithProviders(<MeetingPage />, { queryClient })
    expect(await screen.findByText('No meeting is running.')).toBeInTheDocument()
    expect(await screen.findByText('Strategy meeting · Tue 22 Dec')).toBeInTheDocument()
    for (const link of screen.getAllByRole('link', { name: /Key projects/ })) {
      expect(link).toHaveAttribute('href', '/strategy-meeting')
    }
  })
})

describe("Status updates' count in the menu", () => {
  it('counts the updates I have to check', async () => {
    const { queryClient } = serve(person('staff', [JOIN]))
    renderWithProviders(<UpdatesToCheck />, { queryClient })
    expect(await screen.findByText(', 2 updates to check')).toBeInTheDocument()
  })

  it('shows nothing with none to check, and asks nothing without a tick', async () => {
    const none = serve(person('staff', [JOIN]), strategyNow({ to_check: 0 }))
    const { unmount } = renderWithProviders(<UpdatesToCheck />, { queryClient: none.queryClient })
    await waitFor(() => {
      expect(asked(none.calls)).toEqual([NOW_PATH])
    })
    expect(document.querySelector('[data-slot="menu-count"]')).toBeNull()
    unmount()

    const other = serve(person('staff', ['companies.companies']))
    renderWithProviders(<UpdatesToCheck />, { queryClient: other.queryClient })
    expect(document.querySelector('[data-slot="menu-count"]')).toBeNull()
    expect(asked(other.calls)).toEqual([])
  })
})
