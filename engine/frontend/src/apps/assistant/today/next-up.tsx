/**
 * Next up (PLAN-V33 T4-3 and T4-4, choice 22): the first tile, wide on a laptop. The one most
 * urgent thing in big words, with what it is and when over them, its context under them, its one
 * main button, then Done or Not now, then "Then:" with the next two.
 *
 * - **The list** is Next up's (`nextUpList`), so Home's "Needs you today" never disagrees.
 * - **The main button is the page's one Navy button** (choice 28): Log a call (a task or a
 *   company), Open the pre-read or Draft the pre-read (a meeting), Open the deal (an Off track deal
 *   step), Confirm (the calls to confirm) or Open the pre-read (a pre-read sent to me). Another
 *   project's item (PLAN-V35 T1-4) has its own word, else Open, to its own page. The page works
 *   it out (`index.tsx`), as it knows who may do what.
 * - **Then Done** (a task: ticked in HubSpot at once, with Undo) **or Not now** (a meeting, a
 *   deal step or another project's item: the end of the list for the rest of the day, in this
 *   browser, with Undo).
 * - **It is a row:** J and K reach it, Enter does its main button, D ticks its task done, L logs a
 *   call with its company, and V uses its company.
 * - **"Then:"** names the next two, each a link to where its work is, or its task's panel. They
 *   aren't rows of their own: J goes on to Your day.
 * - **On a phone** (`compact`, TBC at the look): the title in two lines at most, and the buttons
 *   before the context, so the main button shows above Speak on a small phone. A screen reader
 *   still hears the whole title, and a task's panel shows it.
 * - **A clear day** says "Nothing needs you today." in the serif voice, with how to speak (choice
 *   27). With a company worth a call, it shows under it. With nothing now but something later
 *   today, it says "Nothing needs you right now." (TBC).
 */
import { ChevronRight, Clock } from 'lucide-react'
import { Fragment, useId, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { TodayTask } from '@/api/types'
import { RatingMark } from '@/apps/deals/rating'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { lineOf } from '../needs-you-lines'
import { TODAY_PATH } from '../paths'
import { contextLines, nextUpSays } from './context'
import type { RowAct } from './row-shell'
import type { NextUpItem } from './rows'
import { Tile, TileLine } from './tile'
import { DONE, NEXT_UP, NOT_NOW, THEN } from './words'

/** The main button: Navy, the page's one. A page of the app, another site, or done here. */
function MainButton({ act, context }: { act: RowAct; context: string }) {
  const heard = <span className="sr-only">{context}</span>
  if ('to' in act) {
    return (
      <Button asChild className="touch:h-11" data-next-up-main="">
        <Link to={act.to}>
          {act.label}
          {heard}
        </Link>
      </Button>
    )
  }
  if ('href' in act) {
    const safe = safeHref(act.href)
    if (!safe) return null
    return (
      <Button asChild className="touch:h-11" data-next-up-main="">
        <a href={safe} target="_blank" rel="noopener noreferrer nofollow">
          {act.label}
          {heard}
        </a>
      </Button>
    )
  }
  return (
    <Button
      type="button"
      className="touch:h-11"
      data-next-up-main=""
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

/** One line of "Then:": its icon, words and line, as Home's "Needs you today" says it. */
function ThenLine({
  item,
  day,
  now,
  canCompanies,
  onOpenTask,
  onShowRow,
}: {
  item: NextUpItem
  day: string
  now: Date
  canCompanies: boolean
  onOpenTask: (task: TodayTask) => void
  onShowRow: (id: string) => void
}) {
  const line = lineOf(item.row, day, canCompanies, now)
  if (!line) return null
  const Icon = line.icon
  const words = (
    <>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold break-words text-foreground">
          {/* The space outside the hidden words, so a screen reader hears two words. */}
          {line.heard ? <span className="sr-only">{line.heard}</span> : null}
          {line.heard ? ' ' : null}
          {line.title}
        </span>
        {line.detail.length > 0 ? (
          <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
            {line.detail.map((part, index) => (
              <Fragment key={`${String(index)}:${part.text}`}>
                {index > 0 ? <span aria-hidden="true">·</span> : null}
                <span
                  className={cn(
                    'inline-flex min-w-0 items-center gap-1 break-words',
                    part.late && 'text-review-ink',
                  )}
                >
                  {part.late ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                  {part.text}
                </span>
              </Fragment>
            ))}
          </span>
        ) : null}
      </span>
      <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </>
  )
  const shape =
    'flex w-full items-start gap-3 rounded-md px-2 py-2 text-left text-ui transition-colors duration-150 hover:bg-muted touch:min-h-11'
  const { row } = item
  // A task opens its panel, as on Tasks; a meeting with no pre-read shows its row in Your day.
  if (row.kind === 'task') {
    return (
      <button
        type="button"
        className={shape}
        onClick={() => {
          onOpenTask(row.task)
        }}
      >
        {words}
      </button>
    )
  }
  if (line.to === TODAY_PATH) {
    if (row.kind !== 'meeting') return <span className={shape}>{words}</span>
    return (
      <button
        type="button"
        className={shape}
        onClick={() => {
          onShowRow(row.id)
        }}
      >
        {words}
      </button>
    )
  }
  return (
    <Link to={line.to} className={shape}>
      {words}
    </Link>
  )
}

/** The item's context: its last contact and what was said, and its deal. */
function NextUpContext({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <div
      data-slot="next-up-context"
      className="flex flex-col gap-1 text-ui break-words text-muted-foreground"
    >
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}

/** Next up's quiet line while it has no item: where the focus goes when nothing else can take it. */
export const NEXT_UP_QUIET = '[data-next-up-quiet]'

export interface NextUpTileProps {
  next: NextUpItem | null
  then: readonly NextUpItem[]
  /** The row id J and K know Next up by (`nextUpRowId`). */
  rowId: string | null
  active: boolean
  onActivate: (id: string) => void
  /** Its main button, worked out by the page, or none. */
  main: RowAct | null
  /** Enter on the item: its main button. */
  onEnter: (() => void) | null
  /** Done on its task, or null: not a task, or a Viewer. */
  onDone: (() => void) | null
  /** Not now, or null: not a meeting or a deal step. */
  onNotNow: (() => void) | null
  /** On a phone: the title in two lines at most, and the buttons before the context. */
  compact?: boolean
  /** Nothing at all on the day (every part empty, the tasks read). */
  clearDay: boolean
  /** What it says with nothing in it: the same words as Home's (`quietWordsOf`). */
  quiet: string
  /** How to speak on a clear day ("Press V to log a call or add a task."), or nothing. */
  hint: ReactNode
  day: string
  now: Date
  canCompanies: boolean
  onOpenTask: (task: TodayTask) => void
  onShowRow: (id: string) => void
}

export function NextUpTile({
  next,
  then,
  rowId,
  active,
  onActivate,
  main,
  onEnter,
  onDone,
  onNotNow,
  compact = false,
  clearDay,
  quiet,
  hint,
  day,
  now,
  canCompanies,
  onOpenTask,
  onShowRow,
}: NextUpTileProps) {
  const titleId = useId()
  const subId = useId()
  // The company worth a call is last in the list: on a clear day it shows under the clear words.
  const onlyCompany = next?.kind === 'company'
  const clear = clearDay && (next === null || onlyCompany)
  const empty = next === null
  const says = next ? nextUpSays(next, day, now) : null
  const lines = says ? contextLines(says.context, day) : []
  const context = says ? `: ${says.title}` : ''

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    // Enter on the item itself, not on one of its buttons (which keep their own Enter).
    if (event.key !== 'Enter' || event.target !== event.currentTarget || !onEnter) return
    event.preventDefault()
    onEnter()
  }

  return (
    <Tile name="next-up" title={NEXT_UP}>
      {clear || (empty && !clearDay) ? (
        <div
          // With no item, the quiet line can take the focus, as the last item leaves with its
          // article (`NEXT_UP_QUIET`).
          data-next-up-quiet={next ? undefined : ''}
          tabIndex={next ? undefined : -1}
          className={cn(
            'flex flex-col gap-2 px-4 pb-5 focus-visible:-outline-offset-2 sm:px-6',
            next && 'pb-3',
          )}
        >
          <p data-slot="next-up-clear" className="font-serif text-section text-foreground">
            {quiet}
          </p>
          {hint && !next ? <p className="text-ui text-muted-foreground">{hint}</p> : null}
        </div>
      ) : null}
      {next && says && rowId ? (
        <article
          data-row={rowId}
          data-slot="next-up-item"
          data-kind={next.kind}
          // Another project's item says its own kind too, like "claims_to_approve".
          data-item-kind={next.row.kind === 'item' ? next.row.item.kind : undefined}
          tabIndex={-1}
          aria-labelledby={says.sub ? `${titleId} ${subId}` : titleId}
          aria-current={active || undefined}
          onFocusCapture={() => {
            onActivate(rowId)
          }}
          onPointerDown={() => {
            onActivate(rowId)
          }}
          onKeyDown={onKeyDown}
          className={cn(
            'flex flex-col gap-4 px-4 py-4 focus-visible:-outline-offset-2 sm:px-6',
            clear && 'border-t',
            active && 'bg-selected shadow-[inset_3px_0_0_var(--primary)]',
          )}
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            {says.eyebrow ? (
              <p
                className={cn(
                  'flex flex-wrap items-center gap-x-2 gap-y-1 text-ui text-muted-foreground',
                  says.late && 'text-review-ink',
                )}
              >
                {says.offTrack ? <RatingMark rating="red" /> : null}
                <span className="inline-flex min-w-0 items-center gap-1 break-words">
                  {says.late ? <Clock aria-hidden="true" className="size-4 shrink-0" /> : null}
                  {says.eyebrow}
                </span>
              </p>
            ) : null}
            <p
              id={titleId}
              data-slot="next-up-title"
              // Clipped on a phone, never cut: a screen reader hears it all.
              className={cn(
                'text-title font-semibold text-balance break-words text-foreground',
                compact && 'line-clamp-2',
              )}
            >
              {says.heard ? <span className="sr-only">{says.heard}</span> : null}
              {says.heard ? ' ' : null}
              {says.title}
            </p>
            {says.sub ? (
              <p id={subId} className="text-body break-words text-foreground">
                {says.sub}
              </p>
            ) : null}
          </div>
          {compact ? null : <NextUpContext lines={lines} />}
          {main || onDone || onNotNow ? (
            <div data-slot="next-up-buttons" className="flex flex-wrap items-center gap-2">
              {main ? <MainButton act={main} context={context} /> : null}
              {onDone ? (
                <Button
                  type="button"
                  variant="outline"
                  className="touch:h-11"
                  aria-keyshortcuts="D"
                  onClick={onDone}
                >
                  {DONE}
                  <span className="sr-only">{context}</span>
                  <Kbd aria-hidden="true" className="touch:hidden">
                    D
                  </Kbd>
                </Button>
              ) : null}
              {onNotNow ? (
                <Button type="button" variant="ghost" className="touch:h-11" onClick={onNotNow}>
                  {NOT_NOW}
                  <span className="sr-only">{context}</span>
                </Button>
              ) : null}
            </div>
          ) : null}
          {compact ? <NextUpContext lines={lines} /> : null}
        </article>
      ) : null}
      {then.length > 0 ? (
        <div data-slot="next-up-then" className="border-t px-2 py-2 sm:px-4">
          <p className="px-2 pt-1 pb-1 text-caption font-semibold text-muted-foreground">{THEN}</p>
          <ul className="flex flex-col">
            {then.map((item) => (
              <li key={item.id}>
                <ThenLine
                  item={item}
                  day={day}
                  now={now}
                  canCompanies={canCompanies}
                  onOpenTask={onOpenTask}
                  onShowRow={onShowRow}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {/* A clear day keeps its hint under the company worth a call. */}
      {clear && next && hint ? <TileLine className="border-t pt-3">{hint}</TileLine> : null}
    </Tile>
  )
}
