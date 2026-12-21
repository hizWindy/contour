/**
 * A "Talk about these first" card's save (PLAN-V40 choice 46): one field, the way a status update
 * goes, so HubSpot is still written through one path (`updates/use-save.ts` is the whole update's).
 *
 * 1. **The change** goes on the project's own status update (`PATCH /updates/{id}`), so Key
 *    projects and Status updates never disagree. Nothing is saved yet.
 * 2. **The check** (`POST /updates/preview`, with `only`) reads the deal in HubSpot again, for that
 *    one field. A change it can't save comes off the update again, and the form says why.
 * 3. **The hold:** 5 seconds in a message with Undo (`lib/hold.ts`), so it outlives the form, which
 *    closes, and the panel. Undo, or Esc, takes the change off the update again and opens the form
 *    with what was typed. Leaving the page in the 5 seconds sends nothing, and takes it off too.
 * 4. **The save** (`POST /updates/save`, with the same `only`) writes that field and nothing else:
 *    never the status words. The message says where it landed, and the list reads again, so the
 *    row, the totals and the card follow. A save that was refused says why in the server's words,
 *    takes the change off the update, and opens the form again: nothing changed.
 *
 * - **One save a card at a time:** a second press while one is on its way does nothing.
 * - **The update's version** moves with each call. The newest one this page knows is kept by
 *   project, so a second try never sends an old one.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { todayItemsChanged } from '@/api/hooks/assistant'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import { projectsKeys, type StrategyCard } from '@/api/hooks/strategy-projects'
import { editUpdate, previewUpdates, saveUpdates } from '@/api/hooks/strategy-updates'
import { Countdown } from '@/components/countdown'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'
import { isTyping } from '@/lib/is-typing'
import { changeDetail, toastProblem } from '@/lib/problems'
import { backOf, cardName, editOf, onlyOf, type CardChange } from './card-fix'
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
  /**
   * The change came off the update again, by Undo or by a save that was refused: the form opens
   * again with what was typed.
   */
  onBack: (projectId: string, change: CardChange, by: 'undo' | 'refused') => void
  holdMs?: number
}

export interface CardSaves {
  /** The cards whose save waits or runs, by project. */
  waits: ReadonlyMap<string, CardWait>
  /** The change, then the check, then the hold. It answers once the hold starts, or can't. */
  start: (card: StrategyCard, change: CardChange) => Promise<CardStart>
}

interface Flow {
  card: StrategyCard
  change: CardChange
  /** True while the change is on the update. */
  edited: boolean
  timer: HoldTimer | null
  toast: string | number | null
  /** After Undo: the change coming off the update. A new save of this card waits for it. */
  settling: Promise<void> | null
}

/** The newest version of each project's update that this page's own calls gave back. */
type Versions = Map<string, number>

/** Takes the change off the update again. Best effort: the update may have moved on meanwhile. */
async function takeBack(client: QueryClient, versions: Versions, flow: Flow): Promise<void> {
  if (!flow.edited) return
  flow.edited = false
  const id = flow.card.project_id
  try {
    const update = await editUpdate(id, {
      version: versions.get(id) ?? flow.card.update_version ?? 0,
      ...backOf(flow.change),
    })
    versions.set(id, update.version)
  } catch {
    // Someone changed the update meanwhile: the list's next read has its version.
    void client.invalidateQueries({ queryKey: projectsKeys.list() })
  }
}

export function useCardSaves({ onBack, holdMs = HOLD_MS }: CardSavesOptions): CardSaves {
  const client = useQueryClient()
  const [waits, setWaits] = useState<ReadonlyMap<string, CardWait>>(new Map())
  const flows = useRef(new Map<string, Flow>())
  const versions = useRef<Versions>(new Map())
  const alive = useRef(true)
  const back = useRef(onBack)
  useEffect(() => {
    back.current = onBack
  })

  useEffect(() => {
    alive.current = true
    const running = flows.current
    const known = versions.current
    return () => {
      alive.current = false
      for (const flow of running.values()) {
        if (!flow.timer) continue
        // Leaving the page in the 5 seconds sends nothing, and the update is as it was.
        flow.timer.stop()
        flow.timer = null
        void takeBack(client, known, flow)
      }
    }
  }, [client])

  const show = useCallback((id: string, wait: CardWait | null) => {
    if (!alive.current) return
    setWaits((before) => {
      const after = new Map(before)
      if (wait) after.set(id, wait)
      else after.delete(id)
      return after
    })
  }, [])

  const send = useCallback(
    async (flow: Flow, writeId: string | null) => {
      const id = flow.card.project_id
      const name = cardName(flow.card)
      show(id, { step: 'saving', change: flow.change })
      let saved = false
      try {
        const result = (
          await saveUpdates(
            [{ project_id: id, version: versions.current.get(id) ?? 0, write_id: writeId }],
            [onlyOf(flow.change)],
          )
        ).items[0]
        if (result) versions.current.set(id, result.card.version)
        saved = result?.saved === true
        if (saved) {
          flow.edited = false
          toast.success(savedWords(name, flow.change, result?.where ?? null))
        } else {
          toast.error(notSavedTitle(name, flow.change), {
            description: result?.problem ?? NOTHING_CHANGED,
          })
        }
      } catch (error) {
        // No answer: it may have gone or not. The words say which, and the list reads again.
        toastProblem(error)
      }
      if (!saved) await takeBack(client, versions.current, flow)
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
    (flow: Flow, writeId: string | null) => {
      const id = flow.card.project_id
      show(id, { step: 'holding', change: flow.change })
      const timer = runHold({
        ms: holdMs,
        send: () => {
          flow.timer = null
          void send(flow, writeId)
        },
        onUndo: () => {
          flow.timer = null
          // The form opens again at once, with what was typed; the update follows.
          show(id, null)
          if (alive.current) back.current(id, flow.change, 'undo')
          flow.settling = takeBack(client, versions.current, flow).finally(() => {
            if (flows.current.get(id) === flow) flows.current.delete(id)
          })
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
    [client, holdMs, send, show],
  )

  const start = useCallback(
    async (card: StrategyCard, change: CardChange): Promise<CardStart> => {
      const id = card.project_id
      // One save a card at a time: a double press, or Enter twice, sends once.
      const before = flows.current.get(id)
      if (before && !before.settling) return { held: false, problem: null }
      if (before?.settling) await before.settling
      if (flows.current.has(id)) return { held: false, problem: null }
      const flow: Flow = {
        card,
        change,
        edited: false,
        timer: null,
        toast: null,
        settling: null,
      }
      flows.current.set(id, flow)
      const known = versions.current
      const only = [onlyOf(change)]
      try {
        const update = await editUpdate(id, {
          version: Math.max(card.update_version ?? 0, known.get(id) ?? 0),
          ...editOf(change),
        })
        flow.edited = true
        known.set(id, update.version)
        const check = (await previewUpdates([{ project_id: id, version: update.version }], only))
          .items[0]
        if (check) known.set(id, check.version)
        if (!alive.current) {
          // The page went while the check ran: nothing is saved, and the update is as it was.
          await takeBack(client, known, flow)
          flows.current.delete(id)
          return { held: false, problem: null }
        }
        if (!check || check.problem) {
          await takeBack(client, known, flow)
          flows.current.delete(id)
          return { held: false, problem: check?.problem ?? NOTHING_CHANGED }
        }
        hold(flow, check.write_id)
        return { held: true }
      } catch (error) {
        const problem = toApiProblem(error)
        await takeBack(client, known, flow)
        // The update changed, or the project left the list: the list's next read says so.
        if (problem.status === 409 || problem.status === 404) {
          await client.invalidateQueries({ queryKey: projectsKeys.list() }).catch(() => undefined)
        }
        flows.current.delete(id)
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
