/**
 * A client meeting's one next step, as its one button (PLAN-V41 choice 15): "Draft it", "Open the
 * pre-read", "How did it go?", or "Log meeting" for one that wasn't booked in Contour. Notes that
 * only wait to be sent have "Check and send", to Call logs (T3-9). The server says which
 * (`MeetingRangeItem.button`), and gives a teammate's meeting none. The same on Board, in the
 * meeting's panel and in an event's small card. Its rules are in `use-next-step.ts`.
 *
 * - **"Draft it"** stays on the page. From the press the meeting says "Drafting" (`isDrafting`),
 *   until the server has its pre-read.
 * - **The focus stays** when the button turns into the next one, as "Draft it" turns into "Open the
 *   pre-read": it goes to the new button.
 * - **A Viewer** may open a pre-read, and nothing else.
 */
import { useId, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { preReadHref } from '@/apps/companies/meetings/params'
import type { DraftIt } from '@/apps/companies/meetings/use-draft-it'
import {
  CHECK_AND_SEND,
  DRAFT_IT,
  DRAFT_IT_NOTE,
  LOG_MEETING,
  OPEN_PRE_READ,
} from '@/apps/companies/meetings/words'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SourceButton } from './booking/source-button'
import { HOW_DID_IT_GO } from './booking/words'
import { useMeetingActions, type MeetingActions } from './meeting-actions'
import { hasNextStep, waitsIn } from './use-next-step'
import { DRAFTING } from './view-words'

/**
 * How long a link that took a button's place waits before it answers. "Open the pre-read" comes
 * where "Draft it" was, so a double press would leave the page (PLAN-V41 T2-11).
 */
const SETTLES_MS = 500

function StepButton({
  item,
  draftIt,
  context,
  actions,
  justCame,
  onPress,
}: NextStepProps & { actions: MeetingActions; justCame: () => boolean }) {
  const noteId = useId()
  const heard = <span className="sr-only">: {context}</span>
  if (item.button === 'draft_it') {
    const busy = draftIt.pending
    return (
      <>
        <Tooltip>
          <TooltipTrigger asChild>
            <SourceButton
              off={busy ? DRAFTING : null}
              aria-label={busy ? `${DRAFTING}: ${context}` : undefined}
              aria-describedby={noteId}
              onClick={draftIt.draft}
            >
              {DRAFT_IT}
              {heard}
            </SourceButton>
          </TooltipTrigger>
          <TooltipContent>{DRAFT_IT_NOTE}</TooltipContent>
        </Tooltip>
        {/* Beside the button, not in it: inside, it would be read as part of its name. */}
        <span id={noteId} className="sr-only">
          {DRAFT_IT_NOTE}
        </span>
      </>
    )
  }
  if (item.button === 'log_meeting') {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          onPress?.()
          actions.logMeeting?.(item)
        }}
      >
        {LOG_MEETING}
        {heard}
      </Button>
    )
  }
  const [to, words] =
    item.button === 'open_pre_read'
      ? [preReadHref(item.pre_read?.id ?? ''), OPEN_PRE_READ]
      : item.button === 'send_notes'
        ? [callLogsHref(waitsIn(item) ?? 'to_confirm'), CHECK_AND_SEND]
        : [actions.followUpHref(item.booking_id ?? ''), HOW_DID_IT_GO]
  return (
    <Button asChild variant="outline" size="sm">
      <Link
        to={to}
        // "How did it go?" opens over this page, which stays where it was.
        preventScrollReset={item.button === 'how_did_it_go'}
        // A link can be dragged, and nothing on Board can.
        draggable={false}
        onClick={(event) => {
          if (justCame()) event.preventDefault()
          else onPress?.()
        }}
      >
        {words}
        {heard}
      </Link>
    </Button>
  )
}

export interface NextStepProps {
  item: MeetingRangeItem
  draftIt: DraftIt
  /** What a screen reader hears after the button's words: "Northwind, Wed 2:00 pm". */
  context: string
  /** Runs before a button that leads somewhere else, like closing the small card it is in. */
  onPress?: () => void
}

export function NextStep(props: NextStepProps) {
  const actions = useMeetingActions()
  const box = useRef<HTMLSpanElement>(null)
  const focused = useRef(false)
  const { button } = props.item
  const came = useRef({ button, at: -Infinity })
  useLayoutEffect(() => {
    if (came.current.button !== button) came.current = { button, at: performance.now() }
  }, [button])
  useLayoutEffect(() => {
    if (!focused.current || document.activeElement !== document.body) return
    box.current?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true })
  })
  if (actions === null || !hasNextStep(props.item, actions)) return null
  return (
    <span
      ref={box}
      data-slot="next-step"
      data-button={props.item.button}
      className="inline-flex"
      onFocus={() => {
        focused.current = true
      }}
      onBlur={() => {
        focused.current = false
      }}
    >
      <StepButton
        {...props}
        actions={actions}
        justCame={() => performance.now() - came.current.at < SETTLES_MS}
      />
    </span>
  )
}
