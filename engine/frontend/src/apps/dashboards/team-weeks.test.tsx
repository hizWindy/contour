/**
 * Everyone's past weekly reports under Reporting's BD pipeline (PLAN-V35 T5-2) against the fake
 * server: by week with how many are sent, each person's numbers, a sent report that opens to its
 * answers, one that isn't sent shown as "Not sent" (never as empty answers), or as "Not due yet"
 * until the week's Friday at noon (PLAN-V41 T3-6), paging, and where it sits (a tab asked for only
 * when opened on one screen; a card under the charts otherwise). Then none yet, and a read that
 * fails. Then the team's summary (T3-7): off, whose report each line comes from, an older week's,
 * and each thing it has to say about itself. Made-up names only: Jo Sample and Pat Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_LINES,
  LAST_WEEK,
  noSummary,
  QUESTIONS,
  teamReport,
  teamSummary,
  teamWeek,
  teamWeeks,
} from '@/apps/assistant/weekly/fixtures'
import { asLaptop, asPhone } from '@/test/screen'
import { SUMMARY_POLL_MS } from '@/api/hooks/weekly-reports'
import { asked, problem } from './fake-server'
import { BD, BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T03:00:00Z') })
})

const ALL = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])
const WEEKS = '/dashboards/bd/weekly-reports'

/** The card on a narrow screen, where every part of the report is drawn. */
async function openNarrow(weeks: Parameters<typeof renderAt>[1] = {}) {
  asPhone()
  const view = renderAt('/reporting/bd', { me: ADMIN, list: ALL, weeks: teamWeeks(), ...weeks })
  await shown(BD.question)
  const card = await screen.findByRole('region', { name: 'Weekly reports' })
  return { ...view, card: within(card), box: card }
}

describe("the BD pipeline's past weekly reports", () => {
  it('are left out while the demo site hides the Assistant, with the rest of the report as it was', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: { ...ADMIN, demo: true, hidden_projects: ['assistant'] },
      list: ALL,
      weeks: teamWeeks(),
    })
    await shown(BD.question)
    // The weekly reports are the Assistant's: no card for them, in any of the report's shapes.
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Weekly reports' })).toBeNull()
    })
    expect(screen.queryByRole('tab', { name: 'Weekly reports' })).toBeNull()
    expect(
      screen.queryByText("Each person's report, by week. Open a sent one to read its answers."),
    ).toBeNull()
  })

  it('stay on the demo site while the Assistant shows', async () => {
    asPhone()
    renderAt('/reporting/bd', {
      me: { ...ADMIN, demo: true, hidden_projects: ['ops'] },
      list: ALL,
      weeks: teamWeeks(),
    })
    await shown(BD.question)
    expect(await screen.findByRole('region', { name: 'Weekly reports' })).toBeInTheDocument()
  })

  it('lists each week, the newest first, with how many are sent', async () => {
    const { card } = await openNarrow()
    const weeks = await card.findAllByRole('heading', { level: 4 })
    expect(weeks.map((week) => week.textContent)).toEqual(['7 Dec to 13 Dec', '30 Nov to 6 Dec'])
    expect(card.getAllByText('1 of 2 sent')).toHaveLength(2)
    expect(
      card.getByText("Each person's report, by week. Open a sent one to read its answers."),
    ).toBeInTheDocument()
  })

  it("says how the team's total stands against the week before, and ranks nobody", async () => {
    const { box } = await openNarrow({
      weeks: teamWeeks({
        weeks: [
          teamWeek({
            change: {
              calls: 8,
              first_meetings: -1,
              pre_reads_sent: 0,
              until: '2026-12-10T19:04:00Z',
            },
          }),
          teamWeek({
            week_start: LAST_WEEK,
            change: { calls: 1, first_meetings: 2, pre_reads_sent: -2, until: null },
          }),
        ],
      }),
    })
    await waitFor(() => {
      expect(box.querySelectorAll('[data-slot="team-change"]')).toHaveLength(2)
    })
    const lines = [...box.querySelectorAll('[data-slot="team-change"]')]
    expect(lines.map((line) => line.textContent)).toEqual([
      'The team against last week, up to this morning: 8 more calls, 1 fewer first meeting, the same number of pre-reads sent.',
      'The team against the week before: 1 more call, 2 more first meetings, 2 fewer pre-reads sent.',
    ])
    for (const row of box.querySelectorAll('[data-slot="team-report"]')) {
      expect(row).not.toHaveTextContent(/than last week|than the week before/)
    }
  })

  it('says nothing for a week with nothing fair to compare', async () => {
    const { card, box } = await openNarrow()
    await card.findAllByRole('heading', { level: 4 })
    expect(box.querySelector('[data-slot="team-change"]')).toBeNull()
  })

  it("shows each person's numbers, and opens a sent report to its answers", async () => {
    const { card, user } = await openNarrow({ weeks: teamWeeks({ weeks: [teamWeek()] }) })
    const jo = await card.findByRole('button', { name: /Jo Sample/ })
    expect(jo).toHaveTextContent('12 calls, 2 first meetings, 1 pre-read sent, 3 deals moved')
    expect(jo).toHaveTextContent('Sent 11 Dec')
    expect(jo).toHaveAttribute('aria-expanded', 'false')
    // Folded: the answers aren't on screen yet.
    expect(card.queryByText(QUESTIONS.wins)).toBeNull()
    await user.click(jo)
    expect(jo).toHaveAttribute('aria-expanded', 'true')
    for (const key of ['wins', 'help', 'focus'] as const) {
      const question = card.getByText(QUESTIONS[key])
      expect(question.tagName).toBe('DT')
      expect(question.nextElementSibling).toHaveTextContent(AI_LINES[key].join(' '))
    }
  })

  it('shows a report that is not sent as "Not sent", never as empty answers', async () => {
    const { card } = await openNarrow({ weeks: teamWeeks({ weeks: [teamWeek()] }) })
    const row = (await card.findByText('Pat Sample')).closest('li')
    expect(row).toHaveAttribute('data-sent', 'false')
    expect(row).toHaveTextContent('Not sent')
    // Code's numbers still show: they aren't the person's answers.
    expect(row).toHaveTextContent('4 calls, 0 first meetings, 0 pre-reads sent, 1 deal moved')
    // Nothing to open, and no answer text of any kind.
    expect(within(row as HTMLElement).queryByRole('button')).toBeNull()
    expect(card.queryByText('No answer.')).toBeNull()
  })

  it.each([
    ['on Wednesday', '2026-12-09T07:00:00Z', 'Not due yet'],
    ['a minute before noon on Friday', '2026-12-11T00:59:00Z', 'Not due yet'],
    ['at noon on Friday', '2026-12-11T01:00:00Z', 'Not sent'],
  ])(
    'says "Not due yet" until Friday at noon, and "Not sent" after it: %s',
    async (_, now, words) => {
      vi.setSystemTime(new Date(now))
      const { box } = await openNarrow()
      await waitFor(() => {
        expect(box.querySelectorAll('[data-sent="false"]')).toHaveLength(2)
      })
      const [thisWeek, lastWeek] = [...box.querySelectorAll('[data-sent="false"]')]
      expect(thisWeek).toHaveTextContent(`Pat Sample${words}4 calls`)
      // The week before is over: that one is late.
      expect(lastWeek).toHaveTextContent('Pat SampleNot sent4 calls')
    },
  )

  it('says "Not sent" when the server gives no time a week is due', async () => {
    const { due_at: _, ...week } = teamWeek()
    const { card } = await openNarrow({ weeks: teamWeeks({ weeks: [week] }) })
    expect(await card.findByText('Not sent')).toBeInTheDocument()
  })

  it('says "No answer." for an answer a sent report left empty', async () => {
    const sent = teamReport({
      answers: [
        { key: 'wins', question: QUESTIONS.wins, text: 'Two first meetings.' },
        { key: 'help', question: QUESTIONS.help, text: '' },
        { key: 'focus', question: QUESTIONS.focus, text: '  ' },
      ],
    })
    const { card, user } = await openNarrow({
      weeks: teamWeeks({ weeks: [teamWeek({ reports: [sent] })] }),
    })
    await user.click(await card.findByRole('button', { name: /Jo Sample/ }))
    expect(card.getByText('Two first meetings.')).toBeInTheDocument()
    expect(card.getAllByText('No answer.')).toHaveLength(2)
  })

  it('asks for four weeks, then four more with Show earlier weeks, and keeps the list meanwhile', async () => {
    const all = teamWeeks({
      weeks: [teamWeek(), teamWeek({ week_start: LAST_WEEK })],
      total: 6,
    })
    const { card, user, server } = await openNarrow({ weeks: all })
    await card.findAllByRole('heading', { level: 4 })
    expect(asked(server, 'GET', WEEKS).map((one) => one.search)).toEqual(['?limit=4'])
    await user.click(card.getByRole('button', { name: 'Show earlier weeks' }))
    await waitFor(() => {
      expect(asked(server, 'GET', WEEKS).map((one) => one.search)).toEqual(['?limit=4', '?limit=8'])
    })
    expect(card.getAllByRole('heading', { level: 4 })).toHaveLength(2)
  })

  it('has no Show earlier weeks when every week is listed', async () => {
    const { card } = await openNarrow()
    await card.findAllByRole('heading', { level: 4 })
    expect(card.queryByRole('button', { name: 'Show earlier weeks' })).toBeNull()
  })

  it('says there are none yet, in plain words', async () => {
    const { card } = await openNarrow({ weeks: teamWeeks({ weeks: [] }) })
    expect(await card.findByText('No weekly reports yet.')).toBeInTheDocument()
    expect(
      card.getByText('They show here from the first week someone has a report.'),
    ).toBeInTheDocument()
  })

  it('says it could not be loaded, with Try again, and the rest of the report stays', async () => {
    let fail = true
    const { card, user } = await openNarrow({
      weeks: () =>
        fail ? problem(500, 'Something went wrong', 'Try again in a moment.') : teamWeeks(),
    })
    expect(await card.findByText("The weekly reports couldn't be loaded.")).toBeInTheDocument()
    expect(screen.getByRole('region', { name: BD.question })).toBeInTheDocument()
    fail = false
    await user.click(card.getByRole('button', { name: 'Try again' }))
    expect(await card.findAllByRole('heading', { level: 4 })).toHaveLength(2)
  })

  it('on a narrow screen is a card as wide as the page, under the charts', async () => {
    const { box } = await openNarrow()
    expect(box).toHaveClass('col-span-full')
    expect(box.closest('[data-slot="dashboard-charts"]')).not.toBeNull()
  })
})

describe("the team's summary (PLAN-V41 T3-7)", () => {
  /** The Monday after the tests' week, 11:00 am in Melbourne: AI wrote it five minutes ago. */
  const MONDAY = '2026-12-14T00:00:00Z'

  beforeEach(() => {
    vi.setSystemTime(new Date(MONDAY))
  })

  /** What each part says: its name, then each line with whose report it comes from. */
  function partsOf(root: Element): string[][] {
    return [...root.querySelectorAll('[data-slot="team-summary-part"]')].map((part) => [
      part.querySelector('h5')?.textContent ?? '',
      ...[...part.querySelectorAll('li')].map((line) => line.textContent),
    ])
  }

  it('is nowhere while it is switched off: the weeks are as they were', async () => {
    const { card, box } = await openNarrow()
    await card.findAllByRole('heading', { level: 4 })
    expect(screen.queryByText(/Team summary/)).toBeNull()
    expect(box.querySelectorAll('[data-slot^="team-summary"]')).toHaveLength(0)
    expect(card.queryByText('Written by AI')).toBeNull()
  })

  it('sits over the weeks, says how many reports it is from, and whose each line is', async () => {
    const { card, box } = await openNarrow({
      weeks: teamWeeks({ weeks: [teamWeek({ summary: teamSummary() })] }),
    })
    const summary = await card.findByRole('region', { name: 'Team summary, 7 Dec to 13 Dec' })
    expect(within(summary).getByText('From 7 of 9 reports.')).toBeInTheDocument()
    expect(within(summary).getByText('Written by AI')).toBeInTheDocument()
    expect(within(summary).getByText('As of 14 Dec')).toBeInTheDocument()
    expect(partsOf(summary)).toEqual([
      [
        'Wins',
        'Northwind agreed to a first meeting.From Jo Sample',
        'Sample Labs and Sample Health both asked for a floor plan.From Jo Sample, Pat Sample',
      ],
      ['Where people need help', 'A price guide for small floors is missing.From Pat Sample'],
      [
        "This week's focus",
        'Send Sample Labs its floor plan.From Pat Sample',
        'Book the Northwind site visit.From Jo Sample',
      ],
    ])
    // Over the weeks, and said once: its own week's list has no row for it.
    const week = box.querySelector('[data-slot="team-week"]') as Element
    expect(summary.compareDocumentPosition(week)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(box.querySelector('[data-slot="team-summary-row"]')).toBeNull()
  })

  it("is last week's, also once this week's reports are on the list", async () => {
    vi.setSystemTime(new Date('2026-12-09T07:00:00Z'))
    const { card } = await openNarrow({
      weeks: teamWeeks({
        weeks: [
          teamWeek(),
          teamWeek({
            week_start: LAST_WEEK,
            summary: teamSummary({ written_at: '2026-12-06T23:56:00Z' }),
          }),
        ],
      }),
    })
    const first = (await card.findAllByRole('heading', { level: 4 }))[0]
    expect(first).toHaveTextContent('Team summary, 30 Nov to 6 Dec')
    expect(card.getByText("This week's focus")).toBeInTheDocument()
  })

  it("an older week's opens as the first row of its list, and names the week it looked to", async () => {
    const { card, box, user } = await openNarrow({
      weeks: teamWeeks({
        weeks: [
          teamWeek({ summary: teamSummary() }),
          teamWeek({
            week_start: LAST_WEEK,
            summary: teamSummary({ from_reports: 8, written_at: '2026-12-06T23:56:00Z' }),
          }),
        ],
      }),
    })
    const row = await card.findByRole('button', { name: /^Team summary/ })
    expect(row).toHaveTextContent('From 8 of 9 reports.')
    expect(row).toHaveAttribute('aria-expanded', 'false')
    const list = row.closest('ul') as HTMLElement
    expect(list).toHaveAccessibleName('30 Nov to 6 Dec')
    expect(list.firstElementChild).toContainElement(row)
    expect(card.queryByText('Focus for the week after')).toBeNull()

    await user.click(row)
    const older = box.querySelector('[data-slot="team-summary-row"]') as Element
    expect(partsOf(older).map(([title]) => title)).toEqual([
      'Wins',
      'Where people need help',
      // That week is over: it isn't this week's focus any more.
      'Focus for the week after',
    ])
  })

  it('says so for a part with no line, and for too few reports in the words of the server', async () => {
    const few = 'Only 1 report was sent for this week. A summary needs 2 or more.'
    const view = await openNarrow({
      weeks: teamWeeks({ weeks: [teamWeek({ summary: teamSummary({ help: [] }) })] }),
    })
    const summary = await view.card.findByRole('region', { name: /^Team summary/ })
    expect(within(summary).getAllByText('Nothing to show.')).toHaveLength(1)
    view.unmount()

    const { card } = await openNarrow({
      weeks: teamWeeks({
        weeks: [
          teamWeek({ summary: noSummary(few) }),
          // An older week with none to open has no row that opens to nothing.
          teamWeek({ week_start: LAST_WEEK, summary: noSummary(few) }),
        ],
      }),
    })
    const none = await card.findByRole('region', { name: /^Team summary/ })
    expect(none).toHaveTextContent(`Team summary, 7 Dec to 13 Dec${few}`)
    expect(within(none).queryByText('Written by AI')).toBeNull()
    expect(card.queryByRole('button', { name: /^Team summary/ })).toBeNull()
  })

  it('keeps its lines while AI adds a late report, and shows the new ones by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(MONDAY) })
    const before = teamSummary({ writing: true })
    const after = teamSummary({
      from_reports: 8,
      wins: [
        ...before.wins,
        { text: 'Sample Logistics signed.', reports: ['a3'], people: ['Sam Sample'] },
      ],
    })
    let written = false
    const { card, server } = await openNarrow({
      weeks: () => teamWeeks({ weeks: [teamWeek({ summary: written ? after : before })] }),
    })
    expect(await card.findByText('AI is adding the newest reports.')).toBeInTheDocument()
    expect(card.getByText('Northwind agreed to a first meeting.')).toBeInTheDocument()
    written = true
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_MS + 500)
    })
    expect(await card.findByText('Sample Logistics signed.')).toBeInTheDocument()
    expect(card.getByText('From 8 of 9 reports.')).toBeInTheDocument()
    expect(card.queryByText('AI is adding the newest reports.')).toBeNull()
    // It is written: nothing is asked for any more.
    const asks = asked(server, 'GET', WEEKS).length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3 * SUMMARY_POLL_MS)
    })
    expect(asked(server, 'GET', WEEKS)).toHaveLength(asks)
  })

  it('says AI is writing the first one, and why one is not up to date', async () => {
    const view = await openNarrow({
      weeks: teamWeeks({ weeks: [teamWeek({ summary: noSummary(null, { writing: true }) })] }),
    })
    expect(await view.card.findByText("AI is writing the team's summary.")).toBeInTheDocument()
    expect(view.card.queryByText(/^From /)).toBeNull()
    view.unmount()

    const note = "AI couldn't add the newest reports to the summary. Claude was busy."
    const { card } = await openNarrow({
      weeks: teamWeeks({ weeks: [teamWeek({ summary: teamSummary({ note }) })] }),
    })
    expect(await card.findByText(note)).toBeInTheDocument()
    expect(card.getByText('Northwind agreed to a first meeting.')).toBeInTheDocument()
  })
})

describe('the past weekly reports on one screen', () => {
  it('are a tab of the chart card, asked for only when the tab opens', async () => {
    asLaptop()
    const { user, server } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: ALL,
      weeks: teamWeeks(),
    })
    await shown(BD.question)
    const tabs = within(screen.getByRole('tablist', { name: 'Charts' }))
    const tab = tabs.getByRole('tab', { name: 'Weekly reports' })
    expect(tab).toHaveAttribute('aria-selected', 'false')
    // Not asked for until it is opened.
    expect(asked(server, 'GET', WEEKS)).toHaveLength(0)
    await user.click(tab)
    const group = within(await screen.findByRole('group', { name: 'Weekly reports' }))
    expect(await group.findAllByRole('heading', { level: 4 })).toHaveLength(2)
    expect(asked(server, 'GET', WEEKS)).toHaveLength(1)
    expect(group.getAllByRole('button', { name: /Jo Sample/ })).toHaveLength(2)
  })
})
