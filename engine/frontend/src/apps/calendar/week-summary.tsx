/**
 * The week's Summary (PLAN-V41 T2-7, choices 18 and 19), at `/calendar?summary=<the week's Monday>`:
 * one line for the week, then each client meeting with its time, its company, what it's about, one
 * suggestion, where each line comes from, and its one next button. A panel beside the days on a
 * laptop, and a sheet from the bottom on a phone.
 *
 * - **It is written before anyone opens it,** by a morning job, so it opens with no wait and
 *   opening it asks AI nothing. The page reads it ahead, as it goes quiet and on the way to the
 *   button (`warmWeekSummary`).
 * - **The meetings are the ones of this moment,** each with the button that Board has for it. Only
 *   the lines are from before. "Meetings changed since this was written." says when they no longer
 *   fit, with "Write it again".
 * - **The button is there when it helps** (the server's `worth_it`): meetings changed, AI hasn't
 *   written it, or its last try went wrong. Else there is nothing to press.
 * - **While AI writes,** what was there stays under its steps: the summary from before, or code's
 *   own lines. With AI off, or when it failed, code's own lines are all there is, and the server
 *   says why in one line.
 * - **Each source opens** in HubSpot (for someone with a HubSpot user) or on its news page. A call, a
 *   meeting or a promise that has no page in HubSpot opens its client's page here, in the same tab
 *   (T2-11). With nowhere to go, its name is words.
 * - **A Viewer** reads, and has no button that starts something.
 * - **Every state:** a still shape after 200ms, a week with no meetings, a failed read with Try
 *   again, and someone without the Meetings tick, told who to ask.
 */
import { AlignLeft, Info } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  useWeekSummary,
  useWriteSummary,
  type MyWeekSummary,
  type SummaryMeeting,
  type SummarySource,
} from '@/api/hooks/week-summary'
import { noAccessWords, useCan, useCanWrite, usePlatformAdminName } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { AiMadeMark, AiWorking, aiTask } from '@/components/ai-working'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { companyHref } from '@/components/next-step'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { useMinute } from '@/lib/use-minute'
import { useOpenable } from '@/shell/can-open'
import { PanelShell } from './booking/panel-shell'
import { useMeetingActions } from './meeting-actions'
import { NextStep } from './next-step'
import { mondayOf, nowIn, safeZone } from './time'
import { useDraftHere } from './use-next-step'
import { MEETINGS_PAGE, NO_MEETINGS_YET } from './view-words'
import {
  dayAndTime,
  LOADING_SUMMARY,
  MEETINGS_CHANGED,
  nothingToSumUp,
  ON_THE_CLIENTS_PAGE,
  SUGGESTION,
  SUMMARY_FAILED,
  SUMMARY_READY,
  summaryTitle,
  weekOf,
  WHAT_ITS_ABOUT,
  WHAT_WE_KNOW,
  WRITE_IT_AGAIN,
  WRITE_IT_NOW,
  writtenLine,
} from './week-summary-words'

/** Where a line comes from: "Call, 11 Dec", as a link for someone who can open it. */
function Source({ source, client }: { source: SummarySource; client: string | null }) {
  const opensHubSpot = useOpensHubSpot()
  if (!source.url && client !== null) {
    return (
      <Link
        to={client}
        className="inline-flex max-w-full items-center rounded-sm text-muted-foreground underline decoration-input underline-offset-4 hover:text-foreground hover:decoration-current touch:min-h-11"
      >
        <span className="min-w-0 break-words">
          {source.label}
          <span className="sr-only">{` ${ON_THE_CLIENTS_PAGE}`}</span>
        </span>
      </Link>
    )
  }
  // Every other one but news is a page in HubSpot.
  if (!source.url || (source.kind !== 'news' && !opensHubSpot)) return <span>{source.label}</span>
  return (
    <SourceLink
      href={source.url}
      label={source.label}
      wrap
      className="text-muted-foreground decoration-input hover:text-foreground hover:decoration-current"
    />
  )
}

/** One line about a meeting: its name, its words, and where they come from under them. */
function Line({
  name,
  sources = [],
  client = null,
  children,
}: {
  name: string
  sources?: readonly SummarySource[]
  /** The client's page, for a source with no page of its own. Null: this person can't open it. */
  client?: string | null
  children: ReactNode
}) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="flex min-w-0 flex-col gap-0.5">
        <span className="break-words text-foreground">{children}</span>
        {sources.length > 0 ? (
          <span
            data-slot="summary-sources"
            className="flex flex-wrap gap-x-3 text-caption text-muted-foreground"
          >
            {sources.map((source) => (
              <Source
                key={`${source.kind} ${source.label} ${source.url ?? ''}`}
                source={source}
                client={client}
              />
            ))}
          </span>
        ) : null}
      </dd>
    </div>
  )
}

function Meeting({ one, zone }: { one: SummaryMeeting; zone: string }) {
  const { meeting } = one
  const actions = useMeetingActions()
  const draftIt = useDraftHere(meeting)
  const client = useOpenable()(meeting.company_key && companyHref(meeting.company_key))
  const when = dayAndTime(meeting.starts_at, zone)
  const name = meeting.company_name?.trim() ? meeting.company_name : meeting.title
  return (
    <li data-slot="summary-meeting" className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <h3 className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-4">
        <span className="text-muted-foreground tabular-nums">{when}</span>
        {actions ? (
          <Link
            to={actions.hrefOf(meeting)}
            // Its panel opens over this page, which stays where it was.
            preventScrollReset
            className="inline-flex min-w-0 items-center justify-self-start rounded-sm font-semibold text-foreground underline decoration-input underline-offset-4 hover:decoration-current touch:min-h-11"
          >
            <span className="min-w-0 break-words">{name}</span>
          </Link>
        ) : (
          <span className="min-w-0 font-semibold break-words text-foreground">{name}</span>
        )}
      </h3>
      <dl className="flex flex-col gap-3">
        <Line name={WHAT_ITS_ABOUT} sources={one.about_sources} client={client}>
          {one.about}
        </Line>
        {one.suggestion ? (
          <Line name={SUGGESTION} sources={one.suggestion_sources} client={client}>
            {one.suggestion}
          </Line>
        ) : one.known ? (
          <Line name={WHAT_WE_KNOW}>{one.known}</Line>
        ) : null}
      </dl>
      <NextStep item={meeting} draftIt={draftIt} context={`${name}, ${when}`} />
    </li>
  )
}

/** A quiet line about the summary itself. */
function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex min-w-0 items-start gap-1.5 text-caption text-pretty text-muted-foreground">
      <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

function Summary({ summary, today }: { summary: MyWeekSummary; today: string }) {
  const zone = safeZone(summary.time_zone)
  const mayWrite = useCanWrite('companies.meetings')
  const write = useWriteSummary(summary.week_start)
  const writing = summary.state === 'writing'
  const written =
    summary.ai_written && summary.written_at ? writtenLine(summary.written_at, zone, today) : null
  // The button leaves while AI writes, and the panel has the focus meanwhile. If the button comes
  // back, the focus goes to it, unless the person went on to something else.
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pressed = useRef(false)
  useEffect(() => {
    if (!pressed.current) return
    if (!writing) pressed.current = false
    const panel = box.current?.closest<HTMLElement>('[role="dialog"]')
    const on = document.activeElement
    if (on === document.body || on === panel) {
      ;(button.current ?? panel)?.focus({ preventScroll: true })
    }
  }, [writing])
  const offer = mayWrite && !writing && summary.worth_it
  const again =
    offer && summary.can_write ? (
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        aria-disabled={write.isPending || undefined}
        onClick={() => {
          if (write.isPending) return
          pressed.current = true
          write.mutate(undefined, {
            onError: (problem) => {
              pressed.current = false
              toastProblem(problem)
            },
          })
        }}
      >
        {summary.ai_written ? WRITE_IT_AGAIN : WRITE_IT_NOW}
      </Button>
    ) : null
  const line = written ? <AiMadeMark words={written} /> : null
  const changed = summary.changed && !writing ? <Note>{MEETINGS_CHANGED}</Note> : null
  return (
    <div ref={box} className="flex flex-col gap-5 text-ui">
      <div className="flex flex-col gap-3">
        {summary.week ? (
          <p data-slot="summary-week" className="text-body text-pretty text-foreground">
            {summary.week}
          </p>
        ) : null}
        {summary.notes.map((note) => (
          <Note key={note}>{note}</Note>
        ))}
        {changed ? line : null}
        {line || again ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {changed ?? line ?? <span />}
            {again}
          </div>
        ) : null}
        {/* The limit says itself. Every other reason is in the notes already. */}
        {offer && summary.writes_left <= 0 && summary.why_not ? (
          <Note>{summary.why_not}</Note>
        ) : null}
        {writing ? (
          <div className="rounded-lg border bg-card p-4">
            <AiWorking
              {...aiTask('week_summary', weekOf(summary.week_start))}
              state="working"
              stage={summary.stage}
            />
          </div>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y border-t pt-5">
        {summary.meetings.map((one) => (
          <Meeting key={one.meeting.key} one={one} zone={zone} />
        ))}
      </ul>
    </div>
  )
}

/** "The summary is ready.", once, for a screen reader: AI's own line has gone by then. */
function Said({ state }: { state: MyWeekSummary['state'] | undefined }) {
  const [was, setWas] = useState(state)
  const [said, setSaid] = useState('')
  if (was !== state) {
    setWas(state)
    setSaid(was === 'writing' && state === 'ready' ? SUMMARY_READY : '')
  }
  return (
    <p aria-live="polite" className="sr-only">
      {said}
    </p>
  )
}

export interface WeekSummaryPanelProps {
  /** The week to sum up, by its Monday. Null: closed. */
  week: string | null
  /** The page's time zone, until the summary says the person's own. */
  zone: string
  /**
   * Why client meetings may be missing, in the server's words. A week that has none then isn't known
   * to be empty.
   */
  missing?: string | null
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}

export default function WeekSummaryPanel({
  week,
  zone,
  missing = null,
  onClose,
  returnFocus,
}: WeekSummaryPanelProps) {
  const allowed = useCan('companies.meetings')
  const adminName = usePlatformAdminName()
  // The last week it showed, so its words stay while the panel leaves.
  const [shown, setShown] = useState(week)
  if (week !== null && week !== shown) setShown(week)
  const query = useWeekSummary(allowed ? week : null)
  const now = useMinute()
  const summary = query.data
  const today = nowIn(now, safeZone(summary?.time_zone ?? zone)).day
  const monday = shown ?? mondayOf(today)

  let body: ReactNode = null
  if (!allowed) {
    body = <p className="text-ui text-foreground">{noAccessWords(MEETINGS_PAGE, adminName)}</p>
  } else if (summary?.state === 'no_meetings') {
    body = (
      <EmptyState
        // The same words as Table and Board, while it isn't known that there are none.
        title={missing ? NO_MEETINGS_YET : nothingToSumUp(monday === mondayOf(today))}
        description={missing ?? undefined}
        headingLevel={3}
      />
    )
  } else if (summary?.state === 'signed_out') {
    body = <p className="text-ui text-foreground">{summary.why_not}</p>
  } else if (summary) {
    body = <Summary key={summary.week_start} summary={summary} today={today} />
  } else if (query.isError) {
    body = (
      <ErrorState
        error={query.error}
        context={SUMMARY_FAILED}
        onRetry={() => void query.refetch()}
      />
    )
  } else {
    body = (
      <Pending label={LOADING_SUMMARY}>
        <div className="flex flex-col gap-5">
          <SkeletonLines count={2} />
          <SkeletonLines count={4} />
          <SkeletonLines count={4} />
        </div>
      </Pending>
    )
  }
  return (
    <PanelShell
      open={week !== null}
      onClose={onClose}
      slot="summary"
      icon={AlignLeft}
      title={summaryTitle(monday, today)}
      returnFocus={returnFocus}
    >
      {body}
      <Said state={summary?.state} />
    </PanelShell>
  )
}
