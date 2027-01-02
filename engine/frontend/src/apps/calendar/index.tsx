/**
 * The Calendar tab (PLAN-V35 T6-9, choices 44 and 47; PLAN-V41 T2-2 to T2-5, choices 10 to 17 and
 * 28): a person's own events in Outlook and their client meetings, for a day, a week or a month.
 * Behind the "Book meetings in Outlook" tick.
 *
 * **The view** is in the address (`params.ts`, `use-view.ts`), so a link or a reload shows the same
 * one, and the last choice is kept in the browser. `views.tsx` has the controls. **Three looks**
 * draw the days: Calendar (`calendar-look.tsx`), Table (`table.tsx`) and Board (`board.tsx`). The
 * last two hold client meetings only, so they need the Meetings tick too.
 *
 * **Two reads fill it** (`use-days.ts`): Outlook's own events, and client meetings from our own
 * copy, for someone with the Meetings tick too. One meeting is one box (`client-meetings.ts`). Both
 * are waited for, so the days fill once. One of ours that fails is not waited for. Both stay asked
 * for in every look, so a switch of look asks for nothing. My team's or everyone's meetings are a
 * third, once Table or Board asks for them.
 *
 * **Each state has its own words,** in the Calendar look:
 *
 * - **Not connected, or Microsoft refused the saved sign-in:** client meetings and one line, with
 *   "Connect Outlook" where "Book a meeting" would be. Without the Meetings tick there is nothing
 *   to show yet, so it is the Connect prompt.
 * - **Off** (Contour's Microsoft app isn't there yet): client meetings and one line, with no
 *   button, since none could work. Without the tick, "Calendar isn't set up yet."
 * - **Outlook didn't answer** (503): client meetings and one line with Try again. Without the tick,
 *   the server's words with Try again. The days' buttons stay, so others can be tried.
 * - **Our own read failed:** Outlook's events and one line with Try again.
 * - **Client meetings may be missing** (T2-11), like for an account with no HubSpot user: the same
 *   line in the server's words that Table and Board have, and never "No client meetings".
 * - **No access:** the shared "Not open to you" page, for someone without the tick.
 *
 * While the days are on their way the grid's own shape shows, so nothing jumps when they come. If
 * the frame already knows the person isn't connected (`frame.tsx` reads that once a visit), the
 * page opens that way at once.
 *
 * Times are the person's Outlook time zone's. When that isn't the browser's clock, the page says
 * which zone it is. A Viewer may look, but can't connect, which changes something: they are told
 * that, and not to connect.
 *
 * **The line at the top** (T2-5, choice 17) is always about me and now, whatever days or people are
 * on the screen: my next client meeting, how many I have this week, the pre-reads still missing, the
 * follow-ups waiting, and my deals with no next meeting (`at-a-glance.tsx`). Without the Meetings
 * tick, or when our own read failed, the page's description is in its place.
 *
 * **Booking** (PLAN-V35 T6-4, T6-7 and T6-8): "Book a meeting" is the page's one Navy button, for
 * someone connected who may change things (the key N). What opens over the page is in
 * `overlays.tsx`. Bookings to finish (Outlook never confirmed, or HubSpot's half is missing) sit
 * above the days until they are done. A booking on its way (PLAN-V41 T1-2) is on its day from the
 * moment the server's check has its time, marked "Booking…".
 *
 * **Summary** (T2-7, choice 18) is in the header, before "Book a meeting", for someone with the
 * Meetings tick: what this week's client meetings are about, written before anyone asks
 * (`week-summary.tsx`). On another week it opens that one.
 *
 * **A click on an empty time** opens the booking form on it, and each day has its own "Book" (T2-10,
 * `empty-times.tsx`), once the days are known.
 */
import { useQueryClient } from '@tanstack/react-query'
import { AlignLeft, CalendarDays, CalendarPlus } from 'lucide-react'
import {
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { outlookReadAgain } from '@/api/hooks/bookings'
import { syncWeek, useOutlookConnection, type OutlookState } from '@/api/hooks/calendar'
import { isMeetingFormsOff, useSyncMeetings, type MeetingRangeItem } from '@/api/hooks/meetings'
import { useDealsAfterSync } from '@/api/hooks/no-next-meeting'
import { useCan, useCanWrite, usePlatformAdminName, viewerReadOnlyWords } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { whenIdle } from '@/lib/idle'
import { toastProblem } from '@/lib/problems'
import { useMediaQuery } from '@/lib/use-media-query'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { AtAGlance, AtAGlancePending } from './at-a-glance'
import { hasFacts } from './at-a-glance-facts'
import { EventActionsContext } from './booking/event-actions'
import { useOnItsWay } from './booking/on-its-way'
import { withOnItsWay } from './booking/on-the-week'
import { UnfinishedBookings } from './booking/unfinished'
import { warmBooking } from './booking/warm'
import { CalendarLook } from './calendar-look'
import type { ClientListProps } from './client-list'
import { withClientMeetings } from './client-meetings'
import { ConnectButton } from './connect'
import { FailedDays, type TryAgain } from './failed-days'
import { ClientLook } from './late'
import { Line } from './line'
import { MeetingActionsContext } from './meeting-actions'
import { useOverlays } from './overlays'
import { usePageKeys } from './page-keys'
import { whoFrom, withWho } from './params'
import { ReturnNote } from './return-note'
import {
  browserZone,
  clockMinutes,
  nowIn,
  safeZone,
  sameClock,
  timeWords,
  wallTime,
  zoneWords,
} from './time'
import { AskedContext, useAddress, useAsked } from './use-address'
import { useClientDays, useOutlookDays } from './use-days'
import { useFailure } from './use-failure'
import { useReturnWords } from './use-return-words'
import { useSummaryAhead } from './use-summary'
import { useCalendarView } from './use-view'
import { askedDays, GRID, weekToSumUp, type Look, type Span } from './view'
import {
  CONNECT_OUTLOOK,
  connectLine,
  LOADING_MEETINGS,
  MEETINGS_FAILED,
  MEETINGS_FAILED_LINE,
  NOTHING_YET,
  OFF_LINE,
  OUTLOOK_DOWN_LINE,
  reconnectLine,
  SUMMARY,
  zoneLine,
} from './view-words'
import { Views } from './views'
import { warmLook } from './warm-looks'
import { Whose } from './whose'
import {
  BOOK_A_MEETING,
  CALENDAR,
  checkedWords,
  CONNECT_TITLE,
  CONNECT_WORDS,
  OFF_TITLE,
  PAGE_DESCRIPTION,
  RECONNECT_TITLE,
  RECONNECT_WORDS,
  underTitle,
  WEEK_FAILED,
  zoneNote,
} from './words'

/** The looks of someone with the Meetings tick, and of everyone else (choice 11). */
const LOOKS: readonly Look[] = ['calendar', 'table', 'board']
const ONLY_CALENDAR: readonly Look[] = ['calendar']

/**
 * The Calendar look and the rows over it stay on one screen on a laptop: the height is the
 * window's, less the top bar, the page's header and the page's own margin. A line that comes over
 * the grid (Outlook isn't connected, the times are another zone's) takes its room from the grid, and
 * the page doesn't scroll. `scripts/calendar-week.js` checks it at 1440 by 900 and 1280 by 800.
 */
const ONE_SCREEN = 'lg:max-h-[max(26rem,calc(100dvh-13.5rem))]'
/** The same under the line at the top: the header is one row taller then, or two in a small window. */
const ONE_SCREEN_BELOW_LINE =
  'lg:max-h-[max(26rem,calc(100dvh-16rem))] xl:max-h-[max(26rem,calc(100dvh-14.25rem))]'

/** The Connect prompt, also for signing in again. A Viewer can't connect, and is told that. */
function ConnectPrompt({ title, words }: { title: string; words: string }) {
  const mayConnect = useCanWrite('calendar.book')
  const adminName = usePlatformAdminName()
  return mayConnect ? (
    <EmptyState icon={CalendarDays} title={title} description={words} action={<ConnectButton />} />
  ) : (
    <EmptyState
      icon={CalendarDays}
      title={NOTHING_YET}
      description={viewerReadOnlyWords(adminName)}
    />
  )
}

/** What shows for someone with nothing of Outlook and no client meetings: off, or Connect. */
function NoWeek({
  state,
  words,
}: {
  state: Exclude<OutlookState, 'connected'>
  words: string | null
}) {
  if (state === 'off') {
    return (
      <EmptyState
        icon={CalendarDays}
        title={OFF_TITLE}
        description={underTitle(OFF_TITLE, words) ?? undefined}
      />
    )
  }
  if (state === 'reconnect') {
    return <ConnectPrompt title={RECONNECT_TITLE} words={words ?? RECONNECT_WORDS} />
  }
  return <ConnectPrompt title={CONNECT_TITLE} words={CONNECT_WORDS} />
}

/** While a look's code is on its way, for the first time and with no head start. */
function LookPending() {
  return (
    <Pending label={LOADING_MEETINGS}>
      <Skeleton className="h-80 w-full rounded-lg" />
    </Pending>
  )
}

/** What shows while Outlook's events can't: why, in one line. */
function missingLine(state: Exclude<OutlookState, 'connected'>, span: Span): string {
  return state === 'off'
    ? OFF_LINE
    : state === 'reconnect'
      ? reconnectLine(span)
      : connectLine(span)
}

/** What Outlook said last, kept while the next days are on their way. */
interface Heard {
  zone: string | null
  state: OutlookState | null
}

function Calendar() {
  const client = useQueryClient()
  const back = useReturnWords()
  const now = useMinute()
  const allowed = useCan('calendar.book')
  const canWrite = useCanWrite('calendar.book')
  const hasMeetings = useCan('companies.meetings')
  const maySyncMeetings = useCanWrite('companies.meetings')
  const adminName = usePlatformAdminName()
  // What the frame already read, if it did: no request from here.
  const known = useOutlookConnection(false).data

  const [heard, setHeard] = useState<Heard>({ zone: null, state: null })
  const zone = safeZone(heard.zone ?? known?.time_zone ?? browserZone())
  const wall = nowIn(now, zone)

  const view = useCalendarView(wall.day, hasMeetings ? LOOKS : ONLY_CALENDAR)
  const { period } = view
  // Asked for only once the tick is known, so someone without it sends nothing.
  const outlook = useOutlookDays(period, wall.day, allowed)
  const mine = useClientDays(period, wall.day, { enabled: allowed && hasMeetings })
  // What went wrong stays said until the answer is here, so "Try again" keeps its place.
  const meetingsWrong = useFailure(mine.query, mine.range !== undefined)
  const meetingsOff = isMeetingFormsOff(mine.query.error ?? meetingsWrong?.error)
  const looks = hasMeetings && !meetingsOff ? LOOKS : ONLY_CALENDAR
  // Why client meetings may be missing, in the server's words. While it says so, nothing here says
  // that there are none.
  const missing = hasMeetings && !meetingsOff ? mine.latest?.sentence?.trim() || null : null
  const look = meetingsOff ? 'calendar' : view.look
  // Whose client meetings Table and Board show. Mine are always asked for, and the others' only
  // when picked.
  const [params, change] = useAddress()
  const who = whoFrom(params)
  const theirs = useClientDays(period, wall.day, {
    who,
    enabled: allowed && hasMeetings && who !== 'mine',
  })
  const list = who === 'mine' ? mine : theirs
  const listWrong = useFailure(list.query, list.range !== undefined)
  const week = outlook.query
  const data = week.data
  const outlookWrong = useFailure(week, data !== undefined)
  // Outlook's own zone wins. Our copy's is the same one, or Contour's while nobody knows.
  const zoneNow = data?.time_zone ?? heard.zone ?? mine.latest?.time_zone ?? null
  const stateNow = data?.state ?? heard.state
  if (zoneNow !== heard.zone || stateNow !== heard.state) {
    setHeard({ zone: zoneNow, state: stateNow })
  }
  const state = stateNow ?? known?.state
  const without = state === undefined || state === 'connected' ? null : state

  // The bookings on their way, drawn a moment after the press: the card starts to leave first.
  const ways = useDeferredValue(useOnItsWay())
  const range = mine.range
  const events = useMemo(
    () =>
      withOnItsWay(
        withClientMeetings(data?.events ?? [], range?.items ?? []),
        ways,
        askedDays(period),
        zone,
      ),
    // The period is made again on each draw: its first day and how many say which one it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, range, ways, period.from, period.asked, zone],
  )

  // "Today" on a list of days brings today to the top, also when it is somewhere in the list.
  const grid = useMediaQuery(GRID)
  const inList = look === 'calendar' && !grid && period.span !== 'day' && events.length > 0
  const [toToday, setToToday] = useState(0)
  const atToday = period.hasToday && !inList
  const goToday = (): void => {
    view.goToday()
    setToToday((times) => times + 1)
  }

  const bookButton = useRef<HTMLButtonElement>(null)
  const summaryButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // "+2 more" goes with its month, so the day it opened takes the focus to its own heading.
  const opening = useRef<string | null>(null)
  useEffect(() => {
    if (period.span !== 'day' || period.first !== opening.current) return
    opening.current = null
    heading.current?.focus()
  }, [period.span, period.first])
  const lastFocus = useRef<HTMLElement>(null)
  const findMeeting = (key: string): MeetingRangeItem | undefined =>
    [list.latest, mine.latest]
      .flatMap((on) => (on ? [...on.items, ...on.follow_ups, on.top.next] : []))
      .find((item): item is MeetingRangeItem => item?.key === key)
  const over = useOverlays({
    zone,
    now,
    ways,
    known: findMeeting,
    missing,
    focus: { bookButton, summaryButton, heading, lastRef: lastFocus },
  })

  const showBook = canWrite && without === null
  usePageKeys({
    n: showBook ? over.book : null,
    t: atToday ? null : goToday,
    d: () => {
      view.setSpan('day')
    },
    w: () => {
      view.setSpan('week')
    },
    m: () => {
      view.setSpan('month')
    },
  })

  // --- What is missing ---------------------------------------------------------------------------
  const outlookFailed = without === null && outlookWrong !== null
  const meetingsFailed = hasMeetings && !meetingsOff && meetingsWrong !== null
  // Client meetings are there, or on their way.
  const withMeetings = hasMeetings && !meetingsOff && !meetingsFailed
  const pending =
    (without === null && !outlookFailed && data === undefined) ||
    // One of ours that failed once is asked again behind what Outlook has.
    (withMeetings && range === undefined && (mine.query.failureCount === 0 || without !== null))
  const toDays = (): HTMLElement | null => heading.current
  const retry: TryAgain = {
    busy: (outlookFailed && week.isFetching) || (meetingsFailed && mine.query.isFetching),
    again: () => {
      if (outlookFailed) void week.refetch()
      if (meetingsFailed) void mine.query.refetch()
    },
    next: toDays,
  }

  // Nothing of Outlook's and nothing of ours: there are no days to show, only what to do about it.
  const nothing = without !== null && !withMeetings && !meetingsFailed
  // The page's one Navy button, kept from the first paint so nothing moves when the days come.
  const showConnect =
    canWrite && !nothing && (without === 'not_connected' || without === 'reconnect')

  // The other looks' code, got while the page is quiet, so a switch takes no time.
  const hasLooks = looks.length > 1
  useEffect(() => {
    if (!hasLooks) return undefined
    return whenIdle(() => {
      LOOKS.forEach(warmLook)
    })
  }, [hasLooks])

  // The line at the top: my last answer has it, whatever its days were.
  const facts = hasMeetings && !meetingsOff ? mine.latest : undefined
  const glance =
    facts && hasFacts(facts) ? (
      <AtAGlance glance={facts} today={wall.day} zone={zone} onFocus={over.onFocus} />
    ) : facts === undefined && withMeetings ? (
      <AtAGlancePending />
    ) : null

  useDealsAfterSync(mine.latest?.syncing === true)

  // What this week's client meetings are about, got ready while the page is quiet.
  const showSummary = hasMeetings && !meetingsOff
  const weekNow = weekToSumUp(period, wall.day)
  const warmSummary = useSummaryAhead(showSummary && !pending ? weekNow : null)

  // Outlook itself is asked again, and so is what else came from it: free times, and a clash. And
  // HubSpot's meetings, for someone who may ask for them.
  const syncMeetings = useSyncMeetings()
  const askHubSpot = withMeetings && maySyncMeetings
  const sync = (): void => {
    if (without === null) {
      void syncWeek(client, outlook.start, period.asked)
        .catch((error: unknown) => {
          toastProblem(error)
        })
        .finally(() => {
          outlookReadAgain(client)
        })
    }
    if (askHubSpot) syncMeetings.mutate(undefined, { onError: toastProblem })
  }
  const readAt =
    look === 'calendar' && without === null
      ? week.dataUpdatedAt > 0
        ? week.dataUpdatedAt
        : null
      : (list.latest?.checked_at ?? null)
  const checked = readAt === null ? null : wallTime(readAt, zone)

  // Say the zone only when its clock isn't this browser's during the days shown. Before they come,
  // the frame's read says the zone, so the note's line is there from the start.
  const zoneKnown = heard.zone !== null || Boolean(known?.time_zone)
  const shownFrom = data ?? list.range ?? range
  const ownClock =
    !zoneKnown ||
    sameClock(zone, browserZone(), shownFrom ? [shownFrom.starts_at, shownFrom.ends_at] : [now])

  // Table and Board: the same meetings, the same people and the same ways to start one.
  const clientList: ClientListProps = {
    period,
    zone,
    who,
    range: list.range,
    failed: listWrong ? (
      <FailedDays
        error={listWrong.error}
        context={MEETINGS_FAILED}
        retry={{
          busy: list.query.isFetching,
          again: () => void list.query.refetch(),
          next: toDays,
        }}
      />
    ) : null,
    whose: (
      <Whose
        who={who}
        team={(list.latest ?? mine.latest)?.team_state}
        onChange={(next) => {
          change((current) => withWho(current, next), {
            replace: true,
            preventScrollReset: true,
          })
        }}
      />
    ),
    book: showBook ? (
      <Button
        type="button"
        variant="outline"
        onPointerEnter={warmBooking}
        onFocus={warmBooking}
        onClick={over.book}
      >
        {BOOK_A_MEETING}
      </Button>
    ) : showConnect ? (
      <ConnectButton variant="outline" label={CONNECT_OUTLOOK} />
    ) : null,
    lastFocus,
  }

  let body: ReactNode
  if (nothing) {
    body = <NoWeek state={without} words={data?.error ?? known?.error ?? null} />
  } else if (look === 'calendar' && (outlookFailed || without !== null) && !withMeetings) {
    body = (
      <FailedDays
        error={(outlookFailed ? outlookWrong : meetingsWrong)?.error}
        context={WEEK_FAILED}
        retry={retry}
      />
    )
  } else if (look !== 'calendar') {
    body = (
      // One of its own for each, so a look whose code isn't here yet shows that at once, and the one
      // before it doesn't stay until it comes.
      <Suspense key={look} fallback={<LookPending />}>
        <ClientLook look={look} {...clientList} />
      </Suspense>
    )
  } else {
    body = (
      <CalendarLook
        period={period}
        // Both reads are waited for, so the days fill once.
        events={pending ? [] : events}
        zone={zone}
        dayStart={data ? clockMinutes(data.day_start) : null}
        dayEnd={data ? clockMinutes(data.day_end) : null}
        today={wall.day}
        nowMinutes={wall.minutes}
        pending={pending}
        outlook={without === null && !outlookFailed}
        missing={missing !== null}
        toToday={toToday}
        onOpenDay={(day) => {
          opening.current = day
          view.openDay(day)
        }}
        // Only what Outlook has read is known to be empty.
        onBook={showBook && !pending && !outlookFailed ? over.bookAt : null}
      />
    )
  }

  return (
    <EventActionsContext value={over.events}>
      <MeetingActionsContext value={over.meetings}>
        <PageHeader
          title={CALENDAR}
          icon={CalendarDays}
          description={glance ? undefined : PAGE_DESCRIPTION}
          below={glance}
          actions={
            showSummary || showBook || showConnect ? (
              <>
                {showSummary ? (
                  <Button
                    ref={summaryButton}
                    type="button"
                    variant="outline"
                    onPointerEnter={warmSummary}
                    onFocus={warmSummary}
                    onClick={() => {
                      over.sumUp(weekNow)
                    }}
                  >
                    <AlignLeft aria-hidden="true" />
                    {SUMMARY}
                  </Button>
                ) : null}
                {showBook ? (
                  <Button
                    ref={bookButton}
                    type="button"
                    aria-keyshortcuts="N"
                    onPointerEnter={warmBooking}
                    onFocus={warmBooking}
                    onClick={over.book}
                  >
                    <CalendarPlus aria-hidden="true" />
                    {BOOK_A_MEETING}
                    <Kbd aria-hidden="true" className="touch:hidden">
                      N
                    </Kbd>
                  </Button>
                ) : showConnect ? (
                  <ConnectButton label={CONNECT_OUTLOOK} />
                ) : null}
              </>
            ) : undefined
          }
        />
        {back.note ? <ReturnNote result={back.note} onClose={back.close} /> : null}
        <UnfinishedBookings enabled={allowed && state === 'connected'} canWrite={canWrite} />
        {nothing ? (
          body
        ) : (
          <section
            aria-labelledby="calendar-days"
            className={cn(
              'flex flex-col gap-3',
              look === 'calendar' && (glance ? ONE_SCREEN_BELOW_LINE : ONE_SCREEN),
            )}
            onFocus={over.onFocus}
          >
            <Views
              view={{ ...view, look }}
              looks={looks}
              today={wall.day}
              onToday={atToday ? null : goToday}
              heading={heading}
              onWarm={warmLook}
              sync={
                // Someone with no Outlook who may not ask HubSpot has nothing to sync.
                without === null || askHubSpot
                  ? {
                      busy:
                        week.isFetching || syncMeetings.isPending || list.latest?.syncing === true,
                      loading: pending || (look !== 'calendar' && list.range === undefined),
                      press: sync,
                      checked: checked ? checkedWords(timeWords(checked.minutes)) : null,
                    }
                  : null
              }
            />
            {ownClock ? null : (
              <p data-slot="zone-note" className="text-caption text-muted-foreground">
                {(without === null ? zoneNote : zoneLine)(
                  zoneWords(zone, shownFrom?.starts_at ?? now),
                )}
              </p>
            )}
            {look !== 'calendar' ? null : without !== null ? (
              <Line>
                {canWrite || without === 'off'
                  ? missingLine(without, period.span)
                  : viewerReadOnlyWords(adminName)}
              </Line>
            ) : outlookFailed && withMeetings ? (
              <Line trouble retry={retry}>
                {OUTLOOK_DOWN_LINE}
              </Line>
            ) : meetingsFailed && !outlookFailed ? (
              <Line trouble retry={retry}>
                {MEETINGS_FAILED_LINE}
              </Line>
            ) : null}
            {look === 'calendar' && missing !== null ? <Line>{missing}</Line> : null}
            {body}
          </section>
        )}
        {over.boxes}
      </MeetingActionsContext>
    </EventActionsContext>
  )
}

export default function CalendarPage() {
  const asked = useAsked()
  return (
    <FeatureGuard feature="calendar.book" page={CALENDAR}>
      <AskedContext value={asked}>
        <Calendar />
      </AskedContext>
    </FeatureGuard>
  )
}
