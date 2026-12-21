/**
 * The Actions tab of a project's panel (PLAN-V40 choice 41): this project's actions from every
 * meeting, the open ones first with the late ones on top, then the done ones.
 *
 * - **A row is the Actions page's own** (`actions/row.tsx`), in its card shape, since the panel is
 *   narrow: the tick, the action, where it is from, who does it and its date mark.
 * - **A tick works as it does on the Actions page,** through the same code and routes
 *   (`actions/use-changes.ts`): at once, with Undo in the message, the server's words for where it
 *   was made, and the same rule for whose action it is (`can_change`: your own, or anyone's with
 *   the Run tick, never a Viewer). A refusal says why in the server's plain words, and the row
 *   shows open again once the list is read again.
 * - **A ticked row stays where it is** while the tab is open, with its own Undo, so nothing jumps
 *   under the pointer. The next time the tab opens, it is with the done ones.
 * - **"Show these on Actions"** opens Actions on Everyone, with the project in its search box.
 * - **Not here:** AI's "Looks done" proof and a head start. They are the Actions page's, where
 *   their AI tasks' switches are known.
 * - **Every state:** a still skeleton after 200ms, no actions yet, and a failed read with Try again.
 *
 * Its read is its own (`useProjectActions`), asked for when the tab opens. A project that was taken
 * off the list still reads its actions.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  projectsKeys,
  useProjectActions,
  type StrategyProjectActions,
} from '@/api/hooks/strategy-projects'
import { useIsViewer } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { rowGrid } from '../actions/grid'
import { actionsHref } from '../actions/params'
import type { Action } from '../actions/queries'
import { ActionRowParts, type RowHandlers } from '../actions/row'
import { useActionChanges } from '../actions/use-changes'
import { TAB_ICONS } from '../names'
import {
  ACTIONS_FAILED,
  ACTIONS_LOADING,
  actionsSummary,
  EACH_IS_A_TASK,
  firstActions,
  NO_ACTIONS_LINE,
  NO_ACTIONS_TITLE,
  PROJECT_ACTIONS,
  SHOW_ON_ACTIONS,
} from './panel-words'

/** A row as it shows the moment it is ticked or closed, until the list is read again. */
function changed(action: Action, to: 'done' | 'closed'): Action {
  return {
    ...action,
    status: to,
    group: 'done',
    done_at: new Date().toISOString(),
    looks_done: null,
    mark: to === 'done' ? { kind: 'done', words: 'Done' } : { kind: 'closed', words: 'Closed' },
  }
}

function Loading() {
  return (
    <Pending label={ACTIONS_LOADING}>
      <div className="flex flex-col divide-y rounded-lg border bg-card">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex items-start gap-3 px-4 py-3">
            <Skeleton className="size-5 shrink-0 rounded-sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          </div>
        ))}
      </div>
    </Pending>
  )
}

export interface ActionsTabProps {
  projectId: string
  /**
   * The project's own name, its deal's: what Actions' search box gets, so another key project of
   * the same company doesn't show (K-REVIEW finding 9).
   */
  name: string
}

export function ActionsTab({ projectId, name }: ActionsTabProps) {
  const read = useProjectActions(projectId)
  const viewer = useIsViewer()
  const client = useQueryClient()
  const list = useRef<HTMLUListElement>(null)
  const key = projectsKeys.pastActions(projectId)
  // Each row as it was before this visit's change: what Undo shows again at once.
  const before = useRef(new Map<string, Action>())
  const [recent, setRecent] = useState<ReadonlySet<string>>(() => new Set())
  // The order the tab opened with: a ticked row stays where it is.
  const [order, setOrder] = useState<readonly string[] | null>(null)

  /** Puts one row in the tab's list, at once. A read on its way can't bring the old one back. */
  const put = (row: Action): void => {
    void client.cancelQueries({ queryKey: key })
    client.setQueryData<StrategyProjectActions>(key, (page) =>
      page ? { ...page, items: page.items.map((one) => (one.id === row.id ? row : one)) } : page,
    )
  }
  const rowNow = (id: string): Action | undefined =>
    client.getQueryData<StrategyProjectActions>(key)?.items.find((one) => one.id === id)

  const changes = useActionChanges({
    // Answered, or an Open again undone: it is done or closed again.
    changed: (ids) => {
      setRecent((now) => new Set([...now, ...ids]))
      for (const id of ids) {
        const row = rowNow(id)
        const was = before.current.get(id)
        if (row?.status === 'open') put(changed(row, was?.status === 'closed' ? 'closed' : 'done'))
      }
    },
    // A tick or a close undone, or an Open again answered: the row as it was, open.
    reopened: (ids) => {
      setRecent((now) => new Set([...now].filter((id) => !ids.includes(id))))
      for (const id of ids) {
        const row = rowNow(id)
        const was = before.current.get(id)
        if (row && row.status !== 'open')
          put({ ...(was?.status === 'open' ? was : row), status: 'open' })
      }
    },
  })

  /** The focus stays in the row whose tick or Undo just went. */
  const keepFocus = (id: string): void => {
    list.current
      ?.querySelector<HTMLElement>(`[data-action-row="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true })
  }

  const finish = (action: Action, to: 'done' | 'closed'): void => {
    keepFocus(action.id)
    before.current.set(action.id, action)
    put(changed(action, to))
    if (to === 'done') changes.done(action)
    else changes.close(action)
  }

  const handlers: RowHandlers = {
    onTick: (action) => {
      finish(action, 'done')
    },
    onMarkDone: (action) => {
      finish(action, 'done')
    },
    onClose: (action) => {
      finish(action, 'closed')
    },
    onUndo: (action) => {
      keepFocus(action.id)
      const was = before.current.get(action.id)
      // What Undo of this Open again brings back: done, or closed.
      before.current.set(action.id, action)
      put({ ...(was?.status === 'open' ? was : action), status: 'open' })
      changes.reopen(action)
    },
    onNotYet: changes.notYet,
    // No head start here: the read sends none.
    onHeadStart: () => undefined,
  }

  const data = read.data
  const ids = data?.items.map((one) => one.id)
  if (
    ids &&
    (order === null || order.length !== ids.length || ids.some((id) => !order.includes(id)))
  ) {
    setOrder(ids)
  }

  if (read.error && !data) {
    return (
      <div className="pt-2">
        <ErrorState
          error={read.error}
          context={ACTIONS_FAILED}
          onRetry={() => void read.refetch()}
        />
      </div>
    )
  }
  if (!data) {
    return (
      <div className="pt-2">
        <Loading />
      </div>
    )
  }
  if (data.items.length === 0) {
    return (
      <div className="pt-2">
        <EmptyState
          icon={TAB_ICONS.actions}
          title={NO_ACTIONS_TITLE}
          description={NO_ACTIONS_LINE}
          headingLevel={3}
        />
      </div>
    )
  }

  const place = new Map((order ?? []).map((id, index) => [id, index]))
  const rows = [...data.items].sort(
    (a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity),
  )
  const tickColumn = !viewer

  return (
    <div
      data-slot="project-actions"
      className="@container/actions flex min-w-0 flex-col gap-3 pt-2"
    >
      <p className="text-caption text-muted-foreground tabular-nums">
        {actionsSummary(data.open, data.late, data.done)}
      </p>
      <ul ref={list} aria-label={PROJECT_ACTIONS} className="divide-y rounded-lg border bg-card">
        {rows.map((action) => (
          <li
            key={action.id}
            data-action-row={action.id}
            tabIndex={-1}
            className={cn(
              rowGrid(tickColumn && action.status === 'open', 'everyone'),
              'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            )}
          >
            <ActionRowParts
              {...handlers}
              action={action}
              view="everyone"
              today={data.today}
              aiOn={false}
              tickColumn={tickColumn}
              recent={recent.has(action.id)}
            />
          </li>
        ))}
      </ul>
      {data.total > data.items.length ? (
        <p className="text-caption text-muted-foreground">
          {firstActions(data.items.length, data.total)}
        </p>
      ) : null}
      {viewer ? null : (
        <p className="text-caption text-pretty text-muted-foreground">{EACH_IS_A_TASK}</p>
      )}
      <Link
        to={actionsHref(name)}
        className="inline-flex items-center gap-1.5 self-start rounded-sm text-ui font-semibold text-link underline-offset-4 hover:underline touch:min-h-11"
      >
        <TAB_ICONS.actions aria-hidden="true" className="size-4 shrink-0" />
        {SHOW_ON_ACTIONS}
      </Link>
    </div>
  )
}
