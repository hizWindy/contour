/**
 * PLAN-V37 T4-2 (choices 21 to 23): who gets the run email, in Settings → Runs. Each address a
 * chip with ×, an "Add an email" box where Enter, a comma or a paste adds, People's emails as you
 * type, a warning for an address outside Contour, the empty words, 20 at most, Save and Reset as
 * for every row, and "Send a test" to the saved list. At 1440 and 390 px.
 *
 * T4-3, the review's fixes: the box stays open at 20 (the focus never falls out), a typed name
 * picks the marked person and is never split, the server's checks for a hidden character, a quote
 * and a long address, one test for two fast presses, its line cleared when the saved list
 * changes, 3 names at most in the warning, and a 44px × on touch.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { SAMPLE_USER, signedIn } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import AdminSettingsTab from './settings'
import {
  addAddresses,
  addressProblem,
  ADD_EMAIL,
  matchingPeople,
  NO_ONE,
  outsideWords,
  SAVE_FIRST,
  SEND_TEST,
  suggestedPeople,
  testSentWords,
} from './settings-emails-rules'

const KEY = 'lead_finder_notify_emails'
const JO = 'jo.sample@contourinteriors.com.au'
const LEVI = 'levi.sample@contourinteriors.com.au'
const OUTSIDE = 'sam@northwind.example'

function person(changes: Partial<Person> & Pick<Person, 'id' | 'name' | 'email'>): Person {
  return {
    username: null,
    position: null,
    role: 'staff',
    apps: [],
    features: [],
    active: true,
    created_at: '2026-12-01T00:00:00Z',
    last_signed_in_at: null,
    hubspot_owner: null,
    hubspot: 'none',
    live_voice: false,
    ...changes,
  }
}

const PEOPLE = [
  person({ id: 'aaaaaaaa-2222-3333-4444-555555555555', name: 'Jo Sample', email: JO }),
  person({
    id: 'bbbbbbbb-2222-3333-4444-555555555555',
    name: 'Ann Sample',
    email: 'ann.sample@contourinteriors.com.au',
  }),
  person({
    id: 'cccccccc-2222-3333-4444-555555555555',
    name: 'Joan Gone',
    email: 'joan.gone@contourinteriors.com.au',
    active: false,
  }),
  // Deleted, and switched on: a Restore that hasn't come yet can't suggest them (PLAN-V37 Part 2).
  person({
    id: 'dddddddd-2222-3333-4444-555555555555',
    name: 'Pat Deleted',
    email: 'pat.deleted@contourinteriors.com.au',
    deleted_at: '2026-12-09T01:00:00Z',
  }),
]

function emailsField(value: string[], changes: Record<string, unknown> = {}) {
  return {
    key: KEY,
    label: 'Who gets the run email',
    description:
      'The email when a scheduled Lead Finder run ends. It has the run’s good leads, its cost and a link to review them.',
    type: 'emails',
    min: null,
    max: 20,
    choices: null,
    default: [LEVI],
    value,
    overridden: value.join() !== LEVI,
    editable: true,
    nullable: false,
    ...changes,
  }
}

const RUNS = {
  key: 'run_max_companies',
  label: 'Companies in one run',
  description: 'The most companies one run researches.',
  type: 'int',
  min: 1,
  max: 100,
  choices: null,
  default: 20,
  value: 20,
  overridden: false,
  editable: true,
  nullable: false,
}

interface Server {
  calls: Call[]
  saved: () => string[]
}

/** A Platform admin's fake server: Runs with the list, People, Save, Reset and the test. */
function server(start: string[], test?: (call: Call) => Response): Server {
  let saved = start
  const settings = () =>
    Response.json({ daily_left_usd: '48.50', fields: [emailsField(saved), RUNS] })
  const calls = mockApi({
    '/api/v1/auth/me': () => signedIn({ ...SAMPLE_USER, role: 'platform_admin' }),
    '/api/v1/ai/tasks': { days: 30, tasks: [] },
    '/api/v1/people': PEOPLE,
    '/api/v1/settings': (call: Call) => {
      if (call.method === 'PATCH') {
        const values = (call.body as { values: Record<string, string[]> }).values
        saved = values[KEY] ?? saved
      }
      return settings()
    },
    [`/api/v1/settings/${KEY}`]: () => {
      saved = [LEVI]
      return settings()
    },
    '/api/v1/settings/run-email/test':
      test ?? (() => Response.json({ sent_to: saved.length, logged_only: false })),
  })
  return { calls, saved: () => saved }
}

function box(): HTMLElement {
  return screen.getByRole('combobox', { name: ADD_EMAIL })
}

function chips(): string[] {
  const list = screen.queryByRole('list', { name: 'Who gets the run email' })
  if (!list) return []
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '')
}

async function openRuns(width: number) {
  asWidth(width)
  const result = renderWithProviders(<AdminSettingsTab />, { route: '/admin/settings?group=runs' })
  await screen.findByRole('group', { name: 'Who gets the run email' })
  return result
}

// --- The rules (no screen) -----------------------------------------------------------------------

describe('adding addresses', () => {
  it('adds a paste of "a, b; c", each in lower case and once', () => {
    expect(addAddresses([], 'A@example.com, b@example.com; c@example.com', 20)).toEqual({
      list: ['a@example.com', 'b@example.com', 'c@example.com'],
      left: '',
      problem: null,
    })
    expect(addAddresses(['a@example.com'], 'A@Example.com b@example.com', 20)).toEqual({
      list: ['a@example.com', 'b@example.com'],
      left: '',
      problem: 'a@example.com is already on the list.',
    })
  })

  it('stops at an address that isn’t one, and leaves the rest in the box', () => {
    expect(addAddresses([], 'a@example.com, jo@example, c@example.com', 20)).toEqual({
      list: ['a@example.com'],
      left: 'jo@example, c@example.com',
      problem: "jo@example isn't an email address.",
    })
  })

  it('leaves what couldn’t be added as it was typed, never split or in lower case', () => {
    expect(addAddresses([], 'Ben S', 20)).toEqual({
      list: [],
      left: 'Ben S',
      problem: "Ben isn't an email address.",
    })
    expect(addAddresses([], 'A@example.com  Ben S', 20)).toEqual({
      list: ['a@example.com'],
      left: 'Ben S',
      problem: "Ben isn't an email address.",
    })
  })

  it('refuses what the server refuses: a hidden character, a quote, a very long address', () => {
    const hidden =
      "jo@example.com has a character that can't be saved, like a hidden space. Type the address again."
    expect(addressProblem('jo\u200b@example.com')).toBe(hidden)
    expect(addressProblem('\u202ejo@example.com')).toBe(hidden)
    expect(addressProblem('jo\u0000@example.com')).toBe(hidden)
    expect(addressProblem('"jo"@example.com')).toBe('"jo"@example.com isn\'t an email address.')
    expect(addressProblem(`${'a'.repeat(242)}@example.com`)).toBeNull()
    expect(addressProblem(`${'a'.repeat(243)}@example.com`)).toBe(
      `${'a'.repeat(59)}… is too long for an email address: 254 characters at most.`,
    )
    expect(addAddresses([], 'jo\u200b@example.com', 20)).toEqual({
      list: [],
      left: 'jo\u200b@example.com',
      problem: hidden,
    })
  })

  it('stops at 20', () => {
    const nineteen = Array.from({ length: 19 }, (_, index) => `p${String(index)}@example.com`)
    expect(addAddresses(nineteen, 'x@example.com, y@example.com', 20)).toEqual({
      list: [...nineteen, 'x@example.com'],
      left: 'y@example.com',
      problem: '20 at most.',
    })
  })

  it('suggests people who can sign in, by name or email, not already on the list', () => {
    expect(suggestedPeople(PEOPLE).map((item) => item.name)).toEqual(['Jo Sample', 'Ann Sample'])
    expect(matchingPeople(PEOPLE, 'jo', []).map((item) => item.name)).toEqual(['Jo Sample'])
    expect(matchingPeople(PEOPLE, 'SAMPLE', [JO]).map((item) => item.name)).toEqual(['Ann Sample'])
    expect(matchingPeople(PEOPLE, ' ', [])).toEqual([])
  })

  it('says the words for a test and for addresses outside Contour', () => {
    expect(testSentWords(3, false)).toBe('Test email sent to 3 addresses.')
    expect(testSentWords(1, false)).toBe('Test email sent to 1 address.')
    expect(testSentWords(2, true)).toBe(
      'Test email sent to 2 addresses. This server writes emails to its log, so nothing left it.',
    )
    expect(outsideWords([OUTSIDE])).toBe(
      `${OUTSIDE} isn't a Contour address. Check it before you save.`,
    )
    expect(outsideWords(['a@example.com', 'b@example.com', OUTSIDE])).toBe(
      `a@example.com, b@example.com and ${OUTSIDE} aren't Contour addresses. Check them before you save.`,
    )
    // 3 names at most: a screen reader says it again on each change.
    expect(
      outsideWords(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com', OUTSIDE]),
    ).toBe(
      "a@example.com, b@example.com, c@example.com and 2 more aren't Contour addresses. Check them before you save.",
    )
  })
})

// --- The row -------------------------------------------------------------------------------------

describe.each([1440, 390])('the run email row at %i px', (width) => {
  it('shows each address as a chip, and the empty words when there are none', async () => {
    server([LEVI, JO])
    const { user } = await openRuns(width)
    expect(chips()).toEqual([LEVI, JO])
    expect(screen.getByText('The email when a scheduled Lead Finder run ends.')).toBeVisible()

    await user.click(screen.getByRole('button', { name: `Remove ${LEVI}` }))
    await user.click(screen.getByRole('button', { name: `Remove ${JO}` }))
    expect(chips()).toEqual([])
    expect(screen.getByText(NO_ONE)).toBeInTheDocument()
    expect(box()).toHaveFocus()
  })

  it('adds on Enter and on a comma, and a paste of "a, b; c" adds all three', async () => {
    server([LEVI])
    const { user } = await openRuns(width)
    await user.type(box(), 'Jo.Sample@ContourInteriors.com.au{Enter}')
    expect(chips()).toEqual([LEVI, JO])
    expect(box()).toHaveValue('')

    await user.type(box(), 'ann.sample@contourinteriors.com.au,')
    expect(chips()).toEqual([LEVI, JO, 'ann.sample@contourinteriors.com.au'])
    expect(box()).toHaveValue('')

    fireEvent.paste(box(), {
      clipboardData: { getData: () => 'a@example.com, b@example.com; c@example.com' },
    })
    expect(chips()).toEqual([
      LEVI,
      JO,
      'ann.sample@contourinteriors.com.au',
      'a@example.com',
      'b@example.com',
      'c@example.com',
    ])
    // Addresses outside Contour aren't blocked, and are named until they're saved.
    expect(screen.getByRole('alert')).toHaveTextContent(
      "a@example.com, b@example.com and c@example.com aren't Contour addresses. Check them before you save.",
    )
  })

  it('keeps an address that isn’t one in the box, in plain words', async () => {
    server([LEVI])
    const { user } = await openRuns(width)
    await user.type(box(), 'jo@example{Enter}')
    expect(chips()).toEqual([LEVI])
    expect(box()).toHaveValue('jo@example')
    expect(box()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent("jo@example isn't an email address.")

    await user.clear(box())
    await user.type(box(), `${LEVI}{Enter}`)
    expect(chips()).toEqual([LEVI])
    expect(screen.getByRole('alert')).toHaveTextContent(`${LEVI} is already on the list.`)
  })

  it('takes 20 at most', async () => {
    const nineteen = Array.from(
      { length: 19 },
      (_, index) => `p${String(index)}@contourinteriors.com.au`,
    )
    server(nineteen)
    const { user } = await openRuns(width)
    expect(screen.getByText('Press Enter or type a comma to add one. 20 at most.')).toBeVisible()
    fireEvent.paste(box(), {
      clipboardData: { getData: () => `${JO}, ${LEVI}` },
    })
    expect(chips()).toHaveLength(20)
    expect(box()).toHaveValue(LEVI)
    expect(screen.getByRole('alert')).toHaveTextContent('20 at most.')
    await user.clear(box())
    // The box stays open at 20 (T4-3), so the focus stays in the row.
    expect(box()).toBeEnabled()
    expect(box()).toHaveFocus()
    expect(screen.getByText('20 at most.')).toBeVisible()
    // A 21st says so, and stays in the box as typed.
    await user.type(box(), 'Sam@Northwind.example{Enter}')
    expect(chips()).toHaveLength(20)
    expect(screen.getByRole('alert')).toHaveTextContent('20 at most.')
    expect(box()).toHaveValue('Sam@Northwind.example')
    // Removing a chip at 20 puts the focus in the box, where the 21st can go.
    await user.click(screen.getByRole('button', { name: 'Remove p0@contourinteriors.com.au' }))
    expect(box()).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(chips()).toHaveLength(20)
    expect(chips()).toContain(OUTSIDE)
    // At 20, the warning for an address outside Contour and "20 at most." both show.
    expect(screen.getByRole('alert')).toHaveTextContent(
      `${OUTSIDE} isn't a Contour address. Check it before you save.`,
    )
    expect(screen.getByText('20 at most.')).toBeVisible()
    const described = box().getAttribute('aria-describedby') ?? ''
    expect(described.split(' ')).toHaveLength(2)
  })

  it('picks the marked person for a typed name, and never splits it', async () => {
    server([LEVI])
    const { user } = await openRuns(width)
    // A name with a person showing: the first is marked, and Enter picks it.
    await user.type(box(), 'Ann S')
    const option = await screen.findByRole('option', { name: /Ann Sample/ })
    expect(option).toHaveAttribute('aria-selected', 'true')
    expect(box()).toHaveAttribute('aria-activedescendant', option.id)
    await user.keyboard('{Enter}')
    expect(chips()).toEqual([LEVI, 'ann.sample@contourinteriors.com.au'])
    expect(box()).toHaveValue('')
    expect(screen.queryByRole('alert')).toBeNull()

    // Tab picks it too, and the focus moves on.
    await user.type(box(), 'Jo Sa')
    await screen.findByRole('option', { name: /Jo Sample/ })
    await user.tab()
    expect(chips()).toEqual([LEVI, 'ann.sample@contourinteriors.com.au', JO])
    expect(box()).not.toHaveFocus()
    expect(screen.queryByRole('alert')).toBeNull()

    // A name no one has: Enter says so, and the text stays as typed.
    await user.click(box())
    await user.type(box(), 'Zed Q')
    expect(screen.queryByRole('option')).toBeNull()
    await user.keyboard('{Enter}')
    expect(box()).toHaveValue('Zed Q')
    expect(screen.getByRole('alert')).toHaveTextContent("Zed isn't an email address.")

    // Leaving the box with a name in it neither splits nor refuses it.
    await user.clear(box())
    await user.type(box(), 'Zed Q')
    await user.click(screen.getByText('The email when a scheduled Lead Finder run ends.'))
    expect(box()).toHaveValue('Zed Q')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(chips()).toHaveLength(3)
  })

  it('has a 44px × on each chip on touch', async () => {
    server([LEVI])
    await openRuns(width)
    const remove = screen.getByRole('button', { name: `Remove ${LEVI}` })
    expect(remove).toHaveClass('touch:size-11')
    expect(remove.closest('li')).toHaveClass('touch:h-11')
  })

  it('suggests People’s emails as you type', async () => {
    server([LEVI])
    const { user } = await openRuns(width)
    await user.type(box(), 'jo')
    const options = await screen.findAllByRole('option')
    // Joan can't sign in, so she isn't offered.
    expect(options.map((option) => option.textContent)).toEqual([`Jo Sample${JO}`])
    await user.keyboard('{ArrowDown}')
    expect(box()).toHaveAttribute('aria-activedescendant', options[0]?.id)
    await user.keyboard('{Enter}')
    expect(chips()).toEqual([LEVI, JO])
    expect(screen.queryByRole('listbox')).toBeNull()

    await user.type(box(), 'ann')
    await user.click(await screen.findByRole('option', { name: /Ann Sample/ }))
    expect(chips()).toEqual([LEVI, JO, 'ann.sample@contourinteriors.com.au'])
  })

  it('saves with the page’s Save, and Runs shows its change until then', async () => {
    const fake = server([LEVI])
    const { user } = await openRuns(width)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    await user.type(box(), `${JO}{Enter}`)
    expect(screen.getByText('1 change in Runs, saved together.')).toBeInTheDocument()
    if (width === 1440) {
      const side = screen.getByRole('navigation', { name: 'Settings groups' })
      expect(within(side).getByRole('link', { name: 'Runs, changes not saved' })).toBeVisible()
    }
    // The test goes to the saved list, so it waits for the save.
    expect(screen.getByRole('button', { name: SEND_TEST })).toBeDisabled()
    expect(screen.getByText(SAVE_FIRST)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(fake.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { [KEY]: [LEVI, JO] },
      })
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: SEND_TEST })).toBeEnabled()
    })
    expect(fake.saved()).toEqual([LEVI, JO])
    expect(screen.queryByText(SAVE_FIRST)).toBeNull()
  })

  it('goes back to the server’s list with Use the default', async () => {
    const fake = server([JO])
    const { user } = await openRuns(width)
    expect(screen.getByText('Default 1 address')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use the default' }))
    await waitFor(() => {
      expect(chips()).toEqual([LEVI])
    })
    expect(
      fake.calls.some((call) => call.method === 'DELETE' && call.path.endsWith(`/settings/${KEY}`)),
    ).toBe(true)
  })

  it('sends a test to the saved list, and says what came of it', async () => {
    let tries = 0
    const fake = server([LEVI, JO, 'ann.sample@contourinteriors.com.au'], () => {
      tries += 1
      return tries === 1
        ? Response.json({ sent_to: 3, logged_only: false })
        : Response.json(
            {
              title: 'One test a minute',
              status: 429,
              detail: 'A test email went less than a minute ago. Try again in 40 seconds.',
              code: 'run_email_test_too_soon',
            },
            { status: 429, headers: { 'Retry-After': '40' } },
          )
    })
    const { user } = await openRuns(width)
    await user.click(screen.getByRole('button', { name: SEND_TEST }))
    expect(await screen.findByText('Test email sent to 3 addresses.')).toBeVisible()
    expect(
      fake.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/run-email/test')),
    ).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: SEND_TEST }))
    expect(
      await screen.findByText(
        'One test a minute. A test email went less than a minute ago. Try again in 40 seconds.',
      ),
    ).toBeVisible()
  })

  it('sends one test for two fast presses, and clears its line when the saved list changes', async () => {
    const fake = server([JO, 'ann.sample@contourinteriors.com.au'])
    const { user } = await openRuns(width)
    const button = screen.getByRole('button', { name: SEND_TEST })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByText('Test email sent to 2 addresses.')).toBeVisible()
    expect(
      fake.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/run-email/test')),
    ).toHaveLength(1)

    // The default is another list: what came of the test no longer says anything about it.
    await user.click(screen.getByRole('button', { name: 'Use the default' }))
    await waitFor(() => {
      expect(chips()).toEqual([LEVI])
    })
    expect(screen.queryByText('Test email sent to 2 addresses.')).toBeNull()
  })

  it('has no test to send while no one gets the email', async () => {
    server([])
    await openRuns(width)
    expect(screen.getByText(NO_ONE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: SEND_TEST })).toBeDisabled()
  })
})
