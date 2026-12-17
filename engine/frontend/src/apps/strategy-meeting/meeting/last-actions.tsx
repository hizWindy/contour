/**
 * The first step, "Last meeting's actions" (PLAN-V38 choice 24): what the last meeting agreed,
 * with the ticks from HubSpot ("Agreed on Tue 9 Dec · 5 of 7 done"). A task closed in HubSpot
 * shows as done here; nothing on this step changes HubSpot, so each tick is a mark, not a box.
 *
 * Each action has its state as an icon and a word (Done, Open, Late or Closed), what it was, and
 * who owns it with its day.
 */
import { useId } from 'react'
import { Badge } from '@/components/ui/badge'
import { formatShortDate } from '@/lib/format'
import { MARK_ICONS } from '../kit'
import { firstName } from '../kit/words'
import type { Meeting, MeetingAction } from './api'
import { MEETING_MARKS } from './marks'
import {
  ACTION_STATES,
  dueOnWords,
  LAST_ACTIONS,
  LAST_ACTIONS_LINE,
  NO_LAST_NEXT,
  ownerDayWords,
} from './words'

function ActionState({ action }: { action: MeetingAction }) {
  if (action.status === 'done') {
    return (
      <Badge variant="pass">
        <MEETING_MARKS.done aria-hidden="true" />
        {ACTION_STATES.done}
      </Badge>
    )
  }
  if (action.status === 'closed') {
    return (
      <Badge variant="drop">
        <MEETING_MARKS.closed aria-hidden="true" />
        {ACTION_STATES.closed}
      </Badge>
    )
  }
  if (action.late) {
    return (
      <Badge variant="destructive">
        <MARK_ICONS.datePassed aria-hidden="true" />
        {ACTION_STATES.late}
      </Badge>
    )
  }
  return (
    <Badge variant="outline">
      <MEETING_MARKS.notYet aria-hidden="true" />
      {ACTION_STATES.open}
    </Badge>
  )
}

export function LastActions({ last, today }: { last: Meeting['last']; today: string }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="meeting-last-actions"
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id={titleId} tabIndex={-1} className="text-title font-semibold text-balance">
          {LAST_ACTIONS}
        </h2>
        <p className="text-ui text-muted-foreground">{last.words}</p>
      </div>
      <p className="max-w-prose text-body text-pretty text-muted-foreground">{LAST_ACTIONS_LINE}</p>
      {last.actions.length > 0 ? (
        <ul className="flex flex-col">
          {last.actions.map((action) => (
            <li
              key={action.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t py-3 text-body"
            >
              <ActionState action={action} />
              <span className="min-w-0 flex-[1_1_16rem] text-pretty">{action.what}</span>
              <span className="text-caption text-muted-foreground">
                {ownerDayWords(
                  action.owner ? firstName(action.owner.name) : null,
                  dueOnWords(formatShortDate(action.due_on, today)),
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-muted-foreground">{NO_LAST_NEXT}</p>
      )}
    </section>
  )
}
