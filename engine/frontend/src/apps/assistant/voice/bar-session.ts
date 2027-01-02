/**
 * One opening of the voice bar (PLAN-V22 T3-1 and T3-2): the mic, the words, when the talk ends,
 * the text line, the command step, and where its answer goes. Plain code, like the mic card's
 * `MicSession`, which it uses for the mic itself. The bar shows its snapshot and calls its methods,
 * so the tests run it with a fake mic, a fake voice tool and a fake clock.
 *
 * - **It listens** through `MicSession`: the mic check (each line passed by its real result), the
 *   bars, the voice tool and the name fix. The words count from the moment the mic is allowed.
 * - **The talk ends** after a pause with no new words (`pauseFor`, PLAN-V33 choice 8: 2 seconds, or
 *   4 when the words sound unfinished or pass 10 real words, TBC at L3), at 60 seconds (TBC), or on
 *   V: the words are kept and go to the command step. Esc throws them away. With no word at all 6
 *   seconds after the mic opened (TBC), it heard nothing.
 * - **Typing always works.** "Type instead" stops the mic and puts the words so far in the text
 *   line. Where the voice can't work (no speech service in this browser, a voice tool that isn't
 *   built, or a mic that can't be used), the bar opens on the text line and says why.
 * - **Working it out:** the words go to the command step with what is on screen (`on_page`). Its
 *   answer goes to `handOver` (`hand-over.ts`), the seam the review card fills (T3-3).
 * - **The mic is let go** as soon as the talk is over: on Esc at once, and after V or a pause as
 *   soon as the last words are written out. Our code never keeps or sends the sound: only the
 *   words go to the server.
 * - **Hold V** (PLAN-V23 choice 6): the V that started listening, still down after 0.4 seconds
 *   (TBC), is a hold. While it is held, no pause ends the talk; letting go does, or Esc, Done, or
 *   2 minutes (`turn`, PLAN-V33 choice 12), with "Keep listening" on or off. A tap works as before.
 *   The bar tells the session about the key (`vDown`, `vUp`), and lets it go when the window loses
 *   focus.
 * - **The names** (PLAN-V23 T1-5): the names on screen and the hint list, for the name fix, and
 *   the hint list for the speech service (on-device mode only). The hint list may come in after
 *   the bar opened (`setNames`).
 * - **Unclear words** (PLAN-V23 T1-6): the answer `unclear` stops before the card. The words wait
 *   in the text line, with the stop line and "Say it again".
 *
 * PLAN-V24 Part 2, **a long conversation** (`conversation`, from "Keep listening"):
 *
 * - **One mic for the whole conversation** (choice 5): a tap of V starts it, and the mic, the bars
 *   and the voice tool run until it ends. Each turn is handed over (`MicSession.handOver`), and the
 *   next starts at once, with no check and no second mic.
 * - **A turn ends after a smart pause** (choice 8, T2-2, `pauses.ts`; PLAN-V33 choice 8): 2 seconds
 *   when the words sound finished, 4 seconds when they end on a joining word or a half command
 *   ("log a call with") or pass 10 real words, all TBC at L3. While V is held, no pause ends it.
 *   A turn also ends at 2 minutes (choice 9, TBC). Over the server's 2,000 characters, the words
 *   wait in the text line with the plan's line, and listening stops.
 * - **Turns are read in order** (choice 12): a turn said while the last is worked out waits for it.
 *   What each answer does is `handOver`'s, as with one command. A page opens and the conversation
 *   goes on; a card that can't hear the conversation (a pre-read's, `cardOpen`) ends it.
 * - **The review card hears it** (choice 13, T2-3): while a card is open, its ear (`attachCard`)
 *   reads each turn first, with no AI ("send it", "later", its choice), and anything else goes to
 *   the command step with the card's boxes, as a change. A turn said while the card is on its way
 *   waits for it. After the card closes, the next turn is a new command.
 * - **The code reads some turns itself** (choices 10, 11): "stop listening" or "that's all" ends
 *   the conversation and sends nothing, and fewer than 2 real words are dropped quietly.
 * - **It ends** on V or Stop (the turn in progress goes first), "stop listening" or "that's all",
 *   or 2 minutes with no words (TBC: "Stopped listening after 2 minutes of quiet.", with Start
 *   again). Turns already said are still worked out. Esc throws away the turn and everything still
 *   on its way, and closes the bar, as it did. A problem ends it too, with its words and buttons.
 *   The words of turns said after a turn that failed join its words, so none is lost.
 * - **Hold V is one turn** (choice 7): held, it is today's one command, up to 2 minutes.
 * - **Phones and windows** (choices 15, 16, T2-5, `screen.ts`): the screen is kept on while it
 *   listens (the wake lock), and let go at every end; a refused one changes nothing else. On a
 *   phone, leaving the page ends it with the words kept ("The mic stopped when you left the page.",
 *   with Carry on); on a laptop, another window in front doesn't (TBC at S1).
 *
 * PLAN-V24 T4-3, **every device**: the mic session picks the engine (`voice-engine.ts`), the
 * browser's service or the model on the device. Where the model has to get ready first, the bar
 * stays "starting" and shows its download, and nothing counts as heard until the mic listens.
 * Type instead skips it; V or Esc closes the bar, and a download that started goes on quietly.
 *
 * PLAN-V28 Part 2, **live voice** (`live/`): the seam is the session's voice source. At each start
 * it picks live voice (`pickBarEngine`: the person's `MeOut.live_voice` and a browser that can run
 * it) or today's `MicSession`, unchanged. A live talk (`live/talk.ts`) is always a conversation, so
 * everything a conversation has works as it is: the card's ear (`attachCard`), turns read in order
 * and the quiet stop (2 minutes with no words either way). One mic: during a talk there is no
 * `MicSession`, and a card that opens hears through its ear. Hold V works as a tap: Google decides
 * the turns. A start refused, or a socket that never reached `ready`, falls back at once to the free
 * engine (Part 4 says why). Each end closes the relay with `stop`. Part 3 turns a tool call into a
 * turn of the same pipeline.
 *
 * PLAN-V28 Part 3, **a tool call is a turn** (`toolCall`, `live/bridge.ts`):
 *
 * - **It joins the turns, in order:** a card on its way holds it, and an open card's ear reads it
 *   first. The ear reads the rep's own words as Google heard them since the last tool call, never
 *   Gemini's request (choice 7): only they send, cancel, keep for later or start a research. The
 *   command step reads Gemini's request (choice 8), as the free mic sends its words.
 * - **Gemini's words never send or cancel** (choice 7): an answer of `send` or `cancel` to an open
 *   card does nothing, and the tool answer asks the rep to say it. A quick log opens its card.
 * - **Every turn answers its tool call once** (`replyFor`): the card's "Ready. Say send it.",
 *   Claude's question, a page's line, the research card's question with its cost, the read-back,
 *   or a problem's plain words. "Sent." waits for the card's real Send, after its hold. A failed
 *   turn answers with its words, and the talk goes on.
 * - **A tool call Google cancels** stops its command request, and a late answer opens nothing.
 * - **"That's all"** as the rep's whole turn ends the talk (`repTurn`, T3-4).
 *
 * PLAN-V28 T4-1, **the free mic takes over** by itself, with the line saying why, when a start is
 * refused, the socket fails, the relay ends the talk with a drop, the limit or an error, our backend
 * doesn't come back, or the browser goes offline. Words no tool call took go to the text line. The
 * next V tries live voice again, but after the month's limit (`live/limit.ts`).
 */
import { isAbort, toApiProblem } from '@/api/client'
import type {
  AssistantCardIn,
  AssistantCommand,
  AssistantCommandIn,
  AssistantLastTurn,
  AssistantOnPage,
  CommandSource,
  VoiceToolKind,
} from '@/api/types'
import {
  browserEnv,
  MicSession,
  type MicEnv,
  type MicSnapshot,
} from '@/apps/companies/call-notes/mic/session'
import type { NameFix } from '@/apps/companies/call-notes/mic/name-fix'
import { pickBarEngine, pickEngine } from '@/apps/companies/call-notes/mic/voice-engine'
import type { VoiceToolMaker } from '@/apps/companies/call-notes/mic/voice-tool'
import type { MicProblem } from '@/apps/companies/call-notes/mic/words'
import type { AfterAnswer, Heard } from './hand-over'
import {
  CARD_GONE_REPLY,
  commandText,
  heldBack,
  ok,
  replyFor,
  replyForProblem,
  STILL_SENDING_BEFORE_MS,
  type Reply,
} from './live/bridge'
import { holdLiveOff, liveHeldOff, melbourneMonthEnd } from './live/limit'
import type { MakeTalk, Talk, TalkEnd, TalkSnapshot, ToolCall } from './live/talk'
import {
  LIVE_DROPPED,
  LIVE_LIMIT,
  LIVE_UNREACHABLE,
  LIVE_WRONG,
  NOT_DONE,
  READY,
} from './live/words'
import { pauseFor } from './pauses'
import { browserScreen, type KeptOn, type ScreenEnv } from './screen'
import type { Tone } from './tone'
import { lastTurnOf } from './last-turn'
import { endsConversation, isShortTurn } from './turns'

export const TIMES = {
  /** No word at all this long after the mic opened: nothing was heard (TBC). */
  firstWords: 6000,
  /** The longest talk of a tapped V with "Keep listening" off (TBC). */
  limit: 60_000,
  /** V still down this long is a hold: letting go ends the talk (PLAN-V23 choice 6, TBC). */
  hold: 400,
  /**
   * A pause this long ends the talk, or a conversation's turn, when its words sound finished
   * (`pauseFor`, PLAN-V33 choice 8, TBC at L3).
   */
  pause: 2000,
  /**
   * The pause when they sound unfinished, a joining word at the end or a half command like "log a
   * call with", or once they pass `longAfterWords` real words (PLAN-V33 choice 8, TBC at L3).
   */
  longPause: 4000,
  /** Past this many real words ("um" doesn't count), the long pause (PLAN-V33 choice 8, TBC at L3). */
  longAfterWords: 10,
  /**
   * The longest turn of a conversation (choice 9, TBC), and of a held V, with "Keep listening" on
   * or off (PLAN-V33 choice 12): in case a key sticks.
   */
  turn: 120_000,
  /** No words this long ends a conversation: the quiet stop (choice 10, TBC). */
  quiet: 120_000,
}

export type Times = typeof TIMES

/** The longest command the server takes, in characters. */
export const MAX_CHARS = 2000

/**
 * starting   the mic is opening: "Looking for a mic", "Asking to use the mic"
 * listening  "Listening": the bars and the words as they come
 * working    "Working it out": the last words, then the command step
 * typing     the text line
 * problem    what went wrong, with its buttons
 * answer     a line from the command step (until the review card, T3-3)
 */
export type BarPhase = 'starting' | 'listening' | 'working' | 'typing' | 'problem' | 'answer'

export type BarProblem =
  /** The talk ended with no words. */
  | { kind: 'nothing_heard' }
  /** Over the command step's limit of commands a minute. */
  | { kind: 'too_many' }
  /** Claude was slow or down, or the answer didn't come in time. The words are kept. */
  | { kind: 'too_slow' }
  /** The mic's own problem, with PLAN-V18's words. */
  | { kind: 'mic'; problem: MicProblem }
  /** The voice tool setting couldn't be read, so no voice goes anywhere: the text line only. */
  | { kind: 'no_voice' }
  /** Anything else, in the server's own words or the website's. */
  | { kind: 'other'; title: string; detail: string | null; resend: boolean }
  /**
   * The command step couldn't make a command of the words (PLAN-V23 T1-6): its stop line. The
   * words wait in the text line.
   */
  | { kind: 'unclear'; line: string }
  /** A conversation heard no words for 2 minutes and stopped (PLAN-V24 choice 10). */
  | { kind: 'quiet' }
  /** The words are over the server's 2,000 characters: they wait in the text line (choice 9). */
  | { kind: 'too_long' }
  /** A phone left the page (locked, or another app in front): the words so far are kept (T2-5). */
  | { kind: 'left' }
  /**
   * A live talk ended after it began (PLAN-V28), with no free mic to follow: the relay's own line,
   * like "Live voice stopped: nothing was heard for a while. Press V to start again."
   */
  | { kind: 'live'; line: string }
  /**
   * Live voice handed over (PLAN-V28 T4-1), and the words no tool call took wait in the text line:
   * the line says why, like "Live voice can't reach Google. Using the free mic."
   */
  | { kind: 'fallback'; line: string }

export interface ShownAnswer {
  line: string
  unsure: string | null
  /** Offer Try again: the command step didn't find an action in the words. */
  again: boolean
}

/** A conversation while it listens (PLAN-V24 Part 2). */
export interface ConversationSnapshot {
  /** The words of the turn the command step is working out, or null. */
  working: string | null
  /** Turns said since, waiting for it (choice 12). */
  waiting: number
  /** What the conversation said last, like a read-back: shown until the next one. */
  line: string | null
  /** How many turns it has taken: the examples of what to say are for the first only. */
  turns: number
}

export interface BarSnapshot {
  phase: BarPhase
  /** The mic while it is in use: the check, the bars, the words as they come. */
  mic: MicSnapshot | null
  /** The words, once the talk is over or the text line was sent. */
  words: string
  /** The text line. */
  draft: string
  problem: BarProblem | null
  answer: ShownAnswer | null
  /** The voice can work here. False: the bar is the text line only. */
  voice: boolean
  /** Names the mic heard nearly right and the name fix put right, kept once the talk is over. */
  fixes: readonly NameFix[]
  /** The conversation, while one listens (PLAN-V24 Part 2). Null: one command per V. */
  conversation: ConversationSnapshot | null
  /**
   * The live talk, while there is one (PLAN-V28): its state for the pill, its captions and its
   * bars. Left out or null: the free mic (`mic`).
   */
  live?: TalkSnapshot | null
  /**
   * Why the free mic listens in live voice's place (PLAN-V28 T4-1), like "Live voice can't reach
   * Google. Using the free mic.": said once, under the words, in the bar or the pill. Left out or
   * null: nothing to say.
   */
  notice?: Notice | null
  /**
   * The pause that will end the talk, or the turn, while it counts (PLAN-V33 choice 11): the bar
   * shows it on Done. A new one each time words come. Left out or null: none counts (no words yet,
   * V held, or the talk is over).
   */
  pause?: Pause | null
}

/** A pause that counts: how long it is, and a new id each time it starts again. */
export interface Pause {
  ms: number
  id: number
}

/** A line said once, wherever it first shows (an object, so "once" knows it again). */
export interface Notice {
  line: string
}

/** The review card open now: one that hears the conversation, another kind, or none. */
export type CardShown = 'hears' | 'other' | null

/** What the card says back to a turn it read itself: a line ("Sent."), or none. */
export interface CardTook {
  line: string | null
  /**
   * The answer to the tool call the turn came from, in live voice (PLAN-V28 T3-2): what the card
   * did, said back. A promise for what takes time: "Sent." only once the card's Send has worked,
   * after its hold. Left out: "Ready. Say send it."
   */
  reply?: Reply | Promise<Reply>
  /**
   * Said instead, once, when `reply` isn't known 3 s before the relay would answer the tool call
   * itself (`STILL_SENDING_BEFORE_MS`): a send still going after its hold (T3-2). Left out: none.
   */
  meanwhile?: Reply
}

/** A review card open in the conversation (T2-3): it hears each turn first. */
export interface CardEar {
  /**
   * The card's own reading of a turn, with no AI: "send it", "later" or "cancel", or its choice
   * (T2-4). Null: the turn isn't one of those, and goes to the command step.
   */
  take: (words: string) => CardTook | null
  /** The card's action and the names of its boxes, for the command step. */
  card: () => AssistantCardIn
  /** The command step's answer to a turn said to the card: a change, a send, a new command. */
  answer: (heard: Heard) => AfterAnswer | Promise<AfterAnswer>
  /**
   * The card answers every turn itself and never asks the command step (the research card): a
   * live tool call with none of the rep's words still goes to it (PLAN-V28 choice 7), so Gemini's
   * words alone never reach it. Left out: such a call goes to the command step.
   */
  every?: boolean
}

export interface BarSessionOptions {
  /** What is on screen, for a command that names no company. */
  onPage?: AssistantOnPage | null
  /**
   * What is on screen now, read at each turn of a conversation, which may cross pages. Left out:
   * `onPage`, as the bar opened.
   */
  where?: () => AssistantOnPage | null
  /** The names on screen and the hint list's, for the name fix. */
  names?: readonly string[]
  /** The hint list, for the speech service (on-device mode only, PLAN-V23 T1-5). */
  hints?: readonly string[]
  /** Reads a command: the command step, or a test's fake. */
  read: (body: AssistantCommandIn, signal: AbortSignal) => Promise<AssistantCommand>
  /**
   * Where an answer goes (`handOver`, or the review card's own). A promise keeps "Working it out"
   * on until it settles, like a pre-read that has to start first. `said`: hears the line a page
   * opens with (`handOver`'s `tell`), for live voice to say back (PLAN-V28 T3-1). `signal`: a live
   * tool call's turn, which Google may cancel while a pre-read starts: it then opens nothing (T3-3).
   */
  hand: (
    heard: Heard,
    said?: (line: string) => void,
    signal?: AbortSignal,
  ) => AfterAnswer | Promise<AfterAnswer>
  /**
   * The review card that is open, while the rep speaks a change to it (T3-3): its action and the
   * names of its boxes go with the words, so the command step answers change, send or cancel.
   */
  card?: AssistantCardIn | null
  /**
   * "Keep listening" (PLAN-V24 choice 6): a V starts a conversation that listens across commands.
   * Left out or false: one command per V, as before.
   */
  conversation?: boolean
  /** The review card open now. A card that can't hear the conversation ends it. */
  cardOpen?: () => CardShown
  /** The bar is done with: it closes. */
  onClose: () => void
  /** For tests: the browser, the voice tool and the clock's waits. */
  env?: MicEnv
  makeTool?: VoiceToolMaker | null
  times?: Partial<Times>
  /** For tests: the screen (the wake lock, a hidden page, a phone). */
  screen?: ScreenEnv
  /**
   * The soft tone as listening starts and as it stops (PLAN-V24 T5-1, choice 30): each once, not
   * at each turn of a conversation. Left out: no tone.
   */
  tone?: Tone | null
  /**
   * Live voice (PLAN-V28): whether it may start for this person now, and how a talk is made. Left
   * out: never, as for the card's own V.
   */
  live?: LiveVoice | null
}

/** What the session needs for live voice (PLAN-V28 Part 2). */
export interface LiveVoice {
  /** Live voice may start for this person now (`MeOut.live_voice`): read at each start. */
  on: () => boolean
  /** Makes one talk: the real one (`makeTalk`), or a test's fake. */
  talk: MakeTalk
}

const STARTING: BarSnapshot = {
  phase: 'starting',
  mic: null,
  words: '',
  draft: '',
  problem: null,
  answer: null,
  voice: true,
  fixes: [],
  conversation: null,
  live: null,
  notice: null,
  pause: null,
}

const NEW_CONVERSATION: ConversationSnapshot = { working: null, waiting: 0, line: null, turns: 0 }

/** The words alone, for telling new words from the same words written out ("Log a call."). */
function wordsOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

type TimerName = 'pause' | 'first' | 'limit' | 'turn' | 'quiet'
type Listener = () => void

/** The V that started listening: not down, down for less than the hold, or held. */
type Hold = 'none' | 'down' | 'held'

/** A live talk's tool call, carried by its turn (PLAN-V28 T3-1). */
interface LiveCall {
  id: string
  /** The rep's own words since the last tool call: what the card's ear reads (choice 7). */
  heard: string
  /** When the relay answers it itself, on this page's clock (`ToolCall.answerBy`). */
  answerBy: number
  /** Answers the tool call, once; later answers are dropped. */
  reply: (reply: Reply) => void
}

/** A turn of a conversation, or a command typed while its turns are still worked out. */
interface Turn {
  text: string
  source: CommandSource
  /** A live talk's tool call (PLAN-V28): its turn answers it. */
  call?: LiveCall
}

/** A turn's words as a sentence of its own: it ends on a full stop, or the mark it had. */
function asSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * A failed turn's words, with the words of the turns said after it, which go no further (PLAN-V24
 * review): each as a sentence, so the text line shows where the next began ("Log a call with Jo.
 * Open today."). A short turn is left out: it would never have been sent (choice 11).
 */
function withLater(failed: string, later: readonly Turn[]): string {
  const said = later
    .filter((turn) => turn.source !== 'mic' || !isShortTurn(turn.text))
    .map((turn) => turn.text.trim())
    .filter((text) => text !== '')
  return said.length === 0 ? failed : [failed, ...said].map(asSentence).join(' ')
}

/**
 * Answers a tool call with what a card did (PLAN-V28 T3-2): at once, or once it is known, like a
 * send after its 5-second hold. A promise that fails is said as not done. With `meanwhile` (a send),
 * an answer not known 3 s before the relay would give its own is `meanwhile`, once: the relay's
 * "That took too long. Try again." is never what Gemini hears about a send still going.
 */
function answerWith(call: LiveCall, reply: Reply | Promise<Reply>, meanwhile?: Reply): void {
  if (!(reply instanceof Promise)) {
    call.reply(reply)
    return
  }
  const timer = meanwhile
    ? window.setTimeout(
        () => {
          call.reply(meanwhile)
        },
        Math.max(0, call.answerBy - STILL_SENDING_BEFORE_MS - Date.now()),
      )
    : 0
  reply.then(
    (known) => {
      window.clearTimeout(timer)
      call.reply(known)
    },
    () => {
      window.clearTimeout(timer)
      call.reply({ status: 'error', retryable: true, message: NOT_DONE })
    },
  )
}

/**
 * The line the free mic takes over with, when a live talk ends (PLAN-V28 T4-1): the plan's lines,
 * as the relay sends them, and a refused start's own plain words, which say the free mic is there
 * (403, 409, 503 and too many starts). A start that never reached our server can't reach Google.
 * Null: the talk only stops (V, Esc, "that's all", quiet for 5 minutes, its 30 minutes up, a newer
 * window).
 */
function handOverLine(end: TalkEnd): string | null {
  switch (end.kind) {
    case 'refused': {
      const { code, detail } = end.problem
      if (code === 'live_voice_limit') return LIVE_LIMIT
      // The server's own words carry its code; the website's words for a network fault don't fit.
      return (code !== null && detail?.trim()) || LIVE_UNREACHABLE
    }
    case 'failed':
    case 'offline':
      return LIVE_UNREACHABLE
    case 'lost':
      return LIVE_DROPPED
    case 'ended':
      switch (end.reason) {
        case 'limit':
          return end.line ?? LIVE_LIMIT
        case 'unreachable':
          return end.line ?? LIVE_UNREACHABLE
        case 'dropped':
          return end.line ?? LIVE_DROPPED
        case 'error':
        case 'refused':
        case 'expired':
          return end.line ?? LIVE_WRONG
        default:
          return null
      }
    default:
      return null
  }
}

/**
 * After this month's limit, live voice stays off until the month changes (T4-1): until the
 * server's `Retry-After`, where a refused start gave one, else the next Melbourne month.
 */
function holdForLimit(end: TalkEnd): void {
  if (end.kind === 'refused' && end.problem.code === 'live_voice_limit') {
    const wait = end.problem.retry_after_seconds
    holdLiveOff(wait !== null && wait > 0 ? Date.now() + wait * 1000 : melbourneMonthEnd())
  } else if (end.kind === 'ended' && end.reason === 'limit') {
    holdLiveOff(melbourneMonthEnd())
  }
}

/**
 * After a conversation stops listening, the turns already said are still worked out: in the bar
 * (`shown`: after V, Stop or "that's all", the last answer shows as one command's did), or behind
 * another view (`quiet`: a problem or the text line, which stays; a card or a page still opens).
 */
type Drain = 'shown' | 'quiet'

/**
 * The words as dictation: the AI that reads commands is off (409 `assistant_off`). `why` is the
 * server's own line for it, when it gave one, for the demo site to say (PLAN-V39 T4-3).
 */
function dictationOf(words: string, source: CommandSource, why: string | null): Heard {
  return { kind: 'dictation', words, source, ...(why ? { why } : {}) }
}

export class BarSession {
  private readonly onPage: AssistantOnPage | null
  private readonly where: (() => AssistantOnPage | null) | null
  private readonly card: AssistantCardIn | null
  private names: readonly string[]
  private hints: readonly string[]
  private readonly read: BarSessionOptions['read']
  private readonly hand: BarSessionOptions['hand']
  private readonly onClose: () => void
  private readonly cardOpen: () => CardShown
  private readonly env: MicEnv
  private readonly makeTool: VoiceToolMaker | null | undefined
  /** The voice tool setting the bar started with. */
  private tool: VoiceToolKind = 'typing'
  private readonly times: Times
  private readonly listeners = new Set<Listener>()
  private snapshot: BarSnapshot = STARTING
  private mic: MicSession | null = null
  private unsubscribe: (() => void) | null = null
  private readonly timers = new Map<TimerName, number>()
  /** The pauses started so far: each new one shows afresh on Done (PLAN-V33 choice 11). */
  private pauses = 0
  /** The words heard so far, as `wordsOf` gives them: a change is a new word. */
  private heardWords = ''
  /**
   * The talk is over, and the last words are on their way: as one command's talk (`talk`), or as
   * a conversation's last turn (`stop`).
   */
  private finishing: 'talk' | 'stop' | null = null
  /** The mic whose words are due a look, once the tool's updates of this moment are all in. */
  private lookingAt: MicSession | null = null
  private request: AbortController | null = null
  private source: CommandSource = 'mic'
  private over = false
  private hold: Hold = 'none'
  private holdTimer = 0

  // --- A conversation (PLAN-V24 Part 2) ---------------------------------------------------------

  /** "Keep listening" was on as the bar opened. */
  private readonly keepAsked: boolean

  /**
   * Each listening is a conversation, unless V is held: "Keep listening", or a live talk, which is
   * always one (PLAN-V28; TBC at T5-2), or the free mic that took over from one in this bar (T4-1).
   */
  get keepsListening(): boolean {
    return this.keepAsked || this.talk !== null || this.fellBack
  }

  /**
   * The free mic took over from live voice in this bar (T4-1): the rep pressed V for a talk, so it
   * goes on as a conversation, whatever "Keep listening" says (TBC at Al-khair's look). A new start
   * (V, or the bar opening) forgets it.
   */
  private fellBack = false

  /** The conversation listens now: the mic stays on across turns. */
  private live = false
  /** Turns said and not yet worked out, in order (choice 12). */
  private queue: Turn[] = []
  /** A turn is with the command step, or its answer is still settling. */
  private busy = false
  private turnRequest: AbortController | null = null
  /** The turn with the command step now: a tool call Google cancels stops it (PLAN-V28 T3-3). */
  private current: Turn | null = null
  private drain: Drain = 'shown'
  /** The last words the command step found unclear: Type instead offers them. */
  private lastUnclear = ''
  /** The review card that hears the turns (T2-3). */
  private ear: CardEar | null = null
  /** The card that was just sent, and has closed (`hearAfter`). */
  private after: ((words: string) => CardTook | null) | null = null
  /** A turn waits for the card the last one opened, to hear it first. */
  private waitingForCard = false
  private readonly screen: ScreenEnv
  /** The wake lock while the conversation listens, and which ask for it is the newest. */
  private kept: KeptOn | null = null
  /**
   * The conversation's last turn (PLAN-V25 T5-1): its company and person, sent with the next
   * command so "same company" and "her" work. Kept until the bar closes, never after.
   */
  private previousTurn: AssistantLastTurn | null = null
  private keepAsk = 0
  private unwatchPage: (() => void) | null = null
  private readonly tone: Tone | null
  /** The start tone played, and the stop tone is still due (PLAN-V24 T5-1). */
  private toned = false

  // --- Live voice (PLAN-V28 Part 2) --------------------------------------------------------------

  private readonly liveVoice: LiveVoice | null
  /** The live talk in use: the session's voice source in place of `mic`. */
  private talk: Talk | null = null
  /** The talk's count of words either way, as last seen: a change restarts the quiet stop. */
  private talkWords = 0

  constructor(options: BarSessionOptions) {
    this.onPage = options.onPage ?? null
    this.where = options.where ?? null
    this.card = options.card ?? null
    this.names = options.names ?? []
    this.hints = options.hints ?? []
    this.read = options.read
    this.hand = options.hand
    this.onClose = options.onClose
    this.cardOpen = options.cardOpen ?? (() => null)
    this.keepAsked = options.conversation === true
    this.env = options.env ?? browserEnv()
    this.makeTool = options.makeTool
    this.times = { ...TIMES, ...options.times }
    this.screen = options.screen ?? browserScreen()
    this.tone = options.tone ?? null
    this.liveVoice = options.live ?? null
  }

  // --- For React (useSyncExternalStore) ---------------------------------------------------------

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): BarSnapshot => this.snapshot

  private set(change: Partial<BarSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change }
    this.toneFor(this.snapshot.phase === 'listening')
    for (const listener of this.listeners) listener()
  }

  /**
   * The tone as listening starts (the mic is open and hears) and as it stops, however it stops:
   * V, Stop, a pause after one command, the quiet stop, a problem or Esc (PLAN-V24 T5-1).
   */
  private toneFor(listening: boolean): void {
    if (listening === this.toned) return
    this.toned = listening
    this.tone?.(listening ? 'start' : 'stop')
  }

  /** The conversation's part of the snapshot, while it listens. */
  private setConversation(change: Partial<ConversationSnapshot>): void {
    const now = this.snapshot.conversation
    if (now) this.set({ conversation: { ...now, ...change } })
  }

  /** True while a conversation listens. */
  isLive(): boolean {
    return this.live
  }

  // --- The review card (T2-3) -------------------------------------------------------------------

  /**
   * A review card opened: it hears each turn first, until the returned function lets go (it
   * closed). A turn that waited for it goes on.
   */
  attachCard(ear: CardEar): () => void {
    this.ear = ear
    this.goOn()
    return () => {
      if (this.ear !== ear) return
      this.ear = null
      this.goOn()
    }
  }

  /**
   * A card that closed as it was sent still hears "cancel" while its send can be stopped (a
   * booking's 5 seconds, PLAN-V41 T1-2), until the returned function lets go. Only with no card
   * open. A turn it doesn't read (null) is a new command, as with no card.
   */
  hearAfter(take: (words: string) => CardTook | null): () => void {
    this.after = take
    return () => {
      if (this.after === take) this.after = null
    }
  }

  /** The open card changed: a turn that waited for a card that won't hear it goes on. */
  cardChanged(): void {
    this.goOn()
  }

  /** The card says something as the conversation's line: "Sent." */
  say(line: string): void {
    this.setConversation({ line })
  }

  private goOn(): void {
    if (!this.waitingForCard) return
    this.waitingForCard = false
    this.next()
  }

  /** The card that hears the turns, while it is still open. */
  private hearing(): CardEar | null {
    return this.ear !== null && this.cardOpen() === 'hears' ? this.ear : null
  }

  // --- What the bar asks ------------------------------------------------------------------------

  /**
   * The bar opened: it listens, or opens on the text line where the voice can't work. `tool` is the
   * voice tool setting, or null when it couldn't be read: then no voice goes anywhere, and nothing
   * downloads, on a guess. `typing` means no mic at all. The engine picks itself (PLAN-V24 T4-3).
   */
  start(tool: VoiceToolKind | null): void {
    this.over = false
    this.fellBack = false
    this.tool = tool ?? 'typing'
    if (tool === null || tool === 'typing') {
      this.set({
        ...STARTING,
        phase: 'typing',
        voice: false,
        problem: tool === null ? { kind: 'no_voice' } : null,
      })
      return
    }
    if (pickBarEngine(tool, this.liveOn(), this.env) === null) {
      // Neither the browser's service nor the model can run here: don't open the mic for nothing.
      this.set({
        ...STARTING,
        phase: 'typing',
        voice: false,
        problem: { kind: 'mic', problem: 'no_speech_tool' },
      })
      return
    }
    this.listen()
  }

  /**
   * Listens, from the start: live voice where it may start (PLAN-V28), else the mic check, then the
   * words. With "Keep listening", a conversation; turns of an earlier one that are still worked out
   * go on, and come first.
   */
  listen(): void {
    if (this.liveVoice && pickBarEngine(this.tool, this.liveOn(), this.env) === 'live') {
      this.listenLive(this.liveVoice)
      return
    }
    this.listenFree()
  }

  /**
   * Live voice may start for this person now: their switch, and not after this month's limit
   * (PLAN-V28 T4-1), which keeps it off until the month changes.
   */
  private liveOn(): boolean {
    return this.liveVoice?.on() === true && !liveHeldOff()
  }

  /** The free mic: today's engine, through the mic session. */
  private listenFree(): void {
    this.stopListening()
    this.abortRequest()
    const mic = new MicSession({
      mode: 'note',
      tool: this.tool,
      names: this.names,
      hints: this.hints,
      env: this.env,
      ...(this.makeTool === undefined ? {} : { makeTool: this.makeTool }),
    })
    this.mic = mic
    this.heardWords = ''
    this.lastUnclear = ''
    this.live = this.keepsListening
    this.unsubscribe = mic.subscribe(() => {
      this.onMic(mic)
    })
    this.set({
      ...STARTING,
      mic: mic.getSnapshot(),
      conversation: this.live ? { ...NEW_CONVERSATION, waiting: this.queue.length } : null,
    })
    if (this.live) {
      // The screen stays on while it listens, and a hidden page is seen (T2-5).
      this.keepScreenOn()
      this.unwatchPage = this.screen.onVisibility(this.pageChanged)
    }
    mic.start()
  }

  // --- Live voice (PLAN-V28 Part 2) --------------------------------------------------------------

  /**
   * A live talk: always a conversation, with the screen kept on and a hidden phone page seen, as a
   * conversation of the free mic. The company on screen goes with its start, for Google's names.
   */
  private listenLive(liveVoice: LiveVoice): void {
    this.stopListening()
    this.abortRequest()
    const onPage = this.where ? this.where() : this.onPage
    const talk = liveVoice.talk({
      companyKey: onPage?.company_key ?? null,
      // Part 3: each tool call is a turn, its cancel stops it, and the rep's whole turn is read.
      onToolCall: (call) => {
        if (talk === this.talk) this.toolCall(talk, call)
      },
      onToolCancel: (ids) => {
        if (talk === this.talk) this.toolCancel(ids)
      },
      onRepTurn: (words) => {
        if (talk === this.talk) this.repTurn(words)
      },
    })
    this.talk = talk
    this.talkWords = 0
    this.heardWords = ''
    this.lastUnclear = ''
    this.live = true
    this.unsubscribe = talk.subscribe(() => {
      this.onTalk(talk)
    })
    this.set({
      ...STARTING,
      live: talk.getSnapshot(),
      conversation: { ...NEW_CONVERSATION, waiting: this.queue.length },
    })
    this.keepScreenOn()
    this.unwatchPage = this.screen.onVisibility(this.pageChanged)
    talk.start()
  }

  /** The talk moved on: "Listening" from Google's `ready`, and the quiet stop from each word. */
  private onTalk(talk: Talk): void {
    if (talk !== this.talk || this.over) return
    const now = talk.getSnapshot()
    if (now.end) {
      this.talkEnded(now)
      return
    }
    const quiet = (): void => {
      this.quietStop()
    }
    if (this.snapshot.phase === 'starting' && now.ready) {
      // Google is ready: the words count from now (the tone plays as it listens).
      this.talkWords = now.words
      this.set({ phase: 'listening', live: now })
      this.restart('quiet', this.times.quiet, quiet)
      return
    }
    if (now.words !== this.talkWords) {
      // Words either way, the rep's or the Assistant's: the quiet stop counts from now (T3-4).
      this.talkWords = now.words
      if (this.snapshot.phase === 'listening') this.restart('quiet', this.times.quiet, quiet)
    }
    this.set({ live: now })
  }

  /**
   * The talk ended by itself (T4-1). A mic that failed says so, as the free mic's does. A start
   * refused, a socket that failed, a drop, the month's limit, an error, our backend gone or the
   * browser offline: the free mic takes over, with the line saying why. A talk that ended for a
   * reason of its own (quiet for 5 minutes, its 30 minutes up, a newer window) stops, with its
   * line and Start again.
   */
  private talkEnded(now: TalkSnapshot): void {
    const end = now.end
    const talk = this.talk
    if (!end || end.kind === 'stopped' || !talk) return
    if (end.kind === 'mic') {
      this.micFailed(end.problem)
      return
    }
    holdForLimit(end)
    const line = handOverLine(end)
    if (line !== null) {
      this.fallBack(line, talk.unsent())
      return
    }
    const own = end.kind === 'ended' ? end.line : null
    if (own === null) {
      this.stopConversation()
      return
    }
    const said = this.saidSoFar()
    this.drain = 'quiet'
    this.stopListening()
    this.set({
      phase: 'problem',
      mic: null,
      words: said,
      problem: { kind: 'live', line: own },
      conversation: null,
    })
  }

  /**
   * The free mic takes over from live voice (T4-1), saying why. Words no tool call took go to the
   * text line, so none is lost; so does everything where no free engine can run here. Otherwise
   * the free mic listens at once, with the line under its words, as a conversation (TBC at
   * Al-khair's look): a turn still being worked out goes on, and its answer never closes the bar.
   */
  private fallBack(line: string, unsent: string): void {
    this.fellBack = true
    const words = unsent.trim()
    if (words !== '' || pickEngine(this.tool, this.env) === null) {
      this.drain = 'quiet'
      this.stopListening()
      this.set({
        phase: 'typing',
        mic: null,
        draft: words.slice(0, MAX_CHARS),
        problem: { kind: 'fallback', line },
        answer: null,
        conversation: null,
        live: null,
        notice: null,
      })
      return
    }
    this.listenFree()
    this.set({ notice: { line } })
  }

  // --- A tool call is a turn (PLAN-V28 Part 3) ---------------------------------------------------

  /**
   * A tool call from the talk (T3-1): a turn of the conversation, in order. Its words for the card's
   * ear are the rep's own; the command step gets Gemini's request (choice 8).
   */
  private toolCall(talk: Talk, call: ToolCall): void {
    if (this.over) return
    let answered = false
    this.take({
      text: commandText(call.request, call.heard),
      source: 'mic',
      call: {
        id: call.id,
        heard: call.heard,
        answerBy: call.answerBy,
        reply: (reply) => {
          if (answered) return
          answered = true
          talk.answer({ id: call.id, ...reply })
        },
      },
    })
  }

  /**
   * Google cancelled tool calls (T3-3): the rep talked over them, or 20 seconds passed. A call
   * still waiting goes no further; the one with the command step stops its request, and its late
   * answer opens nothing. Neither is answered.
   */
  private toolCancel(ids: readonly string[]): void {
    const gone = new Set(ids)
    this.queue = this.queue.filter((turn) => !(turn.call && gone.has(turn.call.id)))
    this.setConversation({ waiting: this.queue.length })
    const now = this.current
    if (now?.call && gone.has(now.call.id)) {
      now.call.reply = () => undefined
      this.turnRequest?.abort()
      this.turnRequest = null
      this.current = null
      this.busy = false
      this.setConversation({ working: null })
      this.next()
    }
  }

  /**
   * The rep's whole turn, once over (T3-4): "stop listening" or "that's all" ends the talk. It was
   * said, so the bar closes, as it does after the free mic's "that's all".
   */
  private repTurn(words: string): void {
    if (this.live && endsConversation(words)) this.stopConversation(true)
  }

  /** Mute in a live talk (T2-4): no sound goes, and the talk goes on. */
  mute(on: boolean): void {
    this.talk?.mute(on)
  }

  /** The words heard so far in the listening now: the free mic's, or the live talk's. */
  private saidSoFar(): string {
    return (this.mic?.text() ?? this.talk?.text() ?? '').trim()
  }

  /**
   * V while listening, or Done in one command: the talk is over, and the words go to the command
   * step. In a conversation, V or Stop ends it: the turn in progress goes first.
   */
  done(): void {
    const { phase } = this.snapshot
    if (this.talk) {
      this.doneLive()
      return
    }
    const mic = this.mic
    if ((phase !== 'starting' && phase !== 'listening') || !mic) return
    if (mic.getSnapshot().preparing) {
      // Nothing was heard yet: the model is still getting ready. The bar closes, and a download
      // that started goes on quietly (PLAN-V24 T4-3).
      this.cancel()
      return
    }
    this.clearTimers()
    if (this.live) {
      this.stop(mic)
      return
    }
    if (mic.getSnapshot().phase === 'listening' && mic.text().trim() !== '') {
      // The tool writes out its last words first ("Working it out" meanwhile).
      this.finishing = 'talk'
      this.set({ phase: 'working', words: mic.text() })
      mic.finish()
      return
    }
    this.talkOver()
  }

  /**
   * V or Stop in a live talk: it ends, and the relay with it (`stop`). Before Google was ready
   * nothing was said, so the bar closes. Turns already said are still worked out, in the bar.
   */
  private doneLive(): void {
    const { phase } = this.snapshot
    if (phase === 'starting') {
      this.cancel()
      return
    }
    if (phase !== 'listening') return
    this.clearTimers()
    const heardAny = (this.talk?.getSnapshot().words ?? 0) > 0
    this.live = false
    this.drain = 'shown'
    this.stopConversation(heardAny)
  }

  /** Esc: everything stops, the words are thrown away, and the bar closes. */
  cancel(): void {
    this.dispose()
    this.onClose()
  }

  /**
   * Type instead (or Carry on): the mic stops, and the words so far go in the text line. In a
   * conversation with no words in progress, the last words found unclear go there. Turns already
   * said are still worked out, behind the text line.
   */
  typeInstead(): void {
    if (this.snapshot.phase === 'typing') return
    // The free mic's words, or the live talk's: the rep's words as Google heard them.
    const source = this.mic ?? this.talk
    const heard = source?.text() ?? ''
    const said = source ? (heard.trim() !== '' ? heard : this.lastUnclear) : this.snapshot.words
    this.keepFixes()
    this.drain = 'quiet'
    this.stopListening()
    this.abortRequest()
    this.set({
      phase: 'typing',
      mic: null,
      draft: said.slice(0, MAX_CHARS),
      problem: null,
      answer: null,
      conversation: null,
    })
  }

  /**
   * The text line changed. It holds the longest command the server takes, but for words that came
   * in longer (choice 9): they stay whole, to be shortened.
   */
  setDraft(text: string): void {
    this.set({ draft: text.slice(0, Math.max(MAX_CHARS, this.snapshot.draft.length)) })
  }

  /**
   * Enter in the text line. An empty line sends nothing, nor one over the server's limit. While a
   * conversation's turns are still worked out, it waits for them.
   */
  sendTyped(): void {
    if (this.snapshot.phase !== 'typing') return
    const text = this.snapshot.draft.trim()
    if (text === '' || text.length > MAX_CHARS) return
    if (this.busy || this.queue.length > 0) {
      this.drain = 'shown'
      this.queue.push({ text, source: 'typed' })
      this.set({ phase: 'working', mic: null, words: text, problem: null, answer: null })
      return
    }
    this.send(text, 'typed')
  }

  /** Try again: listen again, or send the same words again, as the problem asks. */
  tryAgain(): void {
    const { phase, problem, words, voice } = this.snapshot
    if (phase === 'problem' && (problem?.kind === 'too_slow' || problem?.kind === 'other')) {
      if (words) this.send(words, this.source)
      return
    }
    if (phase === 'typing' || phase === 'problem' || phase === 'answer') {
      if (voice) this.listen()
      else this.typeInstead()
    }
  }

  /**
   * Done, by its button or Enter (PLAN-V33 choice 9): the talk ends at once, and is never needed.
   * In a conversation, the turn in progress goes and the mic listens on (`endTurn`); with nothing
   * said yet, it listens on. In one command, or a held V, it is `done`. A live talk keeps its own
   * Stop (PLAN-V28). True when Done did something.
   */
  pressDone(): boolean {
    const { phase } = this.snapshot
    if (this.over || this.talk || (phase !== 'starting' && phase !== 'listening')) return false
    if (this.live) this.endTurn()
    else this.done()
    return true
  }

  /**
   * A plain V while the bar is open: while it listens, the talk is over (in a conversation, it
   * ends); while it shows a problem or a line, it listens again. True when V did something.
   */
  pressV(): boolean {
    const { phase, voice } = this.snapshot
    if (phase === 'starting' || phase === 'listening') {
      this.done()
      return true
    }
    if ((phase === 'problem' || phase === 'answer') && voice) {
      this.listen()
      return true
    }
    return false
  }

  /**
   * The hint list came in, or changed (PLAN-V23 T1-5): the name fix uses it from the next words,
   * and the speech service from its next start.
   */
  setNames(names: readonly string[], hints: readonly string[]): void {
    this.names = names
    this.hints = hints
    this.mic?.setNames(names, hints)
  }

  /** The bar is gone: the mic is let go and nothing more comes. */
  dispose(): void {
    this.over = true
    window.clearTimeout(this.holdTimer)
    this.stopListening()
    // Gone while it listened (Esc): listening stops, so its tone plays.
    this.toneFor(false)
    this.abortRequest()
    this.queue = []
    this.busy = false
    this.turnRequest?.abort()
    this.turnRequest = null
    this.current = null
    this.ear = null
    this.after = null
    this.waitingForCard = false
  }

  // --- Hold V (PLAN-V23 choice 6) -----------------------------------------------------------------

  /**
   * V went down, and started (or is) the listening: held past `times.hold`, it is a hold, and no
   * pause ends the talk while it is. In a conversation, a hold is one turn (PLAN-V24 choice 7).
   * Anywhere else, nothing.
   */
  vDown(): void {
    const { phase } = this.snapshot
    if (this.over || (phase !== 'starting' && phase !== 'listening')) return
    // In live voice, Google decides the turns: a held V is a tap (PLAN-V28 choice 12).
    if (this.talk) return
    window.clearTimeout(this.holdTimer)
    this.hold = 'down'
    this.holdTimer = window.setTimeout(() => {
      if (this.hold !== 'down') return
      this.hold = 'held'
      this.clear('pause')
      this.clear('first')
      if (this.live) this.oneTurn()
      else if (this.snapshot.phase === 'listening') {
        // Held, it talks up to a turn's 2 minutes, not one command's 60 seconds (PLAN-V33 choice
        // 12). Still starting, the limit starts with the listening (`onMic`).
        this.restart('limit', this.times.turn, () => {
          this.done()
        })
      }
    }, this.times.hold)
  }

  /** V came up: after a hold, the talk is over, as with Done. After a tap, nothing changes. */
  vUp(): void {
    window.clearTimeout(this.holdTimer)
    const held = this.hold === 'held'
    this.hold = 'none'
    if (held) this.done()
  }

  /**
   * V held as a conversation starts (choice 7): this listening is one turn, as before PLAN-V24.
   * Letting go ends it and lets the mic go, up to the 2 minutes of a turn.
   */
  private oneTurn(): void {
    this.live = false
    this.letScreenGo()
    this.clear('quiet')
    this.clear('turn')
    if (this.snapshot.phase === 'listening') {
      this.restart('limit', this.times.turn, () => {
        this.done()
      })
    }
    this.set({ conversation: null })
  }

  // --- The mic ----------------------------------------------------------------------------------

  private onMic(mic: MicSession): void {
    if (mic !== this.mic || this.over) return
    const snap = mic.getSnapshot()
    if (snap.phase === 'failed' && snap.problem && snap.problem !== 'silent') {
      // "Silent" only says no voice came yet: the mic stays open, and the words may still come.
      this.micFailed(snap.problem)
      return
    }
    if (this.finishing) {
      if (snap.phase !== 'done') this.set({ mic: snap })
      else if (this.finishing === 'stop') this.lastTurn()
      else this.talkOver()
      return
    }
    const again = this.snapshot.phase === 'listening' && snap.steps.allowed !== 'pass'
    if (snap.preparing || again) {
      // The model gets ready before the mic opens (PLAN-V24 T4-3): first, or after the browser's
      // service didn't start, when the mic opens again on the model. Nothing is heard meanwhile,
      // so no wait counts.
      this.clearTimers()
      this.set({ phase: 'starting', mic: snap })
      return
    }
    if (this.snapshot.phase === 'starting' && snap.steps.allowed === 'pass') {
      // The mic is open and the tool listens: the words count from now. While V is held, only
      // letting go ends the talk.
      this.set({ phase: 'listening', mic: snap })
      if (this.live) {
        // A conversation: no first-words wait, only the quiet stop (choice 10).
        this.restart('quiet', this.times.quiet, () => {
          this.quietStop()
        })
      } else {
        if (this.hold !== 'held') {
          this.restart('first', this.times.firstWords, () => {
            this.done()
          })
        }
        // A held V, or one that keeps listening, talks up to a turn's 2 minutes (PLAN-V33 choice
        // 12); a tap with "Keep listening" off, one command's 60 seconds.
        const longest =
          this.hold === 'held' || this.keepsListening ? this.times.turn : this.times.limit
        this.restart('limit', longest, () => {
          this.done()
        })
      }
    } else {
      this.set({ mic: snap })
    }
    if (this.snapshot.phase === 'listening') this.lookAtWords(mic)
  }

  /**
   * The speech service makes words final and clears the words still being heard in one go, as two
   * updates. Between them the words read twice, so they are read once both are in.
   */
  private lookAtWords(mic: MicSession): void {
    if (this.lookingAt === mic) return
    this.lookingAt = mic
    queueMicrotask(() => {
      if (this.lookingAt === mic) this.lookingAt = null
      if (mic === this.mic && !this.over && this.snapshot.phase === 'listening') {
        this.heard(mic.text())
      }
    })
  }

  /**
   * New words: the talk goes on, and the pause counts from now (not while V is held). One rule in
   * both modes (PLAN-V33 choice 8, `pauseFor`): the short pause, or the long one when the words
   * sound unfinished or pass 10 real words. In a conversation, the pause ends the turn, the quiet
   * stop counts from now, and a turn's 2 minutes from its first word.
   */
  private heard(text: string): void {
    const words = wordsOf(text)
    if (words === '' || words === this.heardWords) return
    this.heardWords = words
    this.clear('first')
    if (this.live) {
      this.restart('quiet', this.times.quiet, () => {
        this.quietStop()
      })
      if (!this.timers.has('turn')) {
        this.restart('turn', this.times.turn, () => {
          this.endTurn()
        })
      }
      this.restart('pause', pauseFor(text, this.times), () => {
        this.endTurn()
      })
      return
    }
    if (this.hold === 'held') return
    this.restart('pause', pauseFor(text, this.times), () => {
      this.done()
    })
  }

  /** The talk is over, the last words in: the mic is let go, and the words go on. */
  private talkOver(): void {
    const text = (this.mic?.text() ?? '').trim()
    this.keepFixes()
    this.stopListening()
    if (text === '') {
      this.set({ phase: 'problem', mic: null, words: '', problem: { kind: 'nothing_heard' } })
      return
    }
    if (text.length > MAX_CHARS) {
      this.tooLong(text)
      return
    }
    this.send(text, 'mic')
  }

  /** The names the mic put right stay on show once the mic is let go. */
  private keepFixes(): void {
    const fixes = this.mic?.getSnapshot().fixes ?? []
    if (fixes.length > 0) this.set({ fixes })
  }

  /**
   * The mic can't go on. Words said so far are kept, with the problem and its buttons. With no
   * words, the bar opens on the text line and says why, but for a mic another app holds (muted
   * there, it works again: PLAN-V24 T1-4), for the model's download that failed, and for a
   * connection the speech service lost (on a better connection both work: T4-3, and the PLAN-V24
   * browser check). For those, Try again comes first, with Type instead beside it. A
   * conversation's turns already said are still worked out, behind the problem.
   */
  private micFailed(problem: MicProblem): void {
    const said = this.saidSoFar()
    this.keepFixes()
    this.drain = 'quiet'
    this.stopListening()
    if (
      said === '' &&
      (problem === 'busy' || problem === 'download_failed' || problem === 'connection_lost')
    ) {
      this.set({
        phase: 'problem',
        mic: null,
        words: '',
        problem: { kind: 'mic', problem },
        conversation: null,
      })
      return
    }
    if (said === '') {
      this.set({
        phase: 'typing',
        mic: null,
        draft: '',
        problem: { kind: 'mic', problem },
        conversation: null,
      })
      return
    }
    // Words came, so the mic worked: one gone now (unplugged, or taken) has stopped. The mic
    // card's check calls it "no mic" while its own check runs, which may still be the case here.
    const shown: MicProblem = problem === 'no_mic' ? 'cut_off' : problem
    this.set({
      phase: 'problem',
      mic: null,
      words: said,
      problem: { kind: 'mic', problem: shown },
      conversation: null,
    })
  }

  /**
   * The mic is let go, and every wait with it. A conversation stops listening, and the screen. A
   * live talk ends, and its relay with it (`stop`).
   */
  private stopListening(): void {
    this.clearTimers()
    this.finishing = null
    this.live = false
    this.letScreenGo()
    this.unwatchPage?.()
    this.unwatchPage = null
    this.unsubscribe?.()
    this.unsubscribe = null
    this.mic?.close()
    this.mic = null
    const talk = this.talk
    this.talk = null
    talk?.stop()
  }

  /**
   * Words over the server's limit wait in the text line, to shorten (choice 9). A conversation's
   * turns already said are still worked out, behind it.
   */
  private tooLong(text: string): void {
    this.drain = 'quiet'
    this.stopListening()
    this.set({
      phase: 'typing',
      mic: null,
      draft: text,
      problem: { kind: 'too_long' },
      answer: null,
      conversation: null,
    })
  }

  // --- A conversation's turns (PLAN-V24 Part 2) ---------------------------------------------------

  /**
   * A pause, a turn's 2 minutes, or Done (`pressDone`, PLAN-V33 choice 9): the turn goes, and the
   * mic listens on. Only in a conversation; with no words, nothing goes.
   */
  endTurn(): void {
    const mic = this.mic
    if (!mic || !this.live) return
    this.clear('pause')
    this.clear('turn')
    const { text } = mic.handOver()
    this.heardWords = ''
    this.take({ text: text.trim(), source: 'mic' })
  }

  /**
   * A turn is said: the code reads the end words itself, and the rest waits its turn. A tool
   * call's text is Gemini's request: the rep's own whole turn is read for the end words instead
   * (`repTurn`).
   */
  private take(turn: Turn): void {
    if (turn.text === '') return
    this.setConversation({ turns: (this.snapshot.conversation?.turns ?? 0) + 1 })
    if (!turn.call && endsConversation(turn.text)) {
      // "Stop listening", "that's all": nothing is sent, and the mic stops at once (choice 10).
      if (this.live) this.stopConversation()
      return
    }
    this.queue.push(turn)
    this.setConversation({ waiting: this.queue.length })
    this.next()
  }

  /**
   * V or Stop in a conversation: the turn in progress is the last (once the tool has written it
   * out), then the conversation is over. Turns already said are still worked out, in the bar.
   */
  private stop(mic: MicSession): void {
    this.live = false
    this.drain = 'shown'
    const said = mic.getSnapshot().phase === 'listening' ? mic.text().trim() : ''
    if (said !== '') {
      this.finishing = 'stop'
      this.set({ phase: 'working', words: said, conversation: null })
      mic.finish()
      return
    }
    this.lastTurn()
  }

  /** The conversation's last words are in: the mic is let go, and they take their turn. */
  private lastTurn(): void {
    const text = (this.mic?.text() ?? '').trim()
    this.keepFixes()
    // "That's all" said last sends nothing either.
    const said = text !== '' && !endsConversation(text)
    if (said) this.queue.push({ text, source: 'mic' })
    this.stopConversation(said)
  }

  /**
   * The conversation stops listening (V, Stop, "that's all"): the mic is let go, and the turns
   * already said are worked out in the bar. With none, the bar closes, or says it heard nothing.
   * Over an open card it closes either way: the card was what the talk was for, and the pill
   * beside it goes with the conversation (PLAN-V24 T5-1).
   */
  private stopConversation(said = false): void {
    const heardAny = said || (this.snapshot.conversation?.turns ?? 0) > 0 || this.hearing() !== null
    const working = this.busy ? (this.snapshot.conversation?.working ?? '') : null
    this.drain = 'shown'
    this.stopListening()
    if (this.busy || this.queue.length > 0) {
      const head = working ?? this.queue[0]?.text ?? ''
      this.set({ phase: 'working', mic: null, words: head, conversation: null })
      this.next()
      return
    }
    this.finishShown(heardAny)
  }

  /** Everything said is worked out: the bar closes, or says it heard nothing at all. */
  private finishShown(heardAny: boolean): void {
    if (heardAny) {
      this.cancel()
      return
    }
    this.set({
      phase: 'problem',
      mic: null,
      words: '',
      problem: { kind: 'nothing_heard' },
      conversation: null,
    })
  }

  // --- Phones and windows (T2-5) ---------------------------------------------------------------

  /** The screen stays on while the conversation listens (choice 15). A refusal changes nothing. */
  private keepScreenOn(): void {
    this.keepAsk += 1
    const ask = this.keepAsk
    void this.screen.keepOn().then(
      (kept) => {
        if (!kept) return
        // It ended meanwhile: let the lock go at once.
        if (ask !== this.keepAsk || !this.live) void kept.release().catch(() => undefined)
        else this.kept = kept
      },
      () => undefined,
    )
  }

  private letScreenGo(): void {
    this.keepAsk += 1
    const kept = this.kept
    this.kept = null
    if (kept) void kept.release().catch(() => undefined)
  }

  /**
   * The page was hidden or shown. On a phone, hidden ends the conversation, with the words kept.
   * On a laptop it goes on (TBC at S1). Shown again, the wake lock the browser let go is asked for
   * again.
   */
  private readonly pageChanged = (): void => {
    if (!this.live || this.over) return
    if (!this.screen.hidden()) {
      this.letScreenGo()
      this.keepScreenOn()
      return
    }
    if (!this.screen.phone()) return
    const said = this.saidSoFar()
    if (said === '') {
      // Nothing to keep: it stops, as "that's all" does.
      this.stopConversation()
      return
    }
    this.keepFixes()
    this.drain = 'quiet'
    this.stopListening()
    this.set({
      phase: 'problem',
      mic: null,
      words: said,
      problem: { kind: 'left' },
      conversation: null,
    })
  }

  /** No words for 2 minutes (choice 10): the conversation stops, with Start again. */
  private quietStop(): void {
    if (!this.live) return
    this.drain = 'quiet'
    this.stopListening()
    this.set({
      phase: 'problem',
      mic: null,
      words: '',
      problem: { kind: 'quiet' },
      conversation: null,
    })
  }

  /**
   * The next turn, once the last is worked out. An open card reads it first (T2-3), and fewer
   * than 2 real words are dropped quietly.
   */
  private next(): void {
    if (this.busy || this.over) return
    if (this.queue.length > 0 && this.hearing() === null && this.cardOpen() === 'hears') {
      // The card the last turn opened is on its way: it hears this one first.
      this.waitingForCard = true
      return
    }
    const turn = this.queue.shift()
    if (!turn) {
      this.idle()
      return
    }
    this.setConversation({ waiting: this.queue.length })
    const ear = turn.source === 'mic' ? this.hearing() : null
    const call = turn.call ?? null
    // The ear reads the rep's own words (choice 7): a tool call's are Google's transcript, never
    // Gemini's request. With none heard, the request goes to the command step, but for a card that
    // answers every turn itself (the research card), which asks its question again.
    const sent = turn.source === 'mic' && this.cardOpen() === null ? this.after : null
    const took = call
      ? ear && (call.heard.trim() !== '' || ear.every === true)
        ? ear.take(call.heard)
        : (sent?.(call.heard) ?? null)
      : (ear?.take(turn.text) ?? sent?.(turn.text) ?? null)
    if (took) {
      this.setConversation({ line: took.line })
      // The card says what it did: "Sent." only once its Send has worked, after the hold.
      if (call) answerWith(call, took.reply ?? ok(READY), took.meanwhile)
      this.next()
      return
    }
    if (!call && turn.source === 'mic' && isShortTurn(turn.text)) {
      // A cough or an "um" never asks the AI (choice 11).
      this.next()
      return
    }
    if (!call && turn.text.length > MAX_CHARS) {
      this.tooLong(turn.text)
      this.next()
      return
    }
    this.ask(turn, ear)
  }

  /** Nothing is waiting. A conversation that has stopped, in the bar, is over. */
  private idle(): void {
    if (this.live) {
      this.setConversation({ working: null, waiting: 0 })
      return
    }
    if (this.drain === 'shown' && this.snapshot.phase === 'working') this.finishShown(true)
  }

  /** A turn goes to the command step, with what is on screen now, and the open card's boxes. */
  private ask(turn: Turn, ear: CardEar | null): void {
    this.busy = true
    this.current = turn
    const request = new AbortController()
    this.turnRequest = request
    if (this.live) {
      this.setConversation({ working: turn.text })
    } else if (this.drain === 'shown') {
      this.set({ phase: 'working', mic: null, words: turn.text, problem: null, answer: null })
    }
    const onPage = this.where ? this.where() : this.onPage
    const body: AssistantCommandIn = {
      text: turn.text,
      source: turn.source,
      ...(onPage ? { on_page: onPage } : {}),
      ...(ear ? { card: ear.card() } : {}),
      ...(this.previousTurn ? { last_turn: this.previousTurn } : {}),
    }
    this.read(body, request.signal).then(
      (command) => {
        if (this.turnRequest !== request || this.over) return
        this.turnRequest = null
        this.previousTurn = lastTurnOf(command) ?? this.previousTurn
        this.turnAnswered(
          { kind: 'command', command, words: turn.text, source: turn.source },
          ear,
          turn,
        )
      },
      (error: unknown) => {
        if (this.turnRequest !== request || this.over || isAbort(error)) return
        this.turnRequest = null
        this.turnFailed(error, turn, ear)
      },
    )
  }

  /**
   * The answer goes to the card the turn was said to, or where one command's would. A tool call's
   * turn (PLAN-V28 T3-1) is answered once it has gone there, with what it did (`replyFor`).
   */
  private turnAnswered(heard: Heard, ear: CardEar | null, turn: Turn | null = null): void {
    const call = turn?.call ?? null
    if (ear !== null && this.hearing() !== ear) {
      // The card closed meanwhile: its change has nowhere to go.
      call?.reply(CARD_GONE_REPLY)
      this.turnSettled({ kind: 'close' })
      return
    }
    let given = heard
    if (call && heard.kind === 'command') {
      const { command } = heard
      // Choice 7: Gemini's words alone never send or cancel an open card. The rep says it.
      const held = ear ? heldBack(command) : null
      if (held) {
        call.reply(held)
        this.turnSettled({ kind: 'show', line: held.message, unsure: null, again: false })
        return
      }
      // Choice 7: a quick log opens its card, and waits for the rep's own "send it".
      if (command.quick === true) given = { ...heard, command: { ...command, quick: false } }
    }
    let told: string | null = null
    // A tool call Google cancels while its pre-read starts stops the start: it opens nothing (T3-3).
    const request = new AbortController()
    const after = ear
      ? ear.answer(given)
      : call
        ? this.hand(
            given,
            (line) => {
              told = line
            },
            request.signal,
          )
        : this.hand(given)
    const answer = (settled: AfterAnswer): void => {
      call?.reply(
        replyFor({
          heard: given,
          after: settled,
          card: this.cardOpen(),
          told,
          toCard: ear !== null,
        }),
      )
    }
    if (after instanceof Promise) {
      // A pre-read starting first: the turns wait for it.
      this.turnRequest = request
      void after.then((settled) => {
        if (this.turnRequest !== request || this.over) return
        this.turnRequest = null
        answer(settled)
        this.turnSettled(settled)
      })
      return
    }
    answer(after)
    this.turnSettled(after)
  }

  /**
   * A turn's answer has gone where it belongs. While the conversation listens, a line shows and
   * it goes on; a card that can't hear it ends it, as one command did. After it stopped, the last
   * answer shows as one command's would.
   */
  private turnSettled(after: AfterAnswer): void {
    this.busy = false
    this.current = null
    if (this.live) {
      this.setConversation({ working: null })
      if (after.kind === 'close' && this.cardOpen() === 'other') {
        // A card that can't hear the conversation (a pre-read's): it ends, as one command did.
        this.stopListening()
        this.queue = []
        this.settle(after)
        return
      }
      // A read-back or a stop line shows until the next answer; a page or a card says nothing.
      if (after.kind === 'show') this.setConversation({ line: after.line })
      else if (after.kind === 'unclear') {
        this.lastUnclear = after.words
        this.setConversation({ line: after.line })
      } else this.setConversation({ line: null })
      this.next()
      return
    }
    if (this.drain === 'shown' && this.queue.length === 0) {
      this.settle(after)
      return
    }
    this.next()
  }

  /**
   * A turn the command step refused. Behind another view, nothing shows. Said to a card with the
   * AI off, the card says so, and the conversation goes on (the card's own words still work).
   * Otherwise the conversation ends with the problem, as one command's did. The turns said after
   * it go no further, but their words join its words (PLAN-V24 review): Type instead puts them all
   * in the text line, and Try again sends them as one command. Words that grow over the server's
   * limit wait in the text line, whole, as a long turn's do.
   */
  private turnFailed(error: unknown, turn: Turn, ear: CardEar | null): void {
    this.busy = false
    this.current = null
    if (turn.call) {
      this.liveTurnFailed(error, turn, turn.call, ear)
      return
    }
    if (!this.live && this.drain === 'quiet') {
      this.next()
      return
    }
    const problem = toApiProblem(error)
    if (ear !== null && problem.status === 409 && problem.code === 'assistant_off') {
      this.busy = true
      this.turnAnswered(dictationOf(turn.text, turn.source, problem.detail), ear)
      return
    }
    this.stopListening()
    const words = withLater(turn.text, this.queue)
    this.queue = []
    this.source = turn.source
    if (words.length > MAX_CHARS) {
      this.tooLong(words)
      return
    }
    this.set({ phase: 'working', mic: null, words, conversation: null })
    this.failed(error, words, turn.source)
  }

  /**
   * A tool call's turn the command step refused (PLAN-V28 T3-1): its plain words go back to Gemini,
   * and show as the conversation's line, and the talk goes on. With the AI that reads commands off,
   * the words are dictation, as with the free mic.
   */
  private liveTurnFailed(error: unknown, turn: Turn, call: LiveCall, ear: CardEar | null): void {
    const problem = toApiProblem(error)
    if (problem.status === 409 && problem.code === 'assistant_off') {
      // Dictation keeps the rep's own words, as Google heard them, not Gemini's request.
      this.busy = true
      this.current = turn
      const words = call.heard.trim() || turn.text
      this.turnAnswered(dictationOf(words, turn.source, problem.detail), ear, turn)
      return
    }
    const reply = replyForProblem(problem)
    call.reply(reply)
    this.setConversation({ working: null, line: reply.message })
    this.next()
  }

  // --- The command step -------------------------------------------------------------------------

  private send(text: string, source: CommandSource): void {
    this.abortRequest()
    const request = new AbortController()
    this.request = request
    this.source = source
    this.set({ phase: 'working', mic: null, words: text, problem: null, answer: null })
    const body: AssistantCommandIn = {
      text,
      source,
      ...(this.onPage ? { on_page: this.onPage } : {}),
      ...(this.card ? { card: this.card } : {}),
      ...(this.previousTurn ? { last_turn: this.previousTurn } : {}),
    }
    this.read(body, request.signal).then(
      (command) => {
        if (this.request !== request || this.over) return
        this.request = null
        this.previousTurn = lastTurnOf(command) ?? this.previousTurn
        this.answered({ kind: 'command', command, words: text, source })
      },
      (error: unknown) => {
        if (this.request !== request || this.over || isAbort(error)) return
        this.request = null
        this.failed(error, text, source)
      },
    )
  }

  private answered(heard: Heard): void {
    const after = this.hand(heard)
    if (after instanceof Promise) {
      // Still working: the words stay, and nothing spins, until it settles.
      const request = new AbortController()
      this.request = request
      void after.then((settled) => {
        if (this.request !== request || this.over) return
        this.request = null
        this.settle(settled)
      })
      return
    }
    this.settle(after)
  }

  private settle(after: AfterAnswer): void {
    if (after.kind === 'close') {
      this.cancel()
      return
    }
    if (after.kind === 'unclear') {
      // The words wait in the text line, to fix and send with Enter, or to say again.
      this.set({
        phase: 'typing',
        mic: null,
        draft: after.words.slice(0, MAX_CHARS),
        problem: { kind: 'unclear', line: after.line },
        answer: null,
      })
      return
    }
    this.set({
      phase: 'answer',
      answer: { line: after.line, unsure: after.unsure, again: after.again },
    })
  }

  /**
   * The command step said no, or didn't answer. The words stay in each case, so Try again or Type
   * instead can use them.
   */
  private failed(error: unknown, text: string, source: CommandSource): void {
    const problem = toApiProblem(error)
    if (problem.status === 409 && problem.code === 'assistant_off') {
      // The AI that reads commands is off: the words are dictation (choice 17).
      this.answered(dictationOf(text, source, problem.detail))
      return
    }
    if (problem.status === 429) {
      // Over 20 commands in a minute (choice 18).
      this.set({ phase: 'problem', problem: { kind: 'too_many' } })
      return
    }
    if (
      (problem.status === 503 && problem.code === 'claude_unavailable') ||
      problem.code === 'timeout'
    ) {
      // Claude took over 15 seconds or is down, or the answer didn't come in time.
      this.set({ phase: 'problem', problem: { kind: 'too_slow' } })
      return
    }
    if (problem.status === 422 && problem.code === 'command_empty') {
      // Only spaces or marks reached the server: nothing to read.
      this.set({ phase: 'problem', words: '', problem: { kind: 'nothing_heard' } })
      return
    }
    if (problem.status === 422 && problem.code === 'command_too_long') {
      // Over the server's 2,000 characters (`COMMAND_MAX_CHARS`), like a long held V (PLAN-V33
      // T2-4): not a failed send, but the words to shorten, in the text line, with the plan's line.
      this.tooLong(text)
      return
    }
    this.set({
      phase: 'problem',
      problem: {
        kind: 'other',
        title: problem.title,
        detail: problem.detail,
        resend: problem.status !== 422,
      },
    })
  }

  private abortRequest(): void {
    this.request?.abort()
    this.request = null
  }

  // --- Timers -----------------------------------------------------------------------------------

  private restart(name: TimerName, ms: number, run: () => void): void {
    this.stopTimer(name)
    this.timers.set(
      name,
      window.setTimeout(() => {
        this.timers.delete(name)
        if (name === 'pause') this.showPause(null)
        run()
      }, ms),
    )
    if (name === 'pause') {
      this.pauses += 1
      this.showPause({ ms, id: this.pauses })
    }
  }

  private clear(name: TimerName): void {
    this.stopTimer(name)
    if (name === 'pause') this.showPause(null)
  }

  private stopTimer(name: TimerName): void {
    const timer = this.timers.get(name)
    if (timer !== undefined) window.clearTimeout(timer)
    this.timers.delete(name)
  }

  private clearTimers(): void {
    for (const timer of this.timers.values()) window.clearTimeout(timer)
    this.timers.clear()
    this.showPause(null)
  }

  /** The pause the bar shows on Done (PLAN-V33 choice 11): set only when it changes. */
  private showPause(pause: Pause | null): void {
    if (pause === null && !this.snapshot.pause) return
    this.set({ pause })
  }
}
