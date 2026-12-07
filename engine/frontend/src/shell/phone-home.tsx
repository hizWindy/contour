/**
 * Home on a phone (PLAN-V33 T5-2, choices 30 to 32 and 34): under 640px, after the date and the
 * greeting (`home.tsx`), in GoTyme's layout with Contour's shapes. Top to bottom:
 *
 * - **Needs you today:** the Assistant's big number of things, the line that names them, and the
 *   sheet with the top 3 that it opens (`AppModule.phoneToday`).
 * - **The quick actions** in a row (three, or four with Finance's New claim): 64px squares with Contour's 10px corners (not circles: no
 *   pills, TBC A4), each with its name under it. Speak is Navy, the screen's one Navy button; the
 *   others are Stone, with a thin border. Speak opens the voice bar, Find a company a sheet with
 *   Companies' search, and Start a run the Lead Finder's Start. Each shows only to someone it is
 *   open to, in `PHONE_ORDER`; Log a call takes Start a run's place when that one is hidden (A3,
 *   `home-data.ts`), only while call notes are on (T5-5), and its place is kept while that loads.
 * - **Your work:** one row for each project the person can see, in the side menu's order: its
 *   icon, its name, its status line (`AppModule.summary`) and an arrow. Each row is at least 72px
 *   tall and opens the project. A status line that can't load leaves the name and the arrow.
 * - **Runs and cost,** for the Platform admin, as on a laptop. "To be developed" is in the Menu at
 *   the bottom of the page.
 * - **Needs you today without Today** (PLAN-V35 T1-4): someone who can't open Today gets the same
 *   big number and sheet from what their projects add to it (`AppModule.phoneTodayOpen`), last,
 *   only when there is an item (TBC at the look: its place).
 *
 * The top row (the account menu, "Contour" and search) is the top bar's (`top-bar.tsx`). The parts
 * fade and rise once, one after another, as a laptop's cards do; with reduced motion they are
 * simply there. Everything you tap is at least 44px.
 */
import { ChevronRight } from 'lucide-react'
import { Suspense, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks'
import { useIsPlatformAdmin } from '@/auth/can'
import { BottomSheet } from '@/components/bottom-sheet'
import { Reveal } from '@/components/motion'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { PHONE_ORDER } from '@/modules'
import { openTodayFor, phoneActionsFor, workRows, type WorkRow } from './home-data'
import { RunsCostCard } from './home-cost'
import { QUICK_ACTIONS, YOUR_WORK } from './home-words'
import { useMenuList } from './menu-list'
import type { AppModule, PhoneAction, PhoneSheet } from './nav'
import { TONE_CLASSES } from './tone'

/** A quick action's whole tap area: its square and its name, with the press of a button. */
const ACTION = 'group press flex w-full min-w-0 flex-col items-center gap-2 rounded-lg py-1'

/** The square: Navy for the screen's one main action (Speak), Stone for the others. */
function square(primary: boolean): string {
  return cn(
    'flex size-16 items-center justify-center rounded-lg transition-colors duration-150',
    primary
      ? 'bg-primary text-primary-foreground group-hover:bg-primary/90'
      : 'border border-border bg-secondary text-secondary-foreground group-hover:bg-border',
  )
}

/** A quick action's face: its icon in its square, and its name under it, which a screen reader says. */
function Face({ action }: { action: PhoneAction }) {
  const Icon = action.icon
  return (
    <>
      <span
        aria-hidden="true"
        data-slot="action-square"
        className={square(action.primary === true)}
      >
        {/* An icon that loads late keeps its place: the square and the name are there at once. */}
        <Suspense fallback={<span className="size-6" />}>
          <Icon className="size-6" />
        </Suspense>
      </span>
      <span className="text-center text-ui break-words text-foreground">{action.label}</span>
    </>
  )
}

/** A quick action that opens a sheet from the bottom, like Find a company. */
function SheetAction({ action, sheet }: { action: PhoneAction; sheet: PhoneSheet }) {
  const [open, setOpen] = useState(false)
  const focusRef = useRef<HTMLInputElement | null>(null)
  const Body = sheet.component
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={ACTION}
        onClick={() => {
          setOpen(true)
        }}
      >
        <Face action={action} />
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={sheet.title} initialFocus={focusRef}>
        <Suspense fallback={null}>
          <Body focusRef={focusRef} />
        </Suspense>
      </BottomSheet>
    </>
  )
}

function QuickAction({ action }: { action: PhoneAction }) {
  if ('sheet' in action) return <SheetAction action={action} sheet={action.sheet} />
  if ('run' in action) {
    return (
      <button type="button" className={ACTION} onClick={action.run}>
        <Face action={action} />
      </button>
    )
  }
  return (
    <Link to={action.to} className={ACTION}>
      <Face action={action} />
    </Link>
  )
}

/**
 * One quick action in its place. One shown only while a switch is on (`onlyWhile`, like Log a call
 * while call notes are on) keeps its place while the switch is on its way: the same face, unseen
 * and out of reach, so nothing moves when it comes. Off, it isn't there.
 */
function ActionItem({ action }: { action: PhoneAction }) {
  const item = (
    <li className="flex min-w-0">
      <QuickAction action={action} />
    </li>
  )
  const OnlyWhile = action.onlyWhile
  if (!OnlyWhile) return item
  const waiting = (
    <li aria-hidden="true" data-slot="action-waiting" className="invisible flex min-w-0">
      <span className={ACTION}>
        <Face action={action} />
      </span>
    </li>
  )
  return (
    <Suspense fallback={waiting}>
      <OnlyWhile waiting={waiting}>{item}</OnlyWhile>
    </Suspense>
  )
}

/**
 * The quick actions in one row, each in its own place, under a title a screen reader says: three
 * across, or four once a fourth joins them (PLAN-V35 T2-4's New claim, TBC at the look). Four
 * 64px squares fit a 320px phone.
 */
function QuickActions({ actions }: { actions: readonly PhoneAction[] }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="sr-only">
        {QUICK_ACTIONS}
      </h2>
      <ul className={cn('grid gap-2', actions.length > 3 ? 'grid-cols-4' : 'grid-cols-3')}>
        {actions.map((action) => (
          <ActionItem key={action.id} action={action} />
        ))}
      </ul>
    </section>
  )
}

/**
 * A project's row: its name is the link's name, and its status line is read as its description,
 * so a screen reader hears "Deals, link, 2 deals need a next step".
 */
function WorkRowLink({ row }: { row: WorkRow }) {
  const { app, to } = row
  const Icon = app.icon
  const Summary = app.summary
  const nameId = useId()
  const lineId = useId()
  return (
    <li>
      <Link
        to={to}
        aria-labelledby={nameId}
        aria-describedby={Summary ? lineId : undefined}
        className="flex min-h-18 items-center gap-3 px-6 py-3 transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2"
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg',
            app.tone ? TONE_CLASSES[app.tone].tile : 'bg-secondary text-muted-foreground',
          )}
        >
          <Icon className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span id={nameId} className="text-body font-semibold text-foreground">
            {app.name}
          </span>
          {Summary ? (
            <span id={lineId} aria-hidden="true" className="empty:hidden">
              <Summary />
            </span>
          ) : null}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}

/** "Your work": the projects as rows, in the side menu's order. */
function YourWork() {
  const rows = workRows(useMenuList())
  const titleId = useId()
  if (rows.length === 0) return null
  return (
    <Card role="region" aria-labelledby={titleId} className="gap-0 py-0">
      <h2 id={titleId} className="px-6 pt-5 pb-3 text-section font-semibold text-foreground">
        {YOUR_WORK}
      </h2>
      <ul className="divide-y border-t">
        {rows.map((row) => (
          <WorkRowLink key={row.app.id} row={row} />
        ))}
      </ul>
    </Card>
  )
}

/** The phone Home's parts after the greeting, in order, for the projects this person may use. */
export function PhoneHome({ modules }: { modules: readonly AppModule[] }) {
  const me = useMe().data
  const showRunsCost = useIsPlatformAdmin()
  const actions = phoneActionsFor(me, PHONE_ORDER)
  const parts: { key: string; node: ReactNode }[] = [
    ...modules.flatMap(({ id, phoneToday: Today }) =>
      Today ? [{ key: `today-${id}`, node: <Today /> }] : [],
    ),
    ...(actions.length > 0 ? [{ key: 'actions', node: <QuickActions actions={actions} /> }] : []),
    { key: 'your-work', node: <YourWork /> },
    ...(showRunsCost ? [{ key: 'runs-cost', node: <RunsCostCard /> }] : []),
  ]
  // "Needs you today" for someone who can't open Today (PLAN-V35 T1-4): last, and no place taken
  // until it has an item, so its coming moves nothing. It brings its own fade.
  const open = openTodayFor(me).flatMap(({ id, phoneTodayOpen: Open }) =>
    Open ? [{ key: `today-open-${id}`, node: <Open /> }] : [],
  )
  return (
    <>
      {parts.map(({ key, node }, index) => (
        <Reveal key={key} index={index} className="min-w-0">
          {node}
        </Reveal>
      ))}
      {open.map(({ key, node }) => (
        <div key={key} className="min-w-0 empty:hidden">
          <Suspense fallback={null}>{node}</Suspense>
        </div>
      ))}
    </>
  )
}
