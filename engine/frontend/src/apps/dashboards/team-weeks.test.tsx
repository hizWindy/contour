/**
 * Everyone's past weekly reports under Reporting's BD pipeline (PLAN-V35 T5-2) against the fake
 * server: by week with how many are sent, each person's numbers, a sent report that opens to its
 * answers, one that isn't sent shown as "Not sent" (never as empty answers), or as "Not due yet"
 * until the week's Friday at noon (PLAN-V41 T3-6), paging, and where it sits (a tab asked for only
 * when opened on one screen; a card under the charts otherwise). Then none yet, and a read that
 * fails. Made-up names only: Jo Sample and Pat Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_LINES,
  LAST_WEEK,
  QUESTIONS,
  teamReport,
  teamWeek,
  teamWeeks,
} from '@/apps/assistant/weekly/fixtures'
import { asLaptop, asPhone } from '@/test/screen'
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
