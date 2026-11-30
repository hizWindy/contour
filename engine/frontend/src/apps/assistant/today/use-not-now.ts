/**
 * Not now on a deal's line in the Deals part (PLAN-V29 T5-6, choice 37; DESIGN.md "Act at once,
 * undo after"), as Done is on a task (`use-done.ts`): the line leaves at once (it fades out in
 * 150ms) and a toast says so, with Undo. The server hides it from my Today for 7 days (TBC), for
 * me only (`POST /today/deals/{id}/not-now`). Free: nothing goes to HubSpot.
 *
 * - **Undo** shows it again (`DELETE` on the same address): the line comes back at once, and if the
 *   server says no, it leaves again and a toast says why.
 * - **A Not now that didn't go** brings the line back, with why in the server's own words. A deal
 *   our copy no longer has (404 `deal_not_found`) stays off, and Today is read again.
 *
 * Each change is made on Today's own answer in the cache. A read of Today on its way is stopped
 * first, so it can't put the line back, and Today is read again once the server has the change.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { hideDealStep, showDealStepAgain, todayKey } from '@/api/hooks/assistant'
import type { Today, TodayDealStep } from '@/api/types'
import { changeDetail } from '@/lib/problems'
import { backOnTodayWords, notNowWords, STILL_OFF_TODAY, STILL_ON_TODAY, UNDO } from './words'

/** Takes the line off Today. Returns where it was, or -1 when it wasn't there. */
function take(client: QueryClient, step: TodayDealStep): number {
  void client.cancelQueries({ queryKey: todayKey() })
  const today = client.getQueryData<Today>(todayKey())
  const steps = today?.deal_steps ?? []
  const index = steps.findIndex((one) => one.id === step.id)
  if (today && index !== -1) {
    client.setQueryData<Today>(todayKey(), {
      ...today,
      deal_steps: steps.filter((one) => one.id !== step.id),
    })
  }
  return index
}

/** Puts the line back where it was, once. */
function putBack(client: QueryClient, step: TodayDealStep, index: number): void {
  void client.cancelQueries({ queryKey: todayKey() })
  const today = client.getQueryData<Today>(todayKey())
  if (!today) return
  const steps = [...(today.deal_steps ?? [])]
  if (steps.some((one) => one.id === step.id)) return
  steps.splice(Math.min(index, steps.length), 0, step)
  client.setQueryData<Today>(todayKey(), { ...today, deal_steps: steps })
}

function readAgain(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: todayKey() })
}

/** Why a Not now, or its Undo, didn't go: the server's title and what to do. */
function problemWords(error: unknown): string {
  const problem = toApiProblem(error)
  const detail = changeDetail(problem)
  return detail ? `${problem.title}. ${detail}` : problem.title
}

/** Not now for a deal's line: at once, with Undo. */
export function useNotNow(): (step: TodayDealStep) => void {
  const client = useQueryClient()
  return (step) => {
    const index = take(client, step)
    if (index === -1) return
    const hidden = hideDealStep(step.id)
    let undone = false

    const undo = (): void => {
      if (undone) return
      undone = true
      putBack(client, step, index)
      hidden.then(
        () =>
          showDealStepAgain(step.id).then(
            () => {
              toast(backOnTodayWords(step.name))
              readAgain(client)
            },
            (error: unknown) => {
              take(client, step)
              toast.error(STILL_OFF_TODAY, { description: problemWords(error) })
            },
          ),
        // The Not now never went, so the line was never hidden: nothing to undo.
        () => undefined,
      )
    }

    const shown = toast(notNowWords(step.name), { action: { label: UNDO, onClick: undo } })
    hidden.then(
      () => {
        readAgain(client)
      },
      (error: unknown) => {
        toast.dismiss(shown)
        if (undone) return
        const problem = toApiProblem(error)
        if (problem.code === 'deal_not_found') {
          // Gone from our copy: it stays off Today, and Today is read again.
          readAgain(client)
          toast(problem.title, problem.detail ? { description: problem.detail } : undefined)
          return
        }
        putBack(client, step, index)
        toast.error(STILL_ON_TODAY, { description: problemWords(error) })
      },
    )
  }
}
