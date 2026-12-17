/**
 * Saving updates (PLAN-V38 choice 20, DESIGN.md "The 5-second hold"): the check first, then 5
 * seconds with Undo, then the save. The save bar's button saves every draft on a laptop, and a
 * phone's saves the one on screen; "Try again" on a card that wasn't saved goes the same way.
 *
 * 1. **The check** (`POST /preview`) reads each deal in HubSpot again. A card it can't save now
 *    keeps its reason, and the rest go on. A card with no draft saved yet gets one now, so its
 *    new version is kept.
 * 2. **The hold:** nothing leaves for 5 seconds (`lib/hold.ts`). Undo, or Esc, stops it, and so
 *    does leaving the page: nothing is sent.
 * 3. **The save** (`POST /save`) writes HubSpot, then Contour HQ. Each card comes back saved, or
 *    "not saved" with its reason and Try again. Then the tab's counts and Today read again.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  previewUpdates,
  saveUpdates,
  putCard,
  updatesKeys,
  updatesSaved,
  type SaveItem,
  type StrategySaveCheck,
  type StrategyUpdate,
  type StrategyUpdates,
} from '@/api/hooks/strategy-updates'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'
import { notSavedLine, NOTHING_SAVED, savedLine, sumOf, type SaveSum } from './words'

export type SaveState =
  | { step: 'idle' }
  | { step: 'checking'; ids: readonly string[] }
  | { step: 'holding'; ids: readonly string[]; sum: SaveSum }
  | { step: 'saving'; ids: readonly string[]; sum: SaveSum }
  | { step: 'done'; ids: readonly string[]; sum: SaveSum; at: string; failed: number }

export interface SaveFlow {
  state: SaveState
  /** True from the check to the end of the save: the cards wait. */
  busy: boolean
  /** Why the check or the save left a card out, in plain words, by its project. */
  problems: ReadonlyMap<string, string>
  /** Checks these cards, then holds for 5 seconds, then saves them. */
  start: (cards: readonly StrategyUpdate[]) => void
  /** Undo, in the 5 seconds: nothing is sent. */
  undo: () => void
  /** A card changed: its old reason goes. */
  forget: (projectId: string) => void
}

/** The versions the check gave back, so the next change to a card sends the right one. */
function keepVersions(client: QueryClient, checks: readonly StrategySaveCheck[]): void {
  client.setQueryData<StrategyUpdates>(updatesKeys.mine(), (page) =>
    page
      ? {
          ...page,
          items: page.items.map((card) => {
            const check = checks.find((item) => item.project_id === card.project_id)
            return check ? { ...card, version: check.version, update_id: check.update_id } : card
          }),
        }
      : page,
  )
}

/** A call that failed, in the app's words, as a toast; the cards are read again. */
function tell(client: QueryClient, error: unknown): void {
  const problem = toApiProblem(error)
  toast.error(problem.title, { description: problem.detail ?? NOTHING_SAVED })
  void client.invalidateQueries({ queryKey: updatesKeys.mine() })
}

/** A card that waits for its person: not ready yet, or its last save didn't go. */
export function needsCheck(card: StrategyUpdate): boolean {
  return !card.ready || card.state === 'not_saved' || card.state === 'saving'
}

/** How many of the page's cards still wait, as the cache has them now. */
function leftToCheck(client: QueryClient): number {
  return (
    client.getQueryData<StrategyUpdates>(updatesKeys.mine())?.items.filter(needsCheck).length ?? 0
  )
}

export function useSaveFlow({ holdMs = HOLD_MS }: { holdMs?: number } = {}): SaveFlow {
  const client = useQueryClient()
  const [state, setState] = useState<SaveState>({ step: 'idle' })
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map())
  const timer = useRef<HoldTimer | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      // Leaving the page in the 5 seconds sends nothing.
      alive.current = false
      timer.current?.stop()
      timer.current = null
    }
  }, [])

  const undo = useCallback(() => {
    timer.current?.undo()
  }, [])

  // Esc is Undo too, while the 5 seconds run.
  useEffect(() => {
    if (state.step !== 'holding') return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [state.step, undo])

  const note = useCallback((entries: readonly (readonly [string, string | null])[]) => {
    setProblems((before) => {
      const after = new Map(before)
      for (const [projectId, words] of entries) {
        if (words) after.set(projectId, words)
        else after.delete(projectId)
      }
      return after
    })
  }, [])

  const send = useCallback(
    async (picks: readonly SaveItem[], sum: SaveSum) => {
      const ids = picks.map((pick) => pick.project_id)
      setState({ step: 'saving', ids, sum })
      try {
        const result = await saveUpdates(picks)
        if (!alive.current) return
        for (const item of result.items) putCard(client, item.card)
        note(result.items.map((item) => [item.project_id, item.saved ? null : item.problem]))
        const saved = result.items.filter((item) => item.saved)
        const failed = result.items.length - saved.length
        const at =
          saved.find((item) => item.card.saved_at)?.card.saved_at ?? new Date().toISOString()
        const savedSum = sumOf(saved.map((item) => item.card))
        if (saved.length > 0 && failed === 0 && leftToCheck(client) === 0) {
          setState({ step: 'done', ids, sum: savedSum, at, failed })
        } else {
          setState({ step: 'idle' })
          if (saved.length > 0) {
            toast.success(savedLine(at, savedSum), {
              description: failed > 0 ? notSavedLine(failed) : undefined,
            })
          } else if (failed > 0) {
            toast.error(notSavedLine(failed))
          }
        }
      } catch (error) {
        if (!alive.current) return
        setState({ step: 'idle' })
        tell(client, error)
      } finally {
        updatesSaved(client)
      }
    },
    [client, note],
  )

  const start = useCallback(
    (cards: readonly StrategyUpdate[]) => {
      if (cards.length === 0 || timer.current) return
      const ids = cards.map((card) => card.project_id)
      setState({ step: 'checking', ids })
      void (async () => {
        let checks: StrategySaveCheck[]
        try {
          checks = (
            await previewUpdates(
              cards.map((card) => ({ project_id: card.project_id, version: card.version })),
            )
          ).items
        } catch (error) {
          if (!alive.current) return
          setState({ step: 'idle' })
          tell(client, error)
          return
        }
        if (!alive.current) return
        keepVersions(client, checks)
        note(checks.map((check) => [check.project_id, check.problem]))
        const going = checks.filter((check) => !check.problem)
        if (going.length === 0) {
          setState({ step: 'idle' })
          toast.error(notSavedLine(checks.length))
          return
        }
        const sum = sumOf(
          cards.filter((card) => going.some((check) => check.project_id === card.project_id)),
        )
        const picks: SaveItem[] = going.map((check) => ({
          project_id: check.project_id,
          version: check.version,
          write_id: check.write_id,
        }))
        setState({ step: 'holding', ids: picks.map((pick) => pick.project_id), sum })
        timer.current = runHold({
          ms: holdMs,
          send: () => {
            timer.current = null
            void send(picks, sum)
          },
          onUndo: () => {
            timer.current = null
            setState({ step: 'idle' })
          },
        })
      })()
    },
    [client, holdMs, note, send],
  )

  const forget = useCallback(
    (projectId: string) => {
      note([[projectId, null]])
    },
    [note],
  )

  const busy = state.step === 'checking' || state.step === 'holding' || state.step === 'saving'
  return { state, busy, problems, start, undo, forget }
}
