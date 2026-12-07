/**
 * Home (the "bento" Home, 11 Nov, from Al-khair's draft in inspirations/; "my day" since PLAN-V31
 * T3-2, choice 25): the greeting, what needs you today and the quick actions, then the projects as
 * a grid of cards, then the projects still to be developed. Reporting, "how are we doing", has its
 * own tab: Home is the day's work.
 *
 * - **The greeting** says good morning to the person by first name, with the date over it, and one
 *   sentence from each project under it (the Lead Finder says what its last run did).
 * - **Needs you today:** the top 3 of the Assistant's Today, with "See all in Today"
 *   (`AppModule.homeToday`), two columns wide on a laptop. Beside it, **the quick actions** each
 *   project brings (`AppModule.homeActions`): "Start a run" and "Find a company", only the ones
 *   this person may use. With no Today, the quick actions take the whole row.
 * - **Needs you today without Today** (PLAN-V35 T1-4): someone who can't open Today (no Call logs
 *   or Meetings tick) still gets what their projects add to it, like Finance's claims to approve
 *   (`AppModule.homeTodayOpen`). It comes late, after the other cards, only when there is an item:
 *   with none, Home is as it was, and its coming moves no card (TBC at the look: its place).
 * - **The order** is Home's own (`HOME_ORDER` in src/modules.ts), not the menu's: the Lead Finder,
 *   Companies, Reporting, then the rest.
 * - **The cards** come from the projects. A project with its own Home cards (`homeCards`) shows
 *   them; its main card is two columns wide on a laptop, with the narrow cards stacked beside it. A
 *   project without its own cards gets the plain card: its name, what it does, where it stands and
 *   its pages as rows. "Runs and cost" is shared, like the Admin tab it opens, and comes after
 *   them. A card that waits for a switch, like the Assistant's, comes last, so its coming moves no
 *   other card (`HomeCard.late`).
 * - **To be developed:** a card for each project with a place in the queue ("Next", "Third"), and
 *   one "Later" card listing the rest.
 *
 * The cards fade and rise once, one after another (Reveal), what needs you today first. With
 * reduced motion they are simply there. The contour lines behind the greeting are decoration only,
 * hidden on a phone.
 *
 * **On a phone** (under 640px, PLAN-V33 T5-2) the greeting stays, and the rest is the phone Home
 * (`phone-home.tsx`): Needs you today as a big number, three quick actions, "Your work" and Runs
 * and cost. "To be developed" is in the Menu at the bottom. From 640px up, Home is as above.
 */
import { ChevronRight } from 'lucide-react'
import { m } from 'motion/react'
import { Suspense, useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks'
import { platformAdminAsker, useIsPlatformAdmin, usePlatformAdminName } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { Reveal, springs, useStill } from '@/components/motion'
import { Card } from '@/components/ui/card'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { HOME_ORDER, PLANNED } from '@/modules'
import { canSeeAction, openTodayFor } from './home-data'
import { RunsCostCard } from './home-cost'
import { firstName, greetingWord, longDate, QUICK_ACTIONS } from './home-words'
import { PhoneHome } from './phone-home'
import { useVisiblePages, visibleModules } from './visible-modules'
import type { AppModule, HomeAction, HomeCard, NavItem, PlannedModule } from './nav'
import { TONE_CLASSES } from './tone'

/**
 * One page of a project, on its plain card. The link's name is the page's name; the line under it
 * is read as its description, so a screen reader hears "Runs, link, every run, newest first".
 */
function PageRow({ item }: { item: NavItem }) {
  const Icon = item.icon
  const purposeId = useId()
  return (
    <li>
      <Link
        to={item.to}
        aria-describedby={item.purpose ? purposeId : undefined}
        className="flex min-h-12 items-center gap-3 px-6 py-2.5 transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2 touch:min-h-14"
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-foreground">{item.label}</span>
          {item.purpose ? (
            <span id={purposeId} aria-hidden="true" className="text-caption text-muted-foreground">
              {item.purpose}
            </span>
          ) : null}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}

/** The plain card, for a project that brings no Home cards of its own. */
function PlainCard({ app }: { app: AppModule }) {
  const Icon = app.icon
  const Summary = app.summary
  const pages = useVisiblePages(app.pages, app.app)
  const titleId = `home-${app.id}`
  return (
    <Card role="region" aria-labelledby={titleId} className="h-full gap-0 py-0">
      <div className="flex items-start gap-3 px-6 pt-6 pb-5">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg',
            app.tone ? TONE_CLASSES[app.tone].tile : 'bg-secondary text-muted-foreground',
          )}
        >
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={titleId} className="text-section font-semibold text-foreground">
            {app.name}
          </h2>
          <p className="max-w-prose text-ui text-muted-foreground">{app.description}</p>
        </div>
      </div>
      {Summary ? (
        // Its status line (PLAN-V33 T5-1), with its own room while it loads: no box with no line.
        <div className="border-t px-6 py-4 empty:hidden">
          <Summary />
        </div>
      ) : null}
      <ul className="divide-y border-t">
        {pages.map((item) => (
          <PageRow key={item.to} item={item} />
        ))}
      </ul>
    </Card>
  )
}

/** Contour lines, like a map's: decoration behind the greeting, drawn once and then still. */
function ContourLines() {
  const still = useStill()
  const rings = [0, 1, 2, 3, 4, 5, 6, 7]
  return (
    <m.svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 480 220"
      className="pointer-events-none absolute -top-10 right-0 hidden h-56 w-auto text-border md:block"
      initial={still ? false : { opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ ...springs.smooth, delay: 0.1 }}
      style={{ transformOrigin: '75% 60%' }}
    >
      {rings.map((ring) => (
        <ellipse
          key={ring}
          cx={340 - ring * 6}
          cy={150 - ring * 3}
          rx={26 + ring * 30}
          ry={14 + ring * 19}
          transform={`rotate(${String(-8 + ring * 1.5)} ${String(340 - ring * 6)} ${String(150 - ring * 3)})`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.25}
        />
      ))}
    </m.svg>
  )
}

/** The date, the greeting and one sentence from each project. */
function Greeting({ modules }: { modules: readonly AppModule[] }) {
  const me = useMe().data
  const now = new Date()
  const name = me?.state === 'signed_in' ? firstName(me.user.name) : ''
  const firstSignIn = me?.state === 'signed_in' && me.firstSignIn === true
  const lines = modules.flatMap((app) => (app.homeLine ? [{ id: app.id, Line: app.homeLine }] : []))
  return (
    <header
      data-slot="page-header"
      className="glass-band relative -mx-3 flex flex-col gap-2 overflow-hidden rounded-lg px-3 py-3"
    >
      <ContourLines />
      <p className="relative text-ui text-muted-foreground">{longDate(now)}</p>
      <h1 className="relative text-display font-semibold text-foreground">
        {greetingWord(now.getHours())}
        {name ? `, ${name}` : ''}
      </h1>
      {lines.length > 0 ? (
        <p className="relative max-w-2xl text-body text-muted-foreground">
          {lines.map(({ id, Line }, index) => (
            <span key={id}>
              {index > 0 ? ' ' : null}
              <Line />
            </span>
          ))}
        </p>
      ) : null}
      {firstSignIn ? (
        <p className="relative max-w-2xl text-caption text-muted-foreground">
          You signed in with a starting password. Change it from your account menu whenever you
          like.
        </p>
      ) : null}
    </header>
  )
}

interface Placed {
  key: string
  wide: boolean
  late: boolean
  /**
   * True for a late card that starts a row of its own on a laptop (the first column of the next
   * free row). A late card that joined a row made that row as tall as itself, and the cards
   * beside it grew with it: with up to 10 items, "Needs you today" without Today is the tallest.
   */
  newRow?: boolean
  node: ReactNode
}

/**
 * Every card in order: the wide cards (the Lead Finder's), then each project's own narrow cards (or
 * its plain card) in Home's order (`HOME_ORDER`), then Runs and cost, then the cards that come late
 * (`HomeCard.late`), so their coming moves none of the others. The wide card leads whatever the
 * order, so the narrow cards stack beside it: Companies', then Reporting's (PLAN-V31 choice 25).
 * Last of all, "Needs you today" for someone who can't open Today (`open`, PLAN-V35 T1-4), on a
 * row of its own (`newRow`), so no card beside it grows when it comes.
 */
function placeCards(
  modules: readonly AppModule[],
  showRunsCost: boolean,
  open: readonly AppModule[] = [],
): Placed[] {
  const placed: Placed[] = modules.flatMap((app) =>
    app.homeCards && app.homeCards.length > 0
      ? app.homeCards.map(({ id, component: Component, wide, late }: HomeCard) => ({
          key: id,
          wide: wide === true,
          late: late === true,
          node: <Component />,
        }))
      : [{ key: app.id, wide: false, late: false, node: <PlainCard app={app} /> }],
  )
  const steady = [
    ...placed.filter((card) => !card.late && card.wide),
    ...placed.filter((card) => !card.late && !card.wide),
  ]
  const late = [
    ...placed.filter((card) => card.late),
    // "Needs you today" for someone who can't open Today (PLAN-V35 T1-4): nothing until it has an
    // item, so it comes last, like the other late cards.
    ...open.flatMap(({ id, homeTodayOpen: Open }) =>
      Open
        ? [{ key: `today-open-${id}`, wide: false, late: true, newRow: true, node: <Open /> }]
        : [],
    ),
  ]
  return modules.length > 0 && showRunsCost
    ? [...steady, { key: 'runs-cost', wide: false, late: false, node: <RunsCostCard /> }, ...late]
    : [...steady, ...late]
}

/** The quick actions, under one title: a column beside what needs you, or a row on their own. */
function QuickActions({ actions }: { actions: readonly HomeAction[] }) {
  return (
    <Card role="region" aria-labelledby="home-actions" className="@container h-full gap-4">
      <h2 id="home-actions" className="px-6 text-section font-semibold text-foreground">
        {QUICK_ACTIONS}
      </h2>
      <ul className="flex flex-col items-start gap-4 px-6 @xl:flex-row @xl:flex-wrap @xl:items-end">
        {actions.map(({ id, component: Action }) => (
          <li key={id} className="flex w-full min-w-0 @xl:w-auto">
            <Action />
          </li>
        ))}
      </ul>
    </Card>
  )
}

/**
 * The day, before the cards (PLAN-V31 choice 25): what needs you today, two columns wide on a
 * laptop, and the quick actions beside it. Either takes the whole row without the other.
 */
function MyDay({ modules }: { modules: readonly AppModule[] }) {
  const me = useMe().data
  const today = modules.flatMap((app) =>
    app.homeToday ? [{ id: app.id, Today: app.homeToday }] : [],
  )
  const actions = modules.flatMap((app) =>
    (app.homeActions ?? []).filter((action) => canSeeAction(me, action)),
  )
  if (today.length === 0 && actions.length === 0) return null
  return (
    <div className="glass-cards grid grid-cols-1 gap-6 lg:grid-cols-3">
      {today.map(({ id, Today }, index) => (
        <Reveal
          key={id}
          index={index}
          className={cn('min-w-0', actions.length > 0 ? 'lg:col-span-2' : 'lg:col-span-3')}
        >
          <Today />
        </Reveal>
      ))}
      {actions.length > 0 ? (
        <Reveal
          index={today.length}
          className={cn('min-w-0', today.length === 0 && 'lg:col-span-3')}
        >
          <QuickActions actions={actions} />
        </Reveal>
      ) : null}
    </div>
  )
}

/** The day's parts before the cards (what needs you, the quick actions): the cards fade after. */
const DAY_PARTS = 2

function Cards({ modules, first }: { modules: readonly AppModule[]; first: number }) {
  const showRunsCost = useIsPlatformAdmin()
  const open = openTodayFor(useMe().data)
  const placed = placeCards(modules, showRunsCost, open)
  // A wide card is two rows tall only when two narrow cards, always there, can stand beside it.
  const tall = placed.filter((card) => !card.wide && !card.late).length >= 2
  return (
    <div className="glass-cards grid grid-cols-1 gap-6 lg:grid-flow-dense lg:grid-cols-3">
      {placed.map((card, index) =>
        card.late ? (
          // It brings its own fade when it comes, and takes no place while it draws nothing. Its
          // code may load late: nothing shows till then, and the rest of Home never waits for it.
          // Every card before it fills the first column of a row first, so the first column of
          // the next free row is always a row of its own (`newRow`).
          <div
            key={card.key}
            data-new-row={card.newRow ? '' : undefined}
            className={cn('min-w-0 empty:hidden', card.newRow && 'lg:col-start-1')}
          >
            <Suspense fallback={null}>{card.node}</Suspense>
          </div>
        ) : (
          <Reveal
            key={card.key}
            index={first + index}
            className={cn(
              'min-w-0',
              card.wide && 'lg:col-span-2',
              card.wide && tall && 'lg:row-span-2',
            )}
          >
            {card.node}
          </Reveal>
        ),
      )}
    </div>
  )
}

/** A project in the queue, with its own card. */
function QueuedCard({ project }: { project: PlannedModule }) {
  const Icon = project.icon
  return (
    <div className="flex h-full flex-col gap-3 rounded-lg bg-secondary p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0">
          <Link
            to={project.to}
            className="flex items-center gap-2 rounded-sm text-section font-semibold text-foreground underline-offset-4 hover:underline"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <span className="truncate">{project.name}</span>
          </Link>
        </h3>
        {project.when ? (
          <span className="shrink-0 text-caption text-muted-foreground">{project.when}</span>
        ) : null}
      </div>
      <p className="flex-1 text-ui text-foreground">{project.short ?? project.description}</p>
      <p className="text-caption text-muted-foreground">{project.needs ?? project.status}</p>
    </div>
  )
}

/** The projects with no place in the queue yet, as rows. */
function LaterCard({ projects }: { projects: readonly PlannedModule[] }) {
  return (
    <div className="flex h-full flex-col gap-2 rounded-lg bg-secondary p-5">
      <h3 className="text-caption text-muted-foreground">Later</h3>
      <ul className="-mx-2 flex flex-col">
        {projects.map(({ id, name, icon: Icon, to }) => (
          <li key={id}>
            <Link
              to={to}
              className="flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-ui font-semibold text-foreground transition-colors duration-150 hover:bg-muted touch:min-h-12"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{name}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Planned() {
  if (PLANNED.length === 0) return null
  const queued = PLANNED.filter((project) => project.when)
  const later = PLANNED.filter((project) => !project.when)
  return (
    <section aria-labelledby="home-planned" className="flex flex-col gap-4">
      <h2 id="home-planned" className="text-ui font-semibold text-muted-foreground">
        To be developed
      </h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {queued.map((project) => (
          <li key={project.id}>
            <QueuedCard project={project} />
          </li>
        ))}
        {later.length > 0 ? (
          <li>
            <LaterCard projects={later} />
          </li>
        ) : null}
      </ul>
    </section>
  )
}

export default function HomePage() {
  // Home's own order of the projects (PLAN-V31 choice 25), only those this person may use.
  const modules = visibleModules(useMe().data, HOME_ORDER)
  const platformAdminName = usePlatformAdminName()
  const phone = useMediaQuery(PHONE)
  return (
    <>
      <Greeting modules={modules} />
      {modules.length === 0 ? (
        <EmptyState
          title="No projects are open to you yet."
          description={`Ask ${platformAdminAsker(platformAdminName)} to turn one on for you.`}
        />
      ) : phone ? (
        // The phone Home's cards wear the same faint glass as a laptop's.
        <div className="glass-cards flex flex-col gap-6">
          <PhoneHome modules={modules} />
        </div>
      ) : (
        <>
          <MyDay modules={modules} />
          <Cards modules={modules} first={DAY_PARTS} />
        </>
      )}
      {/* On a phone, "To be developed" is in the Menu at the bottom (PLAN-V33 choice 31). */}
      {phone ? null : <Planned />}
    </>
  )
}
