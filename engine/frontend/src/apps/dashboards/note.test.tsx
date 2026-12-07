/**
 * What changed (PLAN-V35 T5-4, choice 35), against the fake server: the saved note sits under the
 * answer line, marked "Written by AI"; its one button is a button the page already has, and does
 * what that row's button does; the answer line is unchanged; and opening the report asks for
 * nothing but reads. Code's own lines have no mark and say why. No note, no box. Made-up names
 * only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReportNote } from '@/api/hooks/report-helpers'
import type { DashboardOut } from '@/api/types'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import {
  BD,
  BD_MODULE,
  FOLLOW_UP_ROW,
  listOf,
  OVERVIEW,
  OVERVIEW_MODULE,
  PRE_READ_ROW,
  SALES,
  SALES_MODULE,
} from './fixtures'
import { noteButtonOf } from './note'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

const MADE_AT = '2026-12-07T07:00:00+11:00'

/** A note as the Monday job saves it: AI's lines, and one thing to do from Do next. */
const NOTE: ReportNote = {
  kind: 'what_changed',
  title: 'What changed',
  week_start: '2026-12-07',
  lines: [
    { text: 'First meetings booked: 3. Up 1 on a week ago.', module: null },
    { text: 'Most leads still stop after the first call.', module: null },
    { text: 'Start with the lead called with no meeting since.', module: null },
  ],
  ai_written: true,
  reason: null,
  action: {
    action: 'draft_follow_up',
    label: 'Draft a follow-up',
    row_key: FOLLOW_UP_ROW.key,
    module: null,
  },
  made_at: MADE_AT,
}

/** Code's own lines: AI wasn't asked, and the server says why. */
const CODE_NOTE: ReportNote = {
  ...NOTE,
  lines: [{ text: 'First meetings booked: 3. Up 1 on a week ago.', module: null }],
  ai_written: false,
  reason: 'AI notes are switched off, so these lines are counted by code.',
  action: null,
}

const BD_NOTED: DashboardOut = { ...BD, note: NOTE }

/** A short laptop screen, like 1280 by 800: one screen, and under 860 pixels high. */
function asShortLaptop(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
    matches: query.includes('min-width') || query.includes('max-height'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }))
}

/** The note's words are wider than their line, so the line ends with "...". */
function cutLines(): void {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400)
}

function noteBox(): HTMLElement {
  return screen.getByRole('region', { name: 'What changed' })
}

/**
 * The task the Assistant's card holds now, without what is new for every draft: its own key and
 * the moment it started.
 */
function cardDraft(): unknown {
  const request = openedCard()
  if (request?.kind !== 'draft') return null
  return { ...request.draft, key: null, startedAt: null }
}

describe.each([
  ['a laptop (one screen)', asLaptop],
  ['a phone (390px)', asPhone],
])('What changed on %s', (_width, size) => {
  it('sits under the answer line, marked Written by AI, and leaves the answer as it was', async () => {
    size()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    const question = await shown(BD.question)
    const note = within(question).getByRole('region', { name: 'What changed' })
    // Under the answer line: the answer's sentence comes first in the card.
    const answer = within(question).getByText(/3 of 8 first meetings booked/)
    expect(answer.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The answer line is code's, word for word.
    expect(question).toHaveTextContent(
      'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
    )
    // Marked, with the day it was written, and every line.
    const mark = note.querySelector('[data-slot=ai-made]')
    expect(mark).toHaveTextContent(/^Written by AI$/)
    expect(note).toHaveTextContent('As of 7 Dec')
    const lines = within(note).getAllByRole('listitem')
    expect(lines.map((line) => line.textContent.trim())).toEqual(
      NOTE.lines.map((line) => line.text),
    )
    // Nothing is sent from a note, so it never says "before you send it".
    expect(note).not.toHaveTextContent('before you send it')
  })

  it('has one button, and it does what the row’s own button does', async () => {
    size()
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    const note = noteBox()
    const buttons = [
      ...within(note).queryAllByRole('button'),
      ...within(note).queryAllByRole('link'),
    ]
    expect(buttons).toHaveLength(1)
    const [button] = buttons
    expect(button).toHaveAccessibleName('Draft a follow-up, Sample Logistics Pty Ltd')
    expect(button).toHaveAccessibleDescription('For Sample Logistics Pty Ltd, from Do next.')
    // An outline: the page keeps its one Navy button.
    expect(button).not.toHaveClass('bg-primary')

    await user.click(button)
    const fromNote = cardDraft()
    expect(fromNote).not.toBeNull()
    closeCard()
    await waitFor(() => {
      expect(openedCard()).toBeNull()
    })

    // The same row's own button, in Do next.
    const list = screen.getByRole('region', { name: /^Do next/ })
    const own = within(list).getByRole('button', {
      name: 'Draft a follow-up, Sample Logistics Pty Ltd',
    })
    await user.click(own)
    expect(cardDraft()).toEqual(fromNote)
    // The focus stays where the person was.
    expect(own).toHaveFocus()
  })

  it('asks for nothing but reads when the report opens', async () => {
    size()
    const { server } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    expect(noteBox()).toBeInTheDocument()
    expect(server.sent.length).toBeGreaterThan(0)
    // The note came with the report. Nothing was posted: no question for AI, no draft, no write.
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })
})

describe('What changed', () => {
  it('shows nothing when the report has no note', async () => {
    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: listOf([BD_MODULE]) })
    const question = await shown(BD.question)
    expect(screen.queryByRole('region', { name: 'What changed' })).toBeNull()
    expect(question.querySelector('[data-slot=report-note]')).toBeNull()
    expect(question.querySelector('[data-slot=ai-made]')).toBeNull()
  })

  it('shows nothing for a note whose lines are all empty', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: { ...BD, note: { ...NOTE, lines: [{ text: '  ', module: null }] } } },
    })
    await shown(BD.question)
    expect(screen.queryByRole('region', { name: 'What changed' })).toBeNull()
  })

  it('has no mark on code’s own lines, and says why', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: { ...BD, note: CODE_NOTE } },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(note.querySelector('[data-slot=ai-made]')).toBeNull()
    expect(note).not.toHaveTextContent('Written by AI')
    expect(note).toHaveTextContent('AI notes are switched off, so these lines are counted by code.')
    expect(within(note).queryByRole('button')).toBeNull()
  })

  it('leaves the reason out when AI wrote the lines', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: { ...BD, note: { ...NOTE, reason: 'An older try failed.' } } },
    })
    await shown(BD.question)
    expect(noteBox()).not.toHaveTextContent('An older try failed.')
  })

  it('has no button when its row has left the page', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: {
        bd: {
          ...BD,
          do_next: BD.do_next.filter((row) => row.key !== FOLLOW_UP_ROW.key),
          note: NOTE,
        },
      },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(within(note).queryByRole('button')).toBeNull()
    expect(within(note).queryByRole('link')).toBeNull()
    expect(within(note).getAllByRole('listitem')).toHaveLength(3)
  })

  it('keeps every word on one screen: the whole note shows on hover', async () => {
    asLaptop()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(note).toHaveAttribute('data-compact')
    expect(within(note).getByRole('list')).toHaveAttribute(
      'title',
      NOTE.lines.map((line) => line.text).join(' '),
    )
  })

  it('is one row on a short screen, and Read all opens every line from the keyboard', async () => {
    asShortLaptop()
    cutLines()
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(note).toHaveAttribute('data-short')
    // One line, cut with "...": a screen reader still hears every line.
    const lines = within(note).getByRole('list')
    expect(lines).toHaveClass('truncate')
    expect(within(lines).getAllByRole('listitem')).toHaveLength(3)
    expect(note).toHaveTextContent('As of 7 Dec')
    expect(note.querySelector('[data-slot=ai-made]')).toHaveTextContent(/^Written by AI$/)

    // The whole note is one press away, with the keyboard alone.
    const more = within(note).getByRole('button', { name: 'Read all' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    more.focus()
    await user.keyboard('{Enter}')
    const whole = await screen.findByRole('dialog', { name: 'What changed' })
    expect(more).toHaveAttribute('aria-expanded', 'true')
    expect(
      within(whole)
        .getAllByRole('listitem')
        .map((line) => line.textContent.trim()),
    ).toEqual(NOTE.lines.map((line) => line.text))
    expect(whole).toHaveTextContent('As of 7 Dec')
    // Esc closes it, and the focus is back on the button.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'What changed' })).toBeNull()
    })
    expect(more).toHaveFocus()
    // The note's own button is still its row's.
    expect(
      within(note).getByRole('button', { name: 'Draft a follow-up, Sample Logistics Pty Ltd' }),
    ).toBeInTheDocument()
  })

  it('has no Read all when the whole note shows', async () => {
    asShortLaptop()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    expect(within(noteBox()).queryByRole('button', { name: 'Read all' })).toBeNull()
  })

  it('two lines on a taller screen: a note that is cut has Read all too', async () => {
    asLaptop()
    cutLines()
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: BD_NOTED },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(note).not.toHaveAttribute('data-short')
    expect(within(note).getByRole('list')).toHaveClass('line-clamp-2')
    await user.click(within(note).getByRole('button', { name: 'Read all' }))
    const whole = await screen.findByRole('dialog', { name: 'What changed' })
    expect(within(whole).getAllByRole('listitem')).toHaveLength(3)
  })

  it('code’s own lines on a short screen say why in the box, and to a screen reader', async () => {
    asShortLaptop()
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      modules: { bd: { ...BD, note: CODE_NOTE } },
    })
    await shown(BD.question)
    const note = noteBox()
    expect(note.querySelector('[data-slot=ai-made]')).toBeNull()
    // No room on the row: a screen reader hears the reason there, and the box shows it.
    expect(note.querySelector('[data-slot=note-reason]')).toHaveClass('sr-only')
    expect(note).toHaveTextContent(CODE_NOTE.reason ?? '')
    await user.click(within(note).getByRole('button', { name: 'Read all' }))
    const whole = await screen.findByRole('dialog', { name: 'What changed' })
    expect(whole).toHaveTextContent(CODE_NOTE.reason ?? '')
  })

  it('Sales: the note’s link button opens where the row’s does', async () => {
    asPhone()
    const lateRow = SALES.do_next[0]
    if (!lateRow) throw new Error('no late deal in the sample')
    renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([SALES_MODULE]),
      modules: {
        sales: {
          ...SALES,
          note: {
            ...NOTE,
            lines: [{ text: 'Won this quarter is up on a week ago.', module: null }],
            action: {
              action: 'move_date',
              label: 'Move the date',
              row_key: lateRow.key,
              module: null,
            },
          },
        },
      },
    })
    await shown(SALES.question)
    const link = within(noteBox()).getByRole('link', { name: /^Move the date/ })
    const list = screen.getByRole('region', { name: /^Do next/ })
    const [own] = within(list).getAllByRole('link', { name: /^Move the date/ })
    expect(link).toHaveAttribute('href', own?.getAttribute('href'))
  })

  it('the Overview names each line by its report, and opens it', async () => {
    asLaptop()
    renderAt('/reporting/overview', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
      modules: {
        overview: {
          ...OVERVIEW,
          note: {
            ...NOTE,
            lines: [
              { text: 'First meetings booked: 3. Up 1 on a week ago.', module: 'bd' },
              { text: 'Won this quarter: A$510K. Up A$90K on a week ago.', module: 'sales' },
            ],
            action: {
              action: 'draft_pre_read',
              label: 'Draft the pre-read',
              row_key: `bd:${PRE_READ_ROW.key}`,
              module: 'bd',
            },
          },
        },
      },
    })
    await shown(OVERVIEW.question)
    const note = noteBox()
    // The Overview scrolls, so every line shows whole.
    expect(note).not.toHaveAttribute('data-compact')
    const lines = within(note).getAllByRole('listitem')
    expect(lines).toHaveLength(2)
    expect(within(lines[0]).getByRole('link', { name: 'BD pipeline' })).toHaveAttribute(
      'href',
      '/reporting/bd',
    )
    expect(within(lines[1]).getByRole('link', { name: 'Sales pipeline' })).toHaveAttribute(
      'href',
      '/reporting/sales',
    )
    // The one thing to do is the row's own button, which the server still lists here.
    expect(
      within(note).getByRole('button', { name: 'Draft the pre-read, Bluegum Sample' }),
    ).toBeInTheDocument()
  })
})

describe('noteButtonOf', () => {
  const access = { companies: true, callPrep: true, deals: true, hubspot: true }

  it('is the named row’s own button', () => {
    const found = noteButtonOf(NOTE, BD.do_next, access)
    expect(found?.row.key).toBe(FOLLOW_UP_ROW.key)
    expect(found?.button.key).toBe('draft_follow_up')
    expect(found?.button.label).toBe('Draft a follow-up')
    expect(found?.name).toBe('Sample Logistics Pty Ltd')
  })

  it('is nothing with no note, no action, no row or no such button on the row', () => {
    expect(noteButtonOf(null, BD.do_next, access)).toBeNull()
    expect(noteButtonOf(CODE_NOTE, BD.do_next, access)).toBeNull()
    expect(noteButtonOf(NOTE, [], access)).toBeNull()
    const other: ReportNote = {
      ...NOTE,
      action: {
        action: 'send_proposal',
        label: 'Send the proposal',
        row_key: FOLLOW_UP_ROW.key,
        module: null,
      },
    }
    expect(noteButtonOf(other, BD.do_next, access)).toBeNull()
  })

  it('waits while its row’s button is busy', () => {
    const found = noteButtonOf(NOTE, BD.do_next, access, `${FOLLOW_UP_ROW.key}:draft_follow_up`)
    expect(found?.button.busy).toBe(true)
  })
})
