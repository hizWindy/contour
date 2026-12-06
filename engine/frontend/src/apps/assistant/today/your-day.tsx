/**
 * Your day (PLAN-V33 T4-3, choice 21): today's meetings on a short timeline, tall beside Next up on
 * a laptop.
 *
 * - **Each meeting** shows its time, its company and title, who is coming, the deal's value and
 *   stage, and the pre-read's state, its dot always with its words ("● Pre-read ready", "○
 *   Pre-read not started").
 * - **The "now" line** sits before the first meeting that hasn't started, in the ink, with the time:
 *   no colour, which choice 28 keeps for what is overdue or Off track. It moves on each minute.
 * - **One quiet button** a meeting: Open the pre-read, or Draft the pre-read for a meeting with none.
 *   Next up's is the page's one Navy button.
 * - **Tomorrow is folded:** "Tomorrow: 2 more". Its meetings are rows for J and K only while open.
 * - **No meeting today:** one quiet line, "No meetings today.", with tomorrow's still folded under.
 */
import { ChevronRight, Users } from 'lucide-react'
import { Fragment, useId } from 'react'
import type { TodayMeeting } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { dealLineOf } from './context'
import { ActButton, RowShell, type RowBase } from './row-shell'
import { meetingRowId, nowLineAt, preReadStateOf, type TodayRow } from './rows'
import { Tile, TileLine } from './tile'
import {
  attendeesWords,
  NO_MEETINGS_TODAY,
  NOW,
  PRE_READ_DOTS,
  PRE_READ_STATES,
  tomorrowMoreWords,
  WHO_IS_COMING,
  YOUR_DAY,
} from './words'

/** One meeting on the timeline: its time, then what it is, then its one quiet button. */
function DayMeeting({
  meeting,
  drafting,
  ...base
}: RowBase & { meeting: TodayMeeting; drafting: boolean }) {
  const labelId = useId()
  const timeId = useId()
  const time = formatTime(meeting.starts_at)
  const state = preReadStateOf(meeting, drafting)
  const names = (meeting.attendees ?? []).map((one) => one.name)
  const deal = dealLineOf(meeting.context)
  const context = `: ${meeting.company.name}, ${time}`
  return (
    <RowShell
      {...base}
      labelledBy={`${timeId} ${labelId}`}
      words={
        <div className="flex min-w-0 items-start gap-3">
          <p
            id={timeId}
            className="w-16 shrink-0 pt-0.5 text-caption text-muted-foreground tabular-nums"
          >
            {time}
          </p>
          <div className="flex min-w-0 flex-col gap-0.5 border-l pl-3">
            <p id={labelId} className="font-semibold break-words text-foreground">
              {meeting.company.name}
            </p>
            {meeting.title.trim() ? (
              <p className="line-clamp-2 break-words text-foreground">{meeting.title}</p>
            ) : null}
            {names.length > 0 ? (
              <p className="flex items-start gap-1.5 text-caption break-words text-muted-foreground">
                <Users aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  <span className="sr-only">{WHO_IS_COMING} </span>
                  {attendeesWords(names)}
                </span>
              </p>
            ) : null}
            {deal ? <p className="text-caption text-muted-foreground">{deal}</p> : null}
            <p data-slot="pre-read-state" className="text-caption text-muted-foreground">
              <span aria-hidden="true">{PRE_READ_DOTS[state]}</span> {PRE_READ_STATES[state]}
            </p>
          </div>
        </div>
      }
      buttons={base.main ? <ActButton act={base.main} context={context} /> : null}
    />
  )
}

/** The "now" line: the time in the ink, and a hairline across. */
function NowLine({ now }: { now: Date }) {
  const time = formatTime(now)
  return (
    <li data-slot="now-line" className="flex items-center gap-3 px-4 py-1.5 sm:px-6">
      <span className="w-16 shrink-0 text-caption font-semibold text-foreground tabular-nums">
        {NOW}
        <span className="sr-only">, {time}</span>
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-foreground" />
    </li>
  )
}

export interface YourDayTileProps {
  meetings: readonly TodayMeeting[]
  tomorrow: readonly TodayMeeting[]
  tomorrowOpen: boolean
  onTomorrowOpen: (open: boolean) => void
  now: Date
  /** The id of the meeting whose pre-read is being started now. */
  draftingId: string | null
  rowProps: (row: TodayRow) => RowBase
  className?: string
}

export function YourDayTile({
  meetings,
  tomorrow,
  tomorrowOpen,
  onTomorrowOpen,
  now,
  draftingId,
  rowProps,
  className,
}: YourDayTileProps) {
  const at = nowLineAt(meetings, now)
  const row = (meeting: TodayMeeting) => {
    const one: TodayRow = { kind: 'meeting', id: meetingRowId(meeting), meeting }
    return (
      <DayMeeting
        {...rowProps(one)}
        meeting={meeting}
        drafting={meeting.id !== null && draftingId === meeting.id}
      />
    )
  }
  return (
    <Tile name="your-day" title={YOUR_DAY} className={className}>
      {meetings.length === 0 ? (
        <TileLine serif>{NO_MEETINGS_TODAY}</TileLine>
      ) : (
        <ol className="flex flex-col border-t py-1">
          {meetings.map((meeting, index) => (
            <Fragment key={meetingRowId(meeting)}>
              {index === at ? <NowLine now={now} /> : null}
              <li>{row(meeting)}</li>
            </Fragment>
          ))}
          {at === meetings.length ? <NowLine now={now} /> : null}
        </ol>
      )}
      {tomorrow.length > 0 ? (
        <Collapsible open={tomorrowOpen} onOpenChange={onTomorrowOpen} className="mt-auto border-t">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-slot="tomorrow"
              className="mx-2 my-2 touch:h-11 sm:mx-4"
            >
              <ChevronRight
                aria-hidden="true"
                className={cn('transition-transform duration-150', tomorrowOpen && 'rotate-90')}
              />
              {tomorrowMoreWords(tomorrow.length)}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ol className="flex flex-col divide-y border-t">
              {tomorrow.map((meeting) => (
                <li key={meetingRowId(meeting)}>{row(meeting)}</li>
              ))}
            </ol>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </Tile>
  )
}
