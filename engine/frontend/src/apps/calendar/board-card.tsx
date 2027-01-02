/**
 * A client meeting on Board (PLAN-V41 T2-4, choice 15): who it is with, when it is, and its one
 * next step. The name is a link to the meeting's panel, and the whole card reaches it. Nobody drags
 * a card: it moves when its step does.
 *
 * - **"Draft it"** stays on the page. The card says "Drafting" from the press until the pre-read is
 *   ready, and then it is in "Ready".
 * - **A card with no button** says why where that isn't plain: "No pre-read needed".
 * - **"Join"** sits beside its step, on my own online meeting (T2-8). It is no step: it never moves
 *   the card.
 * - **On My team and All** it says whose it is.
 */
import { useId } from 'react'
import { Link } from 'react-router'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { joinMeeting } from './join'
import { JoinLink } from './join-link'
import { useMeetingActions } from './meeting-actions'
import { NextStep } from './next-step'
import { CardMark } from './status-marks'
import { hasNextStep, isDrafting, useDraftHere } from './use-next-step'
import { meetingName, whoseWords } from './view-words'

export function BoardCard({
  item,
  when,
  withWhose,
}: {
  item: MeetingRangeItem
  /** "Wed 2:00 pm". */
  when: string
  withWhose: boolean
}) {
  const whenId = useId()
  const actions = useMeetingActions()
  const draftIt = useDraftHere(item)
  const name = meetingName(item)
  const whose = withWhose ? whoseWords(item) : null
  const join = joinMeeting(item)
  return (
    <div
      data-slot="board-card"
      data-step={item.step}
      className="relative flex min-w-0 flex-col items-start gap-0.5 rounded-lg border bg-card p-3.5 transition-colors has-[[data-calendar-event]:hover]:bg-muted/50"
    >
      <Link
        to={actions?.hrefOf(item) ?? ''}
        preventScrollReset
        // A link can be dragged, and a card can't.
        draggable={false}
        data-calendar-event=""
        data-event-id={item.key}
        aria-describedby={whenId}
        // The whole card reaches it, and has its focus ring. Its button sits above. On touch the
        // link's own box is 44px too, in the room around the name, so the card stays as tall.
        className="max-w-full scroll-my-4 rounded-sm text-ui font-semibold break-words text-foreground outline-transparent after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring touch:-my-3 touch:py-3"
      >
        {name}
      </Link>
      <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
        <span id={whenId} className="tabular-nums">
          {whose === null ? when : `${when} · ${whose}`}
        </span>
        <CardMark item={item} drafting={isDrafting(item, draftIt)} />
      </span>
      {hasNextStep(item, actions) || join !== null ? (
        <span className="relative z-10 mt-2 inline-flex flex-wrap gap-2">
          <NextStep item={item} draftIt={draftIt} context={`${name}, ${when}`} />
          <JoinLink href={join} context={`${name}, ${when}`} />
        </span>
      ) : null}
    </div>
  )
}
