/**
 * "Do next" (PLAN-V30 "Decided in chat" 5): the rows behind a dashboard's answer, each with
 * one-click next steps. A row is the company (or the deal or claim), why it is here, a few small
 * facts, and its buttons: "Draft a follow-up", "Call now", "Open a deal", "Set a reminder". A group
 * can have one button for all its rows: "Draft all 4".
 *
 * - **The caller decides what a click does.** Drafts go to the Assistant for a person to check;
 *   nothing is sent on its own, and the list says so under its title.
 * - **A button that only opens a page is a link** (`href`): "Call now" opens call prep, and can
 *   open in a new tab. One that leaves Contour (HubSpot) opens in a new tab, and says so.
 * - **Buttons are quiet** (outline): the screen's one Navy button is the page's to choose, and a
 *   group's button is Navy only when the page says it is the main one (`main`).
 * - **Each button's name ends with its row**, for a screen reader that hears many "Call now"s:
 *   "Call now, Northwind".
 * - **A button can say what it does beyond its name** (`note`), as Meetings' "Draft it" does: a
 *   tooltip for the pointer, and words a screen reader hears after its name. A pre-read's draft
 *   says that AI drafts it, and the rep checks it first.
 * - **The buttons sit beside the words** where the card is 36rem wide or more, and under them
 *   on a phone, so an action keeps one place down the list.
 * - **A group shows its full count** beside its title when only its first rows are listed
 *   (`total`), with one line under it (`note`): "The 25 most urgent of 40." A group that always
 *   holds one row can leave its count out (`count: false`).
 * - **The page may draw a row's why** (`renderWhy`) where another page already says the same
 *   thing its own way: the Overview's big move is said as Today says a move.
 */
import {
  AlarmClockPlus,
  ArrowRight,
  ExternalLink,
  Handshake,
  PenLine,
  Phone,
  type LucideIcon,
} from 'lucide-react'
import { useId, type ReactElement } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import type { DoNextAction, DoNextGroup, DoNextItem, DoNextKind } from './types'
import { DO_NEXT, DO_NEXT_EMPTY, DO_NEXT_HINT } from './words'

const KIND_ICONS: Readonly<Record<DoNextKind, LucideIcon>> = {
  draft: PenLine,
  call: Phone,
  open: ArrowRight,
  deal: Handshake,
  remind: AlarmClockPlus,
}

export interface DoNextListProps {
  groups: readonly DoNextGroup[]
  /** A row's button was clicked. Nothing happens unless the page does it. */
  onAction: (item: DoNextItem, action: DoNextAction) => void
  /** A group's button ("Draft all 4") was clicked. */
  onGroupAction?: (group: DoNextGroup, action: DoNextAction) => void
  /** A row's why as the page draws it. Nothing (null): the row's `why` line, as it is. */
  renderWhy?: (item: DoNextItem) => ReactElement | null
  /** Default "Do next". */
  title?: string
  /** Default: "Drafts go to the Assistant for you to check. Nothing is sent on its own." */
  hint?: string
  /** Default, in the serif voice: "Nothing needs a next step right now." */
  emptyText?: string
  /** The key of the group whose button is the screen's one main (Navy) button, if any. */
  main?: string | null
  headingLevel?: 2 | 3
  className?: string
}

/** Said after a link that opens HubSpot, for a screen reader. */
const NEW_TAB = 'opens in a new tab'

function ActionButton({
  action,
  context,
  main = false,
  onClick,
}: {
  action: DoNextAction
  context: string
  main?: boolean
  onClick: () => void
}) {
  const noteId = useId()
  const Icon = action.kind ? KIND_ICONS[action.kind] : null
  const off = action.disabled === true || action.busy === true
  const note = action.note?.trim() || null
  const words = (
    <>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {action.label}
      <span className="sr-only">
        , {context}
        {action.href && action.external ? `, ${NEW_TAB}` : null}
      </span>
      {action.href && action.external ? <ExternalLink aria-hidden="true" /> : null}
    </>
  )
  const button =
    action.href && !off ? (
      <Button
        asChild
        variant={main ? 'default' : 'outline'}
        size="sm"
        className="touch:h-11"
        aria-describedby={note ? noteId : undefined}
        data-action={action.key}
      >
        {action.external ? (
          <a href={action.href} target="_blank" rel="noopener noreferrer nofollow">
            {words}
          </a>
        ) : (
          <Link to={action.href}>{words}</Link>
        )}
      </Button>
    ) : (
      <Button
        type="button"
        variant={main ? 'default' : 'outline'}
        size="sm"
        className="touch:h-11"
        disabled={off}
        aria-busy={action.busy === true || undefined}
        aria-describedby={note ? noteId : undefined}
        data-action={action.key}
        onClick={onClick}
      >
        {words}
      </Button>
    )
  if (note === null) return button
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{note}</TooltipContent>
      </Tooltip>
      {/* Beside the button, not in it: inside, it would be read as part of its name. */}
      <span id={noteId} className="sr-only">
        {note}
      </span>
    </>
  )
}

function Row({
  item,
  onAction,
  renderWhy,
}: {
  item: DoNextItem
  onAction: DoNextListProps['onAction']
  renderWhy?: DoNextListProps['renderWhy']
}) {
  const facts = item.facts ?? []
  const drawn = renderWhy?.(item) ?? null
  return (
    <li
      data-item={item.key}
      className="flex flex-col gap-3 px-(--card-spacing) py-3 @xl:flex-row @xl:items-center"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-ui font-semibold text-foreground">
          {item.href ? (
            <Link to={item.href} className="rounded-sm hover:underline hover:underline-offset-4">
              {item.name}
            </Link>
          ) : (
            item.name
          )}
        </p>
        {drawn === null ? (
          <p className="text-ui text-pretty text-foreground">{item.why}</p>
        ) : (
          <div className="text-ui">{drawn}</div>
        )}
        {facts.length > 0 ? (
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
            {facts.map((fact, index) => (
              <li key={index}>{fact}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {item.actions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 @xl:shrink-0 @xl:justify-end">
          {item.actions.map((action) => (
            <ActionButton
              key={action.key}
              action={action}
              context={item.name}
              onClick={() => {
                onAction(item, action)
              }}
            />
          ))}
        </div>
      ) : null}
    </li>
  )
}

export function DoNextList({
  groups,
  onAction,
  onGroupAction,
  renderWhy,
  title = DO_NEXT,
  hint = DO_NEXT_HINT,
  emptyText = DO_NEXT_EMPTY,
  main = null,
  headingLevel = 2,
  className,
}: DoNextListProps) {
  const titleId = useId()
  const Heading = `h${headingLevel.toString()}` as 'h2' | 'h3'
  const Sub = `h${(headingLevel + 1).toString()}` as 'h3' | 'h4'
  const shown = groups.filter((group) => group.items.length > 0)
  return (
    <DashCard
      role="region"
      aria-labelledby={titleId}
      data-slot="do-next"
      className={cn('@container gap-0 pb-0', className)}
    >
      <div className="flex flex-col gap-1 px-(--card-spacing) pb-4">
        <Heading id={titleId} className="text-section font-semibold text-foreground">
          {title}
        </Heading>
        <p className="text-caption text-muted-foreground">{hint}</p>
      </div>
      {shown.length === 0 ? (
        <p className="border-t px-(--card-spacing) py-6 font-serif text-ui text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        shown.map((group) => (
          // A plain block under its heading: the list is one landmark, not one for each group.
          <div key={group.key} data-group={group.key} className="border-t">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-muted/40 px-(--card-spacing) py-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <Sub className="text-ui font-semibold text-foreground">
                  {group.title}
                  {group.count === false ? null : (
                    <>
                      <span className="sr-only">,</span>{' '}
                      <span className="font-normal text-muted-foreground tabular-nums">
                        {(group.total ?? group.items.length).toString()}
                      </span>
                    </>
                  )}
                </Sub>
                {group.note ? (
                  <p className="text-caption text-muted-foreground">{group.note}</p>
                ) : null}
              </div>
              {group.bulk && onGroupAction ? (
                <ActionButton
                  action={group.bulk}
                  context={group.title}
                  main={main === group.key}
                  onClick={() => {
                    if (group.bulk) onGroupAction(group, group.bulk)
                  }}
                />
              ) : null}
            </div>
            <ul className="divide-y">
              {group.items.map((item) => (
                <Row key={item.key} item={item} onAction={onAction} renderWhy={renderWhy} />
              ))}
            </ul>
          </div>
        ))
      )}
    </DashCard>
  )
}
