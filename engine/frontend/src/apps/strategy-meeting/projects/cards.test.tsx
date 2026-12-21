/**
 * The "Talk about these first" cards' buttons (PLAN-V40 T6-5, choices 45 and 46). Each of the
 * step's "Done when" lines has its tests here, by name:
 *
 * - each reason's button, and none for a date that moved twice or a card put first by hand;
 * - no button for a Viewer, or on someone else's project without the Run tick (the server refusing
 *   the same is `tests/strategy_meeting/test_card_saves.py`; here, the form says its words);
 * - "Set a new date" and "Add a next action" saving that one field only, through the check (which
 *   carries the value and writes nothing), the hold with Undo and the save (which sends back the
 *   check's seal and nothing else), with the status words untouched;
 * - Undo, Esc, a refusal or leaving the page sending nothing more, and no "Saving…" left behind;
 * - the message saying where it was saved, then the row, the totals and the card following, and a
 *   refused save in plain words;
 * - "Prep a call" opening the company's call prep, and "Open the action" opening that project's
 *   panel on its Actions tab.
 *
 * A fake server seals each check, as the real one does. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyCard, StrategyProject, StrategyProjects } from '@/api/hooks/strategy-projects'
import type { Feature } from '@/auth/can'
import { HOLD_MS } from '@/lib/hold'
import type { Call } from '@/test/mock-api'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asWidth } from '@/test/screen'
import { STRATEGY_MEETING_PATH } from '../names'
import { strategyPerson } from '../now-fixtures'
import { northwind as anUpdate } from '../updates/fixtures'
import { ALEX, JO, keyProjects, KIM, projectId } from './fixtures'
import KeyProjectsPage from './index'
import { allProjects } from './model'
import { API, changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'
const COMPANIES: Feature = 'companies.companies'
const CALL_PREP: Feature = 'companies.call_prep'

const NORTHWIND = projectId(1)
const ACME_SOFTWARE = projectId(3)
const CONTOSO_FREIGHT = projectId(4)
const CONTOSO_MEDIA = projectId(15)
const NORTHWIND_FREIGHT = projectId(17)

type Reason = StrategyCard['reasons'][number]['kind']

const REASON_WORDS: Record<Reason, string> = {
  date_passed: 'Strategy date passed 12 days ago.',
  quiet: 'No calls, emails or meetings for 24 days.',
  late_action: 'Its next action is 10 days late.',
  no_next_action: 'No next action.',
  moved: 'Strategy date moved 2 times.',
  put_first: 'Sam Sample put this first.',
}

/** Jo Sample, signed in as the person the list's "Jo" is. */
function person(role: 'staff' | 'viewer', features: Feature[]): SignIn {
  const signIn = strategyPerson(role, features)
  if (signIn.state !== 'signed_in' || !JO.account_id) throw new Error('no person')
  return { ...signIn, user: { ...signIn.user, id: JO.account_id } }
}

/** The list with every row changeable (the Run tick), only Jo's own (a rep), or none (a Viewer). */
function rowsFor(who: 'run' | 'rep' | 'viewer'): StrategyProjects {
  const list = keyProjects()
  return {
    ...list,
    groups: list.groups.map((group) => ({
      ...group,
      sections: group.sections.map((section) => ({
        ...section,
        projects: section.projects.map((project) => ({
          ...project,
          can_change: who === 'run' ? true : who === 'rep' ? project.mine : false,
        })),
      })),
    })),
  }
}

function row(list: StrategyProjects, id: string): StrategyProject {
  const project = allProjects(list).find((one) => one.id === id)
  if (!project) throw new Error(`no project ${id}`)
  return project
}

/** A card for this project, with these reasons in order. */
function card(
  list: StrategyProjects,
  id: string,
  reasons: readonly Reason[],
  change: Partial<StrategyCard> = {},
): StrategyCard {
  const project = row(list, id)
  return {
    project_id: project.id,
    company_name: project.company_name,
    deal_name: project.deal_name,
    group: project.group,
    section: project.section,
    reasons: reasons.map((kind) => ({ kind, words: REASON_WORDS[kind], source: 'Contour HQ' })),
    ask: null,
    question: null,
    company_key: `7${project.hubspot_deal_id.slice(1)}`,
    ...change,
  }
}

/** The list with these cards. */
function withCards(
  list: StrategyProjects,
  cards: (list: StrategyProjects) => StrategyCard[],
): StrategyProjects {
  return { ...list, cards: cards(list) }
}

interface UpdatesOptions {
  /** Where a save lands, by the field map. */
  where?: 'hubspot' | 'contour'
  /** The check can't save it: its words. */
  checkProblem?: string
  /** The save was refused: its words. */
  saveProblem?: string
  /** The check is refused, like a project that isn't mine. */
  check?: () => Response
  /** The list once a save went. */
  after?: StrategyProjects
}

/** A card's check, as the page sends it: one project, one field, and its new value. */
interface CheckBody {
  items: { project_id: string }[]
  only: string[]
  value: Record<string, unknown>
}

/** A card's save: the check's seal, and nothing else. */
interface SaveBody {
  items: { project_id: string; card_check: string }[]
  only: string[]
}

/**
 * The status updates' two routes, as a card's save uses them. Each check writes nothing and gives
 * a new seal ("check-1", "check-2"), which the save sends back.
 */
function updatesServer(start: StrategyProjects, options: UpdatesOptions = {}) {
  let list = start
  let checks = 0
  const more: Record<string, unknown> = {
    [LIST_PATH]: (call: Call) => (call.method === 'GET' ? Response.json(list) : undefined),
    [`${API}/updates/preview`]: (call: Call) => {
      const refused = options.check?.()
      if (refused) return refused
      checks += 1
      return Response.json({
        items: (call.body as CheckBody).items.map((item) => ({
          project_id: item.project_id,
          update_id: null,
          version: 0,
          write_id: null,
          card_check: options.checkProblem ? null : `check-${String(checks)}`,
          changes: [],
          problem: options.checkProblem ?? null,
        })),
      })
    },
    [`${API}/updates/save`]: (call: Call) =>
      Response.json({
        items: (call.body as SaveBody).items.map((item) => {
          const saved = options.saveProblem === undefined
          if (saved && options.after) list = options.after
          return {
            project_id: item.project_id,
            saved,
            problem: options.saveProblem ?? null,
            where: saved ? (options.where ?? 'contour') : null,
            card: anUpdate({ project_id: item.project_id, version: saved ? 1 : 0 }),
          }
        }),
      }),
  }
  return more
}

/** The address the page is at. */
function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function where(): string {
  return screen.getByTestId('where').textContent
}

interface ShowOptions extends ServeOptions, UpdatesOptions {
  signIn?: SignIn
  width?: number
}

/** Key projects for this person, on a fake server that takes a card's save. */
function show({
  signIn = person('staff', [RUN, COMPANIES, CALL_PREP]),
  width = 1440,
  list = withCards(rowsFor('run'), (rows) => [
    card(rows, ACME_SOFTWARE, ['date_passed', 'late_action']),
    card(rows, CONTOSO_MEDIA, ['date_passed']),
    card(rows, NORTHWIND_FREIGHT, ['no_next_action']),
  ]),
  where: lands,
  checkProblem,
  saveProblem,
  check,
  after,
  ...options
}: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, {
    ...options,
    list,
    more: {
      ...updatesServer(list, { where: lands, checkProblem, saveProblem, check, after }),
      ...options.more,
    },
  })
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={STRATEGY_MEETING_PATH} element={<KeyProjectsPage />} />
        <Route path="*" element={<p>Another page</p>} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route: STRATEGY_MEETING_PATH },
  )
  return { ...view, calls: server.calls, list }
}

/** The cards' box, once the list shows. */
async function talk(): Promise<HTMLElement> {
  await screen.findByRole('region', { name: 'Key projects by group' })
  return screen.getByRole('region', { name: 'Talk about these first' })
}

/** One card, by its company. */
function cardFor(box: HTMLElement, company: string): HTMLElement {
  const found = within(box)
    .getByRole('button', { name: company })
    .closest<HTMLElement>('[data-slot="talk-card"]')
  if (!found) throw new Error(`no card for ${company}`)
  return found
}

/** The companies a section of the list shows, in order. */
function companies(name: string): string[] {
  return [
    ...screen
      .getByRole('region', { name })
      .querySelectorAll('[data-row-id] [data-part="project"] button:first-child'),
  ].map((button) => button.textContent)
}

/** A section's fold button: its name, count and total. */
function fold(name: string): HTMLElement {
  return within(screen.getByRole('region', { name })).getByRole('button', {
    name: new RegExp(`^${name}`),
  })
}

/** The words on a card's buttons and links, without its name. */
function fixes(box: HTMLElement, company: string): string[] {
  return [...cardFor(box, company).querySelectorAll('[data-card-fix]')].map(
    (button) => button.textContent,
  )
}

/** The calls that aren't reads, as "POST /updates/preview". */
function writes(calls: readonly Call[]): string[] {
  return changes(calls).map((call) => `${call.method} ${call.path.replace(API, '')}`)
}

function sent(calls: readonly Call[], method: string, path: string): unknown[] {
  return calls
    .filter((call) => call.method === method && call.path === `${API}${path}`)
    .map((call) => call.body)
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The hold's message, by what will go. */
async function holdSays(words: string): Promise<HTMLElement> {
  const title = await screen.findByText(words)
  const message = title.closest<HTMLElement>('[data-sonner-toast]')
  if (!message) throw new Error('no message')
  return message
}

afterEach(() => {
  toast.dismiss()
})

describe("a card's one button", () => {
  it('gives each reason its button, and none for a date that moved twice or a card put first by hand', async () => {
    show({
      list: withCards(rowsFor('run'), (rows) => [
        card(rows, ACME_SOFTWARE, ['date_passed', 'late_action']),
        card(rows, CONTOSO_MEDIA, ['quiet']),
        card(rows, CONTOSO_FREIGHT, ['late_action', 'quiet']),
        card(rows, NORTHWIND_FREIGHT, ['no_next_action']),
        card(rows, NORTHWIND, ['moved', 'date_passed']),
        card(rows, projectId(2), ['put_first', 'no_next_action']),
      ]),
    })
    const box = await talk()
    // One button a card, by its first reason.
    expect(fixes(box, 'Acme Software')).toEqual(['Set a new date'])
    expect(fixes(box, 'Contoso Media')).toEqual(['Prep a call'])
    expect(fixes(box, 'Contoso Freight')).toEqual(['Open the action'])
    expect(fixes(box, 'Northwind Freight')).toEqual(['Add a next action'])
    // A date that moved twice, and a card put first by hand: they need talking about.
    expect(fixes(box, 'Northwind Traders')).toEqual([])
    expect(fixes(box, 'Sample Legal')).toEqual([])
    // Each says which card it is for.
    expect(within(box).getByRole('button', { name: 'Set a new date: Acme Software' })).toBeVisible()
    expect(within(box).getByRole('link', { name: 'Prep a call: Contoso Media' })).toBeVisible()
    expect(
      within(box).getByRole('button', { name: 'Open the action: Contoso Freight' }),
    ).toBeVisible()
    expect(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    ).toBeVisible()
  })

  it("keeps the company's name as the way into the panel, and no button inside a button", async () => {
    const { user } = show()
    const box = await talk()
    expect(box.querySelector('button button, button a, a button')).toBeNull()
    const name = within(box).getByRole('button', { name: 'Acme Software' })
    expect(name).toHaveAttribute('aria-haspopup', 'dialog')
    await user.click(name)
    expect(await screen.findByRole('dialog', { name: 'Acme Software' })).toBeVisible()
    expect(where()).toBe(`/strategy-meeting?project=${ACME_SOFTWARE}`)
    expect(within(box).getByRole('button', { name: 'Acme Software' })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  it("has no button for a Viewer, or on someone else's project without the Run tick", async () => {
    const cards = (rows: StrategyProjects) => [
      card(rows, ACME_SOFTWARE, ['date_passed']),
      card(rows, CONTOSO_FREIGHT, ['no_next_action']),
      card(rows, CONTOSO_MEDIA, ['quiet']),
    ]
    // A rep with the Join tick: a button on their own project only (Contoso Freight is Jo's).
    const rep = show({
      signIn: person('staff', [JOIN, COMPANIES, CALL_PREP]),
      list: withCards(rowsFor('rep'), cards),
    })
    let box = await talk()
    expect(fixes(box, 'Contoso Freight')).toEqual(['Add a next action'])
    expect(fixes(box, 'Acme Software')).toEqual([])
    expect(fixes(box, 'Contoso Media')).toEqual([])
    // The cards read as before: the name, and code's reasons.
    expect(cardFor(box, 'Acme Software')).toHaveTextContent('Strategy date passed 12 days ago.')
    rep.unmount()

    // A Viewer: none, as the server marks every row, and none even if a row said otherwise.
    for (const rows of [rowsFor('viewer'), rowsFor('run')]) {
      const viewer = show({
        signIn: person('viewer', [JOIN, COMPANIES, CALL_PREP]),
        list: withCards(rows, cards),
      })
      box = await talk()
      expect(box.querySelectorAll('[data-card-fix]')).toHaveLength(0)
      expect(within(box).getByRole('button', { name: 'Acme Software' })).toBeVisible()
      viewer.unmount()
    }
  })

  it("says so in the server's words when it refuses the change, and sends nothing more", async () => {
    const { calls, user } = show({
      check: () =>
        problem(
          403,
          'update_not_yours',
          "This isn't your project",
          'Only its rep, or the person who runs the meeting, can change it.',
        ),
    })
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    const form = within(box).getByRole('form', { name: 'Set a new date: Acme Software' })
    await user.type(within(form).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      "This isn't your project. Only its rep, or the person who runs the meeting, can change it.",
    )
    // The form stays, with what was typed: only the check went, and it writes nothing.
    expect(within(form).getByLabelText('New Strategy by')).toHaveValue('2027-01-15')
    expect(writes(calls)).toEqual(['POST /updates/preview'])
  })

  it('"Prep a call" opens the company\'s call prep, for someone with the Companies ticks', async () => {
    const cards = (rows: StrategyProjects) => [
      card(rows, CONTOSO_MEDIA, ['quiet']),
      // A company that isn't in HubSpot has no call prep.
      card(rows, NORTHWIND_FREIGHT, ['quiet'], { company_key: null }),
    ]
    const first = show({ list: withCards(rowsFor('run'), cards) })
    let box = await talk()
    expect(fixes(box, 'Northwind Freight')).toEqual([])
    const prep = within(box).getByRole('link', { name: 'Prep a call: Contoso Media' })
    expect(prep).toHaveAttribute('href', '/companies/7015?prep=1')
    await first.user.click(prep)
    expect(where()).toBe('/companies/7015?prep=1')
    first.unmount()

    // Without Call prep's tick: no button.
    show({
      signIn: person('staff', [RUN, COMPANIES]),
      list: withCards(rowsFor('run'), cards),
    })
    box = await talk()
    expect(box.querySelectorAll('[data-card-fix]')).toHaveLength(0)
  })

  it('"Open the action" opens that project\'s panel on its Actions tab, on the same page', async () => {
    const { calls, user } = show({
      list: withCards(rowsFor('run'), (rows) => [card(rows, ACME_SOFTWARE, ['late_action'])]),
    })
    const box = await talk()
    const open = within(box).getByRole('button', { name: 'Open the action: Acme Software' })
    expect(open).toHaveAttribute('aria-haspopup', 'dialog')
    await user.click(open)
    const dialog = await screen.findByRole('dialog', { name: 'Acme Software' })
    expect(await within(dialog).findByRole('tab', { name: /^Actions/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(where()).toBe(`/strategy-meeting?project=${ACME_SOFTWARE}&panel=actions`)
    // Exactly that project's actions: its own read, not Actions' search.
    await waitFor(() => {
      expect(calls.some((call) => call.path === `${LIST_PATH}/${ACME_SOFTWARE}/actions`)).toBe(true)
    })
  })
})

describe('"Set a new date"', () => {
  it('saves that one date only: the check, 5 seconds with Undo, then the save, with the status words untouched', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    const form = within(box).getByRole('form', { name: 'Set a new date: Acme Software' })
    // Named as the row's date is: Strategy by on Business development.
    const date = within(form).getByLabelText('New Strategy by')
    expect(date).toHaveFocus()
    await user.type(date, '2027-01-15')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    // The check: that field's new value, and nothing written, not even on the update.
    const message = await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    expect(within(message).getByRole('button', { name: 'Undo' })).toBeVisible()
    // Said once for a screen reader, and counted on screen.
    expect(within(message).getAllByText('Saving in 5 s. Nothing has been saved yet.')).toHaveLength(
      2,
    )
    expect(sent(calls, 'POST', '/updates/preview')).toEqual([
      {
        items: [{ project_id: ACME_SOFTWARE }],
        only: ['strategy_on'],
        value: { strategy_on: '2027-01-15' },
      },
    ])
    // The form has closed, and the card says it waits, in place of its button.
    expect(within(box).queryByRole('form')).toBeNull()
    const waiting = cardFor(box, 'Acme Software')
    expect(waiting).toHaveTextContent('New Strategy by: 15 Jan 2027. Saving…')
    expect(waiting.querySelector('[data-card-fix]')).toBeNull()
    expect(within(box).getByRole('button', { name: 'Acme Software' })).toHaveFocus()

    // Nothing is saved in the 5 seconds.
    await wait(HOLD_MS - 1000)
    expect(sent(calls, 'POST', '/updates/save')).toEqual([])
    await wait(1000)
    await waitFor(() => {
      expect(sent(calls, 'POST', '/updates/save')).toEqual([
        { items: [{ project_id: ACME_SOFTWARE, card_check: 'check-1' }], only: ['strategy_on'] },
      ])
    })
    // That one field, and nothing else: never the status words, the choice or another field, and
    // never a version or a write id with `only`.
    expect(writes(calls)).toEqual(['POST /updates/preview', 'POST /updates/save'])
    expect(JSON.stringify(changes(calls).map((call) => call.body))).not.toMatch(
      /own_text|choice|status|next_action|close|version|write_id/,
    )
  })

  it('names the date as the row does, and saves Contract by as the close date', async () => {
    startManualClock()
    const { calls, user } = show({ where: 'hubspot' })
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Contoso Media' }))
    const form = within(box).getByRole('form', { name: 'Set a new date: Contoso Media' })
    await user.type(within(form).getByLabelText('New Contract by'), '2027-02-10')
    await user.keyboard('{Enter}')
    await holdSays('Contoso Media: Contract by will be 10 Feb 2027.')
    await wait(HOLD_MS)
    expect(
      await screen.findByText('Contoso Media: Contract by is now 10 Feb 2027. Saved to HubSpot.'),
    ).toBeVisible()
    expect(sent(calls, 'POST', '/updates/preview')).toEqual([
      {
        items: [{ project_id: CONTOSO_MEDIA }],
        only: ['close_date'],
        value: { close_on: '2027-02-10' },
      },
    ])
    expect(sent(calls, 'POST', '/updates/save')).toEqual([
      { items: [{ project_id: CONTOSO_MEDIA, card_check: 'check-1' }], only: ['close_date'] },
    ])
  })

  it('sends nothing after Undo or Esc, and opens the form with what was typed', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    const message = await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(1000)
    await user.click(within(message).getByRole('button', { name: 'Undo' }))

    // The form is back, with the date, and the focus in it.
    const date = await within(box).findByLabelText('New Strategy by')
    expect(date).toHaveValue('2027-01-15')
    expect(date).toHaveFocus()
    await wait(HOLD_MS * 2)
    // Only the check went, and it wrote nothing: there is nothing to take back.
    expect(writes(calls)).toEqual(['POST /updates/preview'])
    await waitFor(() => {
      expect(screen.queryByText('Acme Software: Strategy by will be 15 Jan 2027.')).toBeNull()
    })

    // Esc is Undo too, and a second try checks its own value afresh.
    await user.clear(date)
    await user.type(date, '2027-01-22')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 22 Jan 2027.')
    expect(sent(calls, 'POST', '/updates/preview').at(-1)).toEqual({
      items: [{ project_id: ACME_SOFTWARE }],
      only: ['strategy_on'],
      value: { strategy_on: '2027-01-22' },
    })
    await wait(600)
    await user.keyboard('{Escape}')
    expect(await within(box).findByLabelText('New Strategy by')).toHaveValue('2027-01-22')
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /updates/preview', 'POST /updates/preview'])
  })

  it('sends one save for a double press on Save, or Enter twice', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.keyboard('{Enter}{Enter}')
    await user.dblClick(within(box).getByRole('button', { name: /^(Save|Checking…)$/ }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(HOLD_MS * 2)
    await waitFor(() => {
      expect(sent(calls, 'POST', '/updates/save')).toHaveLength(1)
    })
    expect(sent(calls, 'POST', '/updates/preview')).toHaveLength(1)
  })

  it('keeps the hold while the panel opens and closes, and saves once', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    // The panel opens from the card's name and closes again: Esc is the panel's, not Undo.
    await user.click(within(box).getByRole('button', { name: 'Acme Software' }))
    const dialog = await screen.findByRole('dialog', { name: 'Acme Software' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument()
    })
    expect(screen.getByText('Acme Software: Strategy by will be 15 Jan 2027.')).toBeVisible()
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(sent(calls, 'POST', '/updates/save')).toHaveLength(1)
    })
  })

  it('sends nothing when the page is left in the 5 seconds', async () => {
    startManualClock()
    const { calls, user, unmount } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(1000)
    unmount()
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /updates/preview'])
  })

  it('leaves no "Saving…" when the page is hidden in the 5 seconds, and sends nothing', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    expect(cardFor(box, 'Acme Software')).toHaveTextContent('Saving…')
    // A link, a closed tab or the browser's page cache: Back would bring this page back as it is.
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    await waitFor(() => {
      expect(cardFor(box, 'Acme Software')).not.toHaveTextContent('Saving…')
    })
    expect(fixes(box, 'Acme Software')).toEqual(['Set a new date'])
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /updates/preview'])
  })

  it('asks for a date first, and for a new one, and sends nothing', async () => {
    const { calls, user } = show()
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    const form = within(box).getByRole('form', { name: 'Set a new date: Acme Software' })
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Pick a date first.')
    const date = within(form).getByLabelText('New Strategy by')
    expect(date).toHaveFocus()
    expect(date).toHaveAccessibleDescription('Pick a date first.')
    // The date the row has now is nothing new.
    await user.type(date, '2026-12-09')
    expect(within(form).queryByRole('alert')).toBeNull()
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Strategy by is already 9 Dec 2026.')
    expect(writes(calls)).toEqual([])
  })

  it('closes on Cancel and on Esc, with the focus back on its button, and one form open at a time', async () => {
    const { calls, user } = show()
    const box = await talk()
    const open = () => within(box).getByRole('button', { name: 'Set a new date: Acme Software' })
    await user.click(open())
    await user.click(within(box).getByRole('button', { name: 'Cancel' }))
    expect(within(box).queryByRole('form')).toBeNull()
    expect(open()).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(within(box).getByLabelText('New Strategy by')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(within(box).queryByRole('form')).toBeNull()
    expect(open()).toHaveFocus()
    // Esc in the form is the form's: no panel opened, and the address is as it was.
    expect(where()).toBe('/strategy-meeting')

    // Another card's button takes the form's place.
    await user.click(open())
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    expect(within(box).getAllByRole('form')).toHaveLength(1)
    expect(
      within(box).getByRole('form', { name: 'Add a next action: Northwind Freight' }),
    ).toBeVisible()
    expect(writes(calls)).toEqual([])
  })
})

describe('"Add a next action"', () => {
  it("saves the next action only, with the project's rep filled in to start", async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    const form = within(box).getByRole('form', { name: 'Add a next action: Northwind Freight' })
    const what = within(form).getByLabelText('What')
    expect(what).toHaveFocus()
    // Northwind Freight is in Client relations: its CR rep, Kim, to start.
    expect(within(form).getByRole('combobox', { name: 'Who' })).toHaveTextContent(KIM.name)
    await user.type(what, '  Call their COO about the lease  ')
    await user.type(within(form).getByLabelText('By when'), '2027-01-08')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    await holdSays('Northwind Freight: the next action will be “Call their COO about the lease”.')
    expect(cardFor(box, 'Northwind Freight')).toHaveTextContent(
      'Next action: Call their COO about the lease. Saving…',
    )
    expect(sent(calls, 'POST', '/updates/preview')).toEqual([
      {
        items: [{ project_id: NORTHWIND_FREIGHT }],
        only: ['next_action'],
        value: {
          next_action: {
            what: 'Call their COO about the lease',
            due_on: '2027-01-08',
            owner_id: KIM.account_id,
          },
        },
      },
    ])
    await wait(HOLD_MS)
    expect(
      await screen.findByText('Next action added for Northwind Freight. Saved in Contour HQ.'),
    ).toBeVisible()
    expect(sent(calls, 'POST', '/updates/save')).toEqual([
      { items: [{ project_id: NORTHWIND_FREIGHT, card_check: 'check-1' }], only: ['next_action'] },
    ])
    // Never the status words, a date or the choice, and never a version or a write id.
    expect(JSON.stringify(changes(calls).map((call) => call.body))).not.toMatch(
      /own_text|choice|status|fields|close|strategy|version|write_id/,
    )
  })

  it('lets someone else be picked, or nobody, and a day left out', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    const form = within(box).getByRole('form', { name: 'Add a next action: Northwind Freight' })
    await user.type(within(form).getByLabelText('What'), 'Send the fee proposal')
    await user.click(within(form).getByRole('combobox', { name: 'Who' }))
    // Everyone who owns a key project, by name, with the signed-in person marked.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Nobody',
      ALEX.name,
      'Jo Sample (you)',
      KIM.name,
      'Sam Sample',
    ])
    await user.click(screen.getByRole('option', { name: ALEX.name }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await holdSays('Northwind Freight: the next action will be “Send the fee proposal”.')
    expect(sent(calls, 'POST', '/updates/preview')).toEqual([
      {
        items: [{ project_id: NORTHWIND_FREIGHT }],
        only: ['next_action'],
        value: {
          next_action: { what: 'Send the fee proposal', due_on: null, owner_id: ALEX.account_id },
        },
      },
    ])
  })

  it('sends nothing after Undo, and opens the form with what was typed', async () => {
    startManualClock()
    const { calls, user } = show()
    const box = await talk()
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    await user.type(within(box).getByLabelText('What'), 'Call their COO')
    await user.keyboard('{Enter}')
    const message = await holdSays('Northwind Freight: the next action will be “Call their COO”.')
    await user.click(within(message).getByRole('button', { name: 'Undo' }))
    const what = await within(box).findByLabelText('What')
    expect(what).toHaveValue('Call their COO')
    expect(what).toHaveFocus()
    expect(within(box).getByRole('combobox', { name: 'Who' })).toHaveTextContent(KIM.name)
    await wait(HOLD_MS * 2)
    // The rep's own next action, if they had one, is as it was: nothing touched the update.
    expect(writes(calls)).toEqual(['POST /updates/preview'])
  })

  it('asks what the next action is first, and sends nothing', async () => {
    const { calls, user } = show()
    const box = await talk()
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    const form = within(box).getByRole('form', { name: 'Add a next action: Northwind Freight' })
    await user.type(within(form).getByLabelText('What'), '   ')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Say what the next action is first.')
    expect(within(form).getByLabelText('What')).toHaveFocus()
    expect(writes(calls)).toEqual([])
  })
})

describe("after a card's save", () => {
  it('says where it was saved, then the row, the totals and the card follow', async () => {
    startManualClock()
    // Once saved, Acme Software's strategy date is next quarter: its row moves there, the
    // sections' totals follow, and its card shows its next reason.
    const before = withCards(rowsFor('run'), (rows) => [
      card(rows, ACME_SOFTWARE, ['date_passed', 'late_action']),
      card(rows, CONTOSO_MEDIA, ['date_passed']),
    ])
    const moved = allProjects(before).map((project) =>
      project.id === ACME_SOFTWARE
        ? {
            ...project,
            section: 'bd_next' as const,
            strategy_on: '2027-01-15',
            date_on: '2027-01-15',
            date_passed: false,
          }
        : { ...project, can_change: true },
    )
    const next = keyProjects({ projects: moved })
    const after = withCards(next, (rows) => [
      card(rows, ACME_SOFTWARE, ['late_action']),
      card(rows, CONTOSO_MEDIA, ['date_passed']),
    ])
    const { calls, user } = show({ list: before, after })
    const box = await talk()
    const thisQuarter = 'To handover/strategy this quarter'
    const nextQuarter = 'To handover/strategy next quarter'
    expect(companies(thisQuarter)).toContain('Acme Software')
    expect(fold(thisQuarter)).toHaveAccessibleName(`${thisQuarter} 7 projects A$11.7M`)
    expect(fold(nextQuarter)).toHaveAccessibleName(`${nextQuarter} 4 projects A$7M`)
    const reads = () => calls.filter((call) => call.method === 'GET' && call.path === LIST_PATH)
    const readsBefore = reads().length

    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(HOLD_MS)

    // Where it landed, by the field map.
    expect(
      await screen.findByText(
        'Acme Software: Strategy by is now 15 Jan 2027. Saved in Contour HQ.',
      ),
    ).toBeVisible()
    // The list was read again: the row is in next quarter, and the totals follow.
    await waitFor(() => {
      expect(reads().length).toBeGreaterThan(readsBefore)
      expect(companies(nextQuarter)).toContain('Acme Software')
    })
    expect(companies(thisQuarter)).not.toContain('Acme Software')
    expect(fold(thisQuarter)).toHaveAccessibleName(`${thisQuarter} 6 projects A$9.8M`)
    expect(fold(nextQuarter)).toHaveAccessibleName(`${nextQuarter} 5 projects A$8.9M`)
    // The card shows its next reason, with that reason's button.
    const now = cardFor(box, 'Acme Software')
    expect(now).toHaveTextContent('Its next action is 10 days late.')
    expect(now).not.toHaveTextContent('Strategy date passed')
    expect(fixes(box, 'Acme Software')).toEqual(['Open the action'])
  })

  it('takes the card away when it has no reason left', async () => {
    startManualClock()
    const before = withCards(rowsFor('run'), (rows) => [
      card(rows, NORTHWIND_FREIGHT, ['no_next_action']),
      card(rows, CONTOSO_MEDIA, ['date_passed']),
    ])
    const after = withCards(before, (rows) => [card(rows, CONTOSO_MEDIA, ['date_passed'])])
    const { user } = show({ list: before, after, where: 'hubspot' })
    const box = await talk()
    await user.click(
      within(box).getByRole('button', { name: 'Add a next action: Northwind Freight' }),
    )
    await user.type(within(box).getByLabelText('What'), 'Call their COO')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Northwind Freight: the next action will be “Call their COO”.')
    await wait(HOLD_MS)
    expect(
      await screen.findByText('Next action added for Northwind Freight. Saved to HubSpot.'),
    ).toBeVisible()
    await waitFor(() => {
      expect(within(box).queryByRole('button', { name: 'Northwind Freight' })).toBeNull()
    })
    expect(within(box).getByRole('button', { name: 'Contoso Media' })).toBeVisible()
  })

  it("says why in the server's words when the save is refused, and changes nothing", async () => {
    startManualClock()
    const refused = "HubSpot didn't take this change, so it wasn't saved. Try again."
    const { calls, user } = show({ saveProblem: refused })
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(HOLD_MS)

    const title = await screen.findByText("Acme Software: Strategy by wasn't saved.")
    expect(title.closest('[data-sonner-toast]')).toHaveTextContent(refused)
    expect(screen.queryByText(/is now 15 Jan 2027/)).toBeNull()
    // Nothing to take back: the check wrote nothing, and the refused save changed nothing.
    expect(writes(calls)).toEqual(['POST /updates/preview', 'POST /updates/save'])
    // The card is as it was, and its form is open with what was typed, to try again.
    const date = await within(box).findByLabelText('New Strategy by')
    expect(date).toHaveValue('2027-01-15')
    expect(cardFor(box, 'Acme Software')).toHaveTextContent('Strategy date passed 12 days ago.')
    expect(companies('To handover/strategy this quarter')).toContain('Acme Software')
  })

  it('says why in the form when the check refuses it, and sends no save', async () => {
    startManualClock()
    const off = 'Sending to HubSpot is switched off, so this change was not saved.'
    const { calls, user } = show({ checkProblem: off })
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Contoso Media' }))
    const form = within(box).getByRole('form', { name: 'Set a new date: Contoso Media' })
    await user.type(within(form).getByLabelText('New Contract by'), '2027-02-10')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(off)
    expect(within(form).getByLabelText('New Contract by')).toHaveValue('2027-02-10')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /updates/preview'])
  })

  it('checks afresh on each try, so a stale check is never sent again', async () => {
    startManualClock()
    const stale = 'This change needs a fresh check before it is saved. Press Save again.'
    let saves = 0
    const { calls, user } = show({
      more: {
        [`${API}/updates/save`]: (call: Call) => {
          saves += 1
          const saved = saves > 1
          return Response.json({
            items: (call.body as SaveBody).items.map((item) => ({
              project_id: item.project_id,
              saved,
              problem: saved ? null : stale,
              where: saved ? 'contour' : null,
              card: anUpdate({ project_id: item.project_id, version: 1 }),
            })),
          })
        },
      },
    })
    const box = await talk()
    await user.click(within(box).getByRole('button', { name: 'Set a new date: Acme Software' }))
    await user.type(within(box).getByLabelText('New Strategy by'), '2027-01-15')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(HOLD_MS)
    const title = await screen.findByText("Acme Software: Strategy by wasn't saved.")
    expect(title.closest('[data-sonner-toast]')).toHaveTextContent(stale)

    // The form is open again with the date: Save checks again, and the save sends the new seal.
    await user.click(await within(box).findByRole('button', { name: 'Save' }))
    await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
    await wait(HOLD_MS)
    expect(
      await screen.findByText(
        'Acme Software: Strategy by is now 15 Jan 2027. Saved in Contour HQ.',
      ),
    ).toBeVisible()
    expect(sent(calls, 'POST', '/updates/save')).toEqual([
      { items: [{ project_id: ACME_SOFTWARE, card_check: 'check-1' }], only: ['strategy_on'] },
      { items: [{ project_id: ACME_SOFTWARE, card_check: 'check-2' }], only: ['strategy_on'] },
    ])
  })
})

describe('the cards at each width', () => {
  it.each([1440, 1280, 768, 390, 360])(
    'works by keyboard alone at %ipx: the name, the button, the form and Save',
    async (width) => {
      startManualClock()
      const { calls, user } = show({ width })
      const box = await talk()
      const name = within(box).getByRole('button', { name: 'Acme Software' })
      name.focus()
      // The button comes right after its card's name.
      await user.tab()
      expect(
        within(box).getByRole('button', { name: 'Set a new date: Acme Software' }),
      ).toHaveFocus()
      await user.keyboard('{Enter}')
      const date = within(box).getByLabelText('New Strategy by')
      expect(date).toHaveFocus()
      await user.type(date, '2027-01-15')
      await user.tab()
      expect(within(box).getByRole('button', { name: 'Save' })).toHaveFocus()
      await user.tab()
      expect(within(box).getByRole('button', { name: 'Cancel' })).toHaveFocus()
      await user.tab({ shift: true })
      await user.keyboard('{Enter}')
      await holdSays('Acme Software: Strategy by will be 15 Jan 2027.')
      await wait(HOLD_MS)
      await waitFor(() => {
        expect(sent(calls, 'POST', '/updates/save')).toHaveLength(1)
      })
    },
  )
})
