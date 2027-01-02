/**
 * "Draft it" on a meeting with no pre-read yet (PLAN-V17 "The screens", part 5): it starts the
 * form, then opens its page. While the server answers, the row already says "Drafting"
 * (`pending`). If it says no, the row goes back and a toast says why. Meetings' rows and Home's
 * "Upcoming meetings" card (T3-11) each hold their own, so one row's press never moves another.
 *
 * On Calendar it stays on the page (`stay`, PLAN-V41 T2-4): the card there says "Drafting" itself,
 * and moves to Ready by itself.
 */
import { useNavigate } from 'react-router'
import { useStartMeetingForm } from '@/api/hooks/meetings'
import type { MeetingFormStart, MeetingItem } from '@/api/types'
import { useCanWrite } from '@/auth/can'
import { toastProblem } from '@/lib/problems'
import { preReadHref } from './params'

export interface DraftIt {
  /**
   * The server is starting the form: the row says Drafting. With `stay`, also once it has started,
   * until the row itself has its pre-read.
   */
  pending: boolean
  /** Only a HubSpot meeting can be drafted from its row: a typed one always has its form. */
  possible: boolean
  draft: () => void
}

export interface DraftItOptions {
  /** Stay on this page once it has started, instead of opening the pre-read's. */
  stay?: boolean
}

/** Starts the pre-read of one meeting, from what the server needs of it. Null: it can't have one. */
export function useDraftFor(
  body: MeetingFormStart | null,
  { stay = false }: DraftItOptions = {},
): DraftIt {
  const start = useStartMeetingForm()
  const canWrite = useCanWrite('companies.meetings')
  const navigate = useNavigate()
  return {
    pending: start.isPending || (stay && start.isSuccess),
    possible: canWrite && body !== null,
    draft: () => {
      if (body === null) return
      // Staying: a refusal is told even when the card it was pressed on is gone by then.
      if (stay) start.mutateAsync(body).catch(toastProblem)
      else {
        start.mutate(body, {
          onSuccess: (form) => {
            void navigate(preReadHref(form.id))
          },
          onError: toastProblem,
        })
      }
    },
  }
}

export function useDraftIt(item: MeetingItem): DraftIt {
  // The server reads a HubSpot meeting's own place; `where` must still be sent.
  return useDraftFor(
    item.typed || item.meeting.id === ''
      ? null
      : { meeting_id: item.meeting.id, where: item.meeting.where },
  )
}
