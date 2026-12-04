/**
 * Do next at a glance (PLAN-V31 choices 28 and 31, T4-1): on one screen, a report shows the top 3
 * rows of its list, and "See all 8" opens the whole list, grouped, with every button, in a side
 * panel (`DoNextGroups`, as `DoNextList` draws it).
 *
 * - **A row at a glance** is two lines: the name, with the row's most likely button at its right,
 *   then why it is here and its small facts. Words too long for their line end with "..." and
 *   show whole on hover; a screen reader hears them whole. The side panel has every button.
 * - **One group** (a picked step, bar or stage, or a list of one kind) keeps its heading row: its
 *   title and count, and its button for all its rows ("Draft all 3", Navy while it is the page's
 *   main one).
 * - **Words in the heading** (`aside`): "3 follow-ups waiting" (choice 31).
 * - **The side panel opens with the focus on itself,** so Tab goes on to the rows and one Esc
 *   closes it. A click in it closes it too: the click's own flow takes over (a card, a page).
 * - Rows too many for a short screen scroll inside the card, never the page.
 */
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { NextStepButton } from '@/components/next-step/button'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import { DoNextGroups, GroupHead, type DoNextListProps } from './do-next'
import type { DoNextItem } from './types'
import { DO_NEXT, DO_NEXT_EMPTY, DO_NEXT_HINT, seeAllWords } from './words'

export interface DoNextGlanceProps extends Omit<
  DoNextListProps,
  'renderWhy' | 'headingLevel' | 'className'
> {
  /** How many rows show at a glance. Default 3 (choice 31: few choices). */
  rows?: number
  /** Words beside the title: "3 follow-ups waiting". */
  aside?: string | null
  className?: string
}

/** A row at a glance: the name and its most likely button, then why it is here. */
function GlanceRow({
  item,
  onAction,
}: {
  item: DoNextItem
  onAction: DoNextListProps['onAction']
}) {
  const [first] = item.actions
  const facts = item.facts ?? []
  const why = [item.why, ...facts].join(' ')
  return (
    <li data-item={item.key} className="flex items-center gap-3 px-(--card-spacing) py-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate text-ui font-semibold text-foreground" title={item.name}>
          {item.href ? (
            <Link to={item.href} className="rounded-sm hover:underline hover:underline-offset-4">
              {item.name}
            </Link>
          ) : (
            item.name
          )}
        </p>
        <p className="truncate text-ui text-muted-foreground" title={why}>
          {item.why}
          {facts.map((fact, index) => (
            <span key={index} className="ml-3 text-caption">
              <span className="sr-only">,</span>
              {fact}
            </span>
          ))}
        </p>
      </div>
      {first ? (
        <NextStepButton
          action={first}
          context={item.name}
          onClick={() => {
            onAction(item, first)
          }}
        />
      ) : null}
    </li>
  )
}

export function DoNextGlance({
  groups,
  onAction,
  onGroupAction,
  title = DO_NEXT,
  hint = DO_NEXT_HINT,
  emptyText = DO_NEXT_EMPTY,
  main = null,
  rows = 3,
  aside,
  className,
}: DoNextGlanceProps) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const shown = groups.filter((group) => group.items.length > 0)
  const items = shown.flatMap((group) => group.items)
  const top = items.slice(0, rows)
  const head = shown.length === 1 ? shown[0] : null
  const heading = (
    <>
      {title}
      {aside ? (
        <>
          <span className="sr-only">,</span>{' '}
          <span className="text-ui font-normal text-muted-foreground">{aside}</span>
        </>
      ) : null}
    </>
  )
  // A click in the side panel closes it first: its flow takes over.
  const fromPanel: DoNextListProps['onAction'] = (item, action) => {
    setOpen(false)
    onAction(item, action)
  }
  const groupFromPanel: DoNextListProps['onGroupAction'] = onGroupAction
    ? (group, action) => {
        setOpen(false)
        onGroupAction(group, action)
      }
    : undefined
  return (
    <DashCard
      size="sm"
      role="region"
      aria-labelledby={titleId}
      data-slot="do-next"
      data-glance=""
      className={cn('@container min-h-0 gap-0 pb-0', className)}
    >
      <div className="flex items-start justify-between gap-3 px-(--card-spacing) pb-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={titleId} className="text-section font-semibold text-foreground">
            {heading}
          </h2>
          <p className="text-caption text-muted-foreground">{hint}</p>
        </div>
        {items.length > rows ? (
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="-my-1 shrink-0">
                {seeAllWords(items.length)}
              </Button>
            </SheetTrigger>
            <SheetContent
              ref={panel}
              side="right"
              className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
              // The panel itself takes the focus, not its first button, whose tooltip would open
              // and take the first Esc. Tab goes on to the rows, and Esc closes the panel.
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                panel.current?.focus()
              }}
            >
              <SheetHeader className="gap-1 pr-12">
                <SheetTitle>{heading}</SheetTitle>
                <SheetDescription>{hint}</SheetDescription>
              </SheetHeader>
              <div
                data-slot="do-next-all"
                className="flex flex-col pb-4 @container [--card-spacing:--spacing(4)]"
              >
                <DoNextGroups
                  groups={groups}
                  onAction={fromPanel}
                  onGroupAction={groupFromPanel}
                  emptyText={emptyText}
                  main={main}
                  level={3}
                />
              </div>
            </SheetContent>
          </Sheet>
        ) : null}
      </div>
      {head ? (
        <div className="border-t">
          <GroupHead
            group={head}
            onGroupAction={onGroupAction}
            main={main}
            level={3}
            note={false}
          />
        </div>
      ) : null}
      {top.length === 0 ? (
        <p className="border-t px-(--card-spacing) py-6 font-serif text-ui text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <ul className="min-h-0 divide-y overflow-y-auto border-t">
          {top.map((item) => (
            <GlanceRow key={item.key} item={item} onAction={onAction} />
          ))}
        </ul>
      )}
    </DashCard>
  )
}
