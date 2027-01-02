/**
 * One answer of the weekly report as the person types it, and its save to the server (PLAN-V35
 * T5-2: "save as you go without losing words").
 *
 * - **It saves as you go:** 1.5 seconds after the last key, and when the box is left. Only what
 *   changed is sent, one answer at a time (the server keeps the others as they are).
 * - **One save at a time.** A save waits for the one before it, then sends the newest words, so an
 *   older save can never land on top of a newer one.
 * - **A failed save keeps the words** and says why, with Try again. The words also stay in the
 *   browser (`kept.ts`) until the server has them, through a refresh or a closed tab. A save that
 *   fails after the page is gone says so in a toast.
 * - **The box never changes under the cursor.** The server tidies what it keeps (it trims spaces,
 *   and blanks an email address or a phone number). The box shows the server's words once it is
 *   left, never while it is being typed in.
 * - **The box follows the server** while nothing in it is unsaved: a draft that arrives writes AI's
 *   words in, and so do words typed in another tab or on a phone (PLAN-V41 T3-9). Those come in
 *   with the cursor in the box too: going on from the older words would save over the newer ones.
 *   Words typed here that aren't saved yet stay.
 * - **A save says what the box showed** before the person changed it (PLAN-V41 T3-6). AI may have
 *   added a line on the server since, which they never saw: it then waits beside the box.
 * - **`add`** puts one of those waiting lines under the person's own words, and saves at once.
 * - **`flush`** saves what isn't saved and says whether the server has it all: "Send my report"
 *   waits for it, and sends nothing when it fails.
 * - **Sent from another tab or a phone while words here weren't saved yet** (PLAN-V41 T3-9): a sent
 *   report takes no more words. They are `left`: the page shows them, to copy, on a later visit too.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  useEditWeeklyReport,
  type WeeklyAnswerKey,
  type WeeklyReport,
} from '@/api/hooks/weekly-reports'
import { notSavedWords } from '@/apps/companies/meetings/pre-read/words'
import { forgetText, keepText, keptAnswer } from './kept'
import { ANSWER_MAX_CHARS, withLine } from './rules'
import { leftNotSavedWords } from './words'

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

/** How long after the last key an answer saves by itself. */
export const SAVE_AFTER_MS = 1_500

export interface AnswerBox {
  key: WeeklyAnswerKey
  text: string
  change: (text: string) => void
  /** The box took the focus. */
  enter: () => void
  /** The box was left: save it if it changed, and show what the server keeps. */
  leave: () => void
  /** Save it again after a failure. */
  retry: () => void
  /** One of AI's waiting lines goes under the words, and the box is saved at once. */
  add: (line: string) => void
  state: SaveState
  /** Why the last save didn't go, in plain words. */
  problem: string | null
  tooLong: boolean
  /** Saves what isn't saved. True when the server has every word. */
  flush: () => Promise<boolean>
  /** The whole report as this box's last save left it, or null: this page saved nothing of it. */
  lastSave: () => WeeklyReport | null
  /** The cursor is in the box, or was when the box went away. */
  inUse: boolean
  /** Words typed here that a sent report doesn't have, or null. */
  left: string | null
}

function serverTextOf(report: WeeklyReport, key: WeeklyAnswerKey): string {
  return report.answers.find((answer) => answer.key === key)?.text ?? ''
}

function same(a: string, b: string): boolean {
  return a.trim() === b.trim()
}

/**
 * One answer's box. `label` names it in the toast of a save that fails once the page is gone.
 * `editable` false (a sent report, a Viewer, or while AI drafts) saves nothing.
 */
export function useAnswer(
  report: WeeklyReport,
  key: WeeklyAnswerKey,
  label: string,
  editable: boolean,
): AnswerBox {
  const edit = useEditWeeklyReport(report.id)
  const serverText = serverTextOf(report, key)
  const sent = report.status === 'sent'
  // Words the server never got on an earlier visit come back, as not saved. So do the ones that a
  // sent report doesn't have.
  const [kept] = useState(() => (editable || sent ? keptAnswer(report.id, key) : null))
  const [text, setText] = useState(kept?.text ?? serverText)
  // The words that need no save: the server's, or the ones it last took as they were typed.
  const [base, setBase] = useState(serverText)
  // The server's words as last seen, to tell when they change.
  const [seen, setSeen] = useState(serverText)
  // What the server made of the words typed here, as it last saved them. Null once the box has
  // taken words from somewhere else.
  const [tidied, setTidied] = useState<string | null>(null)
  const [state, setState] = useState<SaveState>('idle')
  const [problem, setProblem] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)

  // What the saving loop reads: it outlives a render, and the page.
  const textNow = useRef(text)
  const baseNow = useRef(base)
  // What the box showed before words from an earlier visit, until the server has those words.
  const keptFrom = useRef(kept && !same(kept.text, serverText) ? kept.from : null)
  const focusedNow = useRef(false)
  const shownNow = useRef(true)
  const running = useRef<Promise<boolean> | null>(null)
  const savedLast = useRef<WeeklyReport | null>(null)
  const editNow = useRef(edit.mutateAsync)
  useEffect(() => {
    editNow.current = edit.mutateAsync
  })

  // The server's words changed: the box follows, unless it holds words that aren't saved yet. The
  // tidied copy of what was typed here waits until the box is left. Words from somewhere else (AI,
  // another tab, a phone) don't wait, and "Saved." was never about them.
  if (serverText !== seen && state !== 'saving') {
    setSeen(serverText)
    const fromHere = serverText === tidied
    if (same(text, base) && !(fromHere && focused)) {
      setText(serverText)
      setBase(serverText)
      if (!fromHere) {
        setTidied(null)
        setState('idle')
      }
    }
  }
  useEffect(() => {
    textNow.current = text
  }, [text])
  useEffect(() => {
    baseNow.current = base
  }, [base])

  const left =
    sent && text.trim() !== '' && !same(text, base) && !same(text, serverText) ? text : null
  useEffect(() => {
    // The tab that sent the report forgot all that was kept of it: these words stay.
    if (left !== null) keepText(report.id, key, left, baseNow.current)
  }, [left, report.id, key])

  const tooLong = text.trim().length > ANSWER_MAX_CHARS

  /** Sends the newest words until the server has them, one save at a time. */
  const drain = useCallback((): Promise<boolean> => {
    if (running.current) return running.current
    const job = (async (): Promise<boolean> => {
      let saved = false
      for (;;) {
        const value = textNow.current
        if (same(value, baseNow.current)) {
          // Nothing more to send: the words are the ones the server took.
          forgetText(report.id, key)
          if (saved && shownNow.current) setState('saved')
          return true
        }
        if (value.trim().length > ANSWER_MAX_CHARS) return false
        if (shownNow.current) {
          setState('saving')
          setProblem(null)
        }
        try {
          const basedOn = keptFrom.current ?? baseNow.current
          const answer = await editNow.current({ key, text: value, basedOn })
          savedLast.current = answer
          saved = true
          keptFrom.current = null
          baseNow.current = value
          if (shownNow.current) setBase(value)
          if (textNow.current !== value) continue // typed on since: save the newer words too
          forgetText(report.id, key)
          if (shownNow.current) {
            const tidy = serverTextOf(answer, key)
            setState('saved')
            setTidied(tidy)
            if (!focusedNow.current) {
              // Out of use: show what the server keeps.
              textNow.current = tidy
              baseNow.current = tidy
              setText(tidy)
              setBase(tidy)
            }
          }
          return true
        } catch (error) {
          if (shownNow.current) {
            setState('failed')
            setProblem(notSavedWords(error))
          } else {
            const words = leftNotSavedWords(label, error)
            toast.error(words.title, { description: words.description })
          }
          return false
        }
      }
    })()
    running.current = job
    void job.finally(() => {
      if (running.current === job) running.current = null
    })
    return job
  }, [key, label, report.id])

  // Saves by itself a moment after the last key.
  useEffect(() => {
    if (!editable || same(text, base) || text.trim().length > ANSWER_MAX_CHARS) return undefined
    const timer = window.setTimeout(() => {
      void drain()
    }, SAVE_AFTER_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [text, base, editable, drain])

  // The page is going: what isn't saved is sent now, and stays in the browser if that fails.
  // Only when the box itself goes: a draft that starts keeps the box, and saves nothing.
  const leaving = useRef<() => void>(() => undefined)
  useEffect(() => {
    leaving.current = () => {
      if (editable) void drain()
    }
  })
  useEffect(() => {
    shownNow.current = true
    return () => {
      shownNow.current = false
      leaving.current()
    }
  }, [])

  const change = (value: string): void => {
    textNow.current = value
    setText(value)
    if (state === 'saved') setState('idle')
    if (same(value, baseNow.current)) forgetText(report.id, key)
    else keepText(report.id, key, value, keptFrom.current ?? baseNow.current)
  }

  const add = (line: string): void => {
    change(withLine(textNow.current, line))
    void drain()
  }

  const enter = (): void => {
    focusedNow.current = true
    setFocused(true)
  }

  const leave = (): void => {
    focusedNow.current = false
    setFocused(false)
    if (!editable) return
    if (!same(text, base)) {
      void drain()
      return
    }
    // Nothing to save: the box shows the server's words, tidied as it keeps them.
    if (state !== 'saving' && text !== seen) {
      textNow.current = seen
      baseNow.current = seen
      setText(seen)
      setBase(seen)
    }
    if (state === 'failed') {
      setState('idle')
      setProblem(null)
    }
  }

  const flush = useCallback((): Promise<boolean> => {
    if (!editable) return Promise.resolve(true)
    return drain()
  }, [editable, drain])

  const lastSave = useCallback((): WeeklyReport | null => savedLast.current, [])

  return {
    key,
    text,
    change,
    enter,
    leave,
    retry: () => {
      void drain()
    },
    add,
    state,
    problem,
    tooLong,
    flush,
    lastSave,
    inUse: focused,
    left,
  }
}
