/**
 * Minutes (`/strategy-meeting/minutes`, PLAN-V38 T4-5 and T4-6, choices 26 to 28): "What happened,
 * and is it sent?". After the weekly strategy meeting, what was agreed, and one button that sends
 * the HubSpot tasks, the deal changes, a note on each deal and an email to each person.
 *
 * - **The four tiles** (`tiles.tsx`), then two tabs: the latest meeting, and the earlier ones,
 *   each folded (`earlier.tsx`).
 * - **The latest meeting:** "What goes out" (`goes-out.tsx`) on the left; on the right, what AI
 *   found in a transcript (`findings.tsx`), then the Summary (`summary.tsx`). One column on a
 *   tablet. On a phone the Summary comes first, then what goes out, folded, and the main button is
 *   pinned at the bottom (`useBarRoom`), solid, as everything but the tab's two bars (choice 32).
 * - **The send** (`send.tsx`): its words follow the ticks; nothing leaves for 5 seconds; after,
 *   the server's words and each part sent or failed, with Try again.
 * - **Upload a transcript** (`upload.tsx`): AI reads it once and adds what the live notes missed.
 * - **Who sees what:** either tick reads (choice 2), a Viewer too; the Run tick, not a Viewer, ticks
 *   and sends, once the meeting ended (the server's `can_send`). While the meeting is on, the page
 *   says so and links to it.
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonCard, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { melbourneDate } from '@/lib/format'
import { useBarRoom } from '@/lib/use-bar-room'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { ICONS, MARK_ICONS } from '../kit/icons'
import { TileRow } from '../kit/tile-row'
import { dayWords } from '../kit/words'
import {
  ACTIONS_PATH,
  MEETING_PATH,
  MINUTES,
  RUN_TICK,
  STRATEGY_MEETING,
  STRATEGY_TICKS,
  TAB_ICONS,
} from '../names'
import { ProjectPanelHost } from '../projects/panel-host'
import { EarlierMeetings } from './earlier'
import { FoundCard } from './findings'
import { GoesOut } from './goes-out'
import { allSent, canTick, partsOf, sendWords, tickedParts } from './parts'
import { EmailPreview } from './preview'
import {
  useMeetings,
  useMinutes,
  useUploadTranscript,
  type MeetingList,
  type Minutes,
} from './queries'
import { MainSend, SendOutcome } from './send'
import { SummaryCard } from './summary'
import { MinutesTiles } from './tiles'
import { UploadDialog } from './upload'
import { useMinutesSend } from './use-send'
import {
  EARLIER_MEETINGS,
  GO_TO_MEETING,
  JUST_ENDED,
  LATEST,
  LATEST_ON_NOW,
  LOAD_FAILED,
  LOADING,
  NO_MEETING,
  NO_MEETING_LINE,
  ON_NOW,
  ON_NOW_LINE,
  PAGE_LINE,
  SEE_ACTIONS,
  SEND_REGION,
  UPLOAD,
  WHICH_MEETING,
} from './words'

/** "Latest · just ended" for two hours after it ends. */
const JUST_ENDED_MS = 2 * 60 * 60 * 1000

function latestLine(minutes: Minutes, now: number): string {
  if (minutes.state === 'open') return LATEST_ON_NOW
  const ended = minutes.ended_at ? Date.parse(minutes.ended_at) : Number.NaN
  return Number.isFinite(ended) && now - ended < JUST_ENDED_MS ? JUST_ENDED : LATEST
}

function Header({ actions }: { actions?: ReactNode }) {
  return (
    <PageHeader
      icon={TAB_ICONS.minutes}
      title={MINUTES}
      description={PAGE_LINE}
      actions={actions}
    />
  )
}

/** The page's shape while it loads: the tiles in their row's grid, the two tabs, the columns. */
function MinutesPending() {
  return (
    <Pending label={LOADING}>
      <div className="flex flex-col gap-6">
        <TileRow>
          {[0, 1, 2, 3].map((index) => (
            <SkeletonCard key={index} lines={2} />
          ))}
        </TileRow>
        <SkeletonLines count={2} className="w-64 max-w-full" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SkeletonCard lines={6} />
          <SkeletonCard lines={5} />
        </div>
      </div>
    </Pending>
  )
}

function MinutesScreen() {
  const list = useMeetings()
  const latest = list.data?.meetings[0]
  const minutes = useMinutes(latest?.id)

  if (list.isPending || (latest && minutes.isPending)) {
    return (
      <>
        <Header />
        <MinutesPending />
      </>
    )
  }
  if (list.isError || minutes.isError) {
    return (
      <>
        <Header />
        <ErrorState error={list.error ?? minutes.error} context={LOAD_FAILED} />
      </>
    )
  }
  if (!latest || !minutes.data) {
    return (
      <>
        <Header />
        <EmptyState title={NO_MEETING} description={NO_MEETING_LINE} icon={ICONS.minutes} />
      </>
    )
  }
  // A new latest meeting starts with fresh ticks.
  return <LatestMinutes key={minutes.data.id} minutes={minutes.data} list={list.data} />
}

function LatestMinutes({ minutes, list }: { minutes: Minutes; list: MeetingList }) {
  const phone = useMediaQuery(PHONE)
  const runs = useCanWrite(RUN_TICK)
  const canSend = minutes.can_send && runs
  const ctl = useMinutesSend(minutes.id)
  const upload = useUploadTranscript()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [person, setPerson] = useState<string | null>(null)
  const [tab, setTab] = useState('latest')
  const outcome = useRef<HTMLDivElement>(null)
  const uploadButton = useRef<HTMLButtonElement>(null)
  const today = melbourneDate()
  // When the page opened, for "just ended": a page left open doesn't change its tab by itself.
  const [openedAt] = useState(() => Date.now())

  const parts = useMemo(() => partsOf(minutes.outgoing), [minutes.outgoing])
  const hubspotDown = minutes.outgoing.hubspot_words !== null
  const ticked = tickedParts(parts, ctl.unticked, hubspotDown)
  const keys = ticked.map((part) => part.key)
  const emails = parts.filter((part) => part.group === 'emails' && canTick(part, hubspotDown))
  const tickedEmails = ticked.filter((part) => part.group === 'emails')
  const open = minutes.state === 'open'
  const everythingSent = allSent(parts)
  const showMain = canSend && !everythingSent
  const reading = upload.isPending && upload.variables.meetingId === minutes.id
  const pinned = phone && showMain && tab === 'latest'
  const room = useBarRoom(pinned)

  // What the send did is said where it can be read, and the focus goes there.
  useEffect(() => {
    if (ctl.done || ctl.failure) outcome.current?.focus()
  }, [ctl.done, ctl.failure])

  const openUpload = (): void => {
    if (!upload.isPending) upload.reset()
    setUploadOpen(true)
  }

  const actions = (
    <>
      {canSend ? (
        <Button ref={uploadButton} type="button" variant="outline" onClick={openUpload}>
          <ICONS.uploadTranscript aria-hidden="true" />
          {UPLOAD}
        </Button>
      ) : null}
      {showMain && !phone ? <MainSend ctl={ctl} keys={keys} words={sendWords(ticked)} /> : null}
      {everythingSent ? (
        <Button asChild variant="outline">
          <Link to={ACTIONS_PATH}>{SEE_ACTIONS}</Link>
        </Button>
      ) : null}
    </>
  )

  const goesOut = (
    <GoesOut
      minutes={minutes}
      parts={parts}
      ticked={ticked}
      ctl={ctl}
      canSend={canSend}
      onPreview={setPerson}
      folded={phone}
    />
  )
  const found = (
    <FoundCard minutes={minutes} canSend={canSend} reading={reading} onUpload={openUpload} />
  )
  const summary = (
    <SummaryCard
      minutes={minutes}
      emails={emails}
      ticked={tickedEmails}
      ctl={ctl}
      canSend={canSend}
      onPreview={setPerson}
    />
  )

  return (
    <>
      <Header actions={canSend || everythingSent ? actions : undefined} />
      <SendOutcome ctl={ctl} ref={outcome} />
      <MinutesTiles minutes={minutes} parts={parts} />
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList
          aria-label={WHICH_MEETING}
          className="w-full justify-start group-data-horizontal/tabs:h-auto"
        >
          <MeetingTab
            value="latest"
            name={dayWords(minutes.meeting_on, today)}
            line={latestLine(minutes, openedAt)}
            active={tab === 'latest'}
          />
          <MeetingTab
            value="earlier"
            name={EARLIER_MEETINGS}
            line={list.words}
            active={tab === 'earlier'}
          />
        </TabsList>
        <TabsContent value="latest" className="flex flex-col gap-4">
          {open ? (
            <EmptyState
              title={ON_NOW}
              description={ON_NOW_LINE}
              icon={MARK_ICONS.live}
              action={
                <Button asChild variant="outline">
                  <Link to={MEETING_PATH}>{GO_TO_MEETING}</Link>
                </Button>
              }
            />
          ) : phone ? (
            <>
              {summary}
              {goesOut}
              {found}
            </>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
              {goesOut}
              <div className="flex min-w-0 flex-col gap-6">
                {found}
                {summary}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="earlier">
          <EarlierMeetings meetings={list.meetings.slice(1)} />
        </TabsContent>
      </Tabs>

      {pinned ? (
        <>
          {/* The page ends above the bar: a 44px button, the hold's line and the safe area. */}
          <div aria-hidden="true" className="h-[calc(6rem+env(safe-area-inset-bottom))] shrink-0" />
          <div
            ref={room}
            role="region"
            aria-label={SEND_REGION}
            data-slot="minutes-send-bar"
            className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <MainSend ctl={ctl} keys={keys} words={sendWords(ticked)} wide />
          </div>
        </>
      ) : null}

      {canSend ? (
        <>
          <EmailPreview
            minutes={minutes}
            person={person}
            onPerson={setPerson}
            unticked={ctl.unticked}
          />
          <UploadDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            meetings={list.meetings}
            meetingId={minutes.id}
            upload={upload}
            focusBack={uploadButton}
          />
        </>
      ) : null}
    </>
  )
}

/**
 * One tab: the meeting's day (or "Earlier meetings") over its line. Drawn again only when its own
 * words change: its sliding line follows a change of tab, and a re-draw while the page above it
 * moves (the send's words coming in) would slide it after its tab instead of moving with it.
 */
const MeetingTab = memo(function MeetingTab({
  value,
  name,
  line,
  active,
}: {
  value: string
  name: string
  line: string
  active: boolean
}) {
  return (
    <TabsTrigger
      value={value}
      // Both tabs as tall as the taller one, their words at the top, so the line under the picked
      // one sits on the list's own line when the other tab's words take more lines (a phone).
      className="h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0.5 self-stretch px-3 py-2 text-left whitespace-normal touch:min-h-11 focus-visible:outline-offset-[-2px] sm:flex-none"
    >
      <span className="text-ui font-semibold text-foreground">{name}</span>{' '}
      <span className="text-caption text-pretty text-muted-foreground">{line}</span>
      <TabIndicator group="minutes-tabs" active={active} />
    </TabsTrigger>
  )
})

export default function MinutesPage() {
  return (
    <FeatureGuard feature={STRATEGY_TICKS} page={STRATEGY_MEETING}>
      <ProjectPanelHost>
        <MinutesScreen />
      </ProjectPanelHost>
    </FeatureGuard>
  )
}
