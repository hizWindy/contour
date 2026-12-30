/**
 * Status updates (`/strategy-meeting/updates`, PLAN-V38 Part 3, T3-3): "What must I do before the
 * meeting, and is the team ready?". The day before the meeting, AI has drafted each rep's update.
 * The rep checks the drafts and saves them in one click, and the team tab shows who's ready.
 *
 * - **The save bar** (the kit's `SaveBar`) floats at the top on a laptop, and its one button saves
 *   every draft: "Save 2 updates to HubSpot". Its words follow where each save goes. Nothing
 *   leaves for 5 seconds, and Undo stops it (`use-save.ts`). Then "Saved to HubSpot at 4:12 pm",
 *   "See key projects" and "You're ready for tomorrow.".
 * - **Three tiles** on the faint glass: the meeting, who hasn't started, and mine already up to date.
 * - **Two tabs,** because the views really differ: my drafts side by side (one column on a
 *   tablet), and the team. The tab is kept in the address (`?tab=team`), so Back and a link keep it.
 * - **On a phone,** one draft at a time ("Draft 1 of 2"), with its own save in the bar at the
 *   bottom, Edit from the bottom, and "You're ready for tomorrow." with "Back to Today" at the end.
 *   Today's "Update now" links here.
 * - **Every state:** loading, no key projects, none of them mine (and no HubSpot user), AI off
 *   (code's draft, no AI mark), a save that didn't go (with Try again), and a Viewer (no buttons).
 *
 * Either tick opens it (choice 2), a Viewer's too; without one it says "You don't have access to
 * Strategy meeting.".
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useMe } from '@/api/hooks/auth'
import {
  useEditUpdate,
  useMyUpdates,
  useTeamUpdates,
  type StrategyPerson,
  type StrategyUpdate,
  type StrategyUpdateEdit,
  type StrategyUpdates,
} from '@/api/hooks/strategy-updates'
import { TODAY_PATH } from '@/apps/assistant/paths'
import { HoldUndo } from '@/apps/calendar/booking/hold-undo'
import { useCanWrite, useShownLink } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { Countdown } from '@/components/countdown'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { TabIndicator } from '@/components/motion'
import { Pending, SkeletonCard } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { melbourneDate } from '@/lib/format'
import { HOLD_MS } from '@/lib/hold'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { SaveBar } from '../kit'
import { WAITS } from '../kit/busy'
import {
  RUN_TICK,
  STATUS_UPDATES,
  STATUS_UPDATES_QUESTION,
  STRATEGY_MEETING,
  STRATEGY_MEETING_PATH,
  STRATEGY_TICKS,
} from '../names'
import { ProjectPanelHost } from '../projects/panel-host'
import { DraftCard } from './draft-card'
import { EditUpdate } from './edit-update'
import { UPDATE_ICONS } from './icons'
import { usePhoneSteps } from './phone-steps'
import { TeamTab } from './team'
import { UpdateTiles } from './tiles'
import { needsCheck, useSaveFlow, type SaveFlow } from './use-save'
import {
  AI_DRAFTED,
  AI_OFF,
  allUpToDate,
  BACK_TO_TODAY,
  CHECKING,
  CODE_DRAFTED,
  DRAFTS_TO_CHECK,
  holdWords,
  LOADING_UPDATES,
  mineTabCount,
  NO_HUBSPOT_USER_LINE,
  NO_KEY_PROJECTS_LINE,
  NO_KEY_PROJECTS_YET,
  NONE_YOURS,
  NONE_YOURS_LINE,
  pageLine,
  readyFor,
  saveLabel,
  saveLine,
  saveOneLabel,
  savedLine,
  SAVING,
  SEE_KEY_PROJECTS,
  SEE_THE_TEAM,
  SET_UP_KEY_PROJECTS,
  sumOf,
  teamTabCount,
  THE_TEAM,
  UPDATES_FAILED,
  UPDATES_TABS_LABEL,
  VIEWER_LINE,
  YOUR_UPDATES,
  type SaveSum,
} from './words'

type Tab = 'mine' | 'team'

/** The bar's button while it waits: dimmed, as `disabled` would be. */

/** The page's title while there is nothing to save: the save bar's own look, without the bar. */
function PageTitle({ line }: { line: string }) {
  return (
    <header className="flex min-w-0 flex-col gap-0.5 py-4">
      <h1 className="text-title font-semibold text-balance text-foreground">{STATUS_UPDATES}</h1>
      <p className="text-ui text-pretty text-muted-foreground">{line}</p>
    </header>
  )
}

/**
 * The page's shape while it loads, still, after 200ms, in the page's own order: the tiles as their
 * row has them (`TileRow`), the tabs, then two drafts; on a phone, the tabs, one draft, the tiles.
 */
function Loading() {
  const phone = useMediaQuery(PHONE)
  const tiles = (
    <div className="@container/tiles">
      <div className="grid grid-cols-2 gap-4 [&>:first-child]:col-span-2 @2xl/tiles:grid-cols-3 @2xl/tiles:[&>:first-child]:col-span-1">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-44 rounded-lg" />
        ))}
      </div>
    </div>
  )
  const tabs = <Skeleton className="h-9 w-64 max-w-full" />
  const drafts = (
    <div className="grid gap-4 lg:grid-cols-2">
      <SkeletonCard lines={5} />
      {phone ? null : <SkeletonCard lines={5} />}
    </div>
  )
  return (
    <Pending label={LOADING_UPDATES} className="flex flex-col gap-6">
      {phone ? tabs : tiles}
      {phone ? drafts : tabs}
      {phone ? tiles : drafts}
    </Pending>
  )
}

/** The 5 seconds: the seconds left with their bar, and Undo, which takes the focus. */
function Holding({ sum, onUndo }: { sum: SaveSum; onUndo: () => void }) {
  const undo = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    undo.current?.focus()
  }, [])
  return (
    <div
      data-slot="update-hold"
      className="flex w-full flex-wrap items-center gap-3 text-ui sm:w-80"
    >
      <div className="min-w-0 flex-[1_1_12rem]">
        <Countdown ms={HOLD_MS} words={holdWords(sum)} slot="update-hold-countdown" />
      </div>
      <HoldUndo ref={undo} onUndo={onUndo} />
    </div>
  )
}

/**
 * The bar's one button, by where the save is. Save, "Checking…" and "Saving…" are one button whose
 * words swap, so it keeps the focus (DESIGN.md "A busy button keeps the focus"): while the save
 * goes, or a change to a card waits, it is dimmed and marked off with `aria-disabled`, never
 * `disabled`, and a press does nothing. The 5 seconds put Undo in its place.
 */
function BarAction({
  flow,
  label,
  disabled,
  onSave,
  saveRef,
}: {
  flow: SaveFlow
  label: string | null
  /** A change to a card is on its way, or Edit is open: Save waits. */
  disabled: boolean
  onSave: () => void
  saveRef: RefObject<HTMLButtonElement | null>
}) {
  const step = flow.state.step
  if (step === 'holding') return <Holding sum={flow.state.sum} onUndo={flow.undo} />
  const busy = step === 'checking' || step === 'saving'
  const words = step === 'checking' ? CHECKING : step === 'saving' ? SAVING : label
  if (!words) return null
  const waits = busy || disabled
  return (
    <Button
      ref={saveRef}
      type="button"
      aria-disabled={waits || undefined}
      aria-busy={busy || undefined}
      onClick={() => {
        if (!waits) onSave()
      }}
      className={WAITS}
    >
      {words}
    </Button>
  )
}

/** Who a next action may go to: me first, then the team. */
function people(page: StrategyUpdates, team: readonly StrategyPerson[]): StrategyPerson[] {
  const all = [...(page.person ? [page.person] : []), ...team]
  return all.filter((person, index) => all.findIndex((other) => other.id === person.id) === index)
}

function Loaded({ page }: { page: StrategyUpdates }) {
  const today = melbourneDate()
  const phone = useMediaQuery(PHONE)
  const me = useMe().data
  // "Back to Today" shows only when Today can open: on the demo site the Assistant may be hidden.
  const todayPage = useShownLink()(TODAY_PATH)
  const runs = useCanWrite(RUN_TICK)
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'team' ? 'team' : 'mine'
  const setTab = (next: Tab) => {
    setParams(
      (current) => {
        const after = new URLSearchParams(current)
        if (next === 'team') after.set('tab', 'team')
        else after.delete('tab')
        return after
      },
      { replace: true, preventScrollReset: true },
    )
  }
  const flow = useSaveFlow()
  const edit = useEditUpdate()
  const team = useTeamUpdates()
  const [editingId, setEditingId] = useState<string | null>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLAnchorElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const draftsId = useId()

  const mine = page.items
  const waiting = mine.filter(needsCheck)
  const savable = waiting.filter((item) => item.can_edit && item.state !== 'saving')
  const sum = sumOf(savable)
  const steps = usePhoneSteps(waiting)
  const editing = editingId ? (mine.find((item) => item.project_id === editingId) ?? null) : null
  const changing = edit.isPending ? edit.variables.projectId : null

  // The focus, when its button goes: after Undo or a save, to the bar's button, or to "See key
  // projects" once everything is saved (as soon as the saved cards have left). While it saves,
  // Undo has gone: to the bar's "Saving…". Only when it was lost, never taken from somewhere else.
  const step = flow.state.step
  const was = useRef(step)
  const refocus = useRef(false)
  const allSaved = step === 'done' && waiting.length === 0
  useEffect(() => {
    if (was.current !== step) {
      was.current = step
      refocus.current = step === 'idle' || step === 'done' || step === 'saving'
    }
    if (!refocus.current || (step === 'done' && !allSaved)) return
    refocus.current = false
    const active = document.activeElement
    if (active && active !== document.body) return
    const target = allSaved ? doneRef.current : saveRef.current
    target?.focus()
  }, [step, allSaved])

  /** A quick change to one card: Keep the old one, Use the draft, Don't fill, Fill it. */
  const change = (
    item: StrategyUpdate,
    body: Omit<StrategyUpdateEdit, 'version'>,
    then?: (saved: StrategyUpdate) => void,
  ) => {
    edit.mutate(
      { projectId: item.project_id, body: { version: item.version, ...body } },
      {
        onSuccess: (saved) => {
          flow.forget(saved.project_id)
          then?.(saved)
        },
        onError: (problem) => {
          toast.error(problem.title, { description: problem.detail ?? undefined })
        },
      },
    )
  }

  const draftCard = (item: StrategyUpdate, onPhone: boolean) => (
    <DraftCard
      key={item.project_id}
      card={item}
      today={today}
      problem={flow.problems.get(item.project_id) ?? null}
      busy={flow.busy || changing === item.project_id}
      step={
        onPhone
          ? { at: steps.at, of: steps.of, previous: steps.previous, next: steps.next }
          : undefined
      }
      onEdit={(button) => {
        opener.current = button
        setEditingId(item.project_id)
      }}
      onChoice={(choice) => {
        // On a phone, keeping the old one confirms it as its own save: one tap a draft.
        const confirm =
          onPhone && choice === 'keep_old'
            ? (saved: StrategyUpdate) => {
                flow.start([saved])
              }
            : undefined
        change(item, { choice }, confirm)
      }}
      onFill={(field, fill) => {
        change(item, { fills: [{ field, fill }] })
      }}
      onTryAgain={() => {
        flow.start([item])
      }}
    />
  )

  // --- Your updates ---
  const drafted = !page.ai_on
    ? AI_OFF
    : waiting.some((item) => item.draft.by === 'ai')
      ? AI_DRAFTED
      : CODE_DRAFTED
  const line = page.can_save ? saveLine(savable, page.places) : null
  const kept = mine.filter((item) => item.choice === 'keep_old' && item.state === 'saved').length
  const hubspot = me?.state === 'signed_in' ? me.user.hubspot : undefined

  let yours: ReactNode
  if (mine.length === 0) {
    const noList = page.tiles.projects === 0
    const description = noList
      ? NO_KEY_PROJECTS_LINE
      : hubspot && hubspot !== 'linked'
        ? NO_HUBSPOT_USER_LINE
        : NONE_YOURS_LINE
    const action = noList ? (
      runs ? (
        <Button asChild variant="outline">
          <Link to={STRATEGY_MEETING_PATH}>{SET_UP_KEY_PROJECTS}</Link>
        </Button>
      ) : null
    ) : (
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setTab('team')
        }}
      >
        {SEE_THE_TEAM}
      </Button>
    )
    yours = (
      <EmptyState
        icon={UPDATE_ICONS.page}
        title={noList ? NO_KEY_PROJECTS_YET : NONE_YOURS}
        description={description}
        action={action}
      />
    )
  } else if (waiting.length === 0) {
    const action =
      phone && todayPage ? (
        <Button asChild>
          <Link ref={doneRef} to={todayPage}>
            {BACK_TO_TODAY}
          </Link>
        </Button>
      ) : allSaved ? null : (
        <Button asChild variant="outline">
          <Link to={STRATEGY_MEETING_PATH}>{SEE_KEY_PROJECTS}</Link>
        </Button>
      )
    yours = (
      <EmptyState
        icon={UPDATE_ICONS.ready}
        title={readyFor(page.meeting_on, today)}
        description={allUpToDate(mine.length, kept)}
        action={action}
      />
    )
  } else {
    yours = (
      <section aria-labelledby={draftsId} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id={draftsId} className="sr-only">
            {DRAFTS_TO_CHECK}
          </h2>
          <p className="text-ui text-pretty text-muted-foreground">{drafted}</p>
          {line ? <p className="text-ui text-pretty">{line}</p> : null}
          {page.can_save ? null : (
            <p className="text-ui text-pretty text-muted-foreground">{VIEWER_LINE}</p>
          )}
        </div>
        {phone ? (
          steps.current ? (
            draftCard(steps.current, true)
          ) : null
        ) : (
          <div className="@container/drafts">
            <div className="grid gap-4 lg:@2xl/drafts:grid-cols-2">
              {waiting.map((item) => draftCard(item, false))}
            </div>
          </div>
        )}
      </section>
    )
  }

  const mineCount = mineTabCount(waiting.length, mine.length)
  const teamCount = team.data ? teamTabCount(team.data.rows) : null
  const tabs = (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(next === 'team' ? 'team' : 'mine')
      }}
      className="gap-4"
    >
      {/* The row holds its tabs, so it never cuts their underline: 44px tall on touch, and it
          scrolls sideways (with no bar) only on a phone, where the two may not fit. A box that
          scrolls one way cuts off what sticks out the other way too. */}
      <TabsList
        aria-label={UPDATES_TABS_LABEL}
        className="w-full justify-start [scrollbar-width:none] touch:h-auto max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:overflow-x-auto max-sm:px-4"
      >
        <TabsTrigger
          value="mine"
          className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
        >
          {YOUR_UPDATES}
          {mineCount ? (
            <span className="text-caption text-muted-foreground tabular-nums">{mineCount}</span>
          ) : null}
          <TabIndicator group="updates-tabs" active={tab === 'mine'} />
        </TabsTrigger>
        <TabsTrigger
          value="team"
          className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
        >
          {THE_TEAM}
          {teamCount ? (
            <span className="text-caption text-muted-foreground tabular-nums">{teamCount}</span>
          ) : null}
          <TabIndicator group="updates-tabs" active={tab === 'team'} />
        </TabsTrigger>
      </TabsList>
      <TabsContent value="mine">{yours}</TabsContent>
      <TabsContent value="team">
        <TeamTab
          aiOn={page.ai_on}
          today={today}
          onCheckYours={() => {
            setTab('mine')
          }}
        />
      </TabsContent>
    </Tabs>
  )
  const tiles = (
    <UpdateTiles
      page={page}
      today={today}
      mine={mine.length > 0}
      onSeeTeam={() => {
        setTab('team')
      }}
    />
  )
  // A laptop reads the tiles first; a phone gets to its draft first, with the tiles after it.
  const content = (
    <div className="flex min-w-0 flex-col gap-6">
      {phone ? tabs : tiles}
      {phone ? tiles : tabs}
    </div>
  )

  if (mine.length === 0) {
    return (
      <>
        <PageTitle line={pageLine(page, today)} />
        {content}
      </>
    )
  }

  // The bar's button: every draft on a laptop, the one on screen on a phone (none on its team tab).
  const one = steps.current?.can_edit ? steps.current : null
  let label: string | null = null
  if (page.can_save) {
    if (phone) label = tab === 'mine' && one ? saveOneLabel(one) : null
    else label = savable.length > 0 ? saveLabel(sum) : null
  }
  const saved =
    flow.state.step === 'done' && waiting.length === 0
      ? {
          line: savedLine(flow.state.at, flow.state.sum),
          actions: phone ? null : (
            <Button asChild variant="outline" size="sm">
              <Link ref={doneRef} to={STRATEGY_MEETING_PATH}>
                {SEE_KEY_PROJECTS}
              </Link>
            </Button>
          ),
        }
      : null

  return (
    <>
      <SaveBar
        title={STATUS_UPDATES}
        line={pageLine(page, today)}
        ready={mine.filter((item) => item.ready).length}
        total={mine.length}
        saved={saved}
        action={
          <BarAction
            flow={flow}
            label={label}
            disabled={changing !== null || editing !== null}
            saveRef={saveRef}
            onSave={() => {
              if (!phone) flow.start(savable)
              else if (one) flow.start([one])
            }}
          />
        }
      >
        {content}
      </SaveBar>
      <EditUpdate
        card={editing}
        places={page.places}
        people={people(page, team.data?.rows.map((row) => row.person) ?? [])}
        me={page.person}
        phone={phone}
        onClose={() => {
          setEditingId(null)
        }}
        onSaved={(saved) => {
          flow.forget(saved.project_id)
          setEditingId(null)
        }}
        returnFocus={() => opener.current}
      />
    </>
  )
}

function StatusUpdates() {
  const page = useMyUpdates()
  if (page.data) return <Loaded page={page.data} />
  return (
    <>
      <PageTitle line={STATUS_UPDATES_QUESTION} />
      <div>
        {page.error ? (
          <ErrorState
            error={page.error}
            context={UPDATES_FAILED}
            onRetry={() => {
              void page.refetch()
            }}
          />
        ) : (
          <Loading />
        )}
      </div>
    </>
  )
}

export default function StatusUpdatesPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <ProjectPanelHost>
        <StatusUpdates />
      </ProjectPanelHost>
    </FeatureGuard>
  )
}
