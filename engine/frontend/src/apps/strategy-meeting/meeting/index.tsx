/**
 * The meeting screen (`/strategy-meeting/meeting`, PLAN-V38 choices 7, 23 and 24): outside the app
 * frame, in `router.tsx`, so the list fills a shared screen. It is the Run tick's (choice 2): a
 * teammate with the Join tick alone is told only the person running the meeting opens it, with
 * the way back to Key projects (no tick to ask for); anyone with neither tick, "You don't have
 * access to Strategy meeting.".
 *
 * It owns starting a meeting. Key projects' "Start meeting", the Now tile, Today and Ctrl+K link
 * here with `START_MEETING_STATE` (`../start-meeting.ts`). As it opens:
 *
 * 1. It reads the open meeting (`GET /current`). One is open: it shows it.
 * 2. None is open, it came with that state, and this person may run it: it starts one
 *    (`POST /meetings`). A 409 `meeting_open` carries the open one's id, and that one opens. The
 *    state is cleared first, with a `replace`, so a reload never starts a second meeting.
 * 3. None is open, and it came without the state: a calm "No meeting is running.", with Start
 *    meeting (for whoever may run it) and the way back to Key projects.
 *
 * The meeting itself is `./screen.tsx`.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { strategyKeys, useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCan } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonCard, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { melbourneDate } from '@/lib/format'
import { ICONS, MARK_ICONS, MeetingFrame } from '../kit'
import { dayWords, KEY_PROJECTS } from '../kit/words'
import { RUN_TICK, STRATEGY_MEETING, STRATEGY_MEETING_PATH, STRATEGY_TICKS } from '../names'
import { START_MEETING_STATE } from '../start-meeting'
import { keepMeeting, startMeeting, useCurrentMeeting } from './api'
import { MeetingScreen } from './screen'
import {
  AGENDA_LATER,
  CHAIR_ONLY,
  CHAIR_ONLY_LINE,
  LOADING_MEETING,
  MEETING_NOT_LOADED,
  NO_MEETING_RUNNING,
  NO_MEETING_START,
  NO_MEETING_WAIT,
  NOT_STARTED,
  NOTHING_DISCUSSED,
  SO_FAR_LATER,
  START_MEETING,
  STARTING,
} from './words'

/** Where a start was asked for: a link that starts one, or this screen's own button. */
type StartFrom = 'link' | 'button'

/** The link came to start a meeting: `START_MEETING_STATE`. */
function asksToStart(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as Record<string, unknown>).start === START_MEETING_STATE.start
  )
}

function MeetingLoader() {
  const location = useLocation()
  const navigate = useNavigate()
  const client = useQueryClient()
  const current = useCurrentMeeting()
  const now = useStrategyNow()
  const today = melbourneDate()
  const wantsStart = asksToStart(location.state)
  const asked = useRef(false)

  const starter = useMutation({
    mutationFn: (_from: StartFrom) => startMeeting(),
    onSuccess: (meeting) => {
      keepMeeting(client, meeting)
      // Key projects, the Now tile and Today say a meeting is on; this screen keeps its own read.
      void client.invalidateQueries({
        queryKey: strategyKeys.all,
        predicate: (query) => query.queryKey[1] !== 'meeting',
      })
    },
  })
  const { mutate: start } = starter

  // The way in that starts a meeting: read once, then cleared, so a reload never starts another.
  useEffect(() => {
    if (!wantsStart || asked.current || !current.data) return
    asked.current = true
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    if (!current.data.meeting && current.data.can_run) start('link')
  }, [wantsStart, current.data, navigate, location.pathname, location.search, start])

  const day = current.data?.meeting?.meeting_on ?? now.data?.meeting_on
  const title = day ? `${STRATEGY_MEETING} · ${dayWords(day, today)}` : STRATEGY_MEETING
  const waitingFrame = (children: ReactNode) => (
    <MeetingFrame
      title={title}
      backHref={STRATEGY_MEETING_PATH}
      progress={NOTHING_DISCUSSED}
      agenda={<p className="text-ui text-muted-foreground">{AGENDA_LATER}</p>}
      soFar={<p className="text-ui text-muted-foreground">{SO_FAR_LATER}</p>}
    >
      {children}
    </MeetingFrame>
  )

  const skeleton = (label: string) =>
    waitingFrame(
      <Pending label={label}>
        <div className="flex flex-col gap-4">
          <SkeletonCard lines={4} />
          <SkeletonLines count={3} />
        </div>
      </Pending>,
    )

  if (current.isPending) return skeleton(LOADING_MEETING)
  if (current.isError) {
    return waitingFrame(
      <ErrorState
        error={current.error}
        context={MEETING_NOT_LOADED}
        onRetry={() => {
          void current.refetch()
        }}
      />,
    )
  }

  const { meeting, can_run: canRun } = current.data
  if (meeting) {
    return <MeetingScreen key={meeting.id} meeting={meeting} canRun={canRun && meeting.can_run} />
  }

  // A link that starts the meeting shows it starting, never "No meeting is running." first.
  const linkStarting =
    (wantsStart && canRun && starter.isIdle) || (starter.isPending && starter.variables === 'link')
  if (linkStarting) return skeleton(STARTING)
  const starting = starter.isPending
  return waitingFrame(
    <div className="flex flex-col gap-4">
      {starter.isError ? (
        // Its Try again is the one Start meeting while the start has failed.
        <ErrorState
          error={starter.error}
          context={NOT_STARTED}
          retryLabel={START_MEETING}
          onRetry={() => {
            start('button')
          }}
        />
      ) : null}
      <EmptyState
        icon={ICONS.startMeeting}
        title={NO_MEETING_RUNNING}
        description={canRun ? NO_MEETING_START : NO_MEETING_WAIT}
        action={
          <div className="flex flex-wrap items-center gap-3">
            {canRun && !starter.isError ? (
              <Button
                type="button"
                disabled={starting}
                aria-busy={starting || undefined}
                onClick={() => {
                  start('button')
                }}
              >
                <ICONS.startMeeting aria-hidden="true" />
                {START_MEETING}
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link to={STRATEGY_MEETING_PATH}>
                <MARK_ICONS.back aria-hidden="true" />
                {KEY_PROJECTS}
              </Link>
            </Button>
          </div>
        }
      />
      <p role="status" className="sr-only">
        {starting ? STARTING : ''}
      </p>
    </div>,
  )
}

/**
 * For a teammate with the Join tick alone: the screen is the person running the meeting's, and
 * the tab is theirs on Key projects. Calm, with no lock: nothing is missing that a tick would fix.
 */
function ChairOnly() {
  return (
    <EmptyState
      icon={ICONS.startMeeting}
      headingLevel={1}
      title={CHAIR_ONLY}
      description={CHAIR_ONLY_LINE}
      action={
        <Button asChild variant="outline">
          <Link to={STRATEGY_MEETING_PATH}>
            <MARK_ICONS.back aria-hidden="true" />
            {KEY_PROJECTS}
          </Link>
        </Button>
      }
    />
  )
}

export default function MeetingPage() {
  // Outside the app frame, the refusal keeps a page's margin; the screen itself reaches the edges.
  const runs = useCan(RUN_TICK)
  const joins = useCan(...STRATEGY_TICKS)
  return (
    <div className={runs ? undefined : 'p-4 sm:p-6'}>
      {joins && !runs ? (
        <ChairOnly />
      ) : (
        <FeatureGuard feature={RUN_TICK} page={STRATEGY_MEETING}>
          <MeetingLoader />
        </FeatureGuard>
      )}
    </div>
  )
}
