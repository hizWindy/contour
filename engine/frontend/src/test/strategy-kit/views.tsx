/**
 * What the kit's page shows (see `main.tsx`): each part of the Strategy meeting's kit with
 * made-up projects, the long names and the empty facts among them, so the browser check sees
 * every shape at every width. Tailwind doesn't read this folder: the classes here are ones the app
 * already uses, and the stand-in frame's own look is in `index.html`.
 */
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  ICONS,
  MARK_ICONS,
  MeetingFrame,
  ProjectList,
  ProjectRow,
  ProjectSection,
  QuickTile,
  SaveBar,
  TileRow,
  type ProjectGroup,
  type ProjectRowData,
  type SectionTone,
} from '@/apps/strategy-meeting/kit'
import { Money } from '@/components/money'
import { Button } from '@/components/ui/button'

const TODAY = '2026-12-17'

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
  status:
    'The board meets on 18 Dec to pick between two buildings. Jo has the CFO’s numbers and a test fit for both.',
  updated: '2026-12-10',
  draftHref: '?view=status',
  rep: 'Jo Sample',
  next: {
    text: 'Call the CFO after the board meets',
    due: '2026-12-05',
    owner: 'Jo Sample',
    late: true,
  },
}

/** The longest words the list may get: they wrap, and nothing is cut off. */
const HARBOURSIDE: ProjectRowData = {
  id: 'deal-2',
  company: 'Harbourside Example Engineering and Infrastructure Services',
  project: 'Refit of levels 12 to 15, with a new client floor and a training suite',
  place: 'North Sydney',
  marks: [
    { kind: 'changed', words: 'Value +A$400k' },
    { kind: 'news', words: 'In the news' },
  ],
  value: '12300000',
  strategyBy: '2026-11-28',
  contractBy: '2027-06-30',
  dateMark: { kind: 'passed', words: 'Date passed', about: 'strategy' },
  rating: 5,
  status:
    'Their lease ends in June 2028 and the property team wants a decision by March. Two other fit-out firms are in, and they asked us for a workplace strategy first, then a cost plan.',
  updated: '2026-12-01',
  draftHref: null,
  rep: 'Alexandria Montgomery-Sample',
  next: {
    text: 'Send the workplace strategy proposal with three options and the timeline',
    due: '2026-12-18',
    owner: 'Alexandria Montgomery-Sample',
    late: false,
  },
}

/** Every fact missing: the words say so. */
const EXAMPLE_HEALTH: ProjectRowData = {
  id: 'deal-3',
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

const SAMPLE_PARTNERS: ProjectRowData = {
  id: 'deal-4',
  company: 'Sample Partners',
  project: 'Sublease of level 3',
  place: 'Perth',
  marks: [],
  value: '850000',
  strategyBy: null,
  contractBy: '2027-02-26',
  dateMark: null,
  rating: 2,
  status: 'Waiting on the landlord’s offer.',
  updated: '2026-12-15',
  draftHref: null,
  rep: 'Sam Sample',
  next: { text: 'Ask the agent for the offer', due: null, owner: 'Sam Sample', late: false },
}

function moved(row: ProjectRowData, id: string, company: string): ProjectRowData {
  return { ...row, id, company, marks: [], dateMark: null, draftHref: null }
}

interface KitSection {
  tone: SectionTone
  title: string
  total: string
  rows: ProjectRowData[]
  startOpen: boolean
}

const BD: KitSection[] = [
  {
    tone: 'now',
    title: 'To handover/strategy this quarter',
    total: '17350000',
    rows: [NORTHWIND, HARBOURSIDE, EXAMPLE_HEALTH, SAMPLE_PARTNERS],
    startOpen: true,
  },
  {
    tone: 'next',
    title: 'To handover/strategy next quarter',
    total: '5050000',
    rows: [
      moved(NORTHWIND, 'deal-5', 'Contoso Freight'),
      moved(SAMPLE_PARTNERS, 'deal-6', 'Fabrikam Legal'),
    ],
    startOpen: true,
  },
  {
    tone: 'focus',
    title: 'Focus follow-up projects',
    total: '12300000',
    rows: [moved(HARBOURSIDE, 'deal-7', 'Tailspin Example Toys')],
    startOpen: false,
  },
]

const CR: KitSection[] = [
  {
    tone: 'now',
    title: 'To contract this quarter',
    total: '5050000',
    rows: [moved(NORTHWIND, 'deal-8', 'Woodgrove Sample Bank'), SAMPLE_PARTNERS],
    startOpen: true,
  },
]

function Section({
  section,
  group,
  opened,
  onOpen,
}: {
  section: KitSection
  group: ProjectGroup
  opened: string | null
  onOpen: (id: string) => void
}) {
  const [open, setOpen] = useState(section.startOpen)
  return (
    <ProjectSection
      tone={section.tone}
      title={section.title}
      count={section.rows.length}
      total={section.total}
      open={open}
      onOpenChange={setOpen}
      heading="h3"
    >
      <ProjectList group={group} label={section.title}>
        {section.rows.map((row) => (
          <ProjectRow
            key={row.id}
            row={row}
            group={group}
            today={TODAY}
            active={opened === row.id}
            onOpen={onOpen}
          />
        ))}
      </ProjectList>
    </ProjectSection>
  )
}

/** A stand-in for the app's frame: the side menu, the top bar and the page's box. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="kit-frame">
      <div className="kit-menu" aria-hidden="true" />
      <div className="kit-column">
        <div className="kit-top text-ui text-muted-foreground">Contour HQ</div>
        <main className="kit-page">{children}</main>
      </div>
    </div>
  )
}

function ProjectsView() {
  const [opened, setOpened] = useState<string | null>('deal-1')
  return (
    <Frame>
      <div>
        <h1 className="text-title font-semibold">Key projects</h1>
        <p className="text-ui text-muted-foreground" data-slot="kit-opened" data-opened={opened}>
          Strategy meeting · Tue 15 Dec, 9:00 am
        </p>
      </div>
      <TileRow>
        <QuickTile
          name="now"
          now
          title="Now"
          figure="2 of 4 ready"
          line="Your status updates are due Mon 14 Dec, 5:00 pm."
          action={<Button size="sm">Update now</Button>}
        />
        <QuickTile
          name="quarter"
          title="This quarter"
          icon={ICONS.realisticTotal}
          figure={<Money value="17350000" currency="AUD" compact decimals={0} />}
          line="4 projects. Likely A$9.8M."
        />
        <QuickTile
          name="changed"
          title="Changed since 9 Dec"
          icon={ICONS.changed}
          figure="6 projects"
          line="2 new, 2 values up and 2 dates moved."
          action={
            <Button size="sm" variant="outline">
              Show only these
            </Button>
          }
        />
      </TileRow>
      <section className="kit-group" aria-label="Business development">
        <h2 className="text-section font-semibold">Business development</h2>
        {BD.map((section) => (
          <Section
            key={section.title}
            section={section}
            group="bd"
            opened={opened}
            onOpen={setOpened}
          />
        ))}
      </section>
      <section className="kit-group" aria-label="Client relations">
        <h2 className="text-section font-semibold">Client relations</h2>
        {CR.map((section) => (
          <Section
            key={section.title}
            section={section}
            group="cr"
            opened={opened}
            onOpen={setOpened}
          />
        ))}
      </section>
      <section className="kit-group" aria-label="Actions">
        <h2 className="text-section font-semibold">Actions</h2>
        <TileRow>
          <QuickTile
            name="late"
            title="Late"
            icon={MARK_ICONS.datePassed}
            figure="2"
            line="A newer action replaces both."
            action={
              <Button size="sm" variant="outline">
                Close both
              </Button>
            }
          />
          <QuickTile name="week" title="Due this week" icon={ICONS.actions} figure="5" />
          <QuickTile
            name="looks-done"
            title="Looks done"
            icon={ICONS.talkFirst}
            figure="2"
            line="Your call note says the letter was sent."
          />
          <QuickTile
            name="on-time"
            title="Done on time"
            icon={ICONS.realisticTotal}
            figure="26 of 32"
            line="5 of 7 from the last meeting."
          />
        </TileRow>
      </section>
    </Frame>
  )
}

/** Enough drafts that every width scrolls under the bar. */
const DRAFTS = [
  NORTHWIND,
  HARBOURSIDE,
  SAMPLE_PARTNERS,
  ...[
    'Contoso Freight',
    'Fabrikam Legal',
    'Tailspin Example Toys',
    'Woodgrove Sample Bank',
    'Adventure Works Cycles',
    'Litware Sample Labs',
    'Proseware Example',
    'Lucerne Publishing',
    'Fourth Coffee',
  ].map((company, index) => moved(NORTHWIND, `draft-${String(index)}`, company)),
]

function StatusView({ saved }: { saved: boolean }) {
  return (
    <Frame>
      <SaveBar
        title="Status updates"
        line="For the strategy meeting on Tue 15 Dec, 9:00 am. Check each draft, then save."
        ready={5}
        total={12}
        action={<Button>Save 5 updates to HubSpot</Button>}
        saved={
          saved
            ? {
                line: 'Saved to HubSpot at 4:12 pm',
                actions: (
                  <>
                    <Button variant="outline">
                      <ICONS.undo aria-hidden="true" />
                      Undo
                    </Button>
                    <Button variant="outline">See key projects</Button>
                  </>
                ),
              }
            : null
        }
      >
        <div className="kit-two" data-slot="kit-drafts">
          {DRAFTS.map((row) => (
            <article key={row.id} className="kit-card" aria-label={row.company}>
              <h2 className="text-body font-semibold">{row.company}</h2>
              <p className="text-caption text-muted-foreground">In HubSpot now · 1 Dec</p>
              <p className="text-body">{row.status ?? 'No update yet'}</p>
              <p className="text-ui">
                <span className="font-semibold">Next action:</span> {row.next?.text ?? 'None'}
              </p>
            </article>
          ))}
        </div>
      </SaveBar>
    </Frame>
  )
}

const AGENDA = [
  NORTHWIND,
  HARBOURSIDE,
  EXAMPLE_HEALTH,
  SAMPLE_PARTNERS,
  ...[
    'Contoso Freight',
    'Fabrikam Legal',
    'Tailspin Example Toys',
    'Woodgrove Sample Bank',
    'Adventure Works Cycles',
    'Litware Sample Labs',
    'Proseware Example',
    'Lucerne Publishing',
    'Margie’s Travel',
    'Blue Yonder Airlines',
    'Coho Winery',
    'Alpine Ski House',
    'Wide World Importers',
    'Fourth Coffee',
  ].map((company, index) => moved(SAMPLE_PARTNERS, `agenda-${String(index)}`, company)),
]

function MeetingView() {
  return (
    <MeetingFrame
      title="Strategy meeting · Tue 15 Dec"
      backHref="?view=projects"
      started="Started 9:00 am"
      clock="22:14"
      progress="4 of 18 discussed · 3 actions"
      end={<Button variant="outline">End meeting</Button>}
      agenda={
        <ol className="kit-list text-ui">
          {AGENDA.map((row, index) => (
            <li key={row.id}>
              {String(index + 1)}. {row.company}
            </li>
          ))}
        </ol>
      }
      soFar={
        <ul className="kit-list text-ui">
          <li>Northwind Logistics: agreed, a test fit by Friday (Jo).</li>
          <li>Example Health: no update, ask the rep.</li>
          <li>Sample Partners: value down to A$850k.</li>
        </ul>
      }
    >
      <p className="text-caption text-muted-foreground">
        5 of 18 · To handover/strategy this quarter
      </p>
      <h2 className="text-display font-semibold break-words" data-slot="kit-project-name">
        {HARBOURSIDE.company}
      </h2>
      <p className="text-display font-semibold">
        <Money value={HARBOURSIDE.value} currency="AUD" compact decimals={0} />
      </p>
      <div className="kit-two">
        <section className="kit-card" aria-label="Status">
          <h3 className="text-body font-semibold">Status</h3>
          <p className="text-body">{HARBOURSIDE.status}</p>
        </section>
        <section className="kit-card" aria-label="Win plan">
          <h3 className="text-body font-semibold">Win plan</h3>
          <p className="text-body">
            Lead with the workplace strategy, then the cost plan. Bring the North Sydney case study.
          </p>
        </section>
      </div>
    </MeetingFrame>
  )
}

export function KitPage() {
  const [params] = useSearchParams()
  const view = params.get('view') ?? 'projects'
  if (view === 'meeting') return <MeetingView />
  if (view === 'status' || view === 'saved') return <StatusView saved={view === 'saved'} />
  return <ProjectsView />
}
