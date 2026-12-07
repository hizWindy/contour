/**
 * The changes to card lines (PLAN-V35 T3-4, choices 23 and 24): accept a sure suggestion, answer a
 * question, pick a code by hand, take a line back to To code, and the same for many at once. The
 * list's rows, its batch bar and one line's panel all use it, so each change says the same thing
 * wherever it was made.
 *
 * - **Every change sends the line's `version` as it was read.** A line someone else changed first
 *   is refused (409 `line_changed`): the line is read again, and the page says so in plain words,
 *   in the line's panel when it is open (`stale`), else in a notice.
 * - **A batch answers in two parts:** the lines it changed, and the ones it left as they were,
 *   each with why. The changed ones are said in a toast with Undo; the others stay on the page.
 * - **Undo** takes the same lines back to To code (or codes them again), with the versions the
 *   server just answered with. Its button goes with its notice, so the page is told (`undone`)
 *   and puts the focus on the line's row.
 * - **One change at a time:** a second press while one is on its way does nothing.
 * - **"Confirm 42 codes" with nothing picked** reads the lines that match and have a sure code
 *   (200 at most, the most one go takes) and confirms those.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  CARD_BATCH_MAX,
  cardChanged,
  fetchCardLines,
  useChangeLine,
  useConfirmLines,
  useUncodeLines,
  type CardAccount,
  type CardBatch,
  type CardLine,
  type CardLineRef,
  type CardLinesQuery,
  type CardSkipped,
} from '@/api/hooks/finance-card'
import { cardProblemWords, isCode } from './problems'
import {
  accountWords,
  codedToast,
  confirmedToast,
  LINE_CHANGED,
  LINE_CHANGED_TITLE,
  LINE_EXPORTED,
  LINE_EXPORTED_TITLE,
  LINE_NOT_SAVED,
  NOT_CHANGED,
  NOTE_REMOVED,
  NOTE_SAVED,
  skippedTitle,
  skipWords,
  UNDO,
  uncodedToast,
} from './words'

/** A line a batch left as it was, with its words for the page. */
export interface SkippedLine extends CardSkipped {
  /** The line's description, when the page knows it. */
  label: string | null
}

/** Why the open line's last change wasn't saved: someone changed it first, or an export took it. */
export interface StaleLine {
  id: string
  why: 'changed' | 'exported'
}

/** Where a change was made: the line's panel shows its own notice, a row gets a toast. */
export type From = 'row' | 'panel'

export interface Code {
  /** A change is on its way. */
  busy: boolean
  /** Codes one line to its own sure suggestion. */
  accept: (line: CardLine, from?: From) => void
  /** Codes one line to an account: a question's answer, or a pick by hand. */
  code: (line: CardLine, account: CardAccount, from?: From, done?: () => void) => void
  /** Takes one coded line back to To code. */
  uncodeOne: (line: CardLine, from?: From) => void
  /** Saves one line's note. An empty note takes it away. `done` gets the line as it was saved. */
  note: (line: CardLine, note: string, done?: (saved: CardLine) => void) => void
  /** Confirms the picked lines' sure codes. `done` runs once the answer is in. */
  confirm: (lines: readonly CardLineRef[], done?: () => void) => void
  /** Confirms the sure codes of every line that matches the filters (200 at most). */
  confirmAll: (query: CardLinesQuery, done?: () => void) => void
  uncode: (lines: readonly CardLineRef[], done?: () => void) => void
  /** What the last batch left as it was. */
  skipped: readonly SkippedLine[]
  clearSkipped: () => void
  stale: StaleLine | null
  clearStale: () => void
}

function refs(lines: readonly CardLine[]): CardLineRef[] {
  return lines.map((line) => ({ id: line.id, version: line.version }))
}

/**
 * `labelOf` names a line for the "left as it was" list: the page's rows know it. `undone` runs
 * as a notice's Undo is pressed, with the lines it takes back: the button goes with its notice,
 * so the page says where the keyboard's focus goes next.
 */
export function useCode(
  labelOf: (id: string) => string | null,
  undone?: (ids: readonly string[]) => void,
): Code {
  const client = useQueryClient()
  const change = useChangeLine()
  const confirmLines = useConfirmLines()
  const uncodeLines = useUncodeLines()
  const [skipped, setSkipped] = useState<readonly SkippedLine[]>([])
  const [stale, setStale] = useState<StaleLine | null>(null)
  const [reading, setReading] = useState(false)
  // A second press lands before the buttons are drawn as off: this stops it at once.
  const running = useRef(false)
  // Names kept from the lines a batch was sent with, for the ones the page no longer shows.
  const names = useRef(new Map<string, string>())

  const settled = (): void => {
    running.current = false
  }

  const nameOf = (id: string): string | null => labelOf(id) ?? names.current.get(id) ?? null

  const report = (batch: CardBatch, words: (count: number) => string, undo?: () => void): void => {
    setSkipped(batch.skipped.map((one) => ({ ...one, label: nameOf(one.id) })))
    if (batch.done.length > 0) {
      const ids = batch.done.map((one) => one.id)
      toast(
        words(batch.done.length),
        undo
          ? {
              action: {
                label: UNDO,
                onClick: () => {
                  undo()
                  undone?.(ids)
                },
              },
            }
          : undefined,
      )
    } else if (batch.skipped.length === 1 && batch.skipped[0]) {
      // One line, from its own row or panel: its reason is said at once.
      toast.error(skippedTitle(1), { description: skipWords(batch.skipped[0]) })
    } else if (batch.skipped.length > 1) {
      toast.error(NOT_CHANGED, { description: skippedTitle(batch.skipped.length) })
    }
  }

  /** A refused change to one line: read it again, and say why in plain words. */
  const refused = (line: CardLine, from: From, error: unknown): void => {
    const why = isCode(error, 'line_changed')
      ? 'changed'
      : isCode(error, 'line_exported')
        ? 'exported'
        : null
    if (why === null) {
      toast.error(LINE_NOT_SAVED, { description: cardProblemWords(error) })
      return
    }
    // The line as it is now: its panel and its row show the other person's change.
    cardChanged(client)
    if (from === 'panel') {
      setStale({ id: line.id, why })
      return
    }
    toast.error(why === 'changed' ? LINE_CHANGED_TITLE : LINE_EXPORTED_TITLE, {
      description: why === 'changed' ? LINE_CHANGED : LINE_EXPORTED,
    })
  }

  const uncode = (lines: readonly CardLineRef[], done?: () => void): void => {
    if (running.current || lines.length === 0) return
    running.current = true
    uncodeLines.mutate(
      { lines: [...lines] },
      {
        onSuccess: (batch) => {
          report(batch, uncodedToast)
          done?.()
        },
        onError: (error) => {
          toast.error(NOT_CHANGED, { description: cardProblemWords(error) })
        },
        onSettled: settled,
      },
    )
  }

  const confirm = (lines: readonly CardLineRef[], done?: () => void): void => {
    if (running.current || lines.length === 0) return
    running.current = true
    confirmLines.mutate(
      { lines: lines.slice(0, CARD_BATCH_MAX) },
      {
        onSuccess: (batch) => {
          const coded = refs(batch.done)
          report(batch, confirmedToast, () => {
            uncode(coded)
          })
          done?.()
        },
        onError: (error) => {
          toast.error(NOT_CHANGED, { description: cardProblemWords(error) })
        },
        onSettled: settled,
      },
    )
  }

  const confirmAll = (query: CardLinesQuery, done?: () => void): void => {
    if (running.current) return
    running.current = true
    setReading(true)
    // The lines that match, are To code and have a sure code: what the server counts as
    // `confirmable`. One go takes 200; the button stays for the rest.
    fetchCardLines({
      ...query,
      status: ['to_code'],
      suggestion: 'sure',
      limit: CARD_BATCH_MAX,
      offset: 0,
    })
      .then((page) => {
        const sure = page.items.filter((line) => line.actions.includes('confirm'))
        for (const line of sure) names.current.set(line.id, line.description)
        running.current = false
        setReading(false)
        if (sure.length === 0) {
          // Someone else got there first: the list is read again, and says what is left.
          cardChanged(client)
          done?.()
          return
        }
        confirm(refs(sure), done)
      })
      .catch((error: unknown) => {
        running.current = false
        setReading(false)
        toast.error(NOT_CHANGED, { description: cardProblemWords(error) })
      })
  }

  const accept = (line: CardLine, from: From = 'row'): void => {
    if (running.current) return
    running.current = true
    names.current.set(line.id, line.description)
    confirmLines.mutate(
      { lines: refs([line]) },
      {
        onSuccess: (batch) => {
          const only = batch.skipped[0]
          if (batch.done.length === 0 && only?.reason === 'changed') {
            // Someone else changed it first: the same words as any other change to one line.
            setSkipped([])
            cardChanged(client)
            if (from === 'panel') setStale({ id: line.id, why: 'changed' })
            else toast.error(LINE_CHANGED_TITLE, { description: LINE_CHANGED })
            return
          }
          const coded = refs(batch.done)
          const account = batch.done[0]?.account
          report(
            batch,
            () => (account ? codedToast(accountWords(account)) : confirmedToast(1)),
            () => {
              uncode(coded)
            },
          )
        },
        onError: (error) => {
          refused(line, from, error)
        },
        onSettled: settled,
      },
    )
  }

  const code = (line: CardLine, account: CardAccount, from: From = 'row', done?: () => void): void => {
    if (running.current) return
    running.current = true
    change.mutate(
      { id: line.id, version: line.version, accountCode: account.code },
      {
        onSuccess: (saved) => {
          toast(codedToast(accountWords(saved.account ?? account)), {
            action: {
              label: UNDO,
              onClick: () => {
                // Back to how it was: its old account, or To code.
                if (line.account) {
                  change.mutate(
                    { id: saved.id, version: saved.version, accountCode: line.account.code },
                    {
                      onError: (error) => {
                        refused(saved, 'row', error)
                      },
                    },
                  )
                } else {
                  uncode(refs([saved]))
                }
                undone?.([saved.id])
              },
            },
          })
          done?.()
        },
        onError: (error) => {
          refused(line, from, error)
        },
        onSettled: settled,
      },
    )
  }

  const uncodeOne = (line: CardLine, from: From = 'row'): void => {
    if (running.current) return
    running.current = true
    names.current.set(line.id, line.description)
    uncodeLines.mutate(
      { lines: refs([line]) },
      {
        onSuccess: (batch) => {
          const only = batch.skipped[0]
          if (batch.done.length === 0 && only?.reason === 'changed') {
            setSkipped([])
            cardChanged(client)
            if (from === 'panel') setStale({ id: line.id, why: 'changed' })
            else toast.error(LINE_CHANGED_TITLE, { description: LINE_CHANGED })
            return
          }
          report(batch, uncodedToast)
        },
        onError: (error) => {
          refused(line, from, error)
        },
        onSettled: settled,
      },
    )
  }

  const note = (line: CardLine, text: string, done?: (saved: CardLine) => void): void => {
    if (running.current) return
    running.current = true
    change.mutate(
      { id: line.id, version: line.version, note: text.trim() },
      {
        onSuccess: (saved) => {
          toast(text.trim() === '' ? NOTE_REMOVED : NOTE_SAVED)
          done?.(saved)
        },
        onError: (error) => {
          refused(line, 'panel', error)
        },
        onSettled: settled,
      },
    )
  }

  return {
    busy: reading || change.isPending || confirmLines.isPending || uncodeLines.isPending,
    accept,
    code,
    uncodeOne,
    note,
    confirm,
    confirmAll,
    uncode,
    skipped,
    clearSkipped: () => {
      setSkipped([])
    },
    stale,
    clearStale: () => {
      setStale(null)
    },
  }
}
