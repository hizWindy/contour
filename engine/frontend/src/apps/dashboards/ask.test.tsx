/**
 * Ask your numbers on Reporting (PLAN-V35 T5-5, choice 36), against the fake server: the button
 * shows only while the helper is switched on; a picked question is asked by its key and its answer
 * shows the report's own number; a typed one shows AI at work, never "Loading"; a question off the
 * list says what it can answer; and every other status is said in the server's words. Whose
 * numbers and when; the keyboard; a laptop and a phone. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { askBody } from '@/api/hooks/report-helpers'
import { closeCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { asked, problem } from './fake-server'
import { BD, BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import {
  ANSWERED,
  ANSWERED_BY_AI,
  ANSWERED_LINE,
  ANSWERED_MINE_THEN,
  FAILED,
  LIMIT,
  NO_ACCESS,
  NOT_ON_LIST,
  NUMBERS_LIST,
  NUMBERS_OFF,
  OFF,
  QUESTIONS,
  type HelperAnswers,
} from './helper-fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

const ASK = '/dashboards/ask'

function open(helpers: HelperAnswers = { list: NUMBERS_LIST }, list = listOf([BD_MODULE])) {
  return renderAt('/reporting/bd', { me: ADMIN, list, helpers })
}

async function askButton(): Promise<HTMLElement> {
  return screen.findByRole('button', { name: 'Ask your numbers' }, { timeout: 5000 })
}

/** Opens the panel, and gives it back. */
async function panelOf(user: ReturnType<typeof open>['user']): Promise<HTMLElement> {
  await user.click(await askButton())
  return screen.findByRole('dialog', { name: 'Ask your numbers' })
}

function answerBox(panel: HTMLElement): HTMLElement {
  return within(panel).getByRole('region', { name: 'Answer' })
}

/** What was posted to Ask your numbers, in order. */
function posted(server: ReturnType<typeof open>['server']): unknown[] {
  return asked(server, 'POST', ASK).map((one) => one.body)
}

describe('Ask your numbers for someone who can’t type a question (a Viewer)', () => {
  it('has no text box and no Ask button, and a picked question still answers', async () => {
    asLaptop()
    const { user, server } = open({ list: { ...NUMBERS_LIST, can_type: false } })
    await shown(BD.question)
    const panel = await panelOf(user)
    expect(within(panel).queryByRole('textbox')).toBeNull()
    expect(within(panel).queryByRole('button', { name: 'Ask' })).toBeNull()
    // The panel says how to ask, and never offers typing.
    expect(panel).toHaveTextContent(
      'Pick a question. Each number is counted the same way as on its report.',
    )
    expect(panel).not.toHaveTextContent('type your own')
    // Whose numbers and when are still there, and the list is the way in.
    expect(within(panel).getByRole('radio', { name: 'A week ago' })).toBeInTheDocument()
    await user.click(
      within(panel).getByRole('button', { name: 'How many first meetings have we booked?' }),
    )
    await waitFor(() => {
      expect(answerBox(panel).querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    })
    expect(posted(server)).toEqual([{ question: 'bd.first_meetings' }])
  })

  it('keeps the text box when the server doesn’t say (an older server), or says yes', async () => {
    asLaptop()
    const { user } = open({ list: { ...NUMBERS_LIST, can_type: true } })
    await shown(BD.question)
    const panel = await panelOf(user)
    expect(within(panel).getByRole('textbox', { name: 'Your question' })).toHaveFocus()
    expect(panel).toHaveTextContent('Pick a question, or type your own.')
  })
})

describe.each([
  ['a laptop (one screen)', asLaptop],
  ['a phone (390px)', asPhone],
])('Ask your numbers on %s', (_width, size) => {
  it('a picked question is asked by its key, and shows the report’s own number', async () => {
    size()
    const { user, server } = open()
    await shown(BD.question)
    const panel = await panelOf(user)
    // The box has the focus, so a question can be typed at once.
    const box = within(panel).getByRole('textbox', { name: 'Your question' })
    expect(box).toHaveFocus()
    // The fixed list, by report, under the plan's words.
    expect(
      within(panel).getByRole('heading', { name: 'I can answer questions like…' }),
    ).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: 'BD pipeline' })).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: 'Sales pipeline' })).toBeInTheDocument()
    // Opening the panel asks nobody anything.
    expect(posted(server)).toEqual([])

    const pick = within(panel).getByRole('button', {
      name: 'How many first meetings have we booked?',
    })
    await user.click(pick)
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    })
    expect(posted(server)).toEqual([{ question: 'bd.first_meetings' }])
    expect(answer).toHaveTextContent('First meetings booked · Last 30 days · Whole team')
    expect(answer).toHaveTextContent('First meetings booked: 3. Last 30 days, for the whole team.')
    expect(
      within(answer)
        .getAllByRole('listitem')
        .map((line) => line.textContent),
    ).toEqual(ANSWERED.lines)
    expect(within(answer).getByRole('link', { name: 'Open BD pipeline' })).toHaveAttribute(
      'href',
      '/reporting/bd',
    )
    // Code counted it: nothing says AI.
    expect(answer.querySelector('[data-slot=numbers-ai-picked]')).toBeNull()
    // The focus stays on the question that was picked.
    expect(pick).toHaveFocus()
  })

  it('a typed question shows AI at work, then the question AI matched it to', async () => {
    size()
    let release: (answer: Response) => void = () => undefined
    const waits = new Promise<Response>((resolve) => {
      release = resolve
    })
    const { user, server } = open({
      list: NUMBERS_LIST,
      // The server holds its answer until the test lets it go.
      answer: () => waits as unknown as Response,
    })
    await shown(BD.question)
    const panel = await panelOf(user)
    const box = within(panel).getByRole('textbox', { name: 'Your question' })
    await user.type(box, 'how many calls did we make{Enter}')
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer).toHaveTextContent('Reading your question')
    })
    // AI's work never says "Loading".
    expect(answer).not.toHaveTextContent(/Loading/)
    expect(answer).toHaveAttribute('aria-busy', 'true')
    expect(posted(server)).toEqual([{ text: 'how many calls did we make' }])
    // A second Enter while it is read asks nothing twice.
    await user.type(box, '{Enter}')
    expect(posted(server)).toHaveLength(1)

    release(Response.json(ANSWERED_BY_AI))
    await waitFor(() => {
      expect(answer.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^4$/)
    })
    expect(answer.querySelector('[data-slot=numbers-asked]')).toHaveTextContent(
      'How many calls have we made?',
    )
    expect(answer.querySelector('[data-slot=numbers-ai-picked]')).toHaveTextContent(
      'AI matched your words to this question. The number is counted by code.',
    )
    // The focus stays in the box, and the words stay to change.
    expect(box).toHaveFocus()
    expect(box).toHaveValue('how many calls did we make')
  })

  it('a question off the list says what it can answer', async () => {
    size()
    const { user, server } = open()
    await shown(BD.question)
    const panel = await panelOf(user)
    await user.type(
      within(panel).getByRole('textbox', { name: 'Your question' }),
      'what is the weather{Enter}',
    )
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer).toHaveTextContent(
        "I can't answer that yet. Pick one of the questions I can answer.",
      )
    })
    expect(answer.querySelector('[data-status=not_on_list]')).not.toBeNull()
    // The list is right under it, and a pick from it still works.
    const questions = within(panel).getByRole('region', { name: 'I can answer questions like…' })
    expect(within(questions).getAllByRole('button')).toHaveLength(QUESTIONS.length)
    await user.click(
      within(questions).getByRole('button', { name: 'How many calls have we made?' }),
    )
    await waitFor(() => {
      expect(answer.querySelector('[data-status=answered]')).not.toBeNull()
    })
    expect(posted(server)).toEqual([{ text: 'what is the weather' }, { question: 'bd.calls_made' }])
  })
})

describe('Ask your numbers: each status in the server’s words', () => {
  it.each([
    ['no_access', NO_ACCESS],
    ['off', OFF],
    ['limit', LIMIT],
    ['failed', FAILED],
    ['not_on_list', NOT_ON_LIST],
  ] as const)('%s', async (status, said) => {
    asPhone()
    const { user } = open({ list: NUMBERS_LIST, answer: said })
    await shown(BD.question)
    const panel = await panelOf(user)
    await user.click(within(panel).getByRole('button', { name: 'What is our pipeline cover?' }))
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer).toHaveTextContent(said.text)
    })
    expect(answer.querySelector(`[data-status=${status}]`)).not.toBeNull()
    // Words with an icon, and no number.
    expect(answer.querySelector('svg')).not.toBeNull()
    expect(answer.querySelector('[data-slot=numbers-value]')).toBeNull()
    // The questions stay to pick from, whatever was said.
    expect(within(panel).getAllByRole('button', { name: /\?$/ }).length).toBe(QUESTIONS.length)
  })

  it('a count that failed still offers its report', async () => {
    asLaptop()
    const { user, router } = open({ list: NUMBERS_LIST, answer: FAILED }, listOf([SALES_MODULE]))
    // On another report, so the link has somewhere to go.
    void router.navigate('/reporting/sales')
    const panel = await panelOf(user)
    await user.click(within(panel).getByRole('button', { name: 'How many calls have we made?' }))
    const link = await within(panel).findByRole('link', { name: 'Open BD pipeline' })
    await user.click(link)
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reporting/bd')
    })
    // The panel closes as the report opens.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Ask your numbers' })).toBeNull()
    })
  })

  it('a report’s own question shows its answer line, with no number', async () => {
    asLaptop()
    const { user } = open({ list: NUMBERS_LIST, answer: ANSWERED_LINE })
    await shown(BD.question)
    const panel = await panelOf(user)
    await user.click(
      within(panel).getByRole('button', {
        name: 'Are we booking enough first meetings, and where do leads stall?',
      }),
    )
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer).toHaveTextContent(
        'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
      )
    })
    expect(answer.querySelector('[data-slot=numbers-value]')).toBeNull()
  })

  it('a lost connection is the error box, and Try again asks the same thing', async () => {
    asLaptop()
    let tries = 0
    const { user, server } = open({
      list: NUMBERS_LIST,
      answer: () => {
        tries += 1
        return tries === 1
          ? problem(503, 'Contour is busy', 'Try again in a minute.', 'busy')
          : ANSWERED
      },
    })
    await shown(BD.question)
    const panel = await panelOf(user)
    await user.click(
      within(panel).getByRole('button', { name: 'How many first meetings have we booked?' }),
    )
    const answer = answerBox(panel)
    expect(await within(answer).findByText('Your question could not be answered.')).toBeVisible()
    await user.click(within(answer).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(answer.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    })
    expect(posted(server)).toEqual([
      { question: 'bd.first_meetings' },
      { question: 'bd.first_meetings' },
    ])
  })
})

describe('Ask your numbers: whose numbers and when', () => {
  it('Just me and A week ago ask the last question again, by its key', async () => {
    asLaptop()
    const { user, server } = open({
      list: NUMBERS_LIST,
      answer: (body) =>
        body.scope === 'me' || body.when === 'week_ago' ? ANSWERED_MINE_THEN : ANSWERED,
    })
    await shown(BD.question)
    const panel = await panelOf(user)
    await user.click(
      within(panel).getByRole('button', { name: 'How many first meetings have we booked?' }),
    )
    const answer = answerBox(panel)
    await waitFor(() => {
      expect(answer.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    })
    const whose = within(panel).getByRole('radiogroup', { name: 'Whose numbers' })
    await user.click(within(whose).getByRole('radio', { name: 'Just me' }))
    await waitFor(() => {
      expect(answer.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^1$/)
    })
    expect(answer).toHaveTextContent('First meetings booked · Last 30 days · Just me · A week ago')
    // The controls follow the answer: it was for a week ago.
    const when = within(panel).getByRole('radiogroup', { name: 'As of' })
    expect(within(when).getByRole('radio', { name: 'A week ago' })).toBeChecked()
    expect(posted(server)).toEqual([
      { question: 'bd.first_meetings' },
      { question: 'bd.first_meetings', scope: 'me' },
    ])
    await user.click(within(when).getByRole('radio', { name: 'Now' }))
    await waitFor(() => {
      expect(posted(server)).toHaveLength(3)
    })
    expect(posted(server)[2]).toEqual({ question: 'bd.first_meetings', scope: 'me' })
  })

  it('without a HubSpot user, Just me is greyed out and says why', async () => {
    asLaptop()
    const { user } = open({ list: { ...NUMBERS_LIST, just_me: false } })
    await shown(BD.question)
    const panel = await panelOf(user)
    const whose = within(panel).getByRole('radiogroup', { name: 'Whose numbers' })
    expect(within(whose).getByRole('radio', { name: 'Just me' })).toBeDisabled()
    expect(whose).toHaveAccessibleDescription(/HubSpot user/)
  })

  it('sends only what the person chose, so typed words can still ask for their own', () => {
    expect(askBody({ text: 'my calls' }, 'team', 'now')).toEqual({ text: 'my calls' })
    expect(askBody({ question: 'bd.calls_made' }, 'me', 'week_ago')).toEqual({
      question: 'bd.calls_made',
      scope: 'me',
      when: 'week_ago',
    })
  })
})

describe('Ask your numbers: where the button shows', () => {
  it('is in the title’s row on one screen, so the report still fits', async () => {
    asLaptop()
    open({ list: NUMBERS_LIST }, listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]))
    await shown(BD.question)
    const button = await askButton()
    const header = document.querySelector<HTMLElement>('[data-slot=page-header]')
    expect(header?.contains(button)).toBe(true)
    // The report's own parts are unchanged: nothing of the helper is in the page's body.
    const body = document.querySelector<HTMLElement>('[data-slot=dashboard-body]')
    expect(body?.querySelector('[data-slot=ask-numbers]')).toBeNull()
    expect(body?.querySelector('[data-slot=numbers-questions]')).toBeNull()
  })

  it('has no button while it is switched off', async () => {
    asLaptop()
    const { server } = open({ list: NUMBERS_OFF })
    await shown(BD.question)
    await waitFor(() => {
      expect(asked(server, 'GET', ASK)).toHaveLength(1)
    })
    expect(screen.queryByRole('button', { name: 'Ask your numbers' })).toBeNull()
    expect(screen.queryByText(/switched off/)).toBeNull()
  })

  it('has no button when the list can’t be read, and the report still shows', async () => {
    asPhone()
    const { server } = open({ list: problem(403, 'Not allowed', "You don't have access.") })
    await shown(BD.question)
    await waitFor(() => {
      expect(asked(server, 'GET', ASK).length).toBeGreaterThan(0)
    })
    expect(screen.queryByRole('button', { name: 'Ask your numbers' })).toBeNull()
    expect(screen.getByRole('region', { name: BD.question })).toBeInTheDocument()
  })

  it('opens and closes by keyboard, and the focus goes back to the button', async () => {
    asLaptop()
    const { user } = open()
    await shown(BD.question)
    const button = await askButton()
    button.focus()
    await user.keyboard('{Enter}')
    const panel = await screen.findByRole('dialog', { name: 'Ask your numbers' })
    expect(within(panel).getByRole('textbox', { name: 'Your question' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Ask your numbers' })).toBeNull()
    })
    expect(button).toHaveFocus()
  })
})
