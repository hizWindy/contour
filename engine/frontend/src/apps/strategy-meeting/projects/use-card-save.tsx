/**
 * A "Talk about these first" card's save (PLAN-V40 choice 46, T6-7): one field, the way a status
 * update goes, so HubSpot is still written through one path (`updates/use-save.ts` is the whole
 * update's). The card never touches the project's update before it is saved.
 *
 * 1. **The check** (`POST /updates/preview`, with `only` and the new `value`) reads the deal in
 *    HubSpot again for that one field, and writes nothing, not even on the update. A change it
 *    can't save says why in the form. Its `card_check` seals what it checked.
 * 2. **The hold:** 5 seconds in a message with Undo (`lib/hold.ts`), on this page only, so it
 *    outlives the form, which closes, and the panel. Undo, Esc, leaving the page or closing the
 *    tab sends nothing and leaves nothing behind: Undo and Esc open the form with what was typed.
 * 3. **The save** (`POST /updates/save`, with that `card_check` and nothing else) writes exactly
 *    what was checked, once: never the status words. The message says where it landed, and the
 *    list reads again, so the row, the totals and the card follow. A refused save says why in the
 *    server's words and opens the form again: nothing changed.
 *
 * - **One save a card at a time:** a second press while one is on its way does nothing.
 * - **No version:** the server reads the update itself at the check and at the save.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { todayItemsChanged } from '@/api/hooks/assistant'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import { projectsKeys, type StrategyCard } from '@/api/hooks/strategy-projects'
import { checkCard, saveCard } from '@/api/hooks/strategy-updates'
import { Countdown } from '@/components/countdown'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'
import { isTyping } from '@/lib/is-typing'
import { changeDetail, toastProblem } from '@/lib/problems'
import { cardName, onlyOf, valueOf, type CardChange } from './card-fix'
import {
  holdTitle,
  holdWords,
  NOTHING_CHANGED,
  notSavedTitle,
  savedWords,
  UNDO,
} from './card-words'

/** Things that keep Esc for themselves while they are open: a dialog, a menu or a list. */
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** Where a card's save is: the 5 seconds, or the save itself. */
export interface CardWait {
  step: 'holding' | 'saving'
  change: CardChange
}

/** What the form hears back: the hold started, or why it didn't (null: one is already going). */
export type CardStart = { held: true } | { held: false; problem: string | null }

export interface CardSavesOptions {
  /** Undo, or a save that was refused: the form opens again with what was typed. */
  onBack: (projectId: string, change: CardChange, by: 'undo' | 'refused') => void
  holdMs?: number
}

export interface CardSaves {
  /** The cards whose save waits or runs, by project. */
  waits: ReadonlyMap<string, CardWait>
  /** The check, then the hold. It answers once the hold starts, or can't. */
  start: (card: StrategyCard, change: CardChange) => Promise<CardStart>
}

interface Flow {
  card: StrategyCard
  change: CardChange
  timer: HoldTimer | null
  toast: string | number | null
}

export function useCardSaves({ onBack, holdMs = HOLD_MS }: CardSavesOptions): CardSaves {
  const client = useQueryClient()
  const [waits, setWaits] = useState<ReadonlyMap<string, CardWait>>(new Map())
  const flows = useRef(new Map<string, Flow>())
  const alive = useRef(true)
  const back = useRef(onBack)
  useEffect(() => {
    back.current = onBack
  })

  const show = useCallback((id: string, wait: CardWait | null) => {
    if (!alive.current) return
    setWaits((before) => {
      const after = new Map(before)
      if (wait) after.set(id, wait)
      else after.delete(id)
      return after
    })
  }, [])

  useEffect(() => {
    alive.current = true
    const running = flows.current
    /** Stops every hold without a send: nothing was written, so nothing is left behind. */
    const stopAll = (): void => {
      for (const [id, flow] of running) {
        if (!flow.timer) continue
        flow.timer.stop()
        flow.timer = null
        running.delete(id)
        show(id, null)
      }
    }
    // The page hidden in the 5 seconds (a link, a closed tab, the browser's page cache): no
    // "Saving…" stays on a card that Back brings back (K-REVIEW finding 6). Added before any
    // hold's own listener, so it runs first.
    window.addEventListener('pagehide', stopAll)
    return () => {
      window.removeEventListener('pagehide', stopAll)
      // Leaving the page in the 5 seconds sends nothing.
      alive.current = false
      stopAll()
    }
  }, [show])

  const send = useCallback(
    async (flow: Flow, cardCheck: string) => {
      const id = flow.card.project_id
      const name = cardName(flow.card)
      show(id, { step: 'saving', change: flow.change })
      let saved = false
      try {
        const result = (await saveCard(id, onlyOf(flow.change), cardCheck)).items[0]
        saved = result?.saved === true
        if (saved) {
          toast.success(savedWords(name, flow.change, result?.where ?? null))
        } else {
          // Refused: nothing changed. The server's words, as they came.
          toast.error(notSavedTitle(name, flow.change), {
            description: result?.problem ?? NOTHING_CHANGED,
          })
        }
      } catch (error) {
        // No answer: it may have gone or not. The words say which, and the list reads again.
        toastProblem(error)
      }
      // The row, the totals and the card follow, and so do the tab's counts and Today.
      todayItemsChanged(client)
      const read = client.invalidateQueries({ queryKey: strategyKeys.all })
      // A saved card keeps its line until the list has it, so its button never flashes back.
      if (saved) await read.catch(() => undefined)
      flows.current.delete(id)
      show(id, null)
      if (!saved && alive.current) back.current(id, flow.change, 'refused')
    },
    [client, show],
  )

  const hold = useCallback(
    (flow: Flow, cardCheck: string) => {
      const id = flow.card.project_id
      show(id, { step: 'holding', change: flow.change })
      const timer = runHold({
        ms: holdMs,
        send: () => {
          flow.timer = null
          void send(flow, cardCheck)
        },
        onUndo: () => {
          // Nothing was written: the form opens again at once, with what was typed.
          flow.timer = null
          flows.current.delete(id)
          show(id, null)
          if (alive.current) back.current(id, flow.change, 'undo')
        },
        onEnd: () => {
          if (flow.toast !== null) toast.dismiss(flow.toast)
        },
      })
      flow.timer = timer
      flow.toast = toast(holdTitle(cardName(flow.card), flow.change), {
        description: <Countdown ms={holdMs} words={holdWords} slot="card-hold" />,
        // The hold keeps its own time: a toast's own timer stops while it is pointed at.
        duration: Infinity,
        action: { label: UNDO, onClick: timer.undo },
      })
    },
    [holdMs, send, show],
  )

  const start = useCallback(
    async (card: StrategyCard, change: CardChange): Promise<CardStart> => {
      const id = card.project_id
      // One save a card at a time: a double press, or Enter twice, sends once.
      if (flows.current.has(id)) return { held: false, problem: null }
      const flow: Flow = { card, change, timer: null, toast: null }
      flows.current.set(id, flow)
      try {
        const check = (await checkCard(id, onlyOf(change), valueOf(change))).items[0]
        if (!alive.current) {
          // The page went while the check ran: nothing was written, and nothing will be.
          flows.current.delete(id)
          return { held: false, problem: null }
        }
        if (!check?.card_check) {
          flows.current.delete(id)
          return { held: false, problem: check?.problem ?? NOTHING_CHANGED }
        }
        hold(flow, check.card_check)
        return { held: true }
      } catch (error) {
        flows.current.delete(id)
        const problem = toApiProblem(error)
        // The project left the list, or changed: the list's next read says so.
        if (problem.status === 409 || problem.status === 404) {
          await client.invalidateQueries({ queryKey: projectsKeys.list() }).catch(() => undefined)
        }
        return {
          held: false,
          problem: [problem.title, changeDetail(problem)].filter(Boolean).join('. '),
        }
      }
    },
    [client, hold],
  )

  // Esc is Undo while a hold runs: the newest one. Never from a box, or under a dialog or a menu.
  const holding = [...waits.values()].some((wait) => wait.step === 'holding')
  useEffect(() => {
    if (!holding) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isTyping(event)) return
      if (document.querySelector(OVERLAY) !== null) return
      // A form that is open keeps its own Esc (another card's, or the panel's Edit).
      if (event.target instanceof Element && event.target.closest('[data-holds-escape]')) return
      const newest = [...flows.current.values()].filter((flow) => flow.timer !== null).at(-1)
      if (!newest?.timer) return
      event.preventDefault()
      event.stopPropagation()
      newest.timer.undo()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
    }
  }, [holding])

  return { waits, start }
}
