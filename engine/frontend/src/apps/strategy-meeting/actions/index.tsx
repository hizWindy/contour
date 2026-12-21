/**
 * Actions (`/strategy-meeting/actions`, PLAN-V38 T5-3, choice 29): "Who does what, and by when?".
 * Everything agreed in strategy meetings, each one a HubSpot task, so a tick here ticks it on the
 * Assistant's Tasks too. Actions come only from meetings, so there is no "Add action" button, on
 * purpose.
 *
 * - **Mine or Everyone** (one switch, each with its count), then the four tiles (`tiles.tsx`),
 *   then the tabs: To do now (Late, then Due this week), Later and Done (what was ticked or
 *   closed since the older of the last two meetings). The view and the tab are in the address.
 * - **The search** (PLAN-V40 choice 44): "Search actions, projects or people", over the tabs. The
 *   server searches, 250ms after the last key, since the page reads a part of the rows at a time.
 *   The page says what it hides ("Showing 3 of 41 actions.", with "Show all"), each tab says how
 *   many it found, and the search is in the address (`?q=`), so Back, a reload and a link keep it.
 *   The tiles and the Mine and Everyone counts keep counting every action.
 * - **Each row** (`row.tsx`): the tick, with Undo; the action, where it is from, its owner
 *   (Everyone) and its date mark; and its lines (a newer action replaces it, AI's proof that it
 *   looks done, its head start, its HubSpot task when it isn't made or was deleted). Its project's
 *   name opens the project's panel in place (choice 43, `projects/panel-host.tsx`).
 * - **A head start** (T6-5, AI task 9) opens its pop-up (`head-start.tsx`): an email to copy, call
 *   prep, or free times whose "Send the invite" books the meeting and ticks the action, so its row
 *   leaves as a tick's does, and the focus moves on to the next row.
 * - **A tick, Mark done and Close this one** happen at once, with Undo in the toast
 *   (`use-changes.ts`), and the row leaves its list with the motion kit (still under reduced
 *   motion). The focus moves on to the next row, or to the tabs when none is left.
 * - **A tile's button** ("Close both", "Mark 2 done") asks first (`confirm.tsx`). What it left as
 *   it was comes back, and an Ochre box says why, until it is hidden.
 * - **The task check** (`use-check.ts`) asks HubSpot once as the page opens, so a task done there
 *   shows here.
 * - **Every state:** a still skeleton after 200ms, no actions yet (they come from meetings), each
 *   tab empty, a Viewer (reads, no ticks, "View only" once at the top), HubSpot writing off and a
 *   task deleted in HubSpot (each in the server's plain words), and a change of several that left
 *   some as they were.
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { useQueryClient, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useIsViewer } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { ListExit, ListExitItem, Segmented, TabIndicator } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDebounced } from '@/hooks/useDebounced'
import { cn } from '@/lib/utils'
import { TileRow } from '../kit'
import { ACTIONS, STRATEGY_MEETING, STRATEGY_TICKS, TAB_ICONS } from '../names'
import { ProjectPanelHost } from '../projects/panel-host'
import { putRow, takeOut } from './cache'
import type { Invited } from './changes'
import { ConfirmMany } from './confirm'
import { rowGrid } from './grid'
import { HeadStartPopUp } from './head-start'
import { readSearch, readTab, readView, tidySearch, writePlace, writeSearch } from './params'
import { ACTION_ICONS } from './icons'
import {
  actionsQueryOptions,
  SEARCH_MAX,
  TABS,
  warmOthers,
  type Action,
  type ActionsPage,
  type ActionTab,
  type ActionView,
} from './queries'
import { ActionRowParts, type RowHandlers } from './row'
import { ActionTileRow, type ManyAsk } from './tiles'
import { useActionChanges, type LeftAsItWas } from './use-changes'
import { useTaskCheck } from './use-check'
import { useOpenActions } from './use-open'
import {
  DUE_THIS_WEEK,
  emptyWords,
  EVERYONE,
  firstOf,
  foundElsewhere,
  foundWords,
  HIDE_THIS,
  inviteSent,
  LATE,
  leftTitle,
  LOAD_FAILED,
  LOADING,
  MINE,
  NO_ACTIONS,
  NO_ACTIONS_LINE,
  NO_MATCH,
  openWords,
  OWN_ONLY,
  PAGE_LINE,
  SEARCH_LABEL,
  SEARCH_PLACEHOLDER,
  shortTabWords,
  SHOW_ALL,
  SHOW_EVERYONE,
  showingWords,
  TAB_NAMES,
  TABS_LABEL,
  VIEW_ONLY,
  viewWords,
  WHOSE,
} from './words'

/** A row's own element, never one that is leaving (inert while it fades). */
function liveRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-action-row]')].filter(
    (row) => !row.closest('[inert]'),
  )
}

/** The focus on a row: its tick, or the row itself when it has none. */
function focusRow(row: HTMLElement): void {
  const target = row.querySelector<HTMLElement>('[data-action-tick]') ?? row
  target.focus({ preventScroll: true })
  row.scrollIntoView({ block: 'nearest' })
}

/** The tab that is open: where the focus lands when no row is left to move on to. */
function openTab(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-actions-tabs] [role="tab"][aria-selected="true"]',
  )
}

function focusTab(): boolean {
  const tab = openTab()
  tab?.focus({ preventScroll: true })
  return tab !== null
}

/** The row to move on to when this one goes: the next, or the one before after the last. */
function nextTo(id: string): HTMLElement | null {
  const rows = liveRows()
  const index = rows.findIndex((row) => row.dataset.actionRow === id)
  if (index < 0) return null
  return rows[index + 1] ?? rows[index - 1] ?? null
}

/**
 * The focus doesn't leave with a row (WCAG 2.4.3): when it is in the row that is about to go, it
 * moves on to the next row, the one before after the last, or the tabs when none is left.
 */
function moveOnFrom(id: string): void {
  const row = liveRows().find((one) => one.dataset.actionRow === id)
  if (!row?.contains(document.activeElement)) return
  const next = nextTo(id)
  if (next) focusRow(next)
  else focusTab()
}

/** The focus on a row's tick, once its proof has gone (Not yet). */
function focusOwnTick(id: string): void {
  const row = liveRows().find((one) => one.dataset.actionRow === id)
  if (row?.contains(document.activeElement)) focusRow(row)
}

/** What every row of a list shares. */
interface ListProps extends RowHandlers {
  view: ActionView
  today: string
  aiOn: boolean
  /** The list has a tick column: someone here may change a row (not a Viewer, not Done). */
  tickColumn: boolean
  /** Ticked or closed in this visit: Undo, on the Done tab. */
  recent: ReadonlySet<string>
}

/** One list of rows: a part of To do now, or a whole tab. */
function RowList({
  label,
  labelledBy,
  rows,
  recent,
  ...row
}: ListProps & { label?: string; labelledBy?: string; rows: readonly Action[] }) {
  return (
    <ListExit
      aria-label={label}
      aria-labelledby={labelledBy}
      data-slot="action-list"
      className="divide-y rounded-lg border bg-card"
    >
      {rows.map((action) => (
        <ListExitItem
          key={action.id}
          data-action-row={action.id}
          tabIndex={-1}
          className={cn(
            rowGrid(row.tickColumn && action.status === 'open', row.view),
            'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          )}
        >
          <ActionRowParts {...row} action={action} recent={recent.has(action.id)} nameOpens />
        </ListExitItem>
      ))}
    </ListExit>
  )
}

/** One of To do now's two parts, with its heading and how many are open. */
function Section({
  title,
  rows,
  slot,
  list,
}: {
  title: string
  rows: readonly Action[]
  slot: string
  list: ListProps
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} data-slot={slot} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id={headingId} className="text-body font-semibold text-foreground">
          {title}
        </h2>
        <span className="text-caption text-muted-foreground tabular-nums">
          {openWords(rows.length)}
        </span>
      </div>
      <RowList {...list} labelledBy={headingId} rows={rows} />
    </section>
  )
}

/**
 * The search box. What is typed shows at once; the page hears of it 250ms after the last key, as
 * the Key projects list's search does. When the page clears the search ("Show all"), the box
 * shows it.
 */
function SearchBox({
  value,
  onSettle,
  inputRef,
}: {
  value: string
  onSettle: (value: string) => void
  inputRef?: Ref<HTMLInputElement>
}) {
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  if (value !== outside) {
    setOutside(value)
    // The same search with other spaces is the person's own typing: it stays as typed.
    if (tidySearch(text) !== value) setText(value)
  }
  const settled = useDebounced(text, 250)
  const settle = useEffectEvent((next: string) => {
    if (tidySearch(next) !== value) onSettle(next)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div role="search" data-slot="actions-search" className="relative w-80 max-w-full min-w-0">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        type="search"
        aria-label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
        autoComplete="off"
        className="pl-8 touch:h-11 touch:pl-9 touch:text-body max-sm:text-body"
        value={text}
        maxLength={SEARCH_MAX}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
    </div>
  )
}

/** What a change of several left as it was, and why, until it is hidden (Finance's Ochre box). */
function LeftBox({ left, onHide }: { left: readonly LeftAsItWas[]; onHide: () => void }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="actions-left"
      className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={titleId} role="status" className="text-ui font-semibold text-review-ink">
          {leftTitle(left.length)}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onHide}>
          {HIDE_THIS}
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {left.map((one) => (
          <li key={one.id} className="text-ui break-words text-foreground">
            <span className="font-semibold">{one.what}:</span> {one.words}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The page's still shape while it loads: the tiles, the tabs and a few rows, at their size. */
function Loading() {
  return (
    <Pending label={LOADING}>
      <div className="flex flex-col gap-6">
        <TileRow>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-32 rounded-lg" />
          ))}
        </TileRow>
        <Skeleton className="h-12 w-full max-w-md rounded-lg" />
        <div className="flex flex-col divide-y rounded-lg border bg-card">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex items-start gap-3 px-4 py-3">
              <Skeleton className="size-5 shrink-0 rounded-sm" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Pending>
  )
}

interface Loaded {
  page: ActionsPage
  /** The rows are another tab's, shown while this one's are on their way. */
  stale: boolean
}

function Actions() {
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  const tab = readTab(params)
  const q = readSearch(params)
  const viewer = useIsViewer()
  const client = useQueryClient()
  const query = useQuery({
    ...actionsQueryOptions(view, tab, q),
    // Another tab of the same view holds the same tiles and counts: they stay while this one's
    // rows come. Another view's don't.
    placeholderData: (previous) => (previous?.view === view ? previous : undefined),
  })
  const checkWords = useTaskCheck(!viewer)
  const [recent, setRecent] = useState<ReadonlySet<string>>(() => new Set())
  const [left, setLeft] = useState<readonly LeftAsItWas[]>([])
  const [ask, setAsk] = useState<ManyAsk | null>(null)
  const known = useOpenActions(view, ask !== null)
  // The head start shown, kept while its pop-up closes, and where the focus goes after it when
  // its line is gone (its row left, or says it is booked).
  const [headStart, setHeadStart] = useState<Action | null>(null)
  const [headOpen, setHeadOpen] = useState(false)
  const focusAfter = useRef<HTMLElement | null>(null)
  const changes = useActionChanges({
    changed: (ids) => {
      setRecent((now) => new Set([...now, ...ids]))
    },
    reopened: (ids) => {
      setRecent((now) => new Set([...now].filter((id) => !ids.includes(id))))
    },
  })

  // Once this tab is in, the next likely clicks are asked for quietly.
  const ready = query.data !== undefined && !query.isPlaceholderData
  useEffect(() => {
    if (ready) warmOthers(client, view, tab, q)
  }, [ready, client, view, tab, q])

  const go = (next: { view?: ActionView; tab?: ActionTab }): void => {
    setParams((current) => writePlace(current, next.view ?? view, next.tab ?? tab), {
      replace: true,
      preventScrollReset: true,
    })
  }

  /** The search, in the address, in place: Back leaves the page, and coming back keeps it. */
  const search = (words: string): void => {
    setParams((current) => writeSearch(current, words), {
      replace: true,
      preventScrollReset: true,
    })
  }

  const data = query.data
  // The switch's counts, kept while the other view's list comes: both views' counts are in each.
  const [counts, setCounts] = useState<{ mine: number; everyone: number } | null>(null)
  if (data && (counts?.mine !== data.mine || counts.everyone !== data.everyone)) {
    setCounts({ mine: data.mine, everyone: data.everyone })
  }
  const handlers: RowHandlers = {
    onTick: (action) => {
      moveOnFrom(action.id)
      changes.done(action)
    },
    onMarkDone: (action) => {
      moveOnFrom(action.id)
      changes.done(action)
    },
    onClose: (action) => {
      moveOnFrom(action.id)
      changes.close(action)
    },
    onUndo: (action) => {
      moveOnFrom(action.id)
      changes.reopen(action)
    },
    onNotYet: (action) => {
      focusOwnTick(action.id)
      changes.notYet(action)
    },
    onHeadStart: (action) => {
      focusAfter.current = null
      setHeadStart(action)
      setHeadOpen(true)
    },
  }

  // Send the invite's answer. Ticked (or done already): the row leaves every list, as a tick's
  // does, and the focus goes on to the next row. Booked but not ticked: the row stays, and says so.
  // Every list is read again after (`use-invite.ts`). No Undo: the invite went.
  const invited = (action: Action, answer: Invited): void => {
    if (answer.where === null) {
      focusAfter.current = liveRows().find((row) => row.dataset.actionRow === action.id) ?? null
      putRow(client, answer.action)
      toast.warning(inviteSent(action.what), { description: answer.words })
    } else {
      focusAfter.current = nextTo(action.id)
      takeOut(client, [action.id])
      toast(inviteSent(action.what), { description: answer.words })
    }
    setHeadOpen(false)
  }
  // While open, the list's own copy, so a read after a refusal shows the times that are left.
  // While it closes, the copy it opened with, so nothing in it changes as it fades.
  const listed = headStart ? data?.items.find((one) => one.id === headStart.id) : undefined
  const shownHead = headOpen && listed?.head_start ? listed : headStart

  const header = (
    <PageHeader
      icon={TAB_ICONS.actions}
      title={ACTIONS}
      description={data?.words ?? PAGE_LINE}
      // The switch is there from the start, so the header keeps its height as the list comes. It
      // goes only when no meeting has agreed an action yet.
      actions={
        data?.done_since === null ? null : (
          <Segmented
            aria-label={WHOSE}
            value={view}
            onChange={(picked) => {
              go({ view: picked })
            }}
            options={[
              { value: 'mine', label: counts ? viewWords(MINE, counts.mine) : MINE },
              {
                value: 'everyone',
                label: counts ? viewWords(EVERYONE, counts.everyone) : EVERYONE,
              },
            ]}
          />
        )
      }
    />
  )

  let body: ReactNode
  if (query.error && !data) {
    body = (
      <ErrorState
        error={query.error}
        context={LOAD_FAILED}
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  } else if (!data) {
    body = <Loading />
  } else if (data.done_since === null) {
    // No meeting has agreed an action yet: no tiles of nothing, and no tabs.
    body = <EmptyState title={NO_ACTIONS} description={NO_ACTIONS_LINE} icon={TAB_ICONS.actions} />
  } else {
    body = (
      <Content
        loaded={{ page: data, stale: query.isPlaceholderData }}
        view={view}
        tab={tab}
        q={q}
        onSearch={search}
        viewer={viewer}
        recent={recent}
        handlers={handlers}
        onTab={(picked) => {
          go({ tab: picked })
        }}
        onEveryone={() => {
          go({ view: 'everyone' })
        }}
        onAsk={setAsk}
      />
    )
  }

  return (
    <>
      {header}
      <div className="@container/actions flex min-w-0 flex-col gap-6">
        {viewer ? (
          <p
            data-slot="view-only"
            className="flex items-start gap-2 rounded-lg border bg-secondary p-3 text-ui"
          >
            <ACTION_ICONS.viewOnly
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            {VIEW_ONLY}
          </p>
        ) : null}
        {left.length > 0 ? (
          <LeftBox
            left={left}
            onHide={() => {
              setLeft([])
            }}
          />
        ) : null}
        {body}
        {/* At the foot: it comes after the list, from HubSpot, so it never moves the rows. */}
        {checkWords ? (
          <p
            role="status"
            data-slot="check-line"
            className="flex items-start gap-2 text-caption text-muted-foreground"
          >
            <ACTION_ICONS.notChecked aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {checkWords}
          </p>
        ) : null}
      </div>
      <ConfirmMany
        ask={ask}
        view={view}
        known={known}
        onCancel={() => {
          setAsk(null)
        }}
        onConfirm={(confirmed) => {
          setAsk(null)
          void changes.many(confirmed.change, confirmed.ids, known).then((kept) => {
            setLeft(kept)
          })
        }}
        focusAfter={focusTab}
      />
      {shownHead ? (
        <HeadStartPopUp
          action={shownHead}
          today={data?.today ?? shownHead.due_on}
          open={headOpen}
          onClose={() => {
            setHeadOpen(false)
          }}
          onInvited={invited}
          returnFocus={() => {
            const row = focusAfter.current
            focusAfter.current = null
            if (row?.isConnected && row.closest('[inert]') === null) {
              return row.querySelector<HTMLElement>('[data-action-tick]') ?? row
            }
            return openTab()
          }}
        />
      ) : null}
    </>
  )
}

function Content({
  loaded,
  view,
  tab,
  q,
  onSearch,
  viewer,
  recent,
  handlers,
  onTab,
  onEveryone,
  onAsk,
}: {
  loaded: Loaded
  view: ActionView
  tab: ActionTab
  /** The search, from the address, or '' for none. */
  q: string
  onSearch: (words: string) => void
  viewer: boolean
  recent: ReadonlySet<string>
  handlers: RowHandlers
  onTab: (tab: ActionTab) => void
  onEveryone: () => void
  onAsk: (ask: ManyAsk) => void
}) {
  const { page, stale } = loaded
  const aiOn = page.tiles.looks_done.ai_on
  const list: ListProps = {
    view,
    today: page.today,
    aiOn,
    tickColumn: !viewer && tab !== 'done',
    recent,
    ...handlers,
  }
  const empty = emptyWords(tab, view, page.done_since, page.today)
  const rows = page.items
  const box = useRef<HTMLInputElement>(null)
  // "Show all" goes with the search: the focus moves to the box it cleared.
  const showAll = (): void => {
    box.current?.focus()
    onSearch('')
  }
  // The answer on screen is this search's own: its numbers are about what is typed.
  const searched = q !== '' && !stale && (page.q ?? '') !== ''
  const late = rows.filter((action) => action.group === 'late')
  const week = rows.filter((action) => action.group === 'this_week')

  let panel: ReactNode
  if (stale) {
    panel = (
      <Pending label={LOADING}>
        <div className="flex flex-col divide-y rounded-lg border bg-card">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex flex-col gap-2 px-4 py-3">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          ))}
        </div>
      </Pending>
    )
  } else if (rows.length === 0 && searched) {
    panel = (
      <EmptyState
        title={NO_MATCH}
        description={foundElsewhere(page.tabs, tab) ?? undefined}
        action={
          <Button type="button" variant="outline" size="sm" onClick={showAll}>
            {SHOW_ALL}
          </Button>
        }
      />
    )
  } else if (rows.length === 0) {
    panel = (
      <EmptyState
        title={empty.title}
        description={empty.line}
        action={
          view === 'mine' && tab !== 'done' && page.everyone > 0 ? (
            <Button type="button" variant="outline" size="sm" onClick={onEveryone}>
              {SHOW_EVERYONE}
            </Button>
          ) : null
        }
      />
    )
  } else if (tab === 'now') {
    panel = (
      <div className="flex flex-col gap-6">
        {late.length > 0 ? <Section title={LATE} slot="late" rows={late} list={list} /> : null}
        {week.length > 0 ? (
          <Section title={DUE_THIS_WEEK} slot="this-week" rows={week} list={list} />
        ) : null}
      </div>
    )
  } else {
    panel = <RowList {...list} label={TAB_NAMES[tab]} rows={rows} />
  }

  return (
    <>
      <ActionTileRow tiles={page.tiles} readOnly={viewer} onAsk={onAsk} />
      <div className="flex min-w-0 flex-col gap-3">
        <SearchBox value={q} onSettle={onSearch} inputRef={box} />
        <Tabs
          value={tab}
          onValueChange={(next) => {
            const picked = TABS.find((value) => value === next)
            if (picked) onTab(picked)
          }}
          data-actions-tabs=""
          className="gap-4"
        >
          <TabsList
            aria-label={TABS_LABEL}
            className="w-full justify-start group-data-horizontal/tabs:h-auto"
          >
            {page.tabs.map((one) => (
              <TabsTrigger
                key={one.tab}
                value={one.tab}
                className="flex-none flex-col items-start gap-0 px-3 py-2 text-left touch:min-h-11 focus-visible:outline-offset-[-2px]"
              >
                <span className="font-semibold">{TAB_NAMES[one.tab]}</span>
                {q !== '' && typeof one.found === 'number' ? (
                  // While searching: how many the search found in this tab.
                  <span
                    data-slot="tab-found"
                    className="text-caption text-muted-foreground tabular-nums"
                  >
                    {foundWords(one.found)}
                  </span>
                ) : (
                  <>
                    {/* A phone's box says only how many; wider, the server's whole line. */}
                    <span className="text-caption text-muted-foreground tabular-nums @xl/actions:hidden">
                      {shortTabWords(one.tab, one.count)}
                    </span>
                    <span className="hidden text-caption text-muted-foreground @xl/actions:inline">
                      {one.words}
                    </span>
                  </>
                )}
                <TabIndicator group="actions-tabs" active={tab === one.tab} />
              </TabsTrigger>
            ))}
          </TabsList>
          {/* Only the open tab's panel is drawn (Radix's own way): each has the same parts. */}
          {TABS.map((value) => (
            <TabsContent key={value} value={value} className="flex flex-col gap-4">
              {view === 'everyone' && !page.can_run && !viewer && value !== 'done' ? (
                <p data-slot="own-only" className="text-caption text-muted-foreground">
                  {OWN_ONLY}
                </p>
              ) : null}
              {searched && rows.length > 0 ? (
                <div
                  data-slot="search-line"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-muted-foreground"
                >
                  <p role="status" className="tabular-nums">
                    {showingWords(page.total, page.tab_total ?? page.total)}
                  </p>
                  <Button type="button" variant="ghost" size="sm" onClick={showAll}>
                    {SHOW_ALL}
                  </Button>
                </div>
              ) : null}
              {panel}
              {!stale && page.total > rows.length ? (
                <p className="text-caption text-muted-foreground">
                  {firstOf(rows.length, page.total)}
                </p>
              ) : null}
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </>
  )
}

export default function ActionsPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <ProjectPanelHost>
        <Actions />
      </ProjectPanelHost>
    </FeatureGuard>
  )
}
