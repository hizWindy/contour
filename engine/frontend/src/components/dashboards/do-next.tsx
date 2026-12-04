/**
 * "Do next" (PLAN-V30 "Decided in chat" 5): the rows behind a dashboard's answer, each with
 * one-click next steps. A row is the company (or the deal or claim), why it is here, a few small
 * facts, and its buttons: "Draft a follow-up", "Call now", "Open a deal", "Set a reminder". A group
 * can have one button for all its rows: "Draft all 4".
 *
 * - **The caller decides what a click does.** Drafts go to the Assistant for a person to check;
 *   nothing is sent on its own, and the list says so under its title.
 * - **Each button is a next step's** (`components/next-step/`, PLAN-V31 T4-2), drawn as the Deals
 *   list draws its own: a link when it only opens a page, quiet (outline), its name ending with its
 *   row ("Call now, Northwind"), and what it does beyond its name in a tooltip (`note`). A group's
 *   button is Navy only when the page says it is the main one (`main`). A pre-read's draft says
 *   that AI drafts it, and the rep checks it first.
 * - **The buttons sit beside the words** where the card is 36rem wide or more, and under them
 *   on a phone, so an action keeps one place down the list.
 * - **A group shows its full count** beside its title when only its first rows are listed
 *   (`total`), with one line under it (`note`): "The 25 most urgent of 40." A group that always
 *   holds one row can leave its count out (`count: false`).
 * - **The page may draw a row's why** (`renderWhy`) where another page already says the same
 *   thing its own way: the Overview's big move is said as Today says a move.
 * - **Words beside the title** (`aside`, PLAN-V31 choice 31) say the open loops: "3 follow-ups
 *   waiting". Quieter than the title; a screen reader hears them after it.
 * - **On one screen** a report shows its top rows instead (`DoNextGlance`, PLAN-V31 choice 28),
 *   and the whole list, grouped as here (`DoNextGroups`), opens in a side panel.
 */
import { useId, type ReactElement } from 'react'
import { Link } from 'react-router'
import { NextStepButton } from '@/components/next-step/button'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import type { DoNextAction, DoNextGroup, DoNextItem } from './types'
import { DO_NEXT, DO_NEXT_EMPTY, DO_NEXT_HINT } from './words'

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
  /** Words beside the title: "3 follow-ups waiting" (PLAN-V31 choice 31). */
  aside?: string | null
  /** Default: "Drafts go to the Assistant for you to check. Nothing is sent on its own." */
  hint?: string
  /** Default, in the serif voice: "Nothing needs a next step right now." */
  emptyText?: string
  /** The key of the group whose button is the screen's one main (Navy) button, if any. */
  main?: string | null
  headingLevel?: 2 | 3
  className?: string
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
            <NextStepButton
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

export interface GroupHeadProps {
  group: DoNextGroup
  onGroupAction?: DoNextListProps['onGroupAction']
  main?: string | null
  /** The heading's level. */
  level: 3 | 4
  /** Shows the group's note ("The 25 most urgent of 40."). Default on. */
  note?: boolean
}

/** A group's heading row: its title and count, its note, and its button for all its rows. */
export function GroupHead({ group, onGroupAction, main, level, note = true }: GroupHeadProps) {
  const Sub = `h${level.toString()}` as 'h3' | 'h4'
  return (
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
        {note && group.note ? (
          <p className="text-caption text-muted-foreground">{group.note}</p>
        ) : null}
      </div>
      {group.bulk && onGroupAction ? (
        <NextStepButton
          action={group.bulk}
          context={group.title}
          main={main === group.key}
          onClick={() => {
            if (group.bulk) onGroupAction(group, group.bulk)
          }}
        />
      ) : null}
    </div>
  )
}

export type DoNextGroupsProps = Pick<
  DoNextListProps,
  'groups' | 'onAction' | 'onGroupAction' | 'renderWhy' | 'emptyText' | 'main'
> & {
  /** The groups' heading level: one under the list's title. */
  level: 3 | 4
}

/**
 * The list's groups, each under its heading, or the empty line in the serif voice: the body of
 * `DoNextList`, and of the side panel that "See all 8" opens on one screen. It sits in a container
 * (`@container`), whose width places the buttons.
 */
export function DoNextGroups({
  groups,
  onAction,
  onGroupAction,
  renderWhy,
  emptyText = DO_NEXT_EMPTY,
  main = null,
  level,
}: DoNextGroupsProps) {
  const shown = groups.filter((group) => group.items.length > 0)
  if (shown.length === 0) {
    return (
      <p className="border-t px-(--card-spacing) py-6 font-serif text-ui text-muted-foreground">
        {emptyText}
      </p>
    )
  }
  return shown.map((group) => (
    // A plain block under its heading: the list is one landmark, not one for each group.
    <div key={group.key} data-group={group.key} className="border-t">
      <GroupHead group={group} onGroupAction={onGroupAction} main={main} level={level} />
      <ul className="divide-y">
        {group.items.map((item) => (
          <Row key={item.key} item={item} onAction={onAction} renderWhy={renderWhy} />
        ))}
      </ul>
    </div>
  ))
}

/**
 * The list's title, and the words beside it ("3 follow-ups waiting"), quieter. The title alone
 * names the card (`id`), so it stays "Do next" as its words change; its heading says both.
 */
export function DoNextTitle({
  title,
  aside,
  id,
}: {
  title: string
  aside?: string | null
  id?: string
}) {
  return (
    <>
      <span id={id}>{title}</span>
      {aside ? (
        <>
          <span className="sr-only">,</span>{' '}
          <span data-slot="do-next-aside" className="text-ui font-normal text-muted-foreground">
            {aside}
          </span>
        </>
      ) : null}
    </>
  )
}

export function DoNextList({
  groups,
  onAction,
  onGroupAction,
  renderWhy,
  title = DO_NEXT,
  aside,
  hint = DO_NEXT_HINT,
  emptyText = DO_NEXT_EMPTY,
  main = null,
  headingLevel = 2,
  className,
}: DoNextListProps) {
  const titleId = useId()
  const Heading = `h${headingLevel.toString()}` as 'h2' | 'h3'
  return (
    <DashCard
      role="region"
      aria-labelledby={titleId}
      data-slot="do-next"
      className={cn('@container gap-0 pb-0', className)}
    >
      <div className="flex flex-col gap-1 px-(--card-spacing) pb-4">
        <Heading className="text-section font-semibold text-foreground">
          <DoNextTitle id={titleId} title={title} aside={aside} />
        </Heading>
        <p className="text-caption text-muted-foreground">{hint}</p>
      </div>
      <DoNextGroups
        groups={groups}
        onAction={onAction}
        onGroupAction={onGroupAction}
        renderWhy={renderWhy}
        emptyText={emptyText}
        main={main}
        level={headingLevel === 2 ? 3 : 4}
      />
    </DashCard>
  )
}
