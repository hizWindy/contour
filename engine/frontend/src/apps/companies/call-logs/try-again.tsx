/**
 * Try again (PLAN-V41 T3-1, choices 31 to 33), Call logs' second tab: who didn't answer, and when
 * to ring them next. No AI: the server works it out from my own calls.
 *
 * - **Two groups:** "Good time now", the people whose next part of the day it is where they are,
 *   then "Another time". The order in each is the server's, and a group with nobody is left out.
 * - **A row:** who and where, and my last call (with its note, if any). Beside it, why now or when
 *   ("You tried twice in the afternoon. Try a morning."), over its buttons. Narrow, they stack.
 * - **Its buttons:** Log a call (the page's own panel, with the person picked), Prep (call prep,
 *   for someone who may use it), Later (a call task, in the Assistant's card) and Stop trying (at
 *   once, with Undo: `stop-trying.ts`). After enough tries the row says "Try an email.", and its
 *   first button makes an email task instead. A Viewer sees no buttons.
 * - **Once its task is made,** the row says "Task added, due Tue 5 Jan" beside my last call, for this
 *   visit (`tasks-added.ts`). Later can still be pressed: a second task may be meant.
 * - **How new it is:** one quiet line says up to when HubSpot's own calls are in. A call logged
 *   here counts at once: the list is read again after each one (`refreshCallNoteLists`).
 * - **25 at a time,** with Show more.
 * - **The keys:** J and K move, and Enter presses the row's first button. When a row leaves, the
 *   focus moves to the next one (`try-again-focus.ts`).
 * - **Every state:** still rows after 200ms, the serif voice for nobody and for a weekend, the
 *   server's own sentence when my account has no list, and the error box with Try again.
 */
import { useQueryClient } from '@tanstack/react-query'
import { ListTodo } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { useTryAgain, type TryAgainItem } from '@/api/hooks/try-again'
import { openCard } from '@/apps/assistant/card/store'
import { RowShell } from '@/apps/assistant/today/row-shell'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { ListExit, ListExitItem } from '@/components/motion'
import { placeOf, useNextStepAccess } from '@/components/next-step'
import { Button } from '@/components/ui/button'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { toastProblem } from '@/lib/problems'
import { LOG_A_CALL } from '../words'
import type { LogTarget } from './log-call'
import { RowsPending, TabEmpty } from './states'
import { stopTrying } from './stop-trying'
import { useTasksAdded } from './tasks-added'
import { focusEmpty, focusRow, wentWith } from './try-again-focus'
import {
  canHaveTask,
  emailDraft,
  groupsOf,
  laterDraft,
  logTargetOf,
  neighbourOf,
  peopleOf,
  type TryAgainGroup,
} from './try-again-rules'
import {
  ADD_EMAIL_TASK,
  ANOTHER_TIME,
  copiedUntilWords,
  GOOD_TIME_NOW,
  lastCallWords,
  LATER,
  NO_CITY,
  PREP,
  SHOW_MORE,
  STOP_TRYING,
  taskAddedWords,
  TRY_AGAIN_FAILED,
  TRY_AGAIN_KEYS,
  TRY_AGAIN_KEYS_READ,
  TRY_AGAIN_LIST,
  TRY_AGAIN_LOADING,
  WEEKEND,
  whoAndWhere,
} from './try-again-words'
import { EMPTY } from './words'

const HEADINGS: Readonly<Record<TryAgainGroup['id'], string>> = {
  now: GOOD_TIME_NOW,
  another: ANOTHER_TIME,
}

/** What a row's buttons do. */
interface RowDoes {
  /** The first button, which Enter on the row presses too. */
  first: { label: string; run: () => void }
  /** Call prep's address. Null: this person may not use it, or HubSpot doesn't say where they work. */
  prep: string | null
  /** Null: their company isn't in HubSpot yet, so it can't have a task. */
  later: (() => void) | null
  stop: () => void
}

function PersonRow({
  item,
  active,
  onActivate,
  does,
  taskDue,
  today,
}: {
  item: TryAgainItem
  active: boolean
  onActivate: (key: string) => void
  /** Null: a Viewer's row, with no buttons. */
  does: RowDoes | null
  /** The day of the task made from this row, or null. */
  taskDue: string | null
  today: string
}) {
  const nameId = useId()
  const who = whoAndWhere(item)
  // Said after each button's word, as 25 rows have the same four (DESIGN.md "Actions and forms").
  const heard = <span className="sr-only">, {who}</span>
  return (
    <RowShell
      id={item.key}
      active={active}
      onActivate={onActivate}
      onEnter={does ? does.first.run : null}
      labelledBy={nameId}
      // Its buttons sit under why now, in the row's second column, not beside all of its words.
      buttons={null}
      words={
        <div className="grid gap-x-6 gap-y-2 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p id={nameId} className="font-semibold break-words text-foreground">
              {who}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
              <p>{lastCallWords(item, today)}</p>
              {taskDue ? (
                <p data-slot="task-added" className="inline-flex items-center gap-1.5">
                  <ListTodo aria-hidden="true" className="size-3.5 shrink-0" />
                  {taskAddedWords(taskDue, today)}
                </p>
              ) : null}
            </div>
            {item.last_note ? (
              <p
                data-slot="last-note"
                title={item.last_note}
                className="line-clamp-2 text-caption break-words text-muted-foreground @3xl:line-clamp-1"
              >
                {item.last_note}
              </p>
            ) : null}
            {item.city === null ? (
              <p className="text-caption text-muted-foreground">{NO_CITY}</p>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-pretty text-foreground">{item.words}</p>
            {does ? (
              // A little tighter on a phone, so the four stay on one line at 360px.
              <div className="flex flex-wrap items-center gap-2 max-sm:gap-1.5">
                <Button type="button" variant="outline" size="sm" onClick={does.first.run}>
                  {does.first.label}
                  {heard}
                </Button>
                {does.prep ? (
                  <Button asChild variant="outline" size="sm">
                    <Link to={does.prep}>
                      {PREP}
                      {heard}
                    </Link>
                  </Button>
                ) : null}
                {does.later ? (
                  <Button type="button" variant="outline" size="sm" onClick={does.later}>
                    {LATER}
                    {heard}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-sm:px-1.5"
                  onClick={does.stop}
                >
                  {STOP_TRYING}
                  {heard}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      }
    />
  )
}

/** A group's title, then its rows in one card, as on Tasks. */
function Group({ group, row }: { group: TryAgainGroup; row: (item: TryAgainItem) => ReactNode }) {
  const headingId = useId()
  return (
    <div data-slot="try-again-group" data-group={group.id} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-ui font-semibold text-foreground">
        {HEADINGS[group.id]}
      </h2>
      <ListExit
        aria-labelledby={headingId}
        className="@container flex flex-col divide-y overflow-hidden rounded-lg border bg-card"
      >
        {group.items.map((item) => (
          <ListExitItem key={item.key}>{row(item)}</ListExitItem>
        ))}
      </ListExit>
    </div>
  )
}

export interface TryAgainProps {
  today: string
  /**
   * Opens the page's Log call panel for someone, or at its company list when HubSpot doesn't say
   * where they work (null). Left out for a Viewer, who can't change anything: no row has buttons.
   */
  onLogCall?: ((target: LogTarget | null) => void) | undefined
}

export function TryAgain({ today, onLogCall }: TryAgainProps) {
  const client = useQueryClient()
  const signIn = useMe().data
  const access = useNextStepAccess()
  const keysId = useId()
  const list = useTryAgain()
  const people = peopleOf(list.data?.pages ?? [])
  const groups = groupsOf(people)
  const keys = groups.flatMap((group) => group.items.map((item) => item.key))
  const byKey = new Map(people.map((item) => [item.key, item]))

  // The active row. When it leaves the list, the mark moves to the next one, as the focus does.
  const [active, setActive] = useState<string | null>(null)
  const [drawn, setDrawn] = useState<readonly string[]>(keys)
  if (keys.length !== drawn.length || keys.some((key, place) => key !== drawn[place])) {
    setDrawn(keys)
    if (active !== null && !keys.includes(active)) setActive(neighbourOf(drawn, keys, active))
  }
  // The active row at the last draw, and how many rows there were when Show more was pressed.
  const last = useRef<string | null>(null)
  const more = useRef<number | null>(null)
  useEffect(() => {
    const was = last.current
    last.current = active
    if (was !== null && !keys.includes(was) && wentWith(was)) {
      if (active === null || !focusRow(active)) focusEmpty()
    }
    const firstNew = more.current === null ? undefined : keys[more.current]
    if (firstNew !== undefined) {
      more.current = null
      // The last ones are in, so Show more has gone, and the focus with it: on to the first of
      // them. (A row that gets the focus becomes the active one by itself.)
      if (!list.hasNextPage && wentWith(firstNew)) focusRow(firstNew)
    }
  })

  const by = signIn?.state === 'signed_in' ? signIn.user.id : null
  const taskDueOf = useTasksAdded(by)
  const doesOf = (item: TryAgainItem): RowDoes | null => {
    if (!onLogCall) return null
    const task = canHaveTask(item)
    const prep = placeOf(
      'call_now',
      { companyKey: item.company_key, dealPage: null, hubspotUrl: null },
      access,
    )
    return {
      first:
        item.suggestion === 'email' && task
          ? {
              label: ADD_EMAIL_TASK,
              run: () => {
                openCard({ kind: 'draft', draft: emailDraft(item, by) })
              },
            }
          : {
              label: LOG_A_CALL,
              run: () => {
                onLogCall(logTargetOf(item))
              },
            },
      prep: prep?.href ?? null,
      later: task
        ? () => {
            openCard({ kind: 'draft', draft: laterDraft(item, by) })
          }
        : null,
      stop: () => {
        stopTrying(client, item)
      },
    }
  }

  useListKeyboard({
    enabled: keys.length > 0,
    ids: keys,
    activeId: active,
    onActiveChange: (key) => {
      setActive(key)
      focusRow(key)
    },
    onOpen: (key) => {
      const item = byKey.get(key)
      if (item) doesOf(item)?.first.run()
    },
  })

  if (list.error && !list.data) {
    return (
      <ErrorState
        error={list.error}
        context={TRY_AGAIN_FAILED}
        onRetry={() => void list.refetch()}
      />
    )
  }
  const head = list.data?.pages[0]
  if (!head) return <RowsPending label={TRY_AGAIN_LOADING} />
  // No list for this account: the server says why (no HubSpot user, or not linked yet).
  if (head.state !== 'ready') {
    return <EmptyState title={EMPTY.try_again.title} description={head.sentence} headingLevel={2} />
  }
  if (head.weekend) {
    return <EmptyState title={WEEKEND.title} description={WEEKEND.description} headingLevel={2} />
  }

  return (
    <div
      data-slot="try-again"
      role="group"
      aria-label={TRY_AGAIN_LIST}
      aria-describedby={people.length > 0 ? keysId : undefined}
      className="flex flex-col gap-4"
    >
      <p data-slot="copied-until" className="text-caption text-muted-foreground">
        {copiedUntilWords(head.copied_until, today)}
      </p>
      {people.length === 0 ? (
        // The focus can land here, when the last one leaves.
        <div data-slot="try-again-empty" tabIndex={-1} className="outline-none">
          <TabEmpty tab="try_again" />
        </div>
      ) : (
        <p id={keysId} className="sr-only">
          {onLogCall ? TRY_AGAIN_KEYS : TRY_AGAIN_KEYS_READ}
        </p>
      )}
      {/* A group leaves with its last person, fading as a row does, so nothing jumps. Not a list
          for a screen reader: each group is a list of its own, under its title. */}
      <ListExit role="none" className="flex flex-col gap-6">
        {groups.map((group) => (
          <ListExitItem key={group.id} role="none">
            <Group
              group={group}
              row={(item) => (
                <PersonRow
                  item={item}
                  active={item.key === active}
                  onActivate={(key) => {
                    if (active !== key) setActive(key)
                  }}
                  does={doesOf(item)}
                  taskDue={taskDueOf(item.key)}
                  today={today}
                />
              )}
            />
          </ListExitItem>
        ))}
      </ListExit>
      {list.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          // Marked off, not turned off, so the focus stays on it while the next ones load.
          aria-disabled={list.isFetchingNextPage || undefined}
          onClick={() => {
            if (list.isFetchingNextPage) return
            more.current = keys.length
            void list.fetchNextPage().then((next) => {
              if (!next.isFetchNextPageError) return
              more.current = null
              toastProblem(next.error)
            })
          }}
        >
          {SHOW_MORE}
        </Button>
      ) : null}
    </div>
  )
}
