/**
 * The Strategy meeting as a module (PLAN-V38 T1-1, choices 1, 2 and 15): its place in the menu, on
 * Home and on the phone, who sees it, its four pages and the meeting screen outside the app frame,
 * each page's title and question, and the Now tile. And Part 7 (T7-2, choice 41): the phone Home's
 * "Your updates", and Ctrl+K's "Open Key projects" and "Start meeting". Home's card is
 * `home-card.test.tsx`'s, and Status updates' count in the menu `updates/menu-count.test.tsx`'s.
 * Made-up names only (Jo Sample).
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Suspense } from 'react'
import { matchRoutes, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { Command, CommandList } from '@/components/ui/command'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { routes } from '@/router'
import { phoneActionsFor } from '@/shell/home-data'
import { menuList } from '@/shell/menu-list'
import { isHere, type CommandsProps } from '@/shell/nav'
import { visibleModules } from '@/shell/visible-modules'
import { renderWithProviders } from '@/test/render'
import ActionsPage from './actions/index'
import { noMeeting } from './meeting/fixtures'
import MeetingPage from './meeting/index'
import { serveMeeting } from './meeting/serve'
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

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T03:00:00Z') })
})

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

  it('counts the meeting screen as none of its four pages, so it warms none of their reads', () => {
    // The shell warms a project's other pages while one of them is open (`shell/warm-module.ts`).
    // The meeting screen fills a shared screen with no menu: nobody goes on to them from there.
    const here = (pathname: string): string[] =>
      STRATEGY_MEETING_MODULE.pages
        .filter((page) => isHere(pathname, page))
        .map((page) => page.label)
    expect(here('/strategy-meeting/meeting')).toEqual([])
    expect(here('/strategy-meeting')).toEqual(['Key projects'])
    expect(here('/strategy-meeting/updates')).toEqual(['Status updates'])
  })
})

describe('the pages', () => {
  it.each([
    { Page: KeyProjectsPage, title: 'Key projects', question: "What's on the list" },
    { Page: UpdatesPage, title: 'Status updates', question: 'What must I do before' },
    // Actions and Minutes say the prototype's line under their titles, from the first moment
    // (PLAN-V38 T5-3 and T4-5).
    { Page: ActionsPage, title: 'Actions', question: 'Each one is a HubSpot task' },
    { Page: MinutesPage, title: 'Minutes', question: 'The record of every strategy meeting' },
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
  it('is the Run tick’s: a teammate with the Join tick is told so, with the way back', async () => {
    const { calls, queryClient } = serve(person('staff', [JOIN]))
    renderWithProviders(<MeetingPage />, { queryClient })
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Only the person running the meeting opens this screen.',
      }),
    ).toBeInTheDocument()
    // Not a missing tick: nothing to ask the Platform admin for.
    expect(screen.queryByText(/have access|Ask .* to turn it on/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Key projects' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
    expect(asked(calls)).toEqual([])
  })

  it('refuses someone with neither tick, and asks nothing', async () => {
    const { calls, queryClient } = serve(person('staff', ['companies.companies']))
    renderWithProviders(<MeetingPage />, { queryClient })
    expect(
      await screen.findByText("You don't have access to Strategy meeting.", { exact: false }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Only the person running the meeting opens this screen.')).toBeNull()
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

describe('"Your updates" on the phone Home (choice 41)', () => {
  it('opens Status updates on its first tab, after the Assistant’s Speak', () => {
    expect(STRATEGY_MEETING_MODULE.phoneActions).toEqual([
      expect.objectContaining({
        id: 'your-updates',
        label: 'Your updates',
        to: '/strategy-meeting/updates',
      }),
    ])
    const ids = phoneActionsFor(person('staff', [JOIN, 'companies.call_logs']), PHONE_ORDER).map(
      (action) => action.id,
    )
    expect(ids.indexOf('your-updates')).toBe(ids.indexOf('speak') + 1)
  })

  it('is there with either tick, a Viewer’s too, and not without one', () => {
    const ids = (signIn: SignIn) => phoneActionsFor(signIn, PHONE_ORDER).map((action) => action.id)
    expect(ids(person('staff', [JOIN]))).toEqual(['your-updates'])
    expect(ids(person('staff', [RUN]))).toEqual(['your-updates'])
    expect(ids(person('viewer', [JOIN]))).toEqual(['your-updates'])
    expect(ids(person('staff', ['dashboards.strategy']))).toEqual([])
  })
})

describe('Ctrl+K: "Open Key projects" and "Start meeting" (choice 41)', () => {
  /** The meeting screen, as far as these tests go: the state it was opened with. */
  function MeetingProbe() {
    const state: unknown = useLocation().state
    return <p data-testid="meeting-probe">{JSON.stringify(state)}</p>
  }

  /** The tab's entries as Ctrl+K draws them: late, inside a Suspense. */
  function renderCommands(signIn: SignIn, now = strategyNow()) {
    const { calls, queryClient } = serve(signIn, now)
    const Commands = STRATEGY_MEETING_MODULE.commands
    if (!Commands) throw new Error('no commands')
    const go = vi.fn<CommandsProps['go']>()
    const run = vi.fn<CommandsProps['run']>((action) => {
      action()
    })
    const view = renderWithProviders(
      <Routes>
        <Route
          path="/"
          element={
            <Command>
              <CommandList>
                <Suspense fallback={null}>
                  <Commands go={go} run={run} />
                </Suspense>
              </CommandList>
            </Command>
          }
        />
        <Route path="/strategy-meeting/meeting" element={<MeetingProbe />} />
      </Routes>,
      { queryClient },
    )
    return { ...view, calls, go, run }
  }

  it('opens Key projects for either tick, a Viewer too, with no read for it', async () => {
    for (const signIn of [person('staff', [JOIN]), person('viewer', [RUN])]) {
      const { user, go, calls, unmount } = renderCommands(signIn)
      await user.click(await screen.findByRole('option', { name: 'Open Key projects' }))
      expect(go).toHaveBeenCalledWith('/strategy-meeting')
      // Only the Run tick asks where the week is, for Start meeting.
      expect(asked(calls)).toEqual([])
      expect(screen.queryByRole('option', { name: 'Start meeting' })).toBeNull()
      unmount()
    }
  })

  it('starts the meeting for the Run tick: the meeting screen, with the state that starts one', async () => {
    const { user, run, calls } = renderCommands(person('staff', [RUN]))
    await user.click(await screen.findByRole('option', { name: 'Start meeting' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('meeting-probe')).toHaveTextContent('{"start":true}')
    expect(asked(calls)).toEqual([NOW_PATH])
  })

  it('has Start meeting only while the list has a project or a meeting is on', async () => {
    const empty = renderCommands(person('staff', [RUN]), strategyNow({ projects: 0, ready: 0 }))
    await screen.findByRole('option', { name: 'Open Key projects' })
    await waitFor(() => {
      expect(asked(empty.calls)).toEqual([NOW_PATH])
    })
    expect(screen.queryByRole('option', { name: 'Start meeting' })).toBeNull()
    empty.unmount()

    renderCommands(person('staff', [RUN]), strategyNow({ projects: 0, meeting_open: true }))
    expect(await screen.findByRole('option', { name: 'Start meeting' })).toBeInTheDocument()
  })

  it('never offers Start meeting to a Viewer, even with the Run tick', async () => {
    const { calls } = renderCommands(person('viewer', [RUN]))
    await screen.findByRole('option', { name: 'Open Key projects' })
    expect(screen.queryByRole('option', { name: 'Start meeting' })).toBeNull()
    expect(asked(calls)).toEqual([])
  })
})
