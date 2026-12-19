/**
 * Settings → Demo (PLAN-V39 T3-1, choices 10 to 12): the group shows only on the demo site, its
 * eight switches save at once and the menu's rule follows with no reload, and "Reset now" asks
 * first, says it is working, says when it is done, and says the server's words when it couldn't
 * finish. A fake server with made-up settings.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { canUse, DEMO_PROJECTS, isHiddenPath } from '@/auth/can'
import { visibleModules } from '@/shell/visible-modules'
import { SAMPLE_USER } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { openSettingsEntry, settingsEntries } from '@/test/settings-groups'
import AdminSettingsTab from './settings'
import {
  clockWords,
  noteOf,
  RESET_NOW,
  RESET_TITLE,
  RESET_WORDS,
  RESET_WORKING,
  RESETS_NIGHTLY,
  resetsWords,
  RESETTING,
} from './settings-demo-words'

/** The menu's names, in its order, as the server labels each switch. */
const LABELS: Record<string, string> = {
  dashboards: 'Reporting',
  companies: 'Companies',
  assistant: 'Assistant',
  strategy_meeting: 'Strategy meeting',
  calendar: 'Calendar',
  lead_finder: 'Lead Finder',
  ops: 'Ops',
  finance: 'Finance',
}
const IDS = DEMO_PROJECTS.map((project) => project.id)

const RESETTING_PROBLEM = {
  title: 'The demo is resetting',
  status: 503,
  detail:
    'Every sample is going back to how it started. This takes under a minute. Try again then.',
  code: 'demo_resetting',
}
const RESET_FAILED = {
  title: "The reset didn't finish",
  status: 503,
  detail: 'Some samples may be missing. Wait a minute, then press Reset now again.',
  code: 'demo_reset_failed',
}

function switchField(id: string, shown: boolean) {
  const label = LABELS[id] ?? id
  return {
    key: `demo_show_${id}`,
    label,
    description:
      `Show ${label} in the demo. Off hides it for everyone: its tab, its pages and what other ` +
      'pages show of it. Its samples stay, and on brings it back at once.' +
      (id === 'companies' ? ' Research and Deals go with it.' : ''),
    type: 'bool',
    min: null,
    max: null,
    choices: null,
    default: true,
    value: shown,
    overridden: !shown,
    editable: true,
    nullable: false,
  }
}

const MONEY = {
  key: 'run_cap_usd',
  label: 'Sample run cap',
  description: 'A made-up limit. A second sentence.',
  type: 'int',
  min: 0,
  max: 100,
  choices: null,
  default: 5,
  value: 5,
  overridden: false,
  editable: true,
  nullable: false,
}

interface Server {
  calls: Call[]
  hidden: Set<string>
  /** What the next save of a switch answers, instead of saving it. Used once. */
  refuseSave: Response | null
  /** What "Reset now" answers: a Response, or a wait the test ends itself. */
  reset: Response | Promise<Response>
}

/** The demo site's fake server, for a Platform admin: its switches, its night and its reset. */
function demoServer({
  demo = true,
  switches = true,
  role = 'platform_admin',
  site = { resets_at: '03:00', time_zone: 'Australia/Melbourne' },
}: {
  demo?: boolean
  switches?: boolean
  role?: 'platform_admin' | 'admin'
  /** `null`: the server can't say when it resets. */
  site?: { resets_at: string; time_zone: string } | null
} = {}): Server {
  const server: Server = {
    calls: [],
    hidden: new Set(),
    refuseSave: null,
    reset: Response.json({ finished_at: '2027-01-29T03:04:00Z', sample_groups: 14 }),
  }
  const settings = () => ({
    daily_left_usd: '48.50',
    fields: [MONEY, ...(switches ? IDS.map((id) => switchField(id, !server.hidden.has(id))) : [])],
  })
  server.calls = mockApi({
    '/api/v1/auth/me': () =>
      Response.json({
        auth_required: true,
        user: { ...SAMPLE_USER, role },
        session: null,
        demo,
        hidden_projects: IDS.filter((id) => server.hidden.has(id)),
      }),
    '/api/v1/ai/tasks': { days: 30, tasks: [] },
    '/api/v1/companies/assistant/learned': { items: [], total: 0 },
    '/api/v1/settings': (call: Call) => {
      if (call.method !== 'PATCH') return Response.json(settings())
      if (server.refuseSave) {
        const refused = server.refuseSave
        server.refuseSave = null
        return refused
      }
      const values = (call.body as { values: Record<string, boolean> }).values
      for (const [key, shown] of Object.entries(values)) {
        const id = key.replace('demo_show_', '')
        if (shown) server.hidden.delete(id)
        else server.hidden.add(id)
      }
      return Response.json(settings())
    },
    '/api/v1/demo': () =>
      site
        ? Response.json({
            ...site,
            next_reset_at: '2027-01-29T16:00:00Z',
            projects: IDS.map((id) => ({
              id,
              label: LABELS[id],
              setting: `demo_show_${id}`,
              shown: !server.hidden.has(id),
            })),
          })
        : Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
    // A wait the test ends itself is passed on as it is: the fake fetch awaits it.
    '/api/v1/demo/reset': () => server.reset as Response,
  })
  return server
}

const asked = (server: Server, method: string, path: string): Call[] =>
  server.calls.filter((call) => call.method === method && call.path === `/api/v1${path}`)

const theSwitch = (name: string): HTMLElement =>
  screen.getByRole('switch', { name: new RegExp(`^${name}`) })

async function openDemo(server: Server) {
  const view = renderWithProviders(<AdminSettingsTab />)
  await screen.findByRole('list', { name: 'Projects in the demo' })
  return { ...view, server }
}

afterEach(() => {
  toast.dismiss() // the toasts are the app's own list: one test's must not show in the next
  vi.restoreAllMocks()
})

describe('Settings → Demo, only on the demo site', () => {
  it('is the first group there, and opens first', async () => {
    asWidth(1440)
    demoServer()
    const { user } = renderWithProviders(<AdminSettingsTab />)
    expect((await settingsEntries(user)).slice(0, 2)).toEqual(['Demo', 'Money'])
    expect(screen.getByRole('heading', { level: 2, name: 'Demo' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Projects in the demo' })).toBeInTheDocument()
  })

  it.each([390, 1440])(
    'is not there on live at %i px, whatever the settings hold',
    async (width) => {
      asWidth(width)
      // Live never sends the switches. Even if it did, the server's "not the demo" decides.
      const server = demoServer({ demo: false })
      const { user } = renderWithProviders(<AdminSettingsTab />)
      const entries = await settingsEntries(user)
      expect(entries).not.toContain('Demo')
      expect(entries[0]).toBe('Money')
      expect(screen.queryByRole('list', { name: 'Projects in the demo' })).toBeNull()
      expect(screen.queryByRole('button', { name: RESET_NOW })).toBeNull()
      expect(screen.queryByText(/Show in the demo/)).toBeNull()
      // Nothing of the demo's is asked for either.
      expect(asked(server, 'GET', '/demo')).toHaveLength(0)
    },
  )

  it('is not there on the demo site either while its settings hold no switch', async () => {
    asWidth(1440)
    demoServer({ switches: false })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    expect(await settingsEntries(user)).not.toContain('Demo')
  })

  it('is the Platform admin’s alone', async () => {
    asWidth(1440)
    demoServer({ role: 'admin' })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    expect(await settingsEntries(user)).not.toContain('Demo')
  })

  it('opens from its own address on a phone too', async () => {
    asWidth(390)
    demoServer()
    const { user } = renderWithProviders(<AdminSettingsTab />, {
      route: '/admin/settings?group=money',
    })
    await openSettingsEntry(user, 'Demo')
    expect(await screen.findByRole('list', { name: 'Projects in the demo' })).toBeInTheDocument()
  })
})

describe('the eight switches', () => {
  it('are one for each project, in the menu’s order, each with its name and "Show in the demo"', async () => {
    await openDemo(demoServer())
    const rows = within(screen.getByRole('list', { name: 'Projects in the demo' })).getAllByRole(
      'listitem',
    )
    expect(rows.map((row) => row.querySelector('span > span')?.textContent)).toEqual(
      IDS.map((id) => LABELS[id]),
    )
    for (const row of rows) expect(row).toHaveTextContent('Show in the demo')
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(8)
    for (const one of switches) {
      expect(one).toBeChecked()
      expect(one).toHaveAttribute('data-slot', 'switch') // the app's sliding switch
    }
    expect(theSwitch('Companies')).toHaveAccessibleName(
      'Companies Show in the demo. Research and Deals go with it.',
    )
    expect(theSwitch('Ops')).toHaveAccessibleName('Ops Show in the demo')
    // They save at once: no Save row, and no "Show the details".
    expect(screen.queryByRole('button', { name: /Save changes/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /details/ })).toBeNull()
  })

  it('show a project that is already hidden as off', async () => {
    const server = demoServer()
    server.hidden.add('finance')
    await openDemo(server)
    expect(theSwitch('Finance')).not.toBeChecked()
    expect(theSwitch('Ops')).toBeChecked()
  })

  it.each(IDS)('hide %s at once when switched off, and show it again when on', async (id) => {
    const label = LABELS[id] ?? id
    const { user, server, queryClient } = await openDemo(demoServer())
    const me = () => queryClient.getQueryData<SignIn>(queryKeys.auth.me())
    const pages: readonly string[] = DEMO_PROJECTS.find((project) => project.id === id)?.pages ?? []

    await user.click(theSwitch(label))
    expect(await screen.findByText(`${label} is hidden in the demo.`)).toBeInTheDocument()
    expect(asked(server, 'PATCH', '/settings').at(-1)?.body).toEqual({
      values: { [`demo_show_${id}`]: false },
    })
    // The menu's rule follows with no reload: who is signed in holds the new list.
    await waitFor(() => {
      expect(me()).toMatchObject({ hiddenProjects: [id] })
    })
    for (const page of pages) expect(isHiddenPath(me(), page)).toBe(true)
    expect(
      visibleModules(me()).some((app) => app.pages.some((page) => pages.includes(page.to))),
    ).toBe(false)
    expect(theSwitch(label)).not.toBeChecked()

    await user.click(theSwitch(label))
    expect(await screen.findByText(`${label} shows in the demo.`)).toBeInTheDocument()
    expect(asked(server, 'PATCH', '/settings').at(-1)?.body).toEqual({
      values: { [`demo_show_${id}`]: true },
    })
    await waitFor(() => {
      expect(me()).not.toHaveProperty('hiddenProjects')
    })
    for (const page of pages) expect(isHiddenPath(me(), page)).toBe(false)
    expect(theSwitch(label)).toBeChecked()
  })

  it('ask who is signed in, the settings and the demo again after a save', async () => {
    const { user, server } = await openDemo(demoServer())
    await waitFor(() => {
      expect(asked(server, 'GET', '/demo')).toHaveLength(1)
    })
    const before = {
      me: asked(server, 'GET', '/auth/me').length,
      settings: asked(server, 'GET', '/settings').length,
    }
    await user.click(theSwitch('Ops'))
    await waitFor(() => {
      expect(asked(server, 'GET', '/auth/me').length).toBeGreaterThan(before.me)
      expect(asked(server, 'GET', '/settings').length).toBeGreaterThan(before.settings)
      expect(asked(server, 'GET', '/demo')).toHaveLength(2)
    })
  })

  it('wait, dimmed and still focusable, while one saves, and a second press sends nothing', async () => {
    const server = demoServer()
    let answer: (response: Response) => void = () => undefined
    const { user } = await openDemo(server)
    server.refuseSave = new Promise<Response>((resolve) => {
      answer = resolve
    }) as unknown as Response

    const ops = theSwitch('Ops')
    await user.click(ops)
    // It shows what was asked, stays in the page and keeps the focus.
    expect(ops).not.toBeChecked()
    expect(ops).toHaveAttribute('aria-disabled', 'true')
    expect(ops).not.toBeDisabled()
    expect(ops).toHaveFocus()
    expect(theSwitch('Finance')).toHaveAttribute('aria-disabled', 'true')
    await user.click(theSwitch('Finance'))
    await user.click(ops)
    expect(asked(server, 'PATCH', '/settings')).toHaveLength(1)

    answer(Response.json(RESETTING_PROBLEM, { status: 503 }))
    await waitFor(() => {
      expect(ops).not.toHaveAttribute('aria-disabled')
    })
  })

  it('go back and say the server’s words when a save lands while the demo resets', async () => {
    const server = demoServer()
    const { user, queryClient } = await openDemo(server)
    server.refuseSave = Response.json(RESETTING_PROBLEM, { status: 503 })

    await user.click(theSwitch('Ops'))
    // The server's own words, in a plain toast: never an error box.
    const toast = (await screen.findByText(RESETTING_PROBLEM.title)).closest('[data-sonner-toast]')
    expect(toast).toHaveTextContent(RESETTING_PROBLEM.detail)
    expect(toast).not.toHaveAttribute('data-type', 'error')
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => {
      expect(theSwitch('Ops')).toBeChecked()
    })
    expect(queryClient.getQueryData<SignIn>(queryKeys.auth.me())).not.toHaveProperty(
      'hiddenProjects',
    )

    // Pressed again inside the server's ten seconds: the same words, and nothing is sent.
    await user.click(theSwitch('Ops'))
    await waitFor(() => {
      expect(theSwitch('Ops')).toBeChecked()
    })
    expect(asked(server, 'PATCH', '/settings')).toHaveLength(1)

    // After the wait it can be pressed again, and this time it saves.
    const now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now + 11_000)
    await user.click(theSwitch('Ops'))
    expect(await screen.findByText('Ops is hidden in the demo.')).toBeInTheDocument()
    expect(asked(server, 'PATCH', '/settings')).toHaveLength(2)
  })

  it('hide a project for the Platform admin too, in the rule every page asks', async () => {
    const { user, queryClient } = await openDemo(demoServer())
    await user.click(theSwitch('Finance'))
    await screen.findByText('Finance is hidden in the demo.')
    const me = queryClient.getQueryData<SignIn>(queryKeys.auth.me())
    expect(me).toMatchObject({ state: 'signed_in', user: { role: 'platform_admin' } })
    expect(canUse(me, 'finance.approve')).toBe(false)
    expect(canUse(me, 'dashboards.claims')).toBe(false) // its report in Reporting goes with it
    expect(canUse(me, 'ops.jobs')).toBe(true)
  })
})

describe('"Reset now"', () => {
  it('says when the demo resets by itself, with the server’s own time', async () => {
    await openDemo(demoServer({ site: { resets_at: '04:30', time_zone: 'Australia/Melbourne' } }))
    expect(await screen.findByText('The demo resets every night at 4:30 am.')).toBeInTheDocument()
  })

  it('falls back to the plan’s line when the server’s time can’t be read', async () => {
    await openDemo(demoServer({ site: null }))
    expect(screen.getByText(RESETS_NIGHTLY)).toBeInTheDocument()
    expect(RESETS_NIGHTLY).toBe('The demo resets every night at 3:00 am.')
  })

  it('asks first, with the plan’s words, and Cancel sends nothing', async () => {
    const { user, server } = await openDemo(demoServer())
    await user.click(screen.getByRole('button', { name: RESET_NOW }))
    const box = await screen.findByRole('alertdialog')
    expect(box).toHaveAccessibleName('Reset the demo?')
    expect(box).toHaveAccessibleDescription(
      'Every sample goes back to how it started. People and switches stay.',
    )
    expect(`${RESET_TITLE} ${RESET_WORDS}`).toBe(
      'Reset the demo? Every sample goes back to how it started. People and switches stay.',
    )
    await user.click(within(box).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(asked(server, 'POST', '/demo/reset')).toHaveLength(0)
  })

  it('shows it is working, then says it is done and reads every page’s data again', async () => {
    const server = demoServer()
    let finish: (response: Response) => void = () => undefined
    server.reset = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const { user, queryClient } = await openDemo(server)
    // Another page's list, read before the reset.
    queryClient.setQueryData(['sample-list'], ['before'])
    const settingsBefore = asked(server, 'GET', '/settings').length

    await user.click(screen.getByRole('button', { name: RESET_NOW }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: RESET_NOW }),
    )

    // Working: the button says so and keeps the focus in reach, and one line says what happens.
    const busy = await screen.findByRole('button', { name: RESETTING })
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    expect(busy).not.toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(RESET_WORKING)
    // A press while it works sends nothing and opens nothing.
    await user.click(busy)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(asked(server, 'POST', '/demo/reset')).toHaveLength(1)

    finish(Response.json({ finished_at: '2027-01-29T03:04:00Z', sample_groups: 14 }))
    // 03:04 UTC is 2:04 pm in Melbourne, in January.
    expect(
      await screen.findByText(
        'The demo was reset at 2:04 pm. Every sample is back to how it started.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: RESET_NOW })).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByRole('alert')).toBeNull()
    // Every page's data is read again: what is on screen now, and the rest when it next shows.
    await waitFor(() => {
      expect(asked(server, 'GET', '/settings').length).toBeGreaterThan(settingsBefore)
    })
    expect(queryClient.getQueryState(['sample-list'])?.isInvalidated).toBe(true)
  })

  it('says the server’s words when it couldn’t finish, and works again', async () => {
    const server = demoServer()
    server.reset = Response.json(RESET_FAILED, { status: 503 })
    const { user, queryClient } = await openDemo(server)
    queryClient.setQueryData(['sample-list'], ['before'])
    const settingsBefore = asked(server, 'GET', '/settings').length

    await user.click(screen.getByRole('button', { name: RESET_NOW }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: RESET_NOW }),
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      "The reset didn't finish. Some samples may be missing. Wait a minute, then press Reset now again.",
    )
    expect(screen.queryByText(/The demo was reset/)).toBeNull()
    // Some samples may be missing, so every page's data is read again after this too (F5).
    await waitFor(() => {
      expect(asked(server, 'GET', '/settings').length).toBeGreaterThan(settingsBefore)
    })
    expect(queryClient.getQueryState(['sample-list'])?.isInvalidated).toBe(true)

    // The button works again: pressed, confirmed, and this time it finishes.
    server.reset = Response.json({ finished_at: '2027-01-29T03:10:00Z', sample_groups: 14 })
    const again = screen.getByRole('button', { name: RESET_NOW })
    expect(again).not.toHaveAttribute('aria-disabled')
    await user.click(again)
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: RESET_NOW }),
    )
    expect(await screen.findByText(/The demo was reset at 2:10 pm/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(asked(server, 'POST', '/demo/reset')).toHaveLength(2)
  })
})

describe('Settings while the demo site hides the Assistant (PLAN-V39 T4-3, F3)', () => {
  /** Live voice's monthly limit, as the server sends it: this month's use reads under it. */
  const VOICE_CAP = {
    ...MONEY,
    key: 'live_voice_month_cap_usd',
    label: 'Sample voice limit',
    description: 'A made-up limit for live voice. A second sentence.',
  }

  const VOICE_MONTH = {
    month: '2027-01',
    minutes: 42,
    talks: 9,
    spent_usd: '0.51',
    cap_usd: '4.00',
    line: 'Live voice this month: 42 minutes, about US$0.51 of US$4.00.',
  }
  const NOT_FOUND = (): Response =>
    Response.json({ title: 'Not found', status: 404 }, { status: 404 })

  function voiceServer(hidden: string[]): Server {
    const server = demoServer()
    for (const id of hidden) server.hidden.add(id)
    const calls = mockApi({
      '/api/v1/auth/me': () =>
        Response.json({
          auth_required: true,
          user: { ...SAMPLE_USER, role: 'platform_admin' },
          session: null,
          demo: true,
          hidden_projects: [...server.hidden],
        }),
      '/api/v1/ai/tasks': { days: 30, tasks: [] },
      '/api/v1/settings': {
        daily_left_usd: '48.50',
        fields: [
          MONEY,
          VOICE_CAP,
          ...IDS.map((id) => switchField(id, !server.hidden.has(id))),
          // One the server fixes, so "Set on the server" is an entry too.
          { ...MONEY, key: 'sample_fixed', label: 'Sample fixed', editable: false },
        ],
      },
      '/api/v1/demo': {
        resets_at: '03:00',
        time_zone: 'Australia/Melbourne',
        next_reset_at: '2027-01-29T16:00:00Z',
        projects: IDS.map((id) => ({
          id,
          label: LABELS[id],
          setting: `demo_show_${id}`,
          shown: !server.hidden.has(id),
        })),
      },
      // As the demo's server answers the Assistant's routes: "not found" while it is hidden.
      '/api/v1/companies/assistant/learned': () =>
        server.hidden.has('assistant') ? NOT_FOUND() : Response.json({ items: [], total: 0 }),
      '/api/v1/companies/assistant/voice/month': () =>
        server.hidden.has('assistant') ? NOT_FOUND() : Response.json(VOICE_MONTH),
    })
    server.calls = calls
    return server
  }

  it.each([390, 1440])(
    'has no "Names the mic learned" and no live voice month at %i px, and asks for neither',
    async (width) => {
      asWidth(width)
      const server = voiceServer(['assistant'])
      const { user } = renderWithProviders(<AdminSettingsTab />)
      const entries = await settingsEntries(user)
      expect(entries).not.toContain('Names the mic learned')
      // The rest of the list is as it was: Demo first, and the server's own entry last.
      expect(entries[0]).toBe('Demo')
      expect(entries.at(-1)).toMatch(/^Set on the server/)

      await openSettingsEntry(user, 'Money')
      expect(await screen.findByText('Sample voice limit')).toBeInTheDocument()
      expect(document.querySelector('[data-slot=live-voice-month]')).toBeNull()
      expect(screen.queryByText(/couldn.t be read/)).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(server.calls.filter((call) => call.path.includes('/assistant/'))).toEqual([])
      expect(server.calls.filter((call) => call.path.includes('/live-voice/'))).toEqual([])
    },
  )

  it('keeps both while the Assistant shows, on the demo site too', async () => {
    asWidth(1440)
    voiceServer(['ops'])
    const { user } = renderWithProviders(<AdminSettingsTab />)
    expect(await settingsEntries(user)).toContain('Names the mic learned')
    await openSettingsEntry(user, 'Money')
    await waitFor(() => {
      expect(document.querySelector('[data-slot=live-voice-month]')).toHaveTextContent(
        VOICE_MONTH.line,
      )
    })
  })
})

describe('"Reset now" by keyboard (PLAN-V39 T4-3, F4)', () => {
  it('puts the focus back on the button after Escape and after Cancel', async () => {
    const { user, server } = await openDemo(demoServer())
    const button = screen.getByRole('button', { name: RESET_NOW })
    button.focus()

    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(button).toHaveFocus()

    await user.keyboard('{Enter}')
    const box = await screen.findByRole('alertdialog')
    await user.click(within(box).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(button).toHaveFocus()
    expect(asked(server, 'POST', '/demo/reset')).toHaveLength(0)
  })

  it('keeps the focus on the button while the reset runs and after it is done', async () => {
    const server = demoServer()
    let finish: (response: Response) => void = () => undefined
    server.reset = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const { user } = await openDemo(server)
    screen.getByRole('button', { name: RESET_NOW }).focus()
    await user.keyboard('{Enter}')
    const box = await screen.findByRole('alertdialog')
    within(box).getByRole('button', { name: RESET_NOW }).focus()
    await user.keyboard('{Enter}')

    const busy = await screen.findByRole('button', { name: RESETTING })
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(busy).toHaveFocus()
    expect(document.body).not.toHaveFocus()

    finish(Response.json({ finished_at: '2027-01-29T03:04:00Z', sample_groups: 14 }))
    await screen.findByText(/The demo was reset/)
    expect(screen.getByRole('button', { name: RESET_NOW })).toHaveFocus()
  })
})

describe('Settings → Demo’s words', () => {
  it('reads the server’s time of day as a person does', () => {
    expect(clockWords('03:00')).toBe('3:00 am')
    expect(clockWords('00:15')).toBe('12:15 am')
    expect(clockWords('12:00')).toBe('12:00 pm')
    expect(clockWords('23:45')).toBe('11:45 pm')
    expect(clockWords('3am')).toBeNull()
    expect(clockWords('25:00')).toBeNull()
  })

  it('names another city’s clock, and keeps the plan’s line when nothing is known', () => {
    expect(resetsWords({ resets_at: '03:00', time_zone: 'Australia/Melbourne' })).toBe(
      'The demo resets every night at 3:00 am.',
    )
    expect(resetsWords({ resets_at: '02:30', time_zone: 'Australia/Perth' })).toBe(
      'The demo resets every night at 2:30 am, Perth time.',
    )
    expect(resetsWords(undefined)).toBe(RESETS_NIGHTLY)
    expect(resetsWords({ resets_at: 'soon', time_zone: 'Australia/Melbourne' })).toBe(
      RESETS_NIGHTLY,
    )
  })

  it('keeps only the sentence a switch’s words add', () => {
    expect(noteOf(switchField('companies', true).description)).toBe(
      'Research and Deals go with it.',
    )
    expect(noteOf(switchField('ops', true).description)).toBeNull()
    expect(noteOf(null)).toBeNull()
  })
})
