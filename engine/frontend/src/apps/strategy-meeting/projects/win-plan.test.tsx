/**
 * Part 6's texts in a project's panel (PLAN-V38 T6-1, T6-2 and T6-4): the Win plan tab's three
 * lines with their sources, its questions and who wrote it, and every state with no win plan; the
 * handover note made on the move to Client relations, marked as AI's, and editable in place; and
 * news that matters, which the grid's "In the news" mark points to. All written ahead: opening the
 * panel asks nothing of AI. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import {
  HANDOVER_POLL_MS,
  handoverPollMs,
  type StrategyProjectPanel,
  type StrategyProjects,
} from '@/api/hooks/strategy-projects'
import type { Feature } from '@/auth/can'
import { SAMPLE_USER } from '@/test/fake-auth'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { STRATEGY_MEETING_PATH } from '../names'
import { strategyPerson as person } from '../now-fixtures'
import {
  handoverNote,
  handoverWriting,
  keyProjects,
  noWinPlan,
  NORTHWIND_REPORT,
  projectId,
  projectNews,
  projectPanel,
  SAM,
  winPlan,
} from './fixtures'
import KeyProjectsPage from './index'
import { allProjects, findProject } from './model'
import { changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'
const RESEARCH: Feature = 'companies.research'

/** Northwind Traders: Jo's, on Business development this quarter. */
const NORTHWIND = projectId(1)
/** Contoso Media: on Client relations, moved from Business development on 2 Dec. */
const CONTOSO_MEDIA = projectId(15)
const HANDOVER_PATH = `${LIST_PATH}/${CONTOSO_MEDIA}/handover`
const CURRENT_REPORT = '/api/v1/companies/research/current'

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  open?: string
  width?: number
}

function show({
  signIn = person('staff', [RUN, RESEARCH]),
  open = NORTHWIND,
  width = 1440,
  ...options
}: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, options)
  const view = renderWithProviders(
    <Routes>
      <Route path={STRATEGY_MEETING_PATH} element={<KeyProjectsPage />} />
    </Routes>,
    { queryClient: server.queryClient, route: `${STRATEGY_MEETING_PATH}?project=${open}` },
  )
  return { ...view, calls: server.calls, list: server.list }
}

/** The list, and a panel for one project, changed as the test needs. */
function withPanel(
  id: string,
  change: Partial<StrategyProjectPanel>,
  list: StrategyProjects = keyProjects(),
): Pick<ServeOptions, 'list' | 'panel'> {
  const project = findProject(list, id)
  if (!project) throw new Error(`no project ${id}`)
  return {
    list,
    panel: (asked) => (asked === id ? projectPanel(project, change) : projectPanel(project)),
  }
}

type User = ReturnType<typeof show>['user']

/** The panel, with its Win plan tab open. */
async function winPlanTab(user: User, name: string) {
  const dialog = await screen.findByRole('dialog', { name })
  await user.click(await within(dialog).findByRole('tab', { name: 'Win plan' }))
  const content = await within(dialog).findByRole('tabpanel', { name: 'Win plan' })
  return { dialog, content }
}

/** Any project, for a panel that only needs to be one. */
function anyProject() {
  const project = allProjects(keyProjects())[0]
  if (!project) throw new Error('no project')
  return project
}

/** Jo Sample, with no HubSpot user to open HubSpot with. */
function withoutHubSpot(signIn: SignIn): SignIn {
  return signIn.state === 'signed_in'
    ? { ...signIn, user: { ...signIn.user, hubspot: 'none' } }
    : signIn
}

afterEach(() => {
  toast.dismiss()
})

describe('the Win plan tab', () => {
  it('shows three lines that name their sources, two questions and who wrote it, with no AI request', async () => {
    const { calls, user } = show(withPanel(NORTHWIND, { win_plan: winPlan() }))
    const { content } = await winPlanTab(user, 'Northwind Traders')

    const how = within(content).getByRole('region', { name: 'How we win it' })
    const terms = within(how).getAllByRole('term')
    expect(terms.map((term) => term.textContent)).toEqual([
      'Who decides',
      'What to pitch',
      'Main risk',
    ])
    const lines = within(how).getAllByRole('definition')
    expect(lines[0]).toHaveTextContent(
      'Their CFO signs off, then the board approves the budget in February.Source: Research report, 3 Dec',
    )
    // The report opens in Research; the call opens in HubSpot, in a new tab.
    expect(within(how).getByRole('link', { name: /^Research report, 3 Dec/ })).toHaveAttribute(
      'href',
      `/research/${NORTHWIND_REPORT}`,
    )
    const call = within(how).getByRole('link', { name: /^Call with their CFO on 2 Dec/ })
    expect(call).toHaveAttribute('href', 'https://app.hubspot.com/contacts/1234/record/0-48/5551')
    expect(call).toHaveAttribute('target', '_blank')
    expect(call).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    // News names its site: the item itself, with its link, is in the Status tab.
    expect(lines[2]).toHaveTextContent('Source: News: example.com, 14 Dec')
    expect(within(lines[2]).queryByRole('link')).toBeNull()

    const ask = within(content).getByRole('region', { name: 'Ask in the meeting' })
    expect(
      within(ask)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Has the board set a date to approve the budget?',
      'Who else are they talking to for the fit-out?',
    ])
    expect(content.querySelector('[data-slot="ai-made"]')).toHaveTextContent(
      'Written by AI. Check it before you use it.',
    )

    // Written ahead: the panel's own read brings it, and nothing else is asked or sent.
    expect(changes(calls)).toEqual([])
    expect(calls.filter((call) => /research|win-plan|handover|news/.test(call.path))).toEqual([])
    expect(calls.filter((call) => call.path === `${LIST_PATH}/${NORTHWIND}`)).toHaveLength(1)
  })

  it('names a source without a link for someone who may not open it', async () => {
    const { calls, user } = show({
      signIn: withoutHubSpot(person('staff', [JOIN])),
      ...withPanel(NORTHWIND, { win_plan: winPlan() }),
    })
    const { content } = await winPlanTab(user, 'Northwind Traders')
    const how = within(content).getByRole('region', { name: 'How we win it' })
    expect(how).toHaveTextContent('Research report, 3 Dec')
    expect(how).toHaveTextContent('Call with their CFO on 2 Dec')
    expect(within(how).queryAllByRole('link')).toEqual([])
    expect(changes(calls)).toEqual([])
  })

  it.each([
    ['waiting', "AI writes the win plan each morning. This one isn't written yet."],
    ['failed', "AI couldn't write the win plan this time. It tries again tomorrow morning."],
    [
      'off',
      "The win plan isn't written by AI yet: it is switched off. An admin can switch it on in Admin, Settings.",
    ],
  ] as const)('says why there is none when it is %s, never a gap', async (state, words) => {
    const { user } = show(withPanel(NORTHWIND, { win_plan: noWinPlan(state) }))
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(within(content).getByRole('heading', { name: 'No win plan yet.' })).toBeInTheDocument()
    expect(content).toHaveTextContent(words)
    expect(within(content).queryByRole('button')).toBeNull()
    expect(within(content).queryByRole('link')).toBeNull()
  })

  it('says Research could not be read, with Try again that reads the panel again', async () => {
    const { calls, user } = show(withPanel(NORTHWIND, { win_plan: noWinPlan('unavailable') }))
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(content).toHaveTextContent(
      "No win plan yet.The Research report couldn't be read just now. Try again in a moment.",
    )
    const reads = () => calls.filter((call) => call.path === `${LIST_PATH}/${NORTHWIND}`).length
    expect(reads()).toBe(1)
    await user.click(within(content).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(reads()).toBe(2)
    })
  })

  it("says there's no Research report yet, with Research's button for a person with the tick", async () => {
    const { calls, user } = show({
      ...withPanel(NORTHWIND, { win_plan: noWinPlan('no_report') }),
      more: {
        [CURRENT_REPORT]: {
          report: null,
          fresh: false,
          running: null,
          reuse_days: 30,
          cost_usd: '0.38',
          question: 'Research Northwind Traders? About US$0.38.',
        },
      },
    })
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(
      within(content).getByRole('heading', { name: 'No Research report yet.' }),
    ).toBeInTheDocument()
    expect(content).toHaveTextContent(
      "A win plan is written from the company's Research report, its calls and its news.",
    )
    const research = await within(content).findByRole('link', { name: 'Research this company' })
    expect(research).toHaveAttribute(
      'href',
      '/research?company=Northwind+Traders&city=Melbourne&website=northwind.example.com&hubspot_id=1234',
    )
    // Research's own free check, by the company's HubSpot id: never a research started.
    expect(calls.filter((call) => call.path === CURRENT_REPORT)).toEqual([
      expect.objectContaining({ method: 'GET', search: '?hubspot_id=1234' }),
    ])
    expect(changes(calls)).toEqual([])
  })

  it('offers no Research button to a person who may not start one', async () => {
    const { calls, user } = show({
      signIn: person('staff', [RUN]),
      ...withPanel(NORTHWIND, { win_plan: noWinPlan('no_report', { can_research: false }) }),
    })
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(
      within(content).getByRole('heading', { name: 'No Research report yet.' }),
    ).toBeInTheDocument()
    expect(within(content).queryByRole('link')).toBeNull()
    expect(calls.filter((call) => call.path === CURRENT_REPORT)).toEqual([])
  })

  it("says when Research isn't part of Contour HQ here", async () => {
    const { user } = show(withPanel(NORTHWIND, { win_plan: null }))
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(within(content).getByRole('heading', { name: 'No win plan yet.' })).toBeInTheDocument()
    expect(content).toHaveTextContent("Research isn't part of Contour HQ here.")
  })
})

describe('the handover note', () => {
  it('shows the note made on the move, marked as written by AI, and saves an edit with its version', async () => {
    const { calls, user } = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverNote() }),
      more: {
        [HANDOVER_PATH]: (call: { body: unknown }) => {
          const body = call.body as Record<string, string>
          return Response.json(
            handoverNote({
              who: body.who,
              promised: body.promised,
              watch: body.watch,
              edited: true,
              edited_by: { id: SAMPLE_USER.id, name: 'Jo Sample' },
              edited_at: '2026-12-21T01:00:00Z',
              version: 4,
            }),
          )
        },
      },
    })
    const { content, dialog } = await winPlanTab(user, 'Contoso Media')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    expect(note).toHaveTextContent('Written by AI when Jo handed it to Sam on 2 Dec.')
    expect(
      within(note)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(["Who's who", 'What we promised', 'Watch out for'])
    expect(note).toHaveTextContent('Their lease ends in June, so the dates are tight.')
    expect(note.querySelector('[data-slot="ai-made"]')).toHaveTextContent(
      'Written by AI. Check it before you use it.',
    )

    await user.click(within(note).getByRole('button', { name: 'Edit the handover note' }))
    const form = within(note).getByRole('form', { name: 'Edit the handover note' })
    // The form takes the focus: its first part.
    expect(within(form).getByRole('textbox', { name: "Who's who" })).toHaveFocus()
    const watch = within(form).getByRole('textbox', { name: 'Watch out for' })
    expect(watch).toHaveAttribute('maxlength', '2600')
    await user.type(watch, ' Their CFO leaves in March.')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'PUT',
          path: HANDOVER_PATH,
          body: {
            who: 'Their COO runs the move. Their office manager books the site visits.',
            promised: "A test fit by 20 Jan, and the builders' prices before the board meets.",
            watch: 'Their lease ends in June, so the dates are tight. Their CFO leaves in March.',
            version: 3,
          },
        }),
      ])
    })
    expect(await screen.findByText('Handover note saved.')).toBeInTheDocument()
    expect(within(note).queryByRole('form')).toBeNull()
    expect(note).toHaveTextContent('Their CFO leaves in March.')
    expect(note.querySelector('[data-slot="ai-made"]')).toHaveTextContent(/^Edited by you$/)
    // The focus goes back to Edit, and the panel stays.
    expect(within(note).getByRole('button', { name: 'Edit the handover note' })).toHaveFocus()
    expect(dialog).toBeInTheDocument()
  })

  it("keeps the person's words when someone else saved first, and saves them over the new note", async () => {
    let version = 3
    let puts = 0
    const list = keyProjects()
    const project = findProject(list, CONTOSO_MEDIA)
    if (!project) throw new Error('no Contoso Media')
    const { calls, user } = show({
      open: CONTOSO_MEDIA,
      list,
      more: {
        [`${LIST_PATH}/${CONTOSO_MEDIA}`]: () =>
          Response.json(
            projectPanel(project, {
              handover:
                version === 3
                  ? handoverNote()
                  : handoverNote({
                      watch: 'Their lease ends in May now.',
                      edited: true,
                      edited_by: { id: SAM.account_id ?? '', name: SAM.name },
                      version,
                    }),
            }),
          ),
        [HANDOVER_PATH]: (call: { body: unknown }) => {
          puts += 1
          if (puts === 1) {
            version = 4
            return problem(
              409,
              'handover_changed',
              'Changed by someone else',
              'The handover note changed since you opened it. Open it again to see the change, then make your edit.',
            )
          }
          return Response.json(handoverNote({ ...(call.body as object), edited: true, version: 5 }))
        },
      },
    })
    const { content } = await winPlanTab(user, 'Contoso Media')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    await user.click(within(note).getByRole('button', { name: 'Edit the handover note' }))
    const form = within(note).getByRole('form', { name: 'Edit the handover note' })
    const watch = within(form).getByRole('textbox', { name: 'Watch out for' })
    await user.clear(watch)
    await user.type(watch, 'Their lease ends in April.')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const alert = await within(form).findByRole('alert')
    expect(alert).toHaveTextContent('Changed by someone else')
    expect(alert).toHaveTextContent(
      'Your words are still here: Save keeps yours, Cancel shows theirs.',
    )
    expect(watch).toHaveValue('Their lease ends in April.')
    // The note is read again, so the next save sends the new version.
    await waitFor(() => {
      expect(calls.filter((call) => call.path === `${LIST_PATH}/${CONTOSO_MEDIA}`).length).toBe(2)
    })
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(changes(calls).map((call) => call.body)).toEqual([
        expect.objectContaining({ watch: 'Their lease ends in April.', version: 3 }),
        expect.objectContaining({ watch: 'Their lease ends in April.', version: 4 }),
      ])
    })
    expect(await screen.findByText('Handover note saved.')).toBeInTheDocument()
  })

  it('sends nothing when nothing changed or every part is empty, and Esc puts it back', async () => {
    const { calls, user } = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverNote() }),
    })
    const { content, dialog } = await winPlanTab(user, 'Contoso Media')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    const edit = () => within(note).getByRole('button', { name: 'Edit the handover note' })

    await user.click(edit())
    await user.click(within(note).getByRole('button', { name: 'Save' }))
    expect(within(note).queryByRole('form')).toBeNull()
    expect(edit()).toHaveFocus()

    await user.click(edit())
    const form = within(note).getByRole('form', { name: 'Edit the handover note' })
    for (const box of within(form).getAllByRole('textbox')) await user.clear(box)
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Write something in at least one part.',
    )

    // Esc leaves the form, not the panel, and puts the words back.
    await user.keyboard('{Escape}')
    expect(within(note).queryByRole('form')).toBeNull()
    expect(dialog).toBeInTheDocument()
    expect(edit()).toHaveFocus()
    expect(note).toHaveTextContent('Their COO runs the move.')
    expect(changes(calls)).toEqual([])
  })

  it('keeps the sheet open on a phone when Esc leaves the form', async () => {
    const { user } = show({
      width: 390,
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverNote() }),
    })
    const { content, dialog } = await winPlanTab(user, 'Contoso Media')
    expect(dialog).toHaveAttribute('data-slot', 'bottom-sheet')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    const edit = () => within(note).getByRole('button', { name: 'Edit the handover note' })

    await user.click(edit())
    expect(within(note).getByRole('form', { name: 'Edit the handover note' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(within(note).queryByRole('form')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Contoso Media' })).toBeInTheDocument()
    expect(edit()).toHaveFocus()
  })

  it('says a problem in plain words, never a code', async () => {
    const { user } = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverNote() }),
      more: {
        [HANDOVER_PATH]: () =>
          problem(
            403,
            'not_your_project',
            'Not your project',
            'You can change only your own key projects. A person with the Run tick can change any.',
          ),
      },
    })
    const { content } = await winPlanTab(user, 'Contoso Media')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    await user.click(within(note).getByRole('button', { name: 'Edit the handover note' }))
    const form = within(note).getByRole('form', { name: 'Edit the handover note' })
    await user.type(within(form).getByRole('textbox', { name: "Who's who" }), ' And their CFO.')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const alert = await within(form).findByRole('alert')
    expect(alert).toHaveTextContent(
      'Not your project. You can change only your own key projects. A person with the Run tick can change any.',
    )
    expect(alert).not.toHaveTextContent('not_your_project')
  })

  it('shows AI at work while AI writes it, and the still shape while code drafts it', async () => {
    // Being written: the panel reads itself again every few seconds, and stops once it is there.
    for (const writing of [handoverWriting(), handoverWriting(false)]) {
      expect(handoverPollMs(projectPanel(anyProject(), { handover: writing }))).toBe(
        HANDOVER_POLL_MS,
      )
    }
    expect(handoverPollMs(projectPanel(anyProject(), { handover: handoverNote() }))).toBe(false)
    expect(handoverPollMs(projectPanel(anyProject()))).toBe(false)

    // By AI: the shared piece, with one of its five verbs, and no Edit until the note is there.
    const byAi = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverWriting() }),
    })
    let { content } = await winPlanTab(byAi.user, 'Contoso Media')
    let note = within(content).getByRole('region', { name: 'Handover note' })
    expect(note.querySelector('[data-slot="ai-working"]')).toHaveAttribute('data-state', 'working')
    expect(within(note).getByText('Writing the handover note')).toBeInTheDocument()
    expect(note).not.toHaveTextContent('AI is writing the handover note.')
    expect(note).not.toHaveTextContent(/loading/i)
    expect(note.querySelector('[data-slot="skeleton"]')).toBeNull()
    expect(within(note).queryByRole('button')).toBeNull()
    byAi.unmount()

    // Code's own draft from its history, while AI's handover note is off: no AI at work.
    const byCode = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, { handover: handoverWriting(false) }),
    })
    ;({ content } = await winPlanTab(byCode.user, 'Contoso Media'))
    note = within(content).getByRole('region', { name: 'Handover note' })
    expect(within(note).getByRole('status')).toHaveTextContent(
      'The handover note is being drafted from its history.',
    )
    expect(note.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    expect(note.querySelector('[data-slot="ai-working"]')).toBeNull()
    expect(within(note).queryByRole('button')).toBeNull()
    byCode.unmount()
  })

  it("names a teammate's edit, and gives no Edit to someone who can't", async () => {
    const { user } = show({
      open: CONTOSO_MEDIA,
      ...withPanel(CONTOSO_MEDIA, {
        handover: handoverNote({
          edited: true,
          edited_by: { id: SAM.account_id ?? '', name: SAM.name },
          can_edit: false,
        }),
      }),
    })
    const { content } = await winPlanTab(user, 'Contoso Media')
    const note = within(content).getByRole('region', { name: 'Handover note' })
    expect(note.querySelector('[data-slot="ai-made"]')).toHaveTextContent(/^Edited by Sam Sample$/)
    expect(within(note).queryByRole('button')).toBeNull()
  })

  it('is left out on a project that never moved to Client relations', async () => {
    const { user } = show(withPanel(NORTHWIND, { win_plan: winPlan(), handover: null }))
    const { content } = await winPlanTab(user, 'Northwind Traders')
    expect(within(content).queryByRole('region', { name: 'Handover note' })).toBeNull()
  })
})

describe('news in the panel', () => {
  it("shows news that matters with its sources, and the grid's mark says the same", async () => {
    const base = keyProjects()
    const list: StrategyProjects = {
      ...base,
      groups: base.groups.map((group) => ({
        ...group,
        sections: group.sections.map((section) => ({
          ...section,
          projects: section.projects.map((project) =>
            project.id === NORTHWIND ? { ...project, in_the_news: true } : project,
          ),
        })),
      })),
    }
    expect(findProject(list, NORTHWIND)?.in_the_news).toBe(true)
    show(withPanel(NORTHWIND, { news: projectNews() }, list))

    const dialog = await screen.findByRole('dialog', { name: 'Northwind Traders' })
    const status = await within(dialog).findByRole('tabpanel', { name: 'Status' })
    const news = within(status).getByRole('region', { name: 'In the news' })
    const items = within(news).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent(
      'Northwind Traders signed a lease for two floors in Docklands.Lease · 14 Dec·example.com (opens in a new tab)Why it matters: A new lease often comes with a fit-out.',
    )
    const link = within(items[0]).getByRole('link', { name: /^example\.com/ })
    expect(link).toHaveAttribute('href', 'https://example.com/northwind-docklands')
    expect(link).toHaveAttribute('target', '_blank')
    expect(news.querySelector('[data-slot="ai-made"]')).toHaveTextContent(
      'Written by AI. Check it before you use it.',
    )
    // After "Since the last meeting" and before "About the project", as the prototype has it.
    const parts = within(status)
      .getAllByRole('region')
      .map((part) => part.getAttribute('aria-label'))
    expect(parts.indexOf('In the news')).toBe(parts.indexOf('Since the last meeting') + 1)
    expect(parts.indexOf('About the project')).toBe(parts.indexOf('In the news') + 1)

    // The row's mark: the same icon and the same words.
    const row = document.querySelector(`[data-row-id="${NORTHWIND}"]`)
    const mark = Array.from(row?.querySelectorAll('[data-slot="badge"]') ?? []).find(
      (badge) => badge.textContent === 'In the news',
    )
    expect(mark?.querySelector('svg')).toHaveClass('lucide-newspaper')
    expect(news.querySelector('h3 svg')).toHaveClass('lucide-newspaper')
  })

  it('leaves the part out with no news, or with AI news switched off', async () => {
    const list = keyProjects()
    expect(allProjects(list).find((project) => project.id === NORTHWIND)?.in_the_news).toBe(false)
    show(withPanel(NORTHWIND, { news: null }, list))
    const dialog = await screen.findByRole('dialog', { name: 'Northwind Traders' })
    const status = await within(dialog).findByRole('tabpanel', { name: 'Status' })
    expect(within(status).queryByRole('region', { name: 'In the news' })).toBeNull()
  })
})
