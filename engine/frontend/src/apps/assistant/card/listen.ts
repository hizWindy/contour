/**
 * The card listens while it is open (PLAN-V33 choice 13, T2-5): after a spoken command, from the
 * moment it opens until it closes, for "send it" or "cancel" (the research card: "yes").
 *
 * - **Each thing said is read on its own:** each chunk of words the voice tool writes out after a
 *   pause, by its last sentence, so "send it" works after other words, said before a pause or in
 *   the same breath ("Looks right. Send it."). It must be one of the words whole (`sendOrCancel`,
 *   the server's own lists): "don't send it" never sends, nor does "Send it. Actually, no.".
 *   Words still being heard aren't read: they can still change.
 * - **A word that can't act yet** (a box still to fill) changes nothing here: the card says why,
 *   and the listening goes on.
 * - **It stops by itself** after 2 minutes with no words (`quietMs`, TBC), or as the tab is hidden.
 *   A mic that fails stops it quietly: Enter still sends. Each says so (`onEnd`).
 * - **The card stops it** on Send, Cancel, Esc and closing (`stop()`), and lets the mic go while
 *   another mic runs or the rep types in a box (`stop(true)`, then a new listening once nothing
 *   holds it back).
 *
 * It uses the mic card's own session (`MicSession`: the check, the voice tool and the name fix).
 * The sound is never kept or sent: the session lets the mic go the moment it ends.
 *
 * It follows the voice tool setting (PLAN-V24 T4-3): the mic session picks the engine from it, the
 * browser's service or the model on the device, as the voice bar's session does.
 */
import type { VoiceToolKind } from '@/api/types'
import { MicSession, type MicEnv } from '@/apps/companies/call-notes/mic/session'
import type { VoiceToolMaker } from '@/apps/companies/call-notes/mic/voice-tool'
import { sendOrCancel } from './draft'

/** What the words say to the card. */
export type Said = 'send' | 'cancel'

export interface ListenOptions {
  onSend: () => void
  onCancel: () => void
  /**
   * The listening is over for good: 2 minutes with no words, a hidden tab, a mic that failed, or
   * the card's own `stop()`. Never for `stop(true)`, the card letting the mic go for a while.
   */
  onEnd: () => void
  /** The voice tool setting, which the engine follows. Left out: the browser's service. */
  tool?: VoiceToolKind
  env?: MicEnv
  makeTool?: VoiceToolMaker | null
  /** No words for this long ends it (`CARD_TIMES.quiet`). */
  quietMs: number
  /**
   * Reads one thing said: "send it" or "cancel" by default. The research card reads "yes" too
   * (PLAN-V27 T4-2).
   */
  read?: (text: string) => Said | null
}

/** The sentences of a chunk of words: "Looks right. Send it." is two. */
export function sentencesOf(chunk: string): string[] {
  return chunk
    .split(/[.!?]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== '')
}

/**
 * What one chunk of words says: its last sentence, the last thing said, read whole. "Looks right.
 * Send it." sends; "Send it. Actually, no." doesn't.
 */
export function readChunk(
  chunk: string,
  read: (text: string) => Said | null = sendOrCancel,
): Said | null {
  const last = sentencesOf(chunk).at(-1)
  return last === undefined ? null : read(last)
}

/** The page is hidden: another tab, another app in front, or the phone locked. */
function pageHidden(): boolean {
  return document.visibilityState === 'hidden'
}

/**
 * Starts listening. The returned function stops it: for good (`onEnd` says so), or `quietly` as the
 * card lets the mic go for a while, or closes.
 */
export function listenForSendIt({
  onSend,
  onCancel,
  onEnd,
  tool = 'browser_service',
  env,
  makeTool,
  quietMs,
  read = sendOrCancel,
}: ListenOptions): (quietly?: boolean) => void {
  let over = false
  /** The chunks already read: each is read once, as it comes. */
  let seen = 0
  /** The words still being heard, as last seen: new ones are words too, for the quiet. */
  let hearingWas = ''
  let quiet = 0
  const mic = new MicSession({
    mode: 'note',
    tool,
    names: [],
    ...(env ? { env } : {}),
    ...(makeTool === undefined ? {} : { makeTool }),
  })
  const end = (quietly = false): void => {
    if (over) return
    over = true
    window.clearTimeout(quiet)
    document.removeEventListener('visibilitychange', onPage)
    unsubscribe()
    mic.close()
    if (!quietly) onEnd()
  }
  // No words for `quietMs`: it stops, as the conversation's quiet stop does.
  const hush = (): void => {
    window.clearTimeout(quiet)
    quiet = window.setTimeout(() => {
      end()
    }, quietMs)
  }
  const onPage = (): void => {
    if (pageHidden()) end()
  }
  const unsubscribe = mic.subscribe(() => {
    if (over) return
    const snapshot = mic.getSnapshot()
    // "Silent" only says no voice came yet: the words may still come.
    if (snapshot.phase === 'failed' && snapshot.problem !== 'silent') {
      end()
      return
    }
    const { chunks, hearing } = snapshot
    const fresh = chunks.slice(seen)
    seen = chunks.length
    const hearingNow = hearing.trim() !== '' && hearing !== hearingWas
    hearingWas = hearing
    if (fresh.length === 0 && !hearingNow) return
    hush()
    let heard: Said | null = null
    for (const chunk of fresh) heard = readChunk(chunk, read) ?? heard
    // The card acts, and stops the listening if the card goes. If it can't act yet, it listens on.
    if (heard === 'send') onSend()
    else if (heard === 'cancel') onCancel()
  })
  document.addEventListener('visibilitychange', onPage)
  // Opened on a hidden page: nothing listens.
  if (pageHidden()) {
    end()
    return end
  }
  hush()
  mic.start()
  return end
}
