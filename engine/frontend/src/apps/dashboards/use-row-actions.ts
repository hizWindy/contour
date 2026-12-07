/**
 * What a click on a dashboard row's button does (PLAN-V30 T4-1 to T4-3, choices 24 and 25). Which
 * button goes where is `actions.ts`; the buttons that only open a page (Call now, Open a deal, Move
 * the date) are links there, so they never come here.
 *
 * - **Draft a follow-up**, **Draft a nudge**, **Send the proposal** and **Set a reminder** open the
 *   Assistant's review card with the task drafted (`drafts.ts`). The rep checks it and sends it,
 *   with its 5 second hold and Undo.
 * - **Hand over to Ops** (PLAN-V35 T4-4) finds the won deal's job, or makes it from the deal, then
 *   opens it in Ops (`/ops/jobs?job=<id>`). The server makes one job a deal, so a second click
 *   says "This deal already has a job" and opens that one. Nothing goes to HubSpot.
 * - **Draft the pre-read** starts the meeting's pre-read, as Meetings' "Draft it" does, then opens
 *   its page to check and send. A meeting typed in (no HubSpot id) opens New pre-read on Meetings
 *   with the company filled in.
 * - **Draft all** for the biggest drop: follow-ups take turns in the Assistant's card
 *   (`draft-queue.ts`); pre-reads start one after another, then a toast says AI is drafting them
 *   and points to Meetings: "AI is drafting 4 pre-reads. Check each one on Meetings, then send it."
 * - **The quick actions that draft** (PLAN-V31 choice 29, `quick.ts`): "Draft all follow-ups" and
 *   "Nudge quiet deals" take turns in the Assistant's card the same way.
 *
 * Nothing is sent on its own. A refusal shows in a toast, in the server's words.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import type { SignIn } from '@/api/hooks/auth'
import { useStartMeetingForm } from '@/api/hooks/meetings'
import { useJobFromDeal } from '@/api/hooks/ops'
import { queryKeys } from '@/api/query'
import type { DashboardFunnel, DashboardFunnelStep, DashboardRow } from '@/api/types'
import { openCard, useOpenCard } from '@/apps/assistant/card/store'
import { MEETINGS_PATH, type NewPreReadState } from '@/apps/assistant/paths'
import { preReadHref } from '@/apps/companies/meetings/params'
import { jobHref } from '@/apps/ops/names'
import { changeDetail, toastProblem } from '@/lib/problems'
import { busyKey, DRAFT_ALL, draftRowsOf } from './actions'
import { cardChanged, startDrafts, stopDrafts, useDraftsRunning } from './draft-queue'
import { followUpDraft, nudgeDraft, proposalDraft, reminderDraft } from './drafts'
import type { QuickDrafts } from './quick'
import {
  DEAL_HAS_JOB,
  followUpsStart,
  JOB_ADDED,
  nudgesStart,
  nudgesStopped,
  OPEN_MEETINGS,
  preReadsFailed,
  preReadsOnMeetings,
  quickFollowUpsStopped,
} from './words'

export interface RowActions {
  /** The button under way (`busyKey`), or `DRAFT_ALL` while "Draft all" runs. */
  busy: string | null
  /** A row's button, by its action. */
  onRow: (row: DashboardRow, action: string) => void
  /** "Draft all" for a step: the biggest drop. */
  draftAll: (step: DashboardFunnelStep) => void
  /** A quick action's drafts, one card at a time: follow-ups or nudges. */
  draftEach: (kind: QuickDrafts, rows: readonly DashboardRow[]) => void
}

/** Whose drafts they are: the person signed in, or nobody while sign-in is off. */
function signedInAs(signIn: SignIn | undefined): string | null {
  return signIn?.state === 'signed_in' ? signIn.user.id : null
}

export function useRowActions(funnel: DashboardFunnel | null): RowActions {
  const navigate = useNavigate()
  const client = useQueryClient()
  const start = useStartMeetingForm()
  const fromDeal = useJobFromDeal()
  const [busy, setBusy] = useState<string | null>(null)
  const running = useDraftsRunning()
  const request = useOpenCard()

  // Each change of the Assistant's card moves the follow-ups' turns on, or ends them.
  useEffect(() => {
    const said = cardChanged(request)
    if (said) toast(said)
  }, [request])
  // Leaving the page ends the turns: the card open stays as it is.
  useEffect(() => stopDrafts, [])

  const by = (): string | null => signedInAs(client.getQueryData<SignIn>(queryKeys.auth.me()))

  const preRead = (row: DashboardRow): void => {
    if (row.form_id) {
      void navigate(preReadHref(row.form_id))
      return
    }
    if (!row.meeting_id) {
      const state: NewPreReadState = {
        newPreRead: { key: row.company.hubspot_id, name: row.company.name },
      }
      void navigate(MEETINGS_PATH, { state })
      return
    }
    setBusy(busyKey(row, 'draft_pre_read'))
    // The server reads a HubSpot meeting's own place; `where` must still be sent.
    start.mutate(
      { meeting_id: row.meeting_id, where: 'unknown' },
      {
        onSuccess: (form) => {
          void navigate(preReadHref(form.id))
        },
        onError: toastProblem,
        onSettled: () => {
          setBusy(null)
        },
      },
    )
  }

  /** The won deal's job, found or made, then opened in Ops. One job a deal, however many clicks. */
  const handOver = (row: DashboardRow): void => {
    if (!row.deal_id) return
    setBusy(busyKey(row, 'hand_over'))
    fromDeal
      .mutateAsync(row.deal_id)
      .then(({ job, made }) => {
        toast(made ? JOB_ADDED : DEAL_HAS_JOB)
        // The button stays busy while Ops opens, so a quick second click asks for nothing.
        void navigate(jobHref(job.id))
      })
      .catch((error: unknown) => {
        setBusy(null)
        toastProblem(error)
      })
  }

  const onRow = (row: DashboardRow, key: string): void => {
    const action = row.actions.find((one) => one.action === key)
    if (!action || busy !== null) return
    switch (action.action) {
      case 'draft_follow_up':
        openCard({ kind: 'draft', draft: followUpDraft(row, by()) })
        return
      case 'draft_nudge':
        openCard({ kind: 'draft', draft: nudgeDraft(row, by()) })
        return
      case 'send_proposal':
        openCard({ kind: 'draft', draft: proposalDraft(row, by()) })
        return
      case 'set_reminder':
        if (action.reminder) {
          openCard({ kind: 'draft', draft: reminderDraft(row, action.reminder, by()) })
        }
        return
      case 'hand_over':
        handOver(row)
        return
      case 'draft_pre_read':
        preRead(row)
        return
      case 'call_now':
      case 'open_deal':
      case 'move_date':
        // Links: the list opens them itself.
        return
    }
  }

  const draftPreReads = async (rows: readonly DashboardRow[]): Promise<void> => {
    setBusy(DRAFT_ALL)
    // AI drafts each one started here; one drafted already waits on Meetings as it is.
    let drafting = 0
    let ready = 0
    const failed: unknown[] = []
    for (const row of rows) {
      // One drafted already is on Meetings; a meeting typed in has its own pre-read.
      if (row.form_id) {
        ready += 1
        continue
      }
      if (!row.meeting_id) continue
      try {
        await start.mutateAsync({ meeting_id: row.meeting_id, where: 'unknown' })
        drafting += 1
      } catch (error) {
        failed.push(error)
      }
    }
    setBusy(null)
    if (drafting + ready > 0) {
      toast(preReadsOnMeetings(drafting, ready), {
        action: {
          label: OPEN_MEETINGS,
          onClick: () => {
            void navigate(MEETINGS_PATH)
          },
        },
      })
    }
    if (failed.length > 0) {
      toast.error(preReadsFailed(failed.length), {
        description: changeDetail(toApiProblem(failed[0])) ?? undefined,
      })
    }
  }

  const draftAll = (step: DashboardFunnelStep): void => {
    const kind = step.biggest_drop ? funnel?.draft_all?.action : undefined
    if (!kind || running || busy !== null) return
    const rows = draftRowsOf(step, kind)
    if (rows.length === 0) return
    if (kind === 'draft_follow_up') {
      const who = by()
      if (rows.length > 1) toast(followUpsStart(rows.length))
      startDrafts(rows.map((row) => followUpDraft(row, who)))
      return
    }
    if (kind === 'draft_pre_read') void draftPreReads(rows)
  }

  const draftEach = (kind: QuickDrafts, rows: readonly DashboardRow[]): void => {
    if (rows.length === 0 || running || busy !== null) return
    const who = by()
    if (kind === 'follow_up') {
      if (rows.length > 1) toast(followUpsStart(rows.length))
      startDrafts(
        rows.map((row) => followUpDraft(row, who)),
        quickFollowUpsStopped,
      )
      return
    }
    if (rows.length > 1) toast(nudgesStart(rows.length))
    startDrafts(
      rows.map((row) => nudgeDraft(row, who)),
      nudgesStopped,
    )
  }

  return { busy: running ? DRAFT_ALL : busy, onRow, draftAll, draftEach }
}
