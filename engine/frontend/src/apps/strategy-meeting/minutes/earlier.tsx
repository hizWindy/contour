/**
 * Earlier meetings (PLAN-V38 choice 26): each one folded, newest first, with its day, who came,
 * BD this quarter then and how many of its actions are done. Open, it shows its summary's first
 * points and the actions it agreed, each done or not, read from the meeting when it opens.
 */
import { CircleCheck } from 'lucide-react'
import { m } from 'motion/react'
import { useId, useState } from 'react'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SmoothHeight } from '@/components/motion/smooth-height'
import { springs } from '@/components/motion/springs'
import { useTransition } from '@/components/motion/use-still'
import { centsToDecimal, formatMoney } from '@/lib/money'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { melbourneDate } from '@/lib/format'
import { ICONS, MARK_ICONS } from '../kit/icons'
import { dayWords } from '../kit/words'
import { ProjectName } from '../projects/panel-host'
import { useMeeting, type Meeting, type MeetingListItem } from './queries'
import {
  ACTIONS_AGREED,
  ACTIONS_FAILED,
  actionsDoneWords,
  CLOSED_WORD,
  DONE_WORD,
  earlierLine,
  LATE_WORD,
  LOADING_ACTIONS,
  NO_ACTIONS,
  NO_EARLIER,
  NO_EARLIER_LINE,
  OPEN_WORD,
} from './words'

export function EarlierMeetings({ meetings }: { meetings: readonly MeetingListItem[] }) {
  if (meetings.length === 0) {
    return (
      <EmptyState
        title={NO_EARLIER}
        description={NO_EARLIER_LINE}
        icon={ICONS.minutes}
        headingLevel={2}
      />
    )
  }
  return (
    <ul className="flex flex-col gap-3">
      {meetings.map((meeting) => (
        <EarlierMeeting key={meeting.id} meeting={meeting} />
      ))}
    </ul>
  )
}

function EarlierMeeting({ meeting }: { meeting: MeetingListItem }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  const turn = useTransition(springs.snappy)
  const today = melbourneDate()
  const bd = formatMoney(centsToDecimal(meeting.bd_now_cents), {
    currency: 'AUD',
    decimals: 0,
    compact: true,
  })
  const allDone = meeting.actions > 0 && meeting.actions_done === meeting.actions

  return (
    <li data-meeting={meeting.id} className="rounded-lg border bg-card">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => {
            setOpen(!open)
          }}
          className="flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-left transition-colors hover:bg-muted sm:px-5"
        >
          <span className="flex items-center gap-3">
            <m.span
              aria-hidden="true"
              className="flex shrink-0 text-muted-foreground"
              initial={false}
              animate={{ rotate: open ? 0 : -90 }}
              transition={turn}
            >
              <MARK_ICONS.fold className="size-4" />
            </m.span>
            <span className="text-body font-semibold text-foreground">
              {dayWords(meeting.meeting_on, today)}
            </span>
          </span>{' '}
          <span className="min-w-0 flex-[1_1_14rem] text-caption text-muted-foreground">
            {earlierLine(meeting.came, bd)}
          </span>{' '}
          <Badge variant={allDone ? 'pass' : 'outline'}>
            {allDone ? <CircleCheck aria-hidden="true" /> : <ICONS.actions aria-hidden="true" />}
            {actionsDoneWords(meeting.actions_done, meeting.actions)}
          </Badge>
        </button>
      </h3>
      <SmoothHeight>
        {open ? (
          <div id={bodyId} className="flex flex-col gap-4 px-4 pb-5 sm:pl-12">
            {meeting.points.length > 0 ? (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-ui text-pretty text-foreground">
                {meeting.points.map((point, index) => (
                  <li key={index} className="break-words">
                    {point}
                  </li>
                ))}
              </ul>
            ) : null}
            <AgreedActions meetingId={meeting.id} />
          </div>
        ) : null}
      </SmoothHeight>
    </li>
  )
}

function stateOf(action: Meeting['actions'][number]): {
  words: string
  variant: 'pass' | 'destructive' | 'drop' | 'outline'
} {
  if (action.status === 'done') return { words: DONE_WORD, variant: 'pass' }
  if (action.status === 'closed') return { words: CLOSED_WORD, variant: 'drop' }
  // A late action in Terracotta, a problem, as the tab's project rows mark one (`kit/project-row`).
  if (action.late) return { words: LATE_WORD, variant: 'destructive' }
  return { words: OPEN_WORD, variant: 'outline' }
}

/** The actions the meeting agreed, each with where it stands now. */
function AgreedActions({ meetingId }: { meetingId: string }) {
  const meeting = useMeeting(meetingId)
  const today = melbourneDate()
  if (meeting.isPending) {
    return (
      <Pending label={LOADING_ACTIONS}>
        <SkeletonLines count={3} />
      </Pending>
    )
  }
  if (meeting.isError) {
    return (
      <ErrorState
        error={meeting.error}
        context={ACTIONS_FAILED}
        onRetry={() => {
          void meeting.refetch()
        }}
      />
    )
  }
  const actions = meeting.data.actions
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-ui font-semibold text-balance text-foreground">{ACTIONS_AGREED}</h4>
      {actions.length === 0 ? (
        <p className="text-ui text-muted-foreground">{NO_ACTIONS}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {actions.map((action) => {
            const state = stateOf(action)
            const Mark =
              state.variant === 'pass'
                ? CircleCheck
                : state.variant === 'destructive'
                  ? MARK_ICONS.datePassed
                  : ICONS.actions
            return (
              <li key={action.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge variant={state.variant}>
                  <Mark aria-hidden="true" />
                  {state.words}
                </Badge>
                <span className="min-w-0 text-ui text-pretty break-words text-foreground">
                  {action.what}
                </span>
                <span className="text-caption text-muted-foreground">
                  {/* Its project's name opens the project's panel in place (PLAN-V40 choice 43). */}
                  {action.deal_name ? (
                    <>
                      <ProjectName id={action.project_id} name={action.deal_name} />
                      {' · '}
                    </>
                  ) : null}
                  {[action.owner?.name, `by ${dayWords(action.due_on, today)}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
