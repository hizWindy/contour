/**
 * PLAN-V37 T4-2 (choices 21 to 23): who gets the run email, in Settings → Runs. Each address a
 * chip with ×, an "Add an email" box where Enter, a comma or a paste adds, People's emails as you
 * type, a warning for an address outside Contour, the empty words, 20 at most, Save and Reset as
 * for every row, and "Send a test" to the saved list. At 1440 and 390 px.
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
    expect(box()).toBeDisabled()
    expect(screen.getByText('20 at most.')).toBeVisible()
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

  it('has no test to send while no one gets the email', async () => {
    server([])
    await openRuns(width)
    expect(screen.getByText(NO_ONE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: SEND_TEST })).toBeDisabled()
  })
})
