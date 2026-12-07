/**
 * Makes a picked file ready to be a receipt (PLAN-V35 T2-3, choice 12), for the New claim form and
 * for a claim's own panel: the newest pick wins, and a file that can't be a receipt says why in
 * plain words before anything is sent.
 */
import { useRef, useState } from 'react'
import { FILE_WORDS, fileTooBig } from '../words'
import {
  overSizeWords,
  readyReceipt,
  sizeWords,
  type PickedReceipt,
  type ShrinkTools,
} from './receipt'

/** What the server's refusal would be, said before anything is sent. */
function refusalWords(why: 'kind' | 'empty' | 'size', size: number, maxBytes: number): string {
  if (why === 'size') return fileTooBig(overSizeWords(size, maxBytes), sizeWords(maxBytes))
  return FILE_WORDS[why]
}

export interface ReadyState {
  /** True while a pick is being read. */
  reading: boolean
  /** Why the last pick can't be a receipt, in plain words. */
  error: string | null
  /** Reads a picked file; `onReady` gets it once it can be sent. The newest pick wins. */
  take: (picked: File | undefined) => void
  /** Drops a pick still being read, and clears the words. */
  reset: () => void
}

/** Makes a picked file ready to send, and says in plain words when it can't be a receipt. */
export function useReadyReceipt(
  maxBytes: number,
  onReady: (receipt: PickedReceipt) => void,
  tools?: ShrinkTools | null,
): ReadyState {
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The newest pick wins: an older one still being read is dropped when it comes.
  const turn = useRef(0)
  const take = (picked: File | undefined): void => {
    if (!picked) return
    const mine = ++turn.current
    setReading(true)
    setError(null)
    const work =
      tools === undefined ? readyReceipt(picked, maxBytes) : readyReceipt(picked, maxBytes, tools)
    void work.then((ready) => {
      if (mine !== turn.current) return
      setReading(false)
      if (ready.ok) onReady({ file: ready.file, kind: ready.kind, shrunk: ready.shrunk })
      else setError(refusalWords(ready.why, ready.why === 'size' ? ready.size : 0, maxBytes))
    })
  }
  const reset = (): void => {
    turn.current += 1
    setReading(false)
    setError(null)
  }
  return { reading, error, take, reset }
}
