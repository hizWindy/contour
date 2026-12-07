/**
 * The Ops report (PLAN-V35 T4-4) against the fake server (`fake-server.ts`, `ops-fixtures.ts`): its
 * four cards ("4 of 6" is the server's number and its target, never words this page splits), the
 * stages in the order a job goes through them, each job's budget against its work, Do next by
 * why, and every way into Ops: a card's name, a bar, a job. Without the Ops tick the server sends
 * the same numbers with no address, and the page shows them with no link. It counts the whole
 * team only, whatever the address says. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { asLaptop, asPhone } from '@/test/screen'
import { asked, meAs } from './fake-server'
import { BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { barsLinked, kpiOf, linkBarsOf, linkedKpisOf, progressOf } from './map'
import {
  HANDOVERS_MONTH,
  JOBS_ON_TIME,
  JOBS_OVER_BUDGET,
  OPS,
  OPS_EMPTY,
  OPS_MODULE,
  OPS_NOTICE,
  OPS_REPORT_ONLY,
  opsForReader,
  OVERVIEW_WITH_OPS,
  PROGRESS_BARS,
  PROGRESS_READ,
  STAGES_READ,
  VARIATIONS_WAITING,
} from './ops-fixtures'
import { isBuilt, moduleName, scopeFor } from './params'
import { ADMIN, renderAt, shown } from './test-page'
import { viewOf } from './views'

afterEach(() => {
  window.localStorage.clear()
})

/** Someone with the Ops report and Ops itself. */
const WITH_OPS = meAs('staff', ['dashboards.ops', 'ops.jobs'])

/** Someone with the report alone: the numbers, and no way into Ops. */
const REPORT_ONLY = meAs('staff', ['dashboards.ops'])

const ONLY_OPS = listOf([OPS_MODULE])

async function opsShown() {
  return shown(OPS.question)
}

function cards(): HTMLElement[] {
  return screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

function card(key: string): HTMLElement {
  const found = cards().find((one) => one.dataset.kpi === key)
  if (!found) throw new Error(`no card ${key}`)
  return found
}

function chart(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

/** Every link on the page that goes into Ops. */
function opsLinks(): string[] {
  return screen
    .queryAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '')
    .filter((href) => href.startsWith('/ops'))
}

describe('the Ops report: the mapping', () => {
  it('takes "4 of 6" as a number and its target, as the server sends it', () => {
    const onTime = kpiOf(JOBS_ON_TIME)
    expect(onTime).toMatchObject({
      value: { kind: 'count', value: 4, display: '4' },
      target: {
        value: { kind: 'count', value: 6, display: '6' },
        words: 'All 6 open jobs on time',
      },
      blank: null,
    })
    // This month's handovers: done, out of done or due. A target with no status.
    expect(kpiOf(HANDOVERS_MONTH)).toMatchObject({
      value: { kind: 'count', value: 1, display: '1' },
      target: {
        value: { kind: 'count', value: 5, display: '5' },
        words: '5 this month: 1 done, 4 due',
      },
      status: null,
    })
    // Money is the number alone; how many is its note.
    expect(kpiOf(VARIATIONS_WAITING)).toMatchObject({
      value: { kind: 'money', value: '12000' },
      target: null,
      note: '4 variations. The oldest has waited 27 days.',
    })
    expect(kpiOf(JOBS_OVER_BUDGET)).toMatchObject({
      value: { kind: 'count', value: 1, display: '1' },
      target: null,
    })
  })

  it('never splits a number’s words, nor reads them to tell a nought from nothing', () => {
    // Words after a number stay with it, whole: the page has no rule for taking them apart.
    const worded = kpiOf({ ...JOBS_OVER_BUDGET, value: '4', value_text: '4 of 6' })
    expect(worded.value).toEqual({ kind: 'count', value: 4, display: '4 of 6' })
    expect(worded).not.toHaveProperty('detail')
    // A nought is a number, whatever its words say.
    expect(kpiOf({ ...JOBS_OVER_BUDGET, value: '0', value_text: 'None' })).toMatchObject({
      value: { kind: 'count', value: 0, display: 'None' },
      blank: null,
    })
    expect(kpiOf({ ...VARIATIONS_WAITING, value: '0', value_text: 'A$0' })).toMatchObject({
      value: { kind: 'money', value: '0' },
      blank: null,
    })
    // Only no number at all is said in the server's words.
    expect(kpiOf({ ...JOBS_ON_TIME, value: null, value_text: 'No open jobs' })).toMatchObject({
      value: null,
      blank: 'No open jobs',
    })
  })

  it('sends every Ops card its number alone, in the sample as on the server', () => {
    for (const kpi of [...OPS.kpis, ...OPS_EMPTY.kpis]) {
      if (kpi.value === null) continue
      expect(kpi.value_text, kpi.key).toMatch(/^-?(A\$)?[\d.,]+[KMB]?$/)
    }
  })

  it('links a card’s name where the server sent an address, and never to another site', () => {
    expect(linkedKpisOf(OPS.kpis).map((one) => one.href)).toEqual([
      '/ops/jobs?open=true&late=false',
      '/ops/jobs?open=true&over_budget=true',
      '/ops/jobs?variations_waiting=true',
      '/ops/jobs?handover_from=2026-12-01&handover_to=2026-12-31',
    ])
    expect(linkedKpisOf(OPS_REPORT_ONLY.kpis).map((one) => one.href)).toEqual([
      null,
      null,
      null,
      null,
    ])
    const elsewhere = [{ ...JOBS_ON_TIME, link: '//elsewhere.example.test/jobs' }]
    expect(linkedKpisOf(elsewhere)[0]?.href).toBeNull()
  })

  it('keeps the stages in the server’s order, each with its address', () => {
    const [stages] = OPS.charts
    if (stages?.kind !== 'bars') throw new Error('no bars')
    expect(barsLinked(stages)).toBe(true)
    expect(linkBarsOf(stages).map((bar) => [bar.label, bar.href])).toEqual([
      ['Design and approvals', '/ops/jobs?stage=design_approvals'],
      ['Ordering', '/ops/jobs?stage=ordering'],
      ['On site', '/ops/jobs?stage=on_site'],
      ['Handover', '/ops/jobs?stage=handover'],
    ])
    const [plain] = OPS_REPORT_ONLY.charts
    if (plain?.kind !== 'bars') throw new Error('no bars')
    expect(barsLinked(plain)).toBe(false)
    expect(linkBarsOf(plain).map((bar) => [bar.label, bar.href])).toEqual([
      ['Design and approvals', null],
      ['Ordering', null],
      ['On site', null],
      ['Handover', null],
    ])
  })

  it('reads each job’s two shares, and its address when the server sent one', () => {
    const chartOf = { kind: 'progress' as const, key: 'k', title: '', how_to_read: '', more: 0 }
    const rows = progressOf({ ...chartOf, bars: PROGRESS_BARS })
    expect(rows[0]).toEqual({
      key: 'a',
      label: 'Northwind',
      detail: 'Level 3, 1 Sample Street, Melbourne',
      spent: 80,
      spentText: 'A$1M of A$1.25M',
      done: 60,
      ahead: true,
      overBudget: false,
      line: '80% of the budget spent, 60% of the work done',
      href: '/ops/jobs?job=a',
    })
    expect(rows[1]).toMatchObject({ spent: 104.2, overBudget: true, detail: null })
    const bare = PROGRESS_BARS.map((bar) => ({ ...bar, link: null }))
    expect(progressOf({ ...chartOf, bars: bare }).map((row) => row.href)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ])
  })

  it('has, for someone without Ops, the report the server sends: no address, no "Click ..."', () => {
    const sent = JSON.stringify(OPS_REPORT_ONLY)
    expect(sent).not.toContain('/ops/jobs')
    expect(sent).not.toContain('Click')
    expect(OPS_REPORT_ONLY.charts.map((chart) => chart.how_to_read)).toEqual([
      STAGES_READ,
      PROGRESS_READ,
    ])
    // A row's name opens nothing: not the job, and not its client's company page either.
    expect(
      OPS_REPORT_ONLY.do_next.every(
        (row) => row.company.link === null && row.company.hubspot_id === '',
      ),
    ).toBe(true)
    // The numbers, the words and the rows are the same.
    expect(OPS_REPORT_ONLY.kpis.map((kpi) => ({ ...kpi, link: 'x' }))).toEqual(
      OPS.kpis.map((kpi) => ({ ...kpi, link: 'x' })),
    )
    expect(OPS_REPORT_ONLY.do_next.map((row) => row.line)).toEqual(
      OPS.do_next.map((row) => row.line),
    )
    // The Overview's Ops card and row are fitted the same way; the others are left alone.
    const overview = opsForReader({ ...OVERVIEW_WITH_OPS, do_next: OPS.do_next.slice(1, 2) })
    expect(overview.kpis.map((kpi) => kpi.link ?? null)).toEqual([null, null, null])
    expect(overview.kpis.slice(0, 2)).toEqual(OVERVIEW_WITH_OPS.kpis.slice(0, 2))
    expect(overview.do_next[0]?.company).toMatchObject({ link: null, hubspot_id: '' })
  })

  it('is built, named, and the whole team’s only', () => {
    expect(isBuilt('ops')).toBe(true)
    expect(moduleName('ops')).toBe('Ops')
    expect(viewOf('ops')?.scoped).toBe(false)
    expect(scopeFor('ops', 'me')).toBe('team')
    expect(scopeFor('ops', 'team')).toBe('team')
    expect(scopeFor('bd', 'me')).toBe('me')
  })
})

describe('the Ops report: the page', () => {
  it('answers the question, with how it was counted', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    const question = await opsShown()
    expect(question).toHaveTextContent('Not yet. 4 of 6 open jobs are on time. 1 is over budget.')
    expect(within(question).getByText('Not yet.')).toHaveClass('font-semibold')
    expect(question).toHaveTextContent(OPS_NOTICE)
    expect(screen.getByRole('heading', { level: 1, name: 'Ops' })).toBeInTheDocument()
  })

  it('shows four cards in the server’s words, each name opening its list in Ops', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    expect(cards().map((one) => one.dataset.kpi)).toEqual([
      'jobs_on_time',
      'jobs_over_budget',
      'variations_waiting',
      'handovers_month',
    ])
    const onTime = card('jobs_on_time')
    // "4 of 6", once: the number, then the card's own "of 6" from the target.
    expect(onTime).toHaveTextContent('4 of 6')
    expect(onTime).not.toHaveTextContent('of 6 of 6')
    expect(onTime.querySelector('[data-slot=kpi-anchor]')).toHaveTextContent('of 6')
    expect(onTime).toHaveTextContent('Behind')
    expect(onTime).toHaveTextContent('All 6 open jobs on time')
    expect(onTime).toHaveTextContent('1 has no agreed handover date yet, so it counts as on time.')
    expect(within(onTime).getByRole('link', { name: 'Jobs on time' })).toHaveAttribute(
      'href',
      '/ops/jobs?open=true&late=false',
    )
    const over = card('jobs_over_budget')
    expect(over).toHaveTextContent('A$20K over in all.')
    expect(within(over).getByRole('link', { name: 'Jobs over budget' })).toHaveAttribute(
      'href',
      '/ops/jobs?open=true&over_budget=true',
    )
    const waiting = card('variations_waiting')
    expect(waiting).toHaveTextContent('A$12K')
    expect(waiting.querySelector('[data-slot=kpi-anchor]')).toBeNull()
    expect(waiting).toHaveTextContent('4 variations. The oldest has waited 27 days.')
    expect(within(waiting).getByRole('link', { name: 'Variations waiting' })).toHaveAttribute(
      'href',
      '/ops/jobs?variations_waiting=true',
    )
    const handovers = card('handovers_month')
    // 1 handed over, of the 5 done or due this month; it has a target and no status.
    expect(handovers.querySelector('[data-slot=kpi-anchor]')).toHaveTextContent('of 5')
    expect(handovers).toHaveTextContent('1 of 5')
    expect(handovers).toHaveTextContent('5 this month: 1 done, 4 due')
    for (const word of ['On track', 'Watch', 'Behind', 'Needs you']) {
      expect(handovers).not.toHaveTextContent(word)
    }
    expect(within(handovers).getByRole('link', { name: 'Handovers this month' })).toHaveAttribute(
      'href',
      '/ops/jobs?handover_from=2026-12-01&handover_to=2026-12-31',
    )
    // One number is lit: the jobs on time.
    expect(document.querySelectorAll('[data-lit]')).toHaveLength(1)
  })

  it('draws the stages in the order a job goes through them, each bar a link to its jobs', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    const stages = chart('Open jobs by stage')
    expect(stages).toHaveTextContent('Click a bar to see them in Ops.')
    const links = within(stages).getAllByRole('link')
    expect(
      links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['Design and approvals: 1.', '/ops/jobs?stage=design_approvals'],
      ['Ordering: 1.', '/ops/jobs?stage=ordering'],
      ['On site: 2.', '/ops/jobs?stage=on_site'],
      ['Handover: 2.', '/ops/jobs?stage=handover'],
    ])
    // A bar opens a page: it isn't picked, so there is nothing to "Show all" again.
    expect(within(stages).queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument()
  })

  it('draws each job’s budget spent against its work done, in words too', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    const progress = chart('Budget used against work done')
    const rows = within(progress).getAllByRole('link')
    expect(rows).toHaveLength(5)
    const [northwind, logistics, bakery] = rows
    expect(northwind).toHaveAttribute('href', '/ops/jobs?job=a')
    expect(northwind).toHaveAccessibleName(
      'Northwind: 80% of the budget spent, 60% of the work done. A$1M of A$1.25M. Money ahead of the work.',
    )
    expect(northwind).toHaveTextContent('Level 3, 1 Sample Street, Melbourne')
    expect(northwind).toHaveTextContent('80% spent')
    expect(northwind).toHaveTextContent('60% done')
    expect(northwind).toHaveTextContent('Spent A$1M of A$1.25M.')
    expect(northwind?.querySelector('[data-mark=ahead]')).toHaveTextContent(
      'Money ahead of the work',
    )
    // Over budget is said in words, with an icon, and its bar stops at the whole budget.
    expect(logistics).toHaveAccessibleName(
      'Sample Logistics Pty Ltd: 104% of the budget spent, 95% of the work done. A$500K of A$480K. Over budget.',
    )
    expect(logistics?.querySelector('[data-mark=over-budget]')).toHaveTextContent('Over budget')
    expect(logistics?.querySelector('[data-mark=over-budget] svg')).not.toBeNull()
    // The work keeps up: no mark.
    expect(bakery?.querySelector('[data-mark]')).toBeNull()
    // The key says what each bar and the tick mean.
    expect(progress).toHaveTextContent('Budget spent')
    expect(progress).toHaveTextContent('Work done')
    expect(progress).toHaveTextContent('The whole budget')
    expect(progress.querySelectorAll('[data-slot=progress-budget]')).toHaveLength(5)
  })

  it('lists Do next by why, each job named by its client with its project manager, and no button', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual(['Handovers this week, 2', 'Late jobs, 2', 'Variations waiting, 4'])
    expect(list).toHaveTextContent('A name opens its job in Ops.')
    expect(list).not.toHaveTextContent('Drafts go to the Assistant')
    const due = within(list).getByRole('link', { name: 'Sample Logistics Pty Ltd' })
    expect(due).toHaveAttribute('href', '/ops/jobs?job=b')
    const row = due.closest('li')
    expect(row).toHaveTextContent('Handover due Fri 4 Dec. 95% done, at Handover.')
    expect(row).toHaveTextContent('Pat Sample')
    // Northwind is a HubSpot company too: its name still opens the job, not the company.
    for (const link of within(list).getAllByRole('link', { name: 'Northwind' })) {
      expect(link).toHaveAttribute('href', '/ops/jobs?job=a')
    }
    expect(within(list).queryAllByRole('button')).toEqual([])
  })

  it('shows the same numbers with no way into Ops, for someone without the Ops tick', async () => {
    renderAt('/reporting/ops', { me: REPORT_ONLY, list: ONLY_OPS })
    await opsShown()
    expect(opsLinks()).toEqual([])
    // The numbers and the words are all there.
    expect(card('jobs_on_time')).toHaveTextContent('4 of 6')
    expect(card('variations_waiting')).toHaveTextContent('A$12K')
    expect(card('handovers_month')).toHaveTextContent('1 of 5')
    const stages = chart('Open jobs by stage')
    expect(stages).toHaveTextContent('Each bar is the open jobs at that stage.')
    expect(stages).not.toHaveTextContent('Click a bar')
    expect(stages).toHaveTextContent('Design and approvals')
    const progress = chart('Budget used against work done')
    expect(progress).not.toHaveTextContent('Click a job')
    expect(progress).toHaveTextContent('Over budget')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(list).toHaveTextContent('Sample Logistics Pty Ltd')
    expect(list).toHaveTextContent('Jobs open in Ops, for people who have it.')
    // A job's client that is a HubSpot company doesn't become a way to the company either.
    expect(within(list).queryAllByRole('link')).toEqual([])
  })

  it('draws what the server sent and cuts nothing itself: no address, no link', async () => {
    // The server decides who gets a way into Ops. Here it sent none, to someone the website
    // thinks has the Ops tick (a tick taken away since sign-in, say).
    renderAt('/reporting/ops', {
      me: WITH_OPS,
      list: ONLY_OPS,
      modules: { ops: OPS_REPORT_ONLY },
    })
    await opsShown()
    expect(opsLinks()).toEqual([])
    expect(screen.queryAllByRole('link', { name: 'Jobs on time' })).toEqual([])
    expect(chart('Open jobs by stage')).not.toHaveTextContent('Click a bar')
    expect(card('jobs_on_time')).toHaveTextContent('4 of 6')
  })

  it('counts the whole team only: Just me in the address still asks for the team, with no switch', async () => {
    const { server } = renderAt('/reporting/ops?scope=me', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    const reads = asked(server, 'GET', '/dashboards/ops')
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every((one) => !one.search.includes('scope=me'))).toBe(true)
    expect(screen.queryByRole('radio', { name: 'Just me' })).not.toBeInTheDocument()
    expect(screen.queryByText('This report has no Just me')).not.toBeInTheDocument()
  })

  it('says so when there are no open jobs, in the server’s words', async () => {
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS, modules: { ops: OPS_EMPTY } })
    await opsShown()
    expect(card('jobs_on_time')).toHaveTextContent('No open jobs')
    expect(card('jobs_over_budget')).toHaveTextContent('0')
    // A nought is a number: "A$0" and "0", with the server's note beside each.
    expect(card('variations_waiting')).toHaveTextContent('A$0')
    expect(card('variations_waiting')).toHaveTextContent('No variation is waiting.')
    expect(card('handovers_month')).toHaveTextContent('0')
    expect(card('handovers_month')).toHaveTextContent('No handover is done or due this month.')
    expect(card('handovers_month').querySelector('[data-slot=kpi-anchor]')).toBeNull()
    expect(chart('Open jobs by stage')).toHaveTextContent('Nothing to show yet.')
    expect(chart('Budget used against work done')).toHaveTextContent('Nothing to show yet.')
    expect(screen.getByRole('region', { name: 'Do next' })).toHaveTextContent(
      'No job needs you this week.',
    )
  })

  it('sits in the switcher after Sales, and opens from there', async () => {
    const { user, router } = renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, OPS_MODULE]),
    })
    const tabs = await screen.findByRole('navigation', { name: 'Reporting' }, { timeout: 5000 })
    // Each tab says its name, then how many of its numbers need a look.
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((link) => link.textContent.split(',')[0]),
    ).toEqual(['Overview', 'BD pipeline', 'Sales pipeline', 'Ops'])
    expect(within(tabs).getByRole('link', { name: /Ops/ })).toHaveTextContent('3 need a look')
    await user.click(within(tabs).getByRole('link', { name: /Ops/ }))
    await opsShown()
    expect(router.state.location.pathname).toBe('/reporting/ops')
  })

  it('fits one screen on a laptop: four compact cards, the charts as tabs, the top of Do next', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    expect(cards()).toHaveLength(4)
    expect(cards().every((one) => one.dataset.compact === '')).toBe(true)
    expect(card('jobs_on_time')).toHaveTextContent('4 of 6')
    expect(
      within(card('jobs_on_time')).getByRole('link', { name: 'Jobs on time' }),
    ).toHaveAttribute('href', '/ops/jobs?open=true&late=false')
    // The stages first; the budget chart is a tab, drawn on a click.
    const stages = screen.getByRole('group', { name: 'Open jobs by stage' })
    expect(within(stages).getAllByRole('link')).toHaveLength(4)
    expect(screen.queryByRole('group', { name: 'Budget used against work done' })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Budget used against work done' }))
    const progress = screen.getByRole('group', { name: 'Budget used against work done' })
    expect(within(progress).getAllByRole('link')).toHaveLength(5)
    // Do next shows its first rows, and the rest behind "See all 8".
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('button', { name: /See all 8/ })).toBeInTheDocument()
  })

  it('draws on a phone, the page scrolling, with every link still there', async () => {
    asPhone()
    renderAt('/reporting/ops', { me: WITH_OPS, list: ONLY_OPS })
    await opsShown()
    expect(cards()).toHaveLength(4)
    expect(cards().every((one) => one.dataset.compact === undefined)).toBe(true)
    expect(chart('Open jobs by stage')).toBeInTheDocument()
    expect(chart('Budget used against work done')).toBeInTheDocument()
    // 4 cards, 4 stages, 5 jobs and 8 rows.
    expect(opsLinks()).toHaveLength(21)
  })
})

describe('the Overview with Ops', () => {
  it('has a third card for Ops: its headline in its own words, and the way in', async () => {
    renderAt('/reporting/overview', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, OPS_MODULE]),
      modules: { overview: OVERVIEW_WITH_OPS },
    })
    await shown(OVERVIEW_WITH_OPS.question)
    await waitFor(() => {
      expect(cards()).toHaveLength(3)
    })
    const ops = cards()[2]
    if (!ops) throw new Error('no Ops card')
    expect(ops).toHaveAccessibleName('Ops, Jobs on time')
    expect(ops).toHaveTextContent('4 of 6')
    expect(ops).not.toHaveTextContent('of 6 of 6')
    expect(ops).toHaveTextContent('Not yet. 4 of 6 open jobs are on time.')
    expect(within(ops).getByRole('link', { name: 'Open Ops' })).toHaveAttribute(
      'href',
      '/reporting/ops',
    )
    // The card's name is plain here: the way in is "Open Ops".
    expect(within(ops).queryByRole('link', { name: 'Jobs on time' })).not.toBeInTheDocument()
    // One number is lit across the three.
    expect(document.querySelectorAll('[data-lit]')).toHaveLength(1)
  })

  it('keeps three cards’ room while the Overview is counted, before the list answers', () => {
    expect(viewOf('overview')?.cards(undefined)).toBe(3)
    expect(
      viewOf('overview')?.cards(listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, OPS_MODULE])),
    ).toBe(3)
    expect(viewOf('overview')?.cards(listOf([OVERVIEW_MODULE, BD_MODULE]))).toBe(1)
  })
})
