import { screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Money } from '@/components/money'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone, asWidth } from '@/test/screen'
import { dayWords, dueWords, initialsOf, readyWords } from './words'
import {
  FOLD_MOTION_MAX,
  ICONS,
  MeetingFrame,
  ProjectList,
  ProjectRow,
  ProjectSection,
  QuickTile,
  SaveBar,
  TileRow,
  type ProjectGroup,
  type ProjectRowData,
} from '.'

/*
  The Strategy meeting tab's design kit (PLAN-V38 T1-4, choices 29 to 37): the tile row on faint
  glass, a section's header and fold, a project in each of its shapes, Status updates' save bar and
  the meeting screen's frame. Made-up companies and people only.
*/

const TODAY = '2026-12-17'

const short = (value: string): string => formatMoney(value, { currency: 'AUD', compact: true })

const NORTHWIND: ProjectRowData = {
  id: 'deal-1',
  company: 'Northwind Logistics',
  project: 'New head office, 2 floors',
  place: 'Melbourne',
  marks: [
    { kind: 'new', words: 'New' },
    { kind: 'talk-first', words: 'Talk first' },
  ],
  value: '4200000',
  strategyBy: '2026-12-19',
  contractBy: '2027-03-12',
  dateMark: { kind: 'moved', words: 'Moved twice', about: 'strategy' },
  rating: 4,
  status: 'The board meets on 18 Dec to pick between two buildings.',
  updated: '2026-12-10',
  draftHref: '/strategy-meeting/status-updates#deal-1',
  rep: 'Jo Sample',
  next: {
    text: 'Call the CFO after the board meets',
    due: '2026-12-05',
    owner: 'Jo Sample',
    late: true,
  },
}

const QUIET: ProjectRowData = {
  id: 'deal-2',
  company: 'Example Health',
  project: null,
  place: null,
  marks: [],
  value: null,
  strategyBy: null,
  contractBy: null,
  dateMark: null,
  rating: null,
  status: null,
  updated: null,
  draftHref: null,
  rep: null,
  next: null,
}

function List({
  rows,
  group = 'bd',
  onOpen = () => undefined,
}: {
  rows: ProjectRowData[]
  group?: ProjectGroup
  onOpen?: (id: string) => void
}) {
  return (
    <ProjectList group={group} label="To handover/strategy this quarter">
      {rows.map((row) => (
        <ProjectRow key={row.id} row={row} group={group} today={TODAY} onOpen={onOpen} />
      ))}
    </ProjectList>
  )
}

describe('the kit’s words', () => {
  it('writes a day with its weekday, and the year only when it isn’t this one', () => {
    expect(dayWords('2026-12-18', TODAY)).toBe('Fri 18 Dec')
    expect(dayWords('2027-01-11', TODAY)).toBe('Mon 11 Jan 2027')
  })

  it('writes a next action’s day and owner, late or not', () => {
    expect(dueWords('2026-12-18', 'Sam Sample', false, TODAY)).toBe('Fri 18 Dec · Sam')
    expect(dueWords('2026-12-05', 'Jo Sample', true, TODAY)).toBe('Late · due 5 Dec · Jo')
    expect(dueWords(null, 'Jo Sample', true, TODAY)).toBe('Late · Jo')
    expect(dueWords(null, null, false, TODAY)).toBe('')
  })

  it('writes initials and the save bar’s count', () => {
    expect(initialsOf('Jo Sample')).toBe('JS')
    expect(initialsOf('Jo van Sample')).toBe('JS')
    expect(initialsOf('Jo')).toBe('J')
    expect(readyWords(2, 4)).toBe('2 of 4 ready')
  })
})

describe('the tile row', () => {
  it('lays its tiles on the faint glass: the Now tile first, and every tile one row on a laptop', () => {
    renderWithProviders(
      <TileRow>
        <QuickTile
          name="now"
          title="Now"
          figure="Status updates due Mon 14 Dec"
          line="2 of 4 of your projects are ready."
          action={<Button>Update now</Button>}
          now
        />
        <QuickTile
          name="quarter"
          title="This quarter"
          figure={<Money value="5100000" currency="AUD" compact decimals={0} />}
          icon={ICONS.realisticTotal}
          line="7 projects"
        />
        <QuickTile
          name="changed"
          title="Changed since 9 Dec"
          figure="6 projects"
          icon={ICONS.changed}
          line="2 new, 2 values up and 2 dates moved."
        />
      </TileRow>,
    )
    const row = document.querySelector('[data-slot="tile-row"]')
    expect(row).toHaveClass('glass-cards', 'grid-cols-2', '@2xl/tiles:grid-cols-3')
    expect(row?.parentElement).toHaveClass('@container/tiles')

    const tiles = [...document.querySelectorAll('[data-tile]')]
    expect(tiles.map((tile) => tile.getAttribute('data-tile'))).toEqual([
      'now',
      'quarter',
      'changed',
    ])
    // The shared tile's own slot, which the faint glass reaches (Today's tiles keep theirs).
    for (const tile of tiles) expect(tile).toHaveAttribute('data-slot', 'tile')

    const now = screen.getByRole('region', { name: 'Now' })
    expect(now).toHaveClass('border-accent-strong/50')
    expect(within(now).getByText('Status updates due Mon 14 Dec')).toHaveClass('text-title')
    expect(within(now).getByRole('button', { name: 'Update now' })).toBeInTheDocument()

    const quarter = screen.getByRole('region', { name: 'This quarter' })
    expect(quarter).not.toHaveClass('border-accent-strong/50')
    expect(quarter).toHaveTextContent(short('5100000'))
    expect(quarter.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('has four across with four tiles, and no more than four', () => {
    const tiles = ['a', 'b', 'c', 'd', 'e'].map((name) => (
      <QuickTile key={name} name={name} title={`Tile ${name}`} figure="1" />
    ))
    const { rerender } = renderWithProviders(<TileRow>{tiles.slice(0, 4)}</TileRow>)
    expect(document.querySelector('[data-slot="tile-row"]')).toHaveClass('@3xl/tiles:grid-cols-4')
    rerender(<TileRow>{tiles}</TileRow>)
    expect(document.querySelector('[data-slot="tile-row"]')).toHaveClass('@3xl/tiles:grid-cols-4')
  })
})

describe('a section', () => {
  function Section({ count, startOpen = true }: { count: number; startOpen?: boolean }) {
    const [open, setOpen] = useState(startOpen)
    return (
      <ProjectSection
        tone="now"
        title="To handover/strategy this quarter"
        count={count}
        total="5100000"
        open={open}
        onOpenChange={setOpen}
      >
        <List rows={[NORTHWIND]} />
      </ProjectSection>
    )
  }

  it('says its name, its count and its total in one button, and folds', async () => {
    const { user } = renderWithProviders(<Section count={7} />)
    const section = screen.getByRole('region', { name: 'To handover/strategy this quarter' })
    expect(section).toHaveAttribute('data-tone', 'now')

    const head = within(section).getByRole('button', { name: /^To handover\/strategy/ })
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(head).toHaveTextContent('7 projects')
    expect(head).toHaveTextContent(short('5100000'))
    expect(head.closest('h2')).not.toBeNull()
    expect(head.querySelector('[data-slot="section-mark"]')).toHaveClass('bg-section-now')
    const list = screen.getByRole('list', { name: 'To handover/strategy this quarter' })
    expect(head.getAttribute('aria-controls')).toBe(list.closest('[id]')?.id)

    await user.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(head).not.toHaveAttribute('aria-controls')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()

    await user.click(head)
    expect(screen.getByRole('list')).toBeInTheDocument()
  })

  it('takes an h3 under a heading of the page’s own', () => {
    renderWithProviders(
      <ProjectSection
        tone="focus"
        title="Focus follow-up projects"
        count={1}
        total="12300000"
        open={false}
        onOpenChange={() => undefined}
        heading="h3"
      >
        <List rows={[NORTHWIND]} />
      </ProjectSection>,
    )
    expect(
      screen.getByRole('heading', { level: 3, name: /^Focus follow-up projects/ }),
    ).toBeInTheDocument()
  })

  it('starts folded when the page says so, as Focus follow-up does', () => {
    renderWithProviders(<Section count={3} startOpen={false} />)
    expect(screen.getByRole('button', { name: /^To handover/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('opens smoothly up to 50 projects, and at once past that', () => {
    const { rerender } = renderWithProviders(<Section count={FOLD_MOTION_MAX} />)
    expect(document.querySelector('[data-slot="smooth-height"]')).not.toBeNull()
    rerender(<Section count={FOLD_MOTION_MAX + 1} />)
    expect(document.querySelector('[data-slot="smooth-height"]')).toBeNull()
    expect(screen.getByRole('list')).toBeInTheDocument()
  })
})

describe('a project on the list', () => {
  it('has the seven heads for the eye, Business development’s or Client relations’', () => {
    const { rerender } = renderWithProviders(<List rows={[NORTHWIND]} />)
    const heads = document.querySelector('[data-slot="project-heads"]')
    expect(heads).toHaveAttribute('aria-hidden', 'true')
    expect([...(heads?.children ?? [])].map((head) => head.textContent)).toEqual([
      'Project',
      'Value',
      'Key dates',
      'Rating',
      'Status update',
      'BD rep',
      'Next action',
    ])
    rerender(<List rows={[NORTHWIND]} group="cr" />)
    expect(heads?.textContent).toContain('Contract by')
    expect(heads?.textContent).toContain('CR rep')
  })

  it('says every fact, each mark with an icon and its words', () => {
    renderWithProviders(<List rows={[NORTHWIND]} />)
    const row = screen.getByRole('listitem')
    expect(within(row).getByRole('button', { name: 'Northwind Logistics' })).toBeInTheDocument()
    expect(row).toHaveTextContent('New head office, 2 floors · Melbourne')

    for (const [words, variant] of [
      ['New', 'outline'],
      ['Talk first', 'review'],
      ['Moved twice', 'review'],
    ]) {
      const badge = within(row).getByText(words, { exact: true }).closest('[data-slot="badge"]')
      expect(badge).toHaveAttribute('data-variant', variant)
      expect(badge?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }

    const value = row.querySelector('[data-part="value"]')
    expect(value).toHaveTextContent(short('4200000'))
    expect(value?.querySelector('.tabular-nums')).not.toBeNull()

    expect(within(row).getByText('Contract')).not.toHaveClass('projects-table:sr-only')
    const dates = row.querySelector('[data-part="dates"]')
    expect(dates?.querySelector('time[datetime="2026-12-19"]')).toHaveTextContent('19 Dec')
    expect(dates?.querySelector('time[datetime="2027-03-12"]')).toHaveTextContent('12 Mar 2027')

    expect(row.querySelector('[data-part="rating"]')).toHaveTextContent('4')
    expect(row.querySelector('[data-part="status"] p')).toHaveTextContent(
      'Status update: The board meets on 18 Dec to pick between two buildings.',
    )
    expect(within(row).getByText('BD rep: Jo Sample')).toHaveClass('sr-only')
    expect(row.querySelector('[data-part="rep"]')).toHaveTextContent('JS')

    const late = within(row).getByText('Late · due 5 Dec').closest('[data-slot="badge"]')
    expect(late).toHaveAttribute('data-variant', 'destructive')
    expect(row.querySelector('[data-part="next"]')).toHaveTextContent(
      'Next action: Call the CFO after the board meetsLate · due 5 DecJo',
    )
  })

  it('keeps the strategy date on a card when its mark is about it, and hides it otherwise', () => {
    // jsdom has no container queries: the classes say what a card under 36rem shows.
    const strategyLine = (): HTMLElement | null | undefined =>
      document.querySelector('[data-part="dates"] time[datetime="2026-12-19"]')?.closest('p')
    const { rerender } = renderWithProviders(<List rows={[NORTHWIND]} />)
    // "Moved twice" is about the strategy date, so a card shows that date beside its mark.
    expect(strategyLine()).not.toHaveClass('hidden')

    const onContract = {
      ...NORTHWIND,
      dateMark: { kind: 'passed', words: 'Date passed', about: 'contract' },
    } satisfies ProjectRowData
    rerender(<List rows={[onContract]} />)
    expect(strategyLine()).toHaveClass('hidden', 'projects-lines:block', 'projects-table:block')

    rerender(<List rows={[{ ...NORTHWIND, dateMark: null }]} />)
    expect(strategyLine()).toHaveClass('hidden', 'projects-lines:block')
    // The contract date shows in every shape.
    expect(
      document.querySelector('[data-part="dates"] time[datetime="2027-03-12"]')?.closest('p'),
    ).not.toHaveClass('hidden')
  })

  it('shows a due day and owner quietly while the next action isn’t late', () => {
    const due = {
      ...NORTHWIND,
      next: { text: 'Send the test fit', due: '2026-12-18', owner: 'Sam Sample', late: false },
    }
    renderWithProviders(<List rows={[due]} />)
    const next = document.querySelector('[data-part="next"]')
    expect(next).toHaveTextContent('Fri 18 Dec · Sam')
    expect(next?.querySelector('[data-slot="badge"]')).toBeNull()
  })

  it('says what is missing in words, and Client relations has no strategy date', () => {
    renderWithProviders(<List rows={[QUIET]} group="cr" />)
    const row = screen.getByRole('listitem')
    expect(row).toHaveTextContent('No value')
    expect(row).toHaveTextContent('Contract Not set')
    expect(row).not.toHaveTextContent('Strategy')
    // Under the table's "Contract by", the date's own label is for a screen reader only.
    expect(within(row).getByText('Contract')).toHaveClass('projects-table:sr-only')
    expect(row).toHaveTextContent('No update yet')
    expect(row).toHaveTextContent('CR rep: No rep')
    expect(row).toHaveTextContent('Next action: No next action')
    expect(row.querySelector('[data-slot="badge"]')).toBeNull()
  })

  it('opens its panel from the company or anywhere on the row, but not from its draft link', async () => {
    const onOpen = vi.fn()
    const { user } = renderWithProviders(<List rows={[NORTHWIND]} onOpen={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Northwind Logistics' }))
    expect(onOpen).toHaveBeenLastCalledWith('deal-1')
    expect(onOpen).toHaveBeenCalledTimes(1)

    await user.click(screen.getByText('Call the CFO after the board meets'))
    expect(onOpen).toHaveBeenCalledTimes(2)

    const draft = screen.getByRole('link', { name: 'Your update: draft ready' })
    expect(draft).toHaveAttribute('href', '/strategy-meeting/status-updates#deal-1')
    await user.click(draft)
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('marks the row whose panel is open', () => {
    renderWithProviders(
      <ProjectList group="bd" label="This quarter">
        <ProjectRow row={NORTHWIND} group="bd" today={TODAY} active onOpen={() => undefined} />
      </ProjectList>,
    )
    const row = screen.getByRole('listitem')
    expect(row).toHaveAttribute('data-state', 'selected')
    expect(row).toHaveAttribute('aria-current', 'true')
  })
})

describe('the save bar', () => {
  const action = <Button>Save 2 updates to HubSpot</Button>

  it('is the page’s header on a laptop, held at the top on the bar’s glass', () => {
    asLaptop()
    renderWithProviders(
      <SaveBar
        title="Status updates"
        line="For the meeting on Tue 15 Dec."
        ready={2}
        total={4}
        action={action}
      >
        <p>The drafts</p>
      </SaveBar>,
    )
    const bar = document.querySelector('[data-slot="save-bar"]') as HTMLElement
    expect(bar).toHaveClass('glass-bar', 'sticky', 'top-14')
    expect(
      within(bar).getByRole('heading', { level: 1, name: 'Status updates' }),
    ).toBeInTheDocument()
    // The count and the button are one region; the page's title is beside it, not in it.
    const save = within(bar).getByRole('region', { name: 'Save your updates' })
    expect(within(save).queryByRole('heading')).not.toBeInTheDocument()
    expect(save).toHaveTextContent('Your projects')
    expect(save).toHaveTextContent('2 of 4 ready')
    expect(
      within(save).getByRole('button', { name: 'Save 2 updates to HubSpot' }),
    ).toBeInTheDocument()
    expect(save.querySelector('[data-slot="progress"]')).toHaveAttribute('aria-hidden', 'true')
    expect(document.querySelector('[data-slot="save-bar-room"]')).toBeNull()
  })

  it('is pinned at a phone’s bottom, with the title at the top and room for the bar', () => {
    asPhone()
    renderWithProviders(
      <SaveBar title="Status updates" ready={2} total={4} action={action}>
        <p>The drafts</p>
      </SaveBar>,
    )
    const bar = screen.getByRole('region', { name: 'Save your updates' })
    expect(bar).toHaveClass('glass-bar', 'fixed', 'bottom-0')
    expect(within(bar).queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Status updates' })).toBeInTheDocument()
    expect(
      within(bar).getByRole('button', { name: 'Save 2 updates to HubSpot' }),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="save-bar-room"]')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    // The bar keeps the page's room, so the keyboard's next stop scrolls up above it.
    expect(document.documentElement.style.getPropertyValue('scroll-padding-bottom')).not.toBe('')
  })

  it('says what was saved, with its buttons, in place of the count and the button', () => {
    asLaptop()
    renderWithProviders(
      <SaveBar
        title="Status updates"
        ready={2}
        total={4}
        action={action}
        saved={{ line: 'Saved to HubSpot at 4:12 pm', actions: <Button>Undo</Button> }}
      >
        <p>The drafts</p>
      </SaveBar>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Saved to HubSpot at 4:12 pm')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save 2 updates/ })).not.toBeInTheDocument()
    expect(screen.queryByText('2 of 4 ready')).not.toBeInTheDocument()
  })
})

describe('the meeting screen’s frame', () => {
  function Frame() {
    return (
      <MeetingFrame
        title="Strategy meeting · Tue 15 Dec"
        backHref="/strategy-meeting"
        started="Started 9:00 am"
        clock="22:14"
        progress="4 of 18 discussed · 3 actions"
        end={<Button variant="outline">End meeting</Button>}
        agenda={<p>Northwind Logistics, next</p>}
        soFar={<p>Agreed: a test fit by Friday</p>}
      >
        <h2>Northwind Logistics</h2>
      </MeetingFrame>
    )
  }

  it('has three columns from 1280px: the agenda, the project and So far', () => {
    asWidth(1440)
    renderWithProviders(<Frame />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Strategy meeting · Tue 15 Dec',
    )
    expect(
      screen.getByText('The menu is hidden so the list fills a shared screen.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Key projects' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
    expect(document.querySelector('[data-slot="meeting-bar"]')).toHaveClass('glass-bar', 'sticky')
    expect(screen.getByRole('navigation', { name: 'Agenda' })).toHaveTextContent(
      'Northwind Logistics, next',
    )
    expect(screen.getByRole('main')).toHaveTextContent('Northwind Logistics')
    expect(screen.getByRole('complementary', { name: 'So far' })).toHaveTextContent(
      'Agreed: a test fit by Friday',
    )
    expect(screen.queryByRole('button', { name: 'Agenda' })).not.toBeInTheDocument()
    expect(screen.getByText('22:14')).toHaveClass('tabular-nums')
  })

  it('opens the agenda and So far from the top bar under 1280px', async () => {
    asWidth(1024)
    const { user } = renderWithProviders(<Frame />)
    expect(screen.queryByRole('navigation', { name: 'Agenda' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'So far' }))
    const panel = await screen.findByRole('dialog', { name: 'So far' })
    expect(panel).toHaveTextContent('Agreed: a test fit by Friday')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'So far' })).toHaveFocus()
  })

  it('keeps a phone’s bar to one line: the way back and the two panels', async () => {
    asPhone()
    const { user } = renderWithProviders(<Frame />)
    const bar = document.querySelector('[data-slot="meeting-bar"]') as HTMLElement
    expect(within(bar).getByRole('link', { name: 'Key projects' })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Agenda' })).toBeInTheDocument()
    expect(within(bar).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: 'End meeting' })).not.toBeInTheDocument()

    const head = document.querySelector('[data-slot="meeting-head"]') as HTMLElement
    // First in the page's main part, before the project.
    expect(screen.getByRole('main').firstElementChild).toBe(head)
    expect(within(head).getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(within(head).getByRole('button', { name: 'End meeting' })).toBeInTheDocument()
    expect(head).toHaveTextContent('4 of 18 discussed · 3 actions')

    await user.click(within(bar).getByRole('button', { name: 'Agenda' }))
    expect(await screen.findByRole('dialog', { name: 'Agenda' })).toHaveTextContent(
      'Northwind Logistics, next',
    )
  })
})
