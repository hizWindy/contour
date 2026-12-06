/**
 * The shell every row of the Assistant's lists shares (PLAN-V22 T2-2): Today's rows, and the
 * Tasks page's (PLAN-V33 T3-4). Its words, then its buttons under them, the active mark (J, K, a
 * click or the focus), and Enter on the row. With the row's buttons: its main button, a link to
 * HubSpot, and a button that shows its key ("Done D").
 *
 * In a file of its own, so the Tasks page takes the shell without Today's other rows (the
 * meetings', the deals' and the research parts they read).
 *
 * - **The buttons go beside the words** only where the row's own card leaves the words room (a
 *   container query: the card around the rows is a `@container`), and never on a phone. One short
 *   button needs a card of 20rem; two or three need 36rem. Every row of a card switches at once,
 *   so an action keeps one place down a list. When rows went side by side at the screen's `sm`
 *   width, Today's deal lines' words got 0px at 1024, 31px at 1280 and 95px at 1440 (the PLAN-V29
 *   M1 browser check).
 * - **The active row** has the selected tint and the Navy edge, as Call logs' cards do. Enter on it
 *   does its main button. The rows are plain rows, never a list box or a menu, so V still opens
 *   the voice bar over them.
 * - **Each button's name ends with its row** (a screen reader hears many such buttons).
 */
import { ExternalLink } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { NEW_TAB, OPEN_IN_HUBSPOT } from './words'

/** A row's main button: a page of the app, another site, or something done here. */
export type RowAct =
  | { label: string; to: string }
  | { label: string; href: string }
  | { label: string; run: () => void; busy?: boolean; shortcut?: string }

export interface ShellProps {
  id: string
  active: boolean
  onActivate: (id: string) => void
  /** Enter on the row: its main button. */
  onEnter: (() => void) | null
  /** The ids of the words that name the row, in order: "10:00 am Vitera Pty Ltd". */
  labelledBy: string
  words: ReactNode
  /** The row's buttons. Null: none, and no room is kept for them. */
  buttons: ReactNode
  /**
   * The row has one short button (Open, Draft the pre-read), so it fits beside the words in a
   * narrower card. Left out: two or three buttons.
   */
  oneButton?: boolean
}

/** What the page gives each row: its id, the active mark, its main button and Enter. */
export interface RowBase {
  id: string
  active: boolean
  onActivate: (id: string) => void
  /** The main button, or none. */
  main: RowAct | null
  /** Enter: the main button. */
  onEnter: (() => void) | null
}

/**
 * When the buttons sit beside the words: from a tablet up (`sm`), once the row's card (Today's
 * part, a `@container`) is 20rem wide for one short button, or 36rem for two or three. Written out
 * whole, so Tailwind finds each class.
 */
const BESIDE = {
  one: {
    row: 'sm:@xs:flex-row sm:@xs:items-center',
    buttons: 'sm:@xs:shrink-0 sm:@xs:justify-end',
  },
  several: {
    row: 'sm:@xl:flex-row sm:@xl:items-center',
    buttons: 'sm:@xl:shrink-0 sm:@xl:justify-end',
  },
} as const

/** One row: its words, its buttons, the active mark, and Enter. */
export function RowShell({
  id,
  active,
  onActivate,
  onEnter,
  labelledBy,
  words,
  buttons,
  oneButton = false,
}: ShellProps) {
  const beside = BESIDE[oneButton ? 'one' : 'several']
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    // Enter on the row itself, not on one of its buttons (which keep their own Enter).
    if (event.key !== 'Enter' || event.target !== event.currentTarget || !onEnter) return
    event.preventDefault()
    onEnter()
  }
  return (
    <article
      data-row={id}
      tabIndex={-1}
      aria-labelledby={labelledBy}
      aria-current={active || undefined}
      onFocusCapture={() => {
        onActivate(id)
      }}
      onPointerDown={() => {
        onActivate(id)
      }}
      onKeyDown={onKeyDown}
      className={cn(
        'flex flex-col gap-3 px-4 py-3 text-ui focus-visible:-outline-offset-2 sm:px-6',
        beside.row,
        active && 'bg-selected shadow-[inset_3px_0_0_var(--primary)]',
      )}
    >
      <div className="min-w-0 flex-1">{words}</div>
      {/* A row with no button (a teammate's task, read-only) keeps no room under its words. */}
      {buttons ? (
        <div className={cn('flex flex-wrap items-center gap-2', beside.buttons)}>{buttons}</div>
      ) : null}
    </article>
  )
}

/** A row's main button, with what a screen reader hears after its word. */
export function ActButton({ act, context }: { act: RowAct; context: string }) {
  const heard = <span className="sr-only">{context}</span>
  if ('to' in act) {
    return (
      <Button asChild variant="outline" size="sm" className="touch:h-11">
        <Link to={act.to}>
          {act.label}
          {heard}
        </Link>
      </Button>
    )
  }
  if ('href' in act) return <HubSpotLink href={act.href} context={context} label={act.label} />
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      disabled={act.busy}
      aria-keyshortcuts={act.shortcut}
      onClick={act.run}
    >
      {act.label}
      {heard}
      {act.shortcut ? (
        <Kbd aria-hidden="true" className="touch:hidden">
          {act.shortcut}
        </Kbd>
      ) : null}
    </Button>
  )
}

/**
 * A link to HubSpot: another site, so the arrow out of the box, and a new tab. Hidden for someone
 * with no HubSpot user, who has no HubSpot login (PLAN-V23 T3-4).
 */
export function HubSpotLink({
  href,
  context,
  label = OPEN_IN_HUBSPOT,
}: {
  href: string | null
  context: string
  label?: string
}) {
  const opens = useOpensHubSpot()
  const safe = safeHref(href)
  if (!safe || !opens) return null
  return (
    <Button asChild variant="ghost" size="sm" className="touch:h-11">
      <a href={safe} target="_blank" rel="noopener noreferrer nofollow">
        <ExternalLink aria-hidden="true" />
        {label}
        <span className="sr-only">
          {context} {NEW_TAB}
        </span>
      </a>
    </Button>
  )
}

/** A button with its key, shown on a laptop: "Done D". */
export function KeyButton({
  label,
  shortcut,
  context,
  onPress,
}: {
  label: string
  shortcut: string
  context: string
  onPress: () => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      aria-keyshortcuts={shortcut}
      onClick={onPress}
    >
      {label}
      <span className="sr-only">{context}</span>
      <Kbd aria-hidden="true" className="touch:hidden">
        {shortcut}
      </Kbd>
    </Button>
  )
}
